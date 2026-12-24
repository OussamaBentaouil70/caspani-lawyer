/**
 * POST /api/contact - consultation form mailer (Cloudflare Pages Function + Nodemailer).
 * Replaces the old public/api/send.php (PHPMailer on Hostinger); same fields, same two emails.
 *
 * Expects the JSON body sent by src/components/ConsultationForm.tsx:
 *   { fullName, email, phone, service, message, extra, extraLabel, country, language,
 *     availability, formTitle, page, pageTitle, website }
 * (`website` is a honeypot field and must always arrive empty).
 * Sends (1) the request to the firm (Reply-To: the client) and (2) a thank-you confirmation
 * to the client, through Gmail SMTP. Always answers JSON: { success: boolean, error?: string }.
 *
 * Site texts are plain [vars] in wrangler.toml. The Gmail login is a secret: Cloudflare dashboard >
 * Pages project > Settings > Variables and Secrets (locally: .dev.vars, see .dev.vars.example).
 */
import { connect } from 'cloudflare:sockets';
import { Buffer } from 'node:buffer';
import { Duplex } from 'node:stream';
import nodemailer from 'nodemailer';

/**
 * A TLS connection opened with Cloudflare's own socket API, presented as the Node stream
 * Nodemailer expects (write, data/end/close/error events, setTimeout).
 */
class CloudflareSocketStream extends Duplex {
  readonly opened: Promise<unknown>;
  private readonly socket: ReturnType<typeof connect>;
  private readonly writer: WritableStreamDefaultWriter<Uint8Array>;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private idleMs = 0;
  private reading = false;

  constructor(hostname: string, port: number) {
    super();
    this.socket = connect({ hostname, port }, { secureTransport: 'on', allowHalfOpen: false });
    this.writer = this.socket.writable.getWriter();
    this.opened = this.socket.opened;
    // Keep a failed connection from surfacing as an unhandled rejection; callers handle it.
    this.opened.catch(() => {});
  }

  setTimeout(ms: number) {
    this.idleMs = ms;
    this.resetIdle();
    return this;
  }

  private resetIdle() {
    clearTimeout(this.idleTimer);
    if (this.idleMs > 0 && !this.destroyed) {
      this.idleTimer = setTimeout(() => this.emit('timeout'), this.idleMs);
    }
  }

  _read() {
    if (this.reading) return;
    this.reading = true;
    const reader = this.socket.readable.getReader();
    const pump = async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          this.resetIdle();
          this.push(Buffer.from(value));
        }
        this.push(null);
      } catch (error) {
        this.destroy(error as Error);
      }
    };
    void pump();
  }

  _write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void) {
    this.resetIdle();
    this.writer.write(new Uint8Array(chunk)).then(() => callback(), callback);
  }

  _final(callback: (error?: Error | null) => void) {
    this.writer.close().then(() => callback(), callback);
  }

  _destroy(error: Error | null, callback: (error?: Error | null) => void) {
    clearTimeout(this.idleTimer);
    this.socket.close().catch(() => {});
    callback(error);
  }
}

interface Env {
  /** Gmail address that sends the emails */
  GMAIL_USER?: string;
  /** Google App Password (not the normal Gmail password) */
  GMAIL_APP_PASSWORD?: string;
  /** Sender shown on both emails. Must be a verified "Send mail as" address in that Gmail account. */
  FROM_EMAIL?: string;
  /** Inbox that receives the requests. Defaults to GMAIL_USER. */
  ADMIN_EMAIL?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  // Site texts, from [vars] in wrangler.toml
  SITE_NAME?: string;
  SITE_URL?: string;
  WHATSAPP_NUMBER?: string;
  WHATSAPP_DISPLAY?: string;
  TIMEZONE?: string;
  TIMEZONE_LABEL?: string;
}

interface Context {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface Site {
  name: string;
  url: string;
  whatsapp: string;
  whatsappDisplay: string;
}

interface Request_ {
  fullName: string;
  email: string;
  phone: string;
  country: string;
  language: string;
  service: string;
  availability: string;
  extraLabel: string;
  extra: string;
  message: string;
}

interface Meta {
  page: string;
  pageLabel: string;
  formTitle: string;
  ip: string;
  submittedAt: string;
}

const respond = (status: number, body: { success: boolean; error?: string }) => Response.json(body, { status });

const e = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const nl2br = (value: string) => value.replace(/\n/g, '<br>');

/* ---------------------------------------------------------------- email design (ported from emails.php) */

// Table-based layout + inline CSS on purpose: Gmail/Outlook strip <style> blocks and ignore flexbox/grid.
const NAVY = '#0f1e36';
const GOLD = '#775a19';
const GOLD_LIGHT = '#e9c176';
const TEXT = '#44474d';
const FONT = "'Open Sans', Arial, Helvetica, sans-serif";
const HEADING = "'Century Gothic', 'Trebuchet MS', Arial, sans-serif";
const LABEL = `font-family:Arial,sans-serif;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${GOLD};`;

/** Outer frame shared by both emails: logo, navy title band, white body, footer */
function layout(site: Site, preheader: string, title: string, subtitle: string, body: string, footer: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${e(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f1f2f4;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f1f2f4;">${e(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f2f4;">
<tr><td align="center" style="padding:32px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e2e4;">
    <tr><td align="center" style="padding:28px 32px 22px;background:#ffffff;">
      <img src="${e(site.url)}/images/caspani-lawyers-logo.png" width="150" alt="${e(site.name)}" style="display:block;width:150px;max-width:150px;height:auto;border:0;">
    </td></tr>
    <tr><td style="height:3px;line-height:3px;font-size:0;background:${GOLD};">&nbsp;</td></tr>
    <tr><td style="padding:30px 36px;background:${NAVY};">
      <p style="margin:0 0 8px;font-family:${FONT};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${GOLD_LIGHT};">${e(subtitle)}</p>
      <h1 style="margin:0;font-family:${HEADING};font-size:24px;line-height:32px;font-weight:normal;color:#ffffff;">${e(title)}</h1>
    </td></tr>
    <tr><td style="padding:32px 36px 12px;font-family:${FONT};font-size:15px;line-height:24px;color:${TEXT};">${body}</td></tr>
    <tr><td style="padding:22px 36px 28px;border-top:1px solid #e2e2e4;background:#f8f9fa;font-family:${FONT};font-size:12px;line-height:19px;color:#75777e;">${footer}</td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

/** Label/value rows of the submitted form, skipping empty values. Values are already HTML. */
function detailRows(rows: [string, string][]) {
  const html = rows
    .filter(([, value]) => value !== '')
    .map(
      ([label, value]) => `<tr>
  <td valign="top" style="padding:11px 14px;width:38%;border-bottom:1px solid #ececee;font-family:Arial,sans-serif;font-size:12px;letter-spacing:0.5px;text-transform:uppercase;color:${GOLD};">${e(label)}</td>
  <td valign="top" style="padding:11px 14px;border-bottom:1px solid #ececee;font-family:Arial,sans-serif;font-size:14px;line-height:21px;color:#1a1c1d;">${value}</td>
</tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e2e4;border-top:2px solid ${GOLD};">${html}</table>`;
}

const button = (href: string, label: string, background: string) =>
  `<a href="${e(href)}" style="display:inline-block;margin:0 8px 10px 0;padding:12px 22px;background:${background};color:#ffffff;font-family:Arial,sans-serif;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;text-decoration:none;border-radius:6px;">${e(label)}</a>`;

/* ---------------------------------------------------------------- firm notification */

function adminEmail(site: Site, d: Request_, meta: Meta) {
  const rows: [string, string][] = [
    ['Full name', e(d.fullName)],
    ['Email', `<a href="mailto:${e(d.email)}" style="color:${NAVY};">${e(d.email)}</a>`],
    ['WhatsApp / phone', e(d.phone)],
    ['Country of residence', e(d.country)],
    ['Preferred language', e(d.language)],
    ['Legal matter', e(d.service)],
    [d.extraLabel || 'Additional detail', e(d.extra)],
    ['Preferred date & time', e(d.availability)],
  ];
  const message = d.message
    ? `<p style="margin:26px 0 8px;font-family:Arial,sans-serif;font-size:12px;letter-spacing:0.5px;text-transform:uppercase;color:${GOLD};">Brief description of the case</p>
<div style="padding:16px 18px;background:#f8f9fa;border-left:2px solid ${GOLD};font-size:14px;line-height:22px;color:#1a1c1d;">${nl2br(e(d.message))}</div>`
    : '';
  const wa = d.phone.replace(/\D+/g, '');
  const body =
    `<p style="margin:0 0 20px;">A new consultation request was submitted on the website. Reply to this email to answer <strong style="color:${NAVY};">${e(d.fullName)}</strong> directly.</p>` +
    detailRows(rows) +
    message +
    '<div style="margin:26px 0 8px;">' +
    button(`mailto:${d.email}?subject=${encodeURIComponent(`Your consultation request - ${site.name}`)}`, 'Reply by email', NAVY) +
    (wa ? button(`https://wa.me/${wa}`, 'Open WhatsApp chat', '#25D366') : '') +
    '</div>';
  const footer =
    `Submitted ${e(meta.submittedAt)}` +
    (meta.page ? ` from <a href="${e(meta.page)}" style="color:#75777e;">${e(meta.pageLabel)}</a>` : '') +
    (meta.formTitle ? ` (form: ${e(meta.formTitle)})` : '') +
    `.<br>Sender IP: ${e(meta.ip)}. A thank-you confirmation was sent to the client automatically.`;
  const html = layout(
    site,
    `New request from ${d.fullName} - ${d.service || 'Legal consultation'}`,
    'New Consultation Request',
    'Website form',
    body,
    footer,
  );

  const text: string[] = ['NEW CONSULTATION REQUEST', '', `Full name: ${d.fullName}`, `Email: ${d.email}`, `WhatsApp / phone: ${d.phone}`];
  for (const [label, value] of [
    ['Country of residence', d.country],
    ['Preferred language', d.language],
    ['Legal matter', d.service],
    ['Preferred date & time', d.availability],
    [d.extraLabel || 'Additional detail', d.extra],
  ]) {
    if (value) text.push(`${label}: ${value}`);
  }
  if (d.message) text.push('', 'Brief description of the case:', d.message);
  text.push('', `Submitted ${meta.submittedAt}${meta.page ? ` from ${meta.page}` : ''}. Sender IP: ${meta.ip}.`);

  return {
    subject: `New consultation request: ${d.service || 'Legal consultation'} (${d.fullName})`,
    html,
    text: text.join('\n'),
  };
}

/* ---------------------------------------------------------------- client thank-you */

const STEPS = [
  ['Receive Consultation Details', 'Our office will provide appointment availability, professional fees and payment instructions.'],
  ['Confirm Your Appointment', 'Your appointment will be confirmed once the consultation fee has been paid.'],
  ['Meet Your Attorney Online', 'Attend your private consultation via Google Meet and discuss your legal options and next steps.'],
];

function clientEmail(site: Site, d: Request_) {
  const firstName = d.fullName.split(/\s+/)[0] || d.fullName;
  const waLink = `https://wa.me/${site.whatsapp}`;
  const steps = STEPS.map(
    ([title, text], i) => `<tr>
  <td valign="top" width="44" style="padding:0 0 18px;">
    <div style="width:30px;height:30px;line-height:30px;border-radius:15px;background:${NAVY};color:${GOLD_LIGHT};font-family:Georgia,serif;font-size:14px;text-align:center;">${i + 1}</div>
  </td>
  <td valign="top" style="padding:3px 0 18px;font-family:Arial,sans-serif;">
    <strong style="display:block;font-size:15px;color:${NAVY};margin-bottom:2px;">${e(title)}</strong>
    <span style="font-size:14px;line-height:21px;color:${TEXT};">${e(text)}</span>
  </td>
</tr>`,
  ).join('');
  const summary = detailRows([
    ['Legal matter', e(d.service)],
    ['Preferred language', e(d.language)],
    ['Preferred date & time', e(d.availability)],
    ['Email', e(d.email)],
    ['WhatsApp / phone', e(d.phone)],
  ]);
  const body = `<p style="margin:0 0 16px;">Dear ${e(firstName)},</p>
<p style="margin:0 0 16px;">Thank you for contacting <strong style="color:${NAVY};">Caspani Lawyers | Advocacia Internacional</strong>. We have received your consultation request and our office will contact you with the next steps.</p>
<p style="margin:28px 0 14px;${LABEL}">What happens next</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${steps}</table>
<p style="margin:14px 0 12px;${LABEL}">Your request</p>${summary}
<p style="margin:26px 0 14px;">Need to add something or prefer to talk on WhatsApp? Simply reply to this email, or message our office:</p>
<div style="margin:0 0 6px;">${button(waLink, `WhatsApp ${site.whatsappDisplay}`, '#25D366')}${button(site.url, 'Visit our website', NAVY)}</div>
<p style="margin:20px 0 4px;">Kind regards,</p>
<p style="margin:0 0 20px;"><strong style="color:${NAVY};">Caspani Lawyers | Advocacia Internacional</strong><br><span style="color:${GOLD};">Your International Law Firm in Brazil.</span></p>`;
  const footer =
    'All consultations are paid and subject to advance payment. Consultation fees are communicated before booking confirmation. Submitting a request does not establish an attorney-client relationship.<br><br>' +
    'You received this email because you requested a consultation on our website. Please do not send confidential documents by email before your consultation is confirmed.';
  const html = layout(
    site,
    'We received your consultation request. Here is what happens next.',
    `Thank You, ${firstName}`,
    'Consultation request received',
    body,
    footer,
  );

  // A hand-written plain-text part: a missing or garbled text part next to rich HTML is a spam signal.
  const text: string[] = [
    `Dear ${firstName},`,
    '',
    'Thank you for contacting Caspani Lawyers | Advocacia Internacional. We have received your consultation request and our office will contact you with the next steps.',
    '',
    'WHAT HAPPENS NEXT',
    ...STEPS.map(([title, t], i) => `${i + 1}. ${title} - ${t}`),
    '',
    'YOUR REQUEST',
  ];
  for (const [label, value] of [
    ['Legal matter', d.service],
    ['Preferred language', d.language],
    ['Preferred date & time', d.availability],
    ['Email', d.email],
  ]) {
    if (value) text.push(`${label}: ${value}`);
  }
  text.push(
    `WhatsApp / phone: ${d.phone}`,
    '',
    `Questions? Reply to this email or message us on WhatsApp: ${site.whatsappDisplay} (${waLink})`,
    '',
    'Kind regards,',
    'Caspani Lawyers | Advocacia Internacional',
    'Your International Law Firm in Brazil.',
    site.url,
    '',
    'All consultations are paid and subject to advance payment. Submitting a request does not establish an attorney-client relationship.',
  );

  return { subject: `We received your consultation request - ${site.name}`, html, text: text.join('\n') };
}

/* ---------------------------------------------------------------- handler */

export const onRequestPost = async ({ request, env, waitUntil }: Context): Promise<Response> => {
  // Only accept submissions made from this site's own pages.
  const origin = request.headers.get('Origin');
  if (origin !== new URL(request.url).origin) {
    return respond(403, { success: false, error: 'Forbidden' });
  }

  const user = env.GMAIL_USER?.trim();
  // Google displays app passwords in groups of four; the spaces are not part of the password.
  const pass = env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!user || !pass) {
    console.error('GMAIL_USER or GMAIL_APP_PASSWORD is not set');
    return respond(500, {
      success: false,
      error: 'Server mail configuration is incomplete. Please contact us on WhatsApp.',
    });
  }

  let data: Record<string, unknown>;
  try {
    data = await request.json();
  } catch {
    return respond(400, { success: false, error: 'Invalid request body.' });
  }
  if (!data || typeof data !== 'object') return respond(400, { success: false, error: 'Invalid request body.' });

  const raw = (key: string) => {
    const value = data[key];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  };
  /** Single-line text: no control characters or line breaks (keeps headers and subjects clean) */
  const line = (key: string, max: number) => raw(key).replace(/[\x00-\x1F\x7F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  /** Multi-line text: keeps line breaks, removes other control characters */
  const text = (key: string, max: number) =>
    raw(key)
      .replace(/\r\n?/g, '\n')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, '')
      .trim()
      .slice(0, max);

  // Honeypot: bots fill every field, including this hidden one. Pretend to succeed
  // without sending anything so they don't learn to avoid it.
  if (line('website', 200)) return respond(200, { success: true });

  const d: Request_ = {
    fullName: line('fullName', 120),
    email: line('email', 180),
    phone: line('phone', 40),
    country: line('country', 80),
    language: line('language', 60),
    service: line('service', 160),
    availability: line('availability', 200),
    extraLabel: line('extraLabel', 120),
    extra: line('extra', 200),
    message: text('message', 5000),
  };

  if (d.fullName.length < 2) return respond(422, { success: false, error: 'Please enter your full name.' });
  if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(d.email)) {
    return respond(422, { success: false, error: 'Please enter a valid email address.' });
  }
  if (d.phone.replace(/\D+/g, '').length < 5) {
    return respond(422, { success: false, error: 'Please enter a valid WhatsApp number.' });
  }
  if (!d.service) return respond(422, { success: false, error: 'Please select your legal matter.' });

  const site: Site = {
    name: env.SITE_NAME || 'Caspani Lawyers',
    url: (env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, ''),
    whatsapp: (env.WHATSAPP_NUMBER || '5544991065886').replace(/\D+/g, ''),
    whatsappDisplay: env.WHATSAPP_DISPLAY || '+55 (44) 99106-5886',
  };

  let page = line('page', 500);
  try {
    page = /^https?:$/.test(new URL(page).protocol) ? page : '';
  } catch {
    page = '';
  }
  const timezone = env.TIMEZONE || 'America/Sao_Paulo';
  let submittedAt: string;
  try {
    submittedAt =
      new Date().toLocaleString('en-GB', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' }) +
      ` (${env.TIMEZONE_LABEL || 'Brasília time'})`;
  } catch {
    submittedAt = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
  const meta: Meta = {
    page,
    pageLabel: line('pageTitle', 160) || page,
    formTitle: line('formTitle', 120),
    ip: request.headers.get('CF-Connecting-IP') || 'unknown',
    submittedAt,
  };

  // Implicit TLS only (port 465): the connection is encrypted from the start by Cloudflare.
  const host = env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(env.SMTP_PORT || 465);
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
    // Nodemailer's own networking does not work on Cloudflare (its DNS lookup drops every
    // address, and node:tls never connects), so it gets a socket from Cloudflare's own API.
    getSocket: (_options: unknown, callback: (err: Error | null, socketOptions?: object) => void) => {
      let socket: CloudflareSocketStream;
      try {
        socket = new CloudflareSocketStream(host, port);
      } catch (error) {
        callback(error as Error);
        return;
      }
      socket.opened.then(
        () => callback(null, { connection: socket, secured: true }),
        (error: Error) => {
          socket.destroy();
          callback(error);
        },
      );
    },
  });

  const from = { name: site.name, address: env.FROM_EMAIL?.trim() || user };
  const admins = (env.ADMIN_EMAIL?.trim() || user).split(/[,;]\s*/).filter(Boolean);

  // 1. Notify the firm (awaited: this is the request).
  try {
    await transporter.sendMail({
      from,
      to: admins,
      replyTo: { name: d.fullName, address: d.email },
      ...adminEmail(site, d, meta),
    });
  } catch (error) {
    console.error('Consultation email failed:', error);
    return respond(502, {
      success: false,
      error: 'We could not send your request. Please try again or contact us on WhatsApp.',
    });
  }

  // 2. Thank the client, after the response. The firm already has the request,
  //    so a failure here is only logged.
  waitUntil(
    transporter
      .sendMail({
        from,
        to: { name: d.fullName, address: d.email },
        replyTo: from,
        ...clientEmail(site, d),
      })
      .catch((error: unknown) => console.error('Thank-you email failed:', error)),
  );

  return respond(200, { success: true });
};

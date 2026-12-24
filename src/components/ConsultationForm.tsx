import React, { useState } from 'react';
import { Send, User, Mail, Scale, Globe, Languages, Loader2, AlertCircle } from 'lucide-react';
import PhoneInput, { getCountries, getCountryCallingCode, isValidPhoneNumber, type Country } from 'react-phone-number-input';
import flags from 'react-phone-number-input/flags';
import en from 'react-phone-number-input/locale/en';
import 'react-phone-number-input/style.css';
import { WhatsAppIcon } from './WhatsAppIcon';
import { PreferredTimePicker } from './PreferredTimePicker';
import { MENU_CATEGORIES } from '../data/servicesData';
import { findContentPage } from '../content/registry';

interface ConsultationFormProps {
  id?: string;
  title?: string;
  subtitle?: string;
  presetService?: string;
  /** Route of the page showing the form; preselects its practice area and specific service */
  presetRoute?: string;
  theme?: 'light' | 'card';
  compact?: boolean;
  /** 'full' adds the country, language and availability fields used on the consultation page */
  variant?: 'standard' | 'full';
  /** Optional page-specific question, e.g. family relationship or planned investment */
  extraField?: { label: string; placeholder?: string; options?: string[] };
}

/** Legal matters follow the Services menu: each practice area with its specific services */
const MATTERS = MENU_CATEGORIES.map((cat) => ({
  slug: cat.slug,
  title: cat.title,
  services: cat.subpages.map((sub) => ({ slug: sub.slug, title: sub.title }))
}));
const OTHER_MATTER = 'Other';

/** Finds the practice area (and specific service) a page belongs to, by its route or by the preset title */
const resolvePreset = (presetService: string, presetRoute?: string) => {
  if (presetRoute) {
    for (const m of MATTERS) {
      if (findContentPage(`category/${m.slug}`)?.route === presetRoute) return { matter: m.title, subService: '' };
    }
    for (const m of MATTERS) {
      const sub = m.services.find((s) => findContentPage(`subpage/${m.slug}/${s.slug}`)?.route === presetRoute);
      if (sub) return { matter: m.title, subService: sub.title };
    }
  }
  for (const m of MATTERS) {
    if (m.title === presetService) return { matter: m.title, subService: '' };
    const sub = m.services.find((s) => s.title === presetService);
    if (sub) return { matter: m.title, subService: sub.title };
  }
  return { matter: '', subService: '' };
};

// Every country, labelled with its calling code, e.g. "Brazil (+55)"
const COUNTRIES = new Set<string>(getCountries());
const PHONE_LABELS = Object.fromEntries(
  Object.entries(en).map(([code, name]) => [
    code,
    COUNTRIES.has(code) ? `${name} (+${getCountryCallingCode(code as Country)})` : name
  ])
);

/** The visitor's country from the browser language (e.g. "pt-BR" gives BR), otherwise the United States */
const browserCountry = (): Country => {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    if (region && COUNTRIES.has(region)) return region as Country;
  } catch {
    // Older browsers: fall back to the default
  }
  return 'US';
};

const LANGUAGES = ['English', 'Portuguese', 'Spanish', 'Italian', 'French', 'Arabic with interpreter'];

const inputClass =
  'w-full bg-[#f3f3f5] pl-9 pr-3 py-2.5 rounded-lg border border-[#c5c6ce] text-sm text-[#1a1c1d] placeholder:text-[#75777e] focus:outline-none focus:border-[#775a19] focus:bg-white transition-colors';
const selectClass =
  'w-full bg-[#f3f3f5] px-3 py-2.5 rounded-lg border border-[#c5c6ce] text-sm text-[#1a1c1d] focus:outline-none focus:border-[#775a19] focus:bg-white';
const labelClass = 'block text-[11px] font-semibold text-[#44474d] uppercase tracking-wider mb-1';

export const ConsultationForm: React.FC<ConsultationFormProps> = ({
  id = 'consultation-form',
  title = 'Request Legal Consultation',
  subtitle = 'Tell us about your legal matter and we will contact you with the next steps',
  presetService = '',
  presetRoute,
  compact = false,
  variant = 'standard',
  extraField
}) => {
  const isFull = variant === 'full';
  const [formData, setFormData] = useState(() => ({
    fullName: '',
    email: '',
    phone: '',
    country: '',
    language: 'English',
    ...resolvePreset(presetService, presetRoute),
    message: '',
    availability: '',
    extra: '',
  }));
  const [defaultCountry] = useState(browserCountry);

  // Hidden field that only spam bots fill in (checked by functions/api/contact.ts)
  const [website, setWebsite] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const matterServices = MATTERS.find((m) => m.title === formData.matter)?.services ?? [];
  const service = formData.subService ? `${formData.matter} — ${formData.subService}` : formData.matter;

  /** Sends the request to /api/contact (firm notification + client thank-you email), then opens /thank-you */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.phone || !isValidPhoneNumber(formData.phone)) {
      setError('Please enter a valid WhatsApp number and check the selected country.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          fullName: formData.fullName,
          email: formData.email,
          // The number is already international, e.g. +5544991065886
          countryCode: '',
          phone: formData.phone,
          service,
          message: formData.message,
          extra: formData.extra,
          country: isFull ? formData.country : '',
          language: isFull ? formData.language : '',
          availability: isFull ? formData.availability : '',
          extraLabel: extraField?.label ?? '',
          formTitle: title,
          page: window.location.href,
          pageTitle: document.title,
          website
        })
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'We could not send your request. Please try again or contact us on WhatsApp.');
      }
      try {
        sessionStorage.setItem('caspani-consultation', JSON.stringify({ name: formData.fullName, email: formData.email }));
      } catch {
        // Private mode: the thank-you page simply shows its generic greeting
      }
      window.location.assign('/thank-you');
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'We could not reach our server. Please check your connection, try again, or contact us on WhatsApp.'
          : (err as Error).message
      );
      setSending(false);
    }
  };

  const handleWhatsAppRedirect = () => {
    const lines = [
      `Hello Caspani Lawyers, my name is ${formData.fullName}. I would like to request a consultation about: ${service || 'Legal Services'}.`,
      `Email: ${formData.email}`,
      `WhatsApp: ${formData.phone}`,
      isFull && formData.country ? `Country of residence: ${formData.country}` : '',
      isFull ? `Preferred language: ${formData.language}` : '',
      isFull && formData.availability ? `Availability: ${formData.availability}` : '',
      extraField && formData.extra ? `${extraField.label}: ${formData.extra}` : '',
      `Details: ${formData.message}`
    ].filter(Boolean);
    const text = encodeURIComponent(lines.join('\n'));
    window.open(`https://wa.me/5544991065886?text=${text}`, '_blank');
  };

  return (
    <div id={id} className={`bg-white text-[#1a1c1d] rounded-xl ${compact ? 'p-5' : 'p-6 lg:p-8'} shadow-2xl border border-[#c5a059]/30 relative`}>
      <div className="flex items-start justify-between mb-4 pb-3 border-b border-[#e8e8ea]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Scale className="w-5 h-5 text-[#775a19]" />
            <h3 className="font-serif text-xl lg:text-2xl font-semibold text-[#0f1e36]">{title}</h3>
          </div>
          <p className="text-xs text-[#44474d]">{subtitle}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className={labelClass} htmlFor={`${id}-fullName`}>
            Full Name *
          </label>
          <div className="relative">
            <User className="absolute left-3 top-3 w-4 h-4 text-[#75777e]" />
            <input
              id={`${id}-fullName`}
              required
              type="text"
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
              placeholder="Enter your full name"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label className={labelClass} htmlFor={`${id}-email`}>
            Email Address *
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-3 w-4 h-4 text-[#75777e]" />
            <input
              id={`${id}-email`}
              required
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="Enter your email address"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label className={labelClass} htmlFor={`${id}-phone`}>
            WhatsApp Number *
          </label>
          <PhoneInput
            id={`${id}-phone`}
            required
            international
            countryCallingCodeEditable={false}
            defaultCountry={defaultCountry}
            flags={flags}
            labels={PHONE_LABELS}
            value={formData.phone}
            onChange={(value) => setFormData((d) => ({ ...d, phone: value ?? '' }))}
            placeholder="Enter your WhatsApp number"
            className="caspani-phone"
          />
        </div>

        {isFull && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className={labelClass} htmlFor={`${id}-country`}>
                Country of Residence *
              </label>
              <div className="relative">
                <Globe className="absolute left-3 top-3 w-4 h-4 text-[#75777e]" />
                <input
                  id={`${id}-country`}
                  required
                  type="text"
                  value={formData.country}
                  onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                  placeholder="Select your country"
                  className={inputClass}
                />
              </div>
            </div>
            <div>
              <label className={labelClass} htmlFor={`${id}-language`}>
                Preferred Language *
              </label>
              <div className="relative">
                <Languages className="absolute left-3 top-3 w-4 h-4 text-[#75777e] pointer-events-none" />
                <select
                  id={`${id}-language`}
                  required
                  value={formData.language}
                  onChange={(e) => setFormData({ ...formData, language: e.target.value })}
                  className={`${selectClass} pl-9`}
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>{lang}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        <div>
          <label className={labelClass} htmlFor={`${id}-service`}>
            Legal Matter *
          </label>
          <select
            id={`${id}-service`}
            required
            value={formData.matter}
            onChange={(e) => setFormData({ ...formData, matter: e.target.value, subService: '' })}
            className={selectClass}
          >
            <option value="" disabled>Select your legal matter</option>
            {MATTERS.map((m) => (
              <option key={m.slug} value={m.title}>{m.title}</option>
            ))}
            <option value={OTHER_MATTER}>{OTHER_MATTER}</option>
          </select>
        </div>

        {matterServices.length > 0 && (
          <div>
            <label className={labelClass} htmlFor={`${id}-subService`}>
              Specific Service
            </label>
            <select
              id={`${id}-subService`}
              value={formData.subService}
              onChange={(e) => setFormData({ ...formData, subService: e.target.value })}
              className={selectClass}
            >
              <option value="">Not sure yet / general question</option>
              {matterServices.map((s) => (
                <option key={s.slug} value={s.title}>{s.title}</option>
              ))}
            </select>
          </div>
        )}

        {extraField && (
          <div>
            <label className={labelClass} htmlFor={`${id}-extra`}>
              {extraField.label}
            </label>
            {extraField.options ? (
              <select
                id={`${id}-extra`}
                value={formData.extra}
                onChange={(e) => setFormData({ ...formData, extra: e.target.value })}
                className={selectClass}
              >
                <option value="">{extraField.placeholder ?? 'Select an option'}</option>
                {extraField.options.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
            ) : (
              <input
                id={`${id}-extra`}
                type="text"
                value={formData.extra}
                onChange={(e) => setFormData({ ...formData, extra: e.target.value })}
                placeholder={extraField.placeholder}
                className="w-full bg-[#f3f3f5] px-3 py-2.5 rounded-lg border border-[#c5c6ce] text-sm text-[#1a1c1d] placeholder:text-[#75777e] focus:outline-none focus:border-[#775a19] focus:bg-white transition-colors"
              />
            )}
          </div>
        )}

        <div>
          <label className={labelClass} htmlFor={`${id}-message`}>
            Brief Description of Your Case{isFull ? ' *' : ''}
          </label>
          <textarea
            id={`${id}-message`}
            required={isFull}
            rows={3}
            value={formData.message}
            onChange={(e) => setFormData({ ...formData, message: e.target.value })}
            placeholder="Describe your legal matter and objectives."
            className="w-full bg-[#f3f3f5] p-3 rounded-lg border border-[#c5c6ce] text-sm text-[#1a1c1d] placeholder:text-[#75777e] focus:outline-none focus:border-[#775a19] focus:bg-white transition-colors"
          />
        </div>

        {isFull && (
          <div>
            <label className={labelClass} htmlFor={`${id}-availability`}>
              Preferred Consultation Date & Time
            </label>
            <PreferredTimePicker
              id={`${id}-availability`}
              onChange={(availability) => setFormData((d) => ({ ...d, availability }))}
            />
          </div>
        )}

        {/* Spam trap filled in only by bots. It is not rendered and has no "Website" label, so browser
            autofill and password-manager extensions leave it empty (a filled trap silently drops the request). */}
        <div aria-hidden="true" style={{ display: 'none' }}>
          <input
            id={`${id}-hp`}
            name="caspani_hp_ref"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            data-1p-ignore=""
            data-lpignore="true"
            data-bwignore="true"
            data-form-type="other"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-[#e8b4b4] bg-[#fdf3f3] p-3.5 text-xs text-[#8a2c2c] leading-relaxed">
            <p className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
              <span>{error}</span>
            </p>
            <button
              type="button"
              onClick={handleWhatsAppRedirect}
              className="mt-3 inline-flex items-center gap-2 bg-[#25D366] hover:bg-[#20ba59] text-white font-semibold uppercase tracking-wider px-3.5 py-2 rounded-md transition-colors"
            >
              <WhatsAppIcon className="w-4 h-4" />
              <span>Send via WhatsApp instead</span>
            </button>
          </div>
        )}

        <button
          type="submit"
          disabled={sending}
          className="w-full bg-[#fed488] hover:bg-[#775a19] text-[#785a1a] hover:text-white font-semibold text-xs uppercase tracking-wider py-3.5 px-4 rounded-lg shadow-md hover:shadow-lg transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-wait"
        >
          {sending ? (
            <>
              <span>Sending…</span>
              <Loader2 className="w-4 h-4 animate-spin" />
            </>
          ) : (
            <>
              <span>Submit Consultation Request</span>
              <Send className="w-4 h-4" />
            </>
          )}
        </button>
      </form>
    </div>
  );
};

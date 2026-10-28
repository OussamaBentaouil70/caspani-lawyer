import React, { useEffect, useState } from 'react';
import { CheckCircle2, Home } from 'lucide-react';
import { WhatsAppIcon } from '../components/WhatsAppIcon';

interface ThankYouPageProps {
  onNavigate: (route: string) => void;
}

/** Shown at /thank-you after the consultation form was sent successfully (see ConsultationForm) */
export const ThankYouPage: React.FC<ThankYouPageProps> = ({ onNavigate }) => {
  const [request, setRequest] = useState<{ name?: string; email?: string }>({});

  useEffect(() => {
    document.title = 'Thank You | Caspani Lawyers';
    // A confirmation page should not appear in search results
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    try {
      setRequest(JSON.parse(sessionStorage.getItem('caspani-consultation') ?? '{}'));
    } catch {
      // No stored request (e.g. the page was opened directly): show the generic greeting
    }
    return () => robots.remove();
  }, []);

  const firstName = request.name?.trim().split(/\s+/)[0];

  return (
    <section id="thank-you" className="relative w-full min-h-[calc(100vh-5rem)] flex items-center bg-[#0f1e36] text-white py-20 lg:py-28 overflow-hidden">
      <img
        src="/images/hero-rio.jpg"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover opacity-40 pointer-events-none"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#0f1e36]/95 via-[#0f1e36]/85 to-[#0f1e36]/55 pointer-events-none"></div>
      <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-[#775a19]/20 blur-3xl pointer-events-none"></div>
      <div className="absolute bottom-0 right-1/4 w-[500px] h-[500px] rounded-full bg-[#e9c176]/10 blur-[100px] pointer-events-none"></div>

      <div className="relative w-full max-w-3xl mx-auto px-4 sm:px-6 text-center">
        <div className="w-16 h-16 rounded-full bg-[#e9c176]/15 border border-[#e9c176]/50 mx-auto flex items-center justify-center mb-6">
          <CheckCircle2 className="w-8 h-8 text-[#e9c176]" />
        </div>
        <span className="block text-[12px] font-semibold tracking-[0.16em] uppercase text-[#e9c176] mb-4">Request received</span>
        <h1 className="font-serif text-3xl sm:text-5xl font-bold text-white mb-5">Thank You{firstName ? `, ${firstName}` : ''}</h1>
        <p className="text-base sm:text-lg text-[#edeef0] leading-relaxed mb-3">
          Your consultation request has been sent to Caspani Lawyers | Advocacia Internacional. Our office will contact you with
          appointment availability, professional fees and payment instructions.
        </p>
        <p className="text-sm text-[#e9c176] mb-10">
          {request.email ? (
            <>
              A confirmation email is on its way to <strong className="text-white font-semibold">{request.email}</strong>.
            </>
          ) : (
            'A confirmation email is on its way to the address you provided.'
          )}
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            onClick={() => onNavigate('home')}
            className="inline-flex items-center justify-center gap-2 bg-[#fed488] hover:bg-[#775a19] text-[#785a1a] hover:text-white px-6 py-3.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors shadow-md cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Back to Home</span>
          </button>
          <a
            href="https://wa.me/5544991065886"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#20ba59] text-white px-6 py-3.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors shadow-md"
          >
            <WhatsAppIcon className="w-[18px] h-[18px]" />
            <span>Chat on WhatsApp</span>
          </a>
        </div>
      </div>
    </section>
  );
};

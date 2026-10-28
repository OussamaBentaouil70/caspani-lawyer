import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { CalendarClock, X } from 'lucide-react';

interface PreferredTimePickerProps {
  id: string;
  /** Called with a readable summary (local time, time zone and Brasília time), or '' when cleared */
  onChange: (value: string) => void;
}

// Half-hour slots across the whole day: the office answers 24/24 • 7/7
const TIME_SLOTS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

const timeZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return '';
  }
})();

const atTime = (day: Date, slot: string) => {
  const [h, m] = slot.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
};

const dateLabel = (d: Date) =>
  d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** Summary sent with the request, so the office sees the slot in the client's zone and in Brasília time */
const summarize = (when: Date) => {
  const local = `${dateLabel(when)} at ${when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  if (timeZone === 'America/Sao_Paulo') return `${local} (Brasília time)`;
  const brasilia = when.toLocaleString('en-GB', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
  return `${local} (${timeZone || 'client time zone'}) = ${brasilia} Brasília time`;
};

/** Calendar plus time slots for choosing a preferred consultation time */
export const PreferredTimePicker: React.FC<PreferredTimePickerProps> = ({ id, onChange }) => {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<Date | undefined>();
  const [slot, setSlot] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const selected = day && slot ? atTime(day, slot) : undefined;

  const pickDay = (d: Date | undefined) => {
    setDay(d);
    // A slot that has already passed on the newly chosen day is dropped
    if (d && slot && atTime(d, slot) <= new Date()) setSlot('');
    onChange(d && slot && atTime(d, slot) > new Date() ? summarize(atTime(d, slot)) : '');
  };

  const pickSlot = (s: string) => {
    setSlot(s);
    if (day) {
      onChange(summarize(atTime(day, s)));
      setOpen(false);
    }
  };

  const clear = () => {
    setDay(undefined);
    setSlot('');
    onChange('');
  };

  return (
    <div ref={ref} className="relative">
      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`w-full text-left bg-[#f3f3f5] pl-9 pr-9 py-2.5 rounded-lg border text-sm transition-colors cursor-pointer focus:outline-none focus:border-[#775a19] focus:bg-white ${
          open ? 'border-[#775a19] bg-white' : 'border-[#c5c6ce]'
        } ${selected ? 'text-[#1a1c1d]' : 'text-[#75777e]'}`}
      >
        <CalendarClock className="absolute left-3 top-3 w-4 h-4 text-[#75777e]" />
        {selected
          ? `${dateLabel(selected)} at ${slot}`
          : day
            ? `${dateLabel(day)}, choose a time`
            : 'Choose a date and time'}
      </button>
      {(day || slot) && (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear preferred date and time"
          className="absolute right-2.5 top-2.5 p-0.5 rounded text-[#75777e] hover:text-[#0f1e36] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Choose a preferred consultation date and time"
          className="absolute z-30 left-0 right-0 mt-2 bg-white rounded-xl border border-[#c5a059]/40 shadow-2xl p-4"
        >
          <div className="flex flex-col sm:flex-row gap-4">
            <DayPicker
              mode="single"
              selected={day}
              onSelect={pickDay}
              disabled={{ before: today }}
              startMonth={today}
              weekStartsOn={1}
              className="mx-auto shrink-0 text-sm"
              style={
                {
                  '--rdp-accent-color': '#775a19',
                  '--rdp-accent-background-color': '#f1efe7',
                  '--rdp-day-height': '36px',
                  '--rdp-day-width': '36px',
                  '--rdp-day_button-height': '34px',
                  '--rdp-day_button-width': '34px'
                } as React.CSSProperties
              }
            />
            <div className="flex-1 min-w-0 flex flex-col">
              <span className="text-[11px] font-semibold text-[#44474d] uppercase tracking-wider mb-2">
                {day ? `Time on ${dateLabel(day)}` : 'Pick a day first'}
              </span>
              <div className="grid grid-cols-4 sm:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto pr-1">
                {TIME_SLOTS.map((s) => {
                  const past = !day || atTime(day, s) <= new Date();
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={past}
                      onClick={() => pickSlot(s)}
                      className={`py-1.5 rounded-md text-xs font-medium border transition-colors ${
                        s === slot && day
                          ? 'bg-[#0f1e36] border-[#0f1e36] text-white'
                          : 'bg-[#f9f9fb] border-[#e2e2e4] text-[#1a1c1d] hover:border-[#775a19] hover:text-[#775a19] cursor-pointer'
                      } disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:border-[#e2e2e4] disabled:hover:text-[#1a1c1d]`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
              {timeZone && (
                <p className="mt-2 text-[11px] text-[#75777e]">Times are in your time zone ({timeZone}).</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

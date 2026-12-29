import { useMemo, useState } from 'react';
import { BookOpen, CalendarDays, MessageSquare } from 'lucide-react';
import type { CollegeEvent } from '../lib/types';

interface EventsViewProps {
  events: CollegeEvent[];
  onAskInChat: (prompt: string) => void;
}

const PROGRAM_FILTERS = ['All', 'BCA', 'BBA', 'B.Com', 'B.Tech'] as const;

export function EventsView({ events, onAskInChat }: EventsViewProps) {
  const [filter, setFilter] = useState<(typeof PROGRAM_FILTERS)[number]>('All');

  const filteredEvents = useMemo(() => {
    if (filter === 'All') return events;
    const token = filter.toLowerCase();
    return events.filter((ev) => {
      const detail = ev.extraDetail.toLowerCase();
      return detail.includes('all sample programs') || detail.includes(token);
    });
  }, [events, filter]);

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h2 className="font-display text-[22px] font-bold tracking-tight text-[#141A23]">
            Sample Campus Events
          </h2>
          <p className="text-[14px] text-[#525E70]">
            Entries loaded directly from the attached sample events table. No event
            years or extra registration links are assumed.
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 rounded-lg bg-[#EEF1F5] p-1 self-start"
          role="group"
          aria-label="Filter events by program"
        >
          {PROGRAM_FILTERS.map((prog) => {
            const active = filter === prog;
            return (
              <button
                key={prog}
                type="button"
                onClick={() => setFilter(prog)}
                className={`rounded-md px-2.5 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#1D3557] shadow-sm'
                    : 'text-[#525E70] hover:text-[#141A23]'
                }`}
              >
                {prog}
              </button>
            );
          })}
        </div>
      </div>

      {filteredEvents.length === 0 ? (
        <div className="rounded-2xl border border-[#E2E6ED] bg-white p-8 text-center text-[14px] text-[#525E70]">
          No sample events match the selected program filter.
        </div>
      ) : (
        <div className="divide-y divide-[#EEF1F5] overflow-hidden rounded-2xl border border-[#E2E6ED] bg-white">
          {filteredEvents.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center sm:p-5"
            >
              <div className="space-y-1">
                <div className="flex items-start gap-2.5">
                  <CalendarDays
                    className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#1D3557]"
                    aria-hidden="true"
                  />
                  <p className="text-[15px] font-semibold text-[#141A23] tabular-nums">
                    {ev.name} — {ev.date} — {ev.time} — {ev.venue}
                  </p>
                </div>
                {ev.extraDetail && (
                  <p className="pl-7 text-[13px] text-[#525E70]">{ev.extraDetail}</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => onAskInChat(`${ev.name} ke baare mein details batao`)}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-[#D8E0EA] bg-white px-3 text-[13px] font-medium text-[#1D3557] transition-colors hover:border-[#1D3557] hover:bg-[#F3F6FA] sm:self-center whitespace-nowrap"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ask in chat</span>
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#525E70]">
        <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
        <span>Source: Dummy Events</span>
      </div>
    </div>
  );
}

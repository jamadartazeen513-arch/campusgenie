import { ArrowUpRight, GraduationCap, ShieldCheck, X } from 'lucide-react';
import {
  COLLEGE_NAME,
  DATA_COVERAGE,
  SAMPLE_QUESTIONS,
} from '../lib/constants';

interface SidebarProps {
  onSelectQuestion: (question: string) => void;
  disabled?: boolean;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
}

function SidebarContent({
  onSelectQuestion,
  disabled,
  onCloseMobile,
}: {
  onSelectQuestion: (question: string) => void;
  disabled: boolean;
  onCloseMobile?: () => void;
}) {
  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-5 campus-scroll">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#1D3557]">
            <GraduationCap className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
            <span className="text-[13px] font-semibold tracking-tight">
              First-Year Campus Guide
            </span>
          </div>
          <p className="text-[13px] leading-snug text-[#525E70]">
            {COLLEGE_NAME}
          </p>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sample questions menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E6ED] bg-white text-[#334155] transition-colors hover:bg-[#F3F5F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <section aria-labelledby="sample-questions-heading" className="space-y-2.5">
        <h2
          id="sample-questions-heading"
          className="text-[12.5px] font-semibold text-[#334155]"
        >
          Sample questions
        </h2>
        <div className="flex flex-col gap-1.5">
          {SAMPLE_QUESTIONS.map((question) => (
            <button
              key={question}
              type="button"
              disabled={disabled}
              onClick={() => {
                onSelectQuestion(question);
                onCloseMobile?.();
              }}
              className="group flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border border-[#E2E6ED] bg-white px-3 py-2 text-left text-[13.5px] leading-snug text-[#1E293B] transition-colors hover:border-[#B9C5D6] hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{question}</span>
              <ArrowUpRight
                className="h-3.5 w-3.5 shrink-0 text-[#64748B] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#1D3557]"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="topics-included-heading"
        className="space-y-2 border-t border-[#E2E6ED] pt-5"
      >
        <h2
          id="topics-included-heading"
          className="text-[12.5px] font-semibold text-[#334155]"
        >
          What’s in this sample guide
        </h2>
        <ul className="space-y-1.5 text-[13px] text-[#525E70]">
          {DATA_COVERAGE.map((item) => (
            <li key={item} className="leading-snug">
              {item}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-auto border-t border-[#E2E6ED] pt-4">
        <div className="flex items-start gap-2 text-[12px] leading-relaxed text-[#525E70]">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1D3557]" aria-hidden="true" />
          <p>
            Privacy note: Never share passwords, OTPs, Aadhaar numbers, or bank
            details in chat.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Sidebar({
  onSelectQuestion,
  disabled = false,
  isOpenMobile = false,
  onCloseMobile,
}: SidebarProps) {
  return (
    <>
      {/* Desktop persistent left companion rail */}
      <aside className="hidden w-[328px] shrink-0 border-r border-[#E2E6ED] bg-[#FAFBFD] lg:block">
        <SidebarContent onSelectQuestion={onSelectQuestion} disabled={disabled} />
      </aside>

      {/* Mobile slide-over drawer for quick questions mid-chat */}
      {isOpenMobile && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Sample questions"
        >
          <button
            type="button"
            className="fixed inset-0 bg-[#141A23]/30"
            aria-label="Close sample questions backdrop"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-[min(320px,86vw)] border-r border-[#E2E6ED] bg-[#FAFBFD] shadow-xl">
            <SidebarContent
              onSelectQuestion={onSelectQuestion}
              disabled={disabled}
              onCloseMobile={onCloseMobile}
            />
          </aside>
        </div>
      )}
    </>
  );
}

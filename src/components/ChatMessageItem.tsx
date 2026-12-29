import { AlertCircle, BookOpen, CalendarDays, Languages, RotateCcw, ShieldAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildApiUrl } from '../lib/api';
import { UNAVAILABLE_MESSAGES } from '../lib/constants';
import { INDIAN_LANGUAGES, type IndianLanguage } from '../lib/types';
import { MessageContent } from './MessageContent';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  isError?: boolean;
  isRedacted?: boolean;
  isWelcome?: boolean;
  isStreaming?: boolean;
  retryPrompt?: string;
  citations?: string[];
  usedTool?: string | null;
}

interface ChatMessageItemProps {
  message: ChatMessage;
  onRetry?: (promptText: string) => void;
  disabled?: boolean;
  retryCooldownSeconds?: number;
}

export function ChatMessageItem({
  message,
  onRetry,
  disabled = false,
  retryCooldownSeconds = 0,
}: ChatMessageItemProps) {
  const [selectedLang, setSelectedLang] = useState<IndianLanguage | ''>('');
  const [translations, setTranslations] = useState<Partial<Record<IndianLanguage, string>>>({});
  const [activeLang, setActiveLang] = useState<IndianLanguage | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const translateAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      translateAbortRef.current?.abort();
    };
  }, []);

  const isUser = message.role === 'user';

  async function handleTranslate(lang: IndianLanguage) {
    setTranslateError('');
    setSelectedLang(lang);

    if (translations[lang]) {
      setActiveLang(lang);
      return;
    }

    setTranslating(true);
    translateAbortRef.current?.abort();
    const controller = new AbortController();
    translateAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 25000);

    try {
      const res = await fetch(buildApiUrl('/api/translate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: message.text,
          targetLanguage: lang,
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => null)) as {
        translatedText?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.translatedText) {
        setTranslateError(data?.error || 'Could not translate this reply right now.');
        return;
      }

      setTranslations((prev) => ({ ...prev, [lang]: data.translatedText! }));
      setActiveLang(lang);
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      setTranslateError(
        isAbort
          ? 'Translation timed out. Please try again.'
          : 'Network error while translating. Please try again.'
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (translateAbortRef.current === controller) {
        translateAbortRef.current = null;
      }
      setTranslating(false);
    }
  }

  if (isUser) {
    return (
      <div className="flex flex-col items-end gap-1" data-testid="chat-message-user">
        <div
          className={`max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 sm:max-w-[75%] ${
            message.isRedacted
              ? 'border border-[#E2E6ED] bg-[#EEF1F5] text-[#475569] italic'
              : 'bg-[#1D3557] text-white'
          }`}
        >
          {message.isRedacted ? (
            <div className="flex items-center gap-2 text-[14px]">
              <ShieldAlert className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
              <span>{message.text}</span>
            </div>
          ) : (
            <MessageContent text={message.text} isUser />
          )}
        </div>
        <span className="px-1 text-[11.5px] tabular-nums text-[#64748B]">
          You · {message.timestamp}
        </span>
      </div>
    );
  }

  const displayedText = activeLang && translations[activeLang]
    ? translations[activeLang]!
    : message.text;

  const canTranslate =
    !message.isError &&
    !message.isStreaming &&
    !message.isWelcome &&
    message.text.trim().length > 0;

  return (
    <div
      className="flex items-start gap-3"
      data-testid={message.isError ? 'chat-message-error' : 'chat-message-assistant'}
    >
      <div
        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EBF0F7] font-display text-[12px] font-bold tracking-tight text-[#1D3557]"
        aria-hidden="true"
      >
        CG
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div
          className={`max-w-[92%] rounded-2xl rounded-tl-sm px-4 py-3 sm:max-w-[85%] ${
            message.isError
              ? 'border border-[#F1C7C7] bg-[#FEF6F6] text-[#7A271A]'
              : 'border border-[#E2E6ED] bg-white text-[#141A23]'
          }`}
        >
          {message.isError ? (
            <div className="space-y-2.5">
              <div className="flex items-start gap-2 text-[14.5px] leading-relaxed">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B42318]" aria-hidden="true" />
                <p>{message.text}</p>
              </div>
              {message.retryPrompt && onRetry && (
                <button
                  type="button"
                  onClick={() => onRetry(message.retryPrompt!)}
                  disabled={disabled || retryCooldownSeconds > 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6B5B5] bg-white px-3 py-1.5 text-[13px] font-medium text-[#7A271A] transition-colors hover:bg-[#FDF2F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {retryCooldownSeconds > 0
                      ? `Retry in ${retryCooldownSeconds}s`
                      : 'Retry'}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {message.usedTool === 'get_live_events' && (
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#525E70]">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#1D3557]" aria-hidden="true" />
                  <span>Fetched from sample events store</span>
                </div>
              )}
              <MessageContent text={displayedText} />
              {message.citations &&
                message.citations.length > 0 &&
                !message.isStreaming &&
                !UNAVAILABLE_MESSAGES.includes(displayedText.trim()) &&
                !/source\s*:/i.test(displayedText) && (
                  <div className="flex items-center gap-1.5 border-t border-[#EEF1F5] pt-2 text-[12px] text-[#525E70]">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
                    <span>Matched sections: {message.citations.join(' · ')}</span>
                  </div>
                )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11.5px] text-[#64748B]">
          <span className="tabular-nums">
            CampusGenie · {message.timestamp}
            {activeLang ? ` · ${activeLang}` : ''}
          </span>

          {canTranslate && (
            <div className="inline-flex items-center gap-1.5">
              <Languages className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
              <label htmlFor={`translate-${message.id}`} className="sr-only">
                Translate reply to an Indian language
              </label>
              <select
                id={`translate-${message.id}`}
                value={activeLang ?? selectedLang}
                disabled={translating}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setActiveLang(null);
                    setSelectedLang('');
                    return;
                  }
                  void handleTranslate(val as IndianLanguage);
                }}
                className="rounded border border-transparent bg-transparent py-0.5 text-[11.5px] font-medium text-[#334155] transition-colors hover:border-[#D0D7E2] hover:bg-white focus:border-[#1D3557] focus:bg-white focus:outline-none disabled:opacity-50"
              >
                <option value="">Translate</option>
                {INDIAN_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
              {activeLang && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveLang(null);
                    setSelectedLang('');
                  }}
                  className="text-[11.5px] font-medium text-[#1D3557] underline-offset-2 hover:underline"
                >
                  Original
                </button>
              )}
              {translating && <span>Translating…</span>}
              {translateError && (
                <span className="text-[#B42318]">{translateError}</span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

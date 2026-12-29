import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  Camera,
  Info,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  MicOff,
  PanelLeftOpen,
  Send,
} from 'lucide-react';
import { buildApiUrl } from './lib/api';
import {
  buildPrivacyReply,
  type ChatTurn,
  detectSensitiveInfo,
  maskSensitivePlaceholder,
  MAX_MESSAGE_LENGTH,
} from './lib/campusGuard';
import {
  APP_NAME,
  COLLEGE_NAME,
  DEMO_NOTE,
  FIRST_MESSAGE,
  SAMPLE_QUESTIONS,
} from './lib/constants';
import type { CollegeCatalog } from './lib/types';
import {
  type ChatMessage,
  ChatMessageItem,
} from './components/ChatMessageItem';
import { EventsView } from './components/EventsView';
import { NoticeScannerView } from './components/NoticeScannerView';
import { Sidebar } from './components/Sidebar';
import { StudyPlannerView } from './components/StudyPlannerView';

type ActiveTab = 'chat' | 'planner' | 'events' | 'notice';

interface KnowledgeStatus {
  loading: boolean;
  ready: boolean;
  error?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function createInitialMessage(): ChatMessage {
  return {
    id: `welcome-${Date.now()}`,
    role: 'assistant',
    text: FIRST_MESSAGE,
    timestamp: formatTime(new Date()),
    isWelcome: true,
  };
}

let messageCounter = 0;
function nextMessageId(prefix: string): string {
  messageCounter += 1;
  return `${prefix}-${Date.now()}-${messageCounter}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    createInitialMessage(),
  ]);
  const [catalog, setCatalog] = useState<CollegeCatalog>({
    sourceFile: '',
    courses: [],
    events: [],
  });
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [retryCooldown, setRetryCooldown] = useState(0);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [status, setStatus] = useState<KnowledgeStatus>({
    loading: true,
    ready: true,
  });

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    let active = true;
    async function loadInitialData() {
      try {
        const [statusRes, catalogRes] = await Promise.all([
          fetch(buildApiUrl('/api/status')),
          fetch(buildApiUrl('/api/catalog')),
        ]);
        const statusData = (await statusRes.json().catch(() => ({}))) as {
          ready?: boolean;
          error?: string;
        };

        if (!active) return;
        if (!statusRes.ok || statusData.ready === false) {
          setStatus({
            loading: false,
            ready: false,
            error:
              statusData.error ||
              'Setup required: The attached sample college data file could not be read.',
          });
          return;
        }

        setStatus({ loading: false, ready: true });

        if (catalogRes.ok) {
          const catalogData = (await catalogRes.json().catch(() => null)) as CollegeCatalog | null;
          if (catalogData && Array.isArray(catalogData.courses) && Array.isArray(catalogData.events)) {
            setCatalog(catalogData);
          }
        }
      } catch {
        if (!active) return;
        setStatus({
          loading: false,
          ready: false,
          error:
            'Setup required: Could not connect to the CampusGenie server to load the sample college data.',
        });
      }
    }
    void loadInitialData();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'chat') {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, isSending, activeTab]);

  useEffect(() => {
    if (retryCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setRetryCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryCooldown]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      recognitionRef.current?.stop();
    };
  }, []);

  function startCooldown(seconds: number) {
    const clamped = Math.min(Math.max(Math.ceil(seconds), 0), 30);
    if (clamped > 0) {
      setRetryCooldown(clamped);
    }
  }

  function handleResetChat() {
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current = false;
    setMessages([createInitialMessage()]);
    setInputValue('');
    setIsSending(false);
    setRetryCooldown(0);
    setVoiceNote('');
    setMobileDrawerOpen(false);
    setActiveTab('chat');
    inputRef.current?.focus();
  }

  function handleToggleVoice() {
    setVoiceNote('');
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNote('Voice input is not supported in this browser. Please type your question.');
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInputValue((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
          inputRef.current?.focus();
        }
      };
      recognition.onerror = () => {
        setVoiceNote('Could not capture voice input. Please try again or type your question.');
        setIsListening(false);
      };
      recognition.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setVoiceNote('Could not start microphone access.');
      setIsListening(false);
    }
  }

  async function sendMessage(rawText: string, options?: { isRetry?: boolean }) {
    const trimmed = rawText.trim();
    if (
      !trimmed ||
      isSending ||
      inFlightRef.current ||
      !status.ready ||
      (options?.isRetry && retryCooldown > 0)
    ) {
      return;
    }

    if (activeTab !== 'chat') {
      setActiveTab('chat');
    }

    const timestamp = formatTime(new Date());

    // Client-side privacy guard: never store or send raw passwords, OTPs, Aadhaar, or bank details
    if (detectSensitiveInfo(trimmed).hasSensitiveData) {
      const safeUserMsg: ChatMessage = {
        id: nextMessageId('user'),
        role: 'user',
        text: maskSensitivePlaceholder(trimmed),
        timestamp,
        isRedacted: true,
      };
      const privacyReply: ChatMessage = {
        id: nextMessageId('assistant'),
        role: 'assistant',
        text: buildPrivacyReply(trimmed),
        timestamp: formatTime(new Date()),
      };
      setMessages((prev) => [...prev, safeUserMsg, privacyReply]);
      setInputValue('');
      inputRef.current?.focus();
      return;
    }

    const history: ChatTurn[] = messages
      .filter((m) => !m.isError && !m.isRedacted && !m.isStreaming)
      .map((m) => ({ role: m.role, text: m.text }));
    if (
      options?.isRetry &&
      history.length > 0 &&
      history[history.length - 1].role === 'user' &&
      history[history.length - 1].text === trimmed
    ) {
      history.pop();
    }

    if (options?.isRetry) {
      setMessages((prev) => {
        const copy = [...prev];
        if (copy.length > 0 && copy[copy.length - 1].isError) {
          copy.pop();
        }
        return copy;
      });
    } else {
      const userMsg: ChatMessage = {
        id: nextMessageId('user'),
        role: 'user',
        text: trimmed,
        timestamp,
      };
      setMessages((prev) => [...prev, userMsg]);
      setInputValue('');
    }

    inFlightRef.current = true;
    setIsSending(true);
    setVoiceNote('');

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 38000);
    const streamMsgId = nextMessageId('assistant');

    try {
      const res = await fetch(buildApiUrl('/api/chat/stream'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed, history }),
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';

      // Non-stream JSON error responses (400 / 429 / 503 / 500)
      if (!res.ok || !contentType.includes('text/event-stream')) {
        const data = (await res.json().catch(() => null)) as {
          error?: unknown;
          setupError?: boolean;
          retryable?: boolean;
          retryAfterSeconds?: number;
        } | null;

        const errorText =
          typeof data?.error === 'string' && data.error.trim()
            ? data.error.trim()
            : res.status === 429
            ? 'CampusGenie is currently busy. Please wait a moment and try again.'
            : res.status >= 500
            ? 'CampusGenie ran into a temporary server issue. Please wait a moment and try again.'
            : 'Sorry, CampusGenie had trouble replying just now. Please try again.';

        if (data?.setupError) {
          setStatus({ loading: false, ready: false, error: errorText });
        }

        const canRetry = !data?.setupError && data?.retryable !== false;
        if (canRetry) {
          startCooldown(
            typeof data?.retryAfterSeconds === 'number'
              ? data.retryAfterSeconds
              : res.status === 429
              ? 5
              : 3
          );
        }

        setMessages((prev) => [
          ...prev,
          {
            id: nextMessageId('error'),
            role: 'assistant',
            text: errorText,
            timestamp: formatTime(new Date()),
            isError: true,
            retryPrompt: canRetry ? trimmed : undefined,
          },
        ]);
        return;
      }

      // Read Server-Sent Events stream incrementally
      if (!res.body) {
        throw new Error('Missing stream body');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let assembledText = '';
      let citations: string[] = [];
      let usedTool: string | null = null;
      let streamMessageMounted = false;
      let receivedDone = false;

      const ensureMounted = () => {
        if (!streamMessageMounted) {
          streamMessageMounted = true;
          setMessages((prev) => [
            ...prev,
            {
              id: streamMsgId,
              role: 'assistant',
              text: assembledText,
              timestamp: formatTime(new Date()),
              isStreaming: true,
              citations,
              usedTool,
            },
          ]);
        }
      };

      const updateStreamBubble = (finalize = false) => {
        ensureMounted();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === streamMsgId
              ? {
                  ...m,
                  text: assembledText,
                  citations,
                  usedTool,
                  isStreaming: !finalize,
                }
              : m
          )
        );
      };

      const processFrame = (frame: string) => {
        const lines = frame.split('\n');
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) return;

        let payload: {
          text?: string;
          reply?: string;
          citations?: string[];
          name?: string;
          usedTool?: string | null;
          redactedUserMessage?: boolean;
          error?: string;
          retryable?: boolean;
          retryAfterSeconds?: number;
        };
        try {
          payload = JSON.parse(dataLines.join('\n')) as typeof payload;
        } catch {
          return;
        }

        if (eventName === 'citations' && Array.isArray(payload.citations)) {
          citations = payload.citations;
        } else if (eventName === 'tool' && payload.name) {
          usedTool = payload.name;
        } else if (eventName === 'delta' && typeof payload.text === 'string') {
          assembledText += payload.text;
          updateStreamBubble(false);
        } else if (eventName === 'done') {
          receivedDone = true;
          if (payload.redactedUserMessage) {
            setMessages((prev) => {
              const next = prev.filter((m) => m.id !== streamMsgId);
              for (let i = next.length - 1; i >= 0; i -= 1) {
                if (next[i].role === 'user' && !next[i].isRedacted) {
                  next[i] = {
                    ...next[i],
                    text: maskSensitivePlaceholder(trimmed),
                    isRedacted: true,
                  };
                  break;
                }
              }
              next.push({
                id: streamMsgId,
                role: 'assistant',
                text: payload.reply || buildPrivacyReply(trimmed),
                timestamp: formatTime(new Date()),
              });
              return next;
            });
          } else {
            assembledText = (payload.reply ?? assembledText).trim();
            if (Array.isArray(payload.citations)) {
              citations = payload.citations;
            }
            if (payload.usedTool !== undefined) {
              usedTool = payload.usedTool;
            }
            updateStreamBubble(true);
            setRetryCooldown(0);
          }
        } else if (eventName === 'error') {
          receivedDone = true;
          const errMsg =
            payload.error ||
            'CampusGenie ran into a temporary issue. Please try again.';
          if (payload.retryable !== false) {
            startCooldown(payload.retryAfterSeconds ?? 4);
          }
          setMessages((prev) => {
            const filtered = prev.filter((m) => m.id !== streamMsgId);
            return [
              ...filtered,
              {
                id: nextMessageId('error'),
                role: 'assistant',
                text: errMsg,
                timestamp: formatTime(new Date()),
                isError: true,
                retryPrompt: payload.retryable !== false ? trimmed : undefined,
              },
            ];
          });
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          const remaining = buffer.replace(/\r\n/g, '\n').trim();
          if (remaining) {
            for (const frame of remaining.split('\n\n')) {
              processFrame(frame);
            }
          }
          break;
        }
        buffer = (buffer + decoder.decode(value, { stream: true })).replace(
          /\r\n/g,
          '\n'
        );

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          processFrame(frame);
        }
      }

      if (!receivedDone) {
        if (assembledText.trim()) {
          updateStreamBubble(true);
        } else {
          startCooldown(3);
          setMessages((prev) => [
            ...prev.filter((m) => m.id !== streamMsgId),
            {
              id: nextMessageId('error'),
              role: 'assistant',
              text: 'CampusGenie received an empty reply. Please try asking your question again.',
              timestamp: formatTime(new Date()),
              isError: true,
              retryPrompt: trimmed,
            },
          ]);
        }
      }
    } catch (err) {
      startCooldown(3);
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== streamMsgId),
        {
          id: nextMessageId('error'),
          role: 'assistant',
          text: isAbort
            ? 'Could not connect to CampusGenie in time. Please wait a moment and try again.'
            : 'Network error: Could not reach CampusGenie. Please check your connection and try again.',
          timestamp: formatTime(new Date()),
          isError: true,
          retryPrompt: trimmed,
        },
      ]);
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      inFlightRef.current = false;
      setIsSending(false);
      inputRef.current?.focus();
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(inputValue);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(inputValue);
    }
  }

  const showInlineSampleQuestions = messages.length === 1 && status.ready;
  const charCount = inputValue.length;

  const tabs: Array<{ id: ActiveTab; label: string; icon: typeof MessageSquare }> = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'planner', label: 'Study Planner', icon: CalendarRange },
    { id: 'events', label: 'Events', icon: CalendarDays },
    { id: 'notice', label: 'Snap Notice', icon: Camera },
  ];

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#F6F7F9] text-[#141A23]">
      <Sidebar
        onSelectQuestion={(q) => void sendMessage(q)}
        disabled={isSending || !status.ready}
        isOpenMobile={mobileDrawerOpen}
        onCloseMobile={() => setMobileDrawerOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean single-row header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E2E6ED] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open sample questions"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E6ED] bg-white text-[#334155] transition-colors hover:bg-[#F3F5F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] lg:hidden"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
            <h1 className="font-display text-[19px] font-bold tracking-tight text-[#1D3557] whitespace-nowrap shrink-0">
              {APP_NAME}
            </h1>
            <span className="hidden text-[13px] text-[#525E70] sm:inline whitespace-nowrap truncate">
              {COLLEGE_NAME}
            </span>
          </div>

          <button
            type="button"
            onClick={handleResetChat}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E6ED] bg-white px-3 text-[13px] font-medium text-[#1E293B] transition-colors hover:bg-[#F3F5F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] whitespace-nowrap"
          >
            <MessageSquarePlus className="h-4 w-4 text-[#525E70]" aria-hidden="true" />
            <span>New chat</span>
          </button>
        </header>

        {/* Required demo-data note near the top */}
        <div
          className="flex shrink-0 items-center gap-2 border-b border-[#ECE7D5] bg-[#FCF9EE] px-4 py-1.5 text-[12px] leading-snug text-[#6B4E16] sm:px-6 sm:py-2 sm:text-[12.5px]"
          role="note"
        >
          <Info className="h-3.5 w-3.5 shrink-0 text-[#9A6B16]" aria-hidden="true" />
          <p className="min-w-0">
            <span>{DEMO_NOTE}</span>
            <span className="hidden text-[#846224] sm:inline">
              {' '}
              Answers come only from the sample college data file.
            </span>
          </p>
        </div>

        {/* Focused workspace view switcher */}
        <nav
          aria-label="CampusGenie views"
          className="campus-scroll flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#E2E6ED] bg-white px-4 sm:px-6"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#1D3557] text-[#1D3557]'
                    : 'border-transparent text-[#525E70] hover:text-[#141A23]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main scrollable content area */}
        <main
          className="campus-scroll flex-1 overflow-y-auto px-4 py-5 sm:px-6"
          aria-live="polite"
        >
          {!status.loading && !status.ready && (
            <div className="mx-auto mb-5 w-full max-w-[820px]">
              <div
                className="flex items-start gap-3 rounded-xl border border-[#F1C7C7] bg-[#FEF6F6] p-4 text-[14px] leading-relaxed text-[#7A271A]"
                role="alert"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B42318]" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">College data file unavailable</p>
                  <p>{status.error}</p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'chat' && (
            <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5">
              {messages.map((message) => (
                <ChatMessageItem
                  key={message.id}
                  message={message}
                  disabled={isSending || !status.ready}
                  retryCooldownSeconds={message.isError ? retryCooldown : 0}
                  onRetry={(promptText) =>
                    void sendMessage(promptText, { isRetry: true })
                  }
                />
              ))}

              {showInlineSampleQuestions && (
                <>
                  <p className="hidden pl-11 text-[13px] text-[#64748B] lg:block">
                    Pick any sample question from the left panel, or type your own question below.
                  </p>
                  <section
                    aria-label="Try asking"
                    className="pl-11 pt-1 lg:hidden"
                  >
                    <p className="mb-2.5 text-[12.5px] font-medium text-[#525E70]">
                      Quick questions to get started
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {SAMPLE_QUESTIONS.map((question) => (
                        <button
                          key={question}
                          type="button"
                          disabled={isSending || !status.ready}
                          onClick={() => void sendMessage(question)}
                          className="min-h-[40px] rounded-xl border border-[#D8E0EA] bg-white px-3.5 py-2 text-left text-[13.5px] font-medium text-[#1D3557] transition-colors hover:border-[#1D3557] hover:bg-[#F1F5FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {question}
                        </button>
                      ))}
                    </div>
                  </section>
                </>
              )}

              {isSending && !messages.some((m) => m.isStreaming) && (
                <div
                  className="flex items-start gap-3"
                  role="status"
                  aria-label="CampusGenie is replying"
                  data-testid="chat-loading"
                >
                  <div
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EBF0F7] font-display text-[12px] font-bold tracking-tight text-[#1D3557]"
                    aria-hidden="true"
                  >
                    CG
                  </div>
                  <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-[#E2E6ED] bg-white px-4 py-3 text-[14px] text-[#525E70]">
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#64748B] animate-pulse" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[#64748B] animate-pulse [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[#64748B] animate-pulse [animation-delay:300ms]" />
                    </span>
                    <span>Checking sample college data…</span>
                  </div>
                </div>
              )}

              <div ref={bottomRef} className="h-2" />
            </div>
          )}

          {activeTab === 'planner' && (
            <StudyPlannerView courses={catalog.courses} ready={status.ready} />
          )}

          {activeTab === 'events' && (
            <EventsView
              events={catalog.events}
              onAskInChat={(prompt) => void sendMessage(prompt)}
            />
          )}

          {activeTab === 'notice' && <NoticeScannerView />}
        </main>

        {/* Bottom message composer shown in Chat view */}
        {activeTab === 'chat' && (
          <footer className="shrink-0 border-t border-[#E2E6ED] bg-white px-4 py-3 sm:px-6 sm:py-3.5">
            <form
              onSubmit={handleFormSubmit}
              className="mx-auto flex w-full max-w-[760px] flex-col gap-1.5"
            >
              <div className="flex items-end gap-2">
                <label htmlFor="chat-input" className="sr-only">
                  Ask CampusGenie a question about ABC College
                </label>
                <textarea
                  id="chat-input"
                  ref={inputRef}
                  rows={1}
                  value={inputValue}
                  maxLength={MAX_MESSAGE_LENGTH}
                  disabled={isSending || !status.ready}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    status.ready
                      ? 'Ask in English or Hinglish…'
                      : 'Sample college data file is unavailable.'
                  }
                  className="min-h-[44px] max-h-32 flex-1 resize-none overflow-y-auto rounded-xl border border-[#CBD3DF] bg-[#FAFBFD] px-3.5 py-2.5 text-[15px] leading-[22px] text-[#141A23] placeholder:text-[#64748B] transition-colors focus:border-[#1D3557] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D3557]/15 disabled:cursor-not-allowed disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  disabled={isSending || !status.ready}
                  aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                  aria-pressed={isListening}
                  title={isListening ? 'Listening… click to stop' : 'Voice input'}
                  className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] disabled:cursor-not-allowed disabled:opacity-45 ${
                    isListening
                      ? 'border-[#1D3557] bg-[#EBF0F7] text-[#1D3557]'
                      : 'border-[#CBD3DF] bg-white text-[#334155] hover:bg-[#F3F5F8]'
                  }`}
                >
                  {isListening ? (
                    <MicOff className="h-4.5 w-4.5" aria-hidden="true" />
                  ) : (
                    <Mic className="h-4.5 w-4.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="submit"
                  disabled={isSending || !status.ready || !inputValue.trim()}
                  aria-label="Send message"
                  className="inline-flex h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#1D3557] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#152842] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Send</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 px-1 text-[11.5px] leading-snug text-[#64748B]">
                <span>
                  {voiceNote ? (
                    <span className="text-[#9A6B16]">{voiceNote}</span>
                  ) : isListening ? (
                    <span className="font-medium text-[#1D3557]">
                      Listening… speak your question clearly.
                    </span>
                  ) : (
                    <>
                      <span className="hidden sm:inline">Press Enter to send · </span>
                      Don’t share passwords, OTPs, Aadhaar, or bank details.
                    </>
                  )}
                </span>
                {charCount > 1500 && (
                  <span className="tabular-nums shrink-0">
                    {charCount}/{MAX_MESSAGE_LENGTH}
                  </span>
                )}
              </div>
            </form>
          </footer>
        )}
      </div>
    </div>
  );
}

import { type ChangeEvent, type DragEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Loader2,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { buildApiUrl } from '../lib/api';
import { INDIAN_LANGUAGES, type NoticeAnalysis } from '../lib/types';

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 4 * 1024 * 1024;

function resolveImageMimeType(file: File): string {
  const raw = file.type.trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_TYPES.includes(raw)) return raw;
  const name = file.name.toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.webp')) return 'image/webp';
  return raw;
}

export function NoticeScannerView() {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');
  const [base64Data, setBase64Data] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [language, setLanguage] = useState<string>('Simple English');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<NoticeAnalysis | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function loadFile(file: File | undefined) {
    if (!file) return;
    setError('');
    setResult(null);

    const resolvedType = resolveImageMimeType(file);
    if (!ALLOWED_TYPES.includes(resolvedType)) {
      setError('Please upload a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Please choose an image smaller than 4 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setError('Could not read the selected image.');
        return;
      }
      setPreviewUrl(dataUrl);
      setMimeType(resolvedType);
      setBase64Data(dataUrl);
      setFileName(file.name);
    };
    reader.onerror = () => {
      setError('Could not read the selected image.');
    };
    reader.readAsDataURL(file);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    loadFile(e.target.files?.[0]);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    loadFile(e.dataTransfer.files?.[0]);
  }

  function clearImage() {
    abortRef.current?.abort();
    setPreviewUrl(null);
    setMimeType('');
    setBase64Data('');
    setFileName('');
    setResult(null);
    setError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  async function analyzeNotice() {
    if (!base64Data || !mimeType || loading) return;
    setLoading(true);
    setError('');
    setResult(null);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 35000);

    try {
      const res = await fetch(buildApiUrl('/api/notice'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mimeType,
          imageBase64: base64Data,
          language,
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => null)) as {
        notice?: NoticeAnalysis;
        error?: string;
      } | null;

      if (!res.ok || !data?.notice) {
        setError(data?.error || 'Could not analyze this notice right now. Please try again.');
        return;
      }

      setResult(data.notice);
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      setError(
        isAbort
          ? 'Reading the notice timed out. Please try again.'
          : 'Network error: Could not upload the notice image. Please try again.'
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[820px] space-y-5">
      <div className="space-y-1">
        <h2 className="font-display text-[22px] font-bold tracking-tight text-[#141A23]">
          Snap a Notice
        </h2>
        <p className="text-[14px] text-[#525E70]">
          Upload a photo of a college notice or circular to extract a simple summary,
          key dates, and action items. Images are not stored permanently.
        </p>
      </div>

      <div className="space-y-4 rounded-2xl border border-[#E2E6ED] bg-white p-5">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#C5CFE0] bg-[#FAFBFD] p-6 text-center"
        >
          {previewUrl ? (
            <div className="w-full space-y-3">
              <img
                src={previewUrl}
                alt={`Preview of uploaded notice ${fileName}`}
                className="mx-auto max-h-64 rounded-lg border border-[#E2E6ED] object-contain bg-white"
              />
              <div className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-[#525E70]">
                <span className="truncate max-w-[260px]">{fileName}</span>
                <button
                  type="button"
                  onClick={clearImage}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2E6ED] bg-white px-2.5 py-1 text-[12.5px] font-medium text-[#334155] hover:bg-[#F3F5F8]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EBF0F7] text-[#1D3557]">
                <Camera className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-[14.5px] font-medium text-[#141A23]">
                  Drop a notice photo here, or choose a file
                </p>
                <p className="text-[12.5px] text-[#64748B]">
                  PNG, JPEG, or WebP · Max 4 MB
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD3DF] bg-white px-4 text-[13.5px] font-medium text-[#1D3557] transition-colors hover:border-[#1D3557] hover:bg-[#F3F6FA]"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Choose image</span>
              </button>
            </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <label
              htmlFor="notice-lang"
              className="text-[13px] font-medium text-[#334155] whitespace-nowrap"
            >
              Summary language
            </label>
            <select
              id="notice-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="h-9 rounded-lg border border-[#CBD3DF] bg-[#FAFBFD] px-2.5 text-[13px] text-[#141A23] focus:border-[#1D3557] focus:bg-white focus:outline-none"
            >
              <option value="Simple English">Simple English</option>
              {INDIAN_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => void analyzeNotice()}
            disabled={!base64Data || loading}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1D3557] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#152842] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3557] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Reading notice…</span>
              </>
            ) : (
              <span>Summarize notice</span>
            )}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F1C7C7] bg-[#FEF6F6] px-4 py-3 text-[13.5px] text-[#7A271A]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B42318]" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {result && (
        <section
          aria-label="Notice summary"
          className="space-y-4 rounded-2xl border border-[#E2E6ED] bg-white p-5"
        >
          <div className="space-y-1">
            <h3 className="font-display text-[18px] font-bold text-[#141A23]">
              {result.title || 'Notice Summary'}
            </h3>
            <p className="text-[14.5px] leading-relaxed text-[#334155]">
              {result.summary}
            </p>
          </div>

          {result.keyDates.length > 0 && (
            <div className="space-y-1.5 border-t border-[#EEF1F5] pt-3">
              <h4 className="text-[13px] font-semibold text-[#141A23]">
                Key dates & deadlines
              </h4>
              <ul className="list-disc space-y-1 pl-5 text-[14px] tabular-nums text-[#334155]">
                {result.keyDates.map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            </div>
          )}

          {result.actionItems.length > 0 && (
            <div className="space-y-1.5 border-t border-[#EEF1F5] pt-3">
              <h4 className="text-[13px] font-semibold text-[#141A23]">
                What you should do
              </h4>
              <ul className="list-disc space-y-1 pl-5 text-[14px] text-[#334155]">
                {result.actionItems.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {result.safetyNote && (
            <div className="flex items-start gap-2 border-t border-[#EEF1F5] pt-3 text-[13px] text-[#6B4E16]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#9A6B16]" aria-hidden="true" />
              <span>{result.safetyNote}</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

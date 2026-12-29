export function normalizeApiBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

/**
 * Resolves frontend API endpoint URLs for both same-origin deployments
 * (AI Studio / local Vite proxy) and split deployments (Vercel + Render).
 */
export function buildApiUrl(path: string, baseUrlOverride?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const rawBase =
    baseUrlOverride !== undefined
      ? baseUrlOverride
      : (import.meta as { env?: Record<string, string | undefined> }).env
          ?.VITE_API_BASE_URL;
  const base = normalizeApiBaseUrl(rawBase);
  if (!base) return normalizedPath;
  return `${base}${normalizedPath}`;
}

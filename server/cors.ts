export interface CorsHeadersResult {
  allowOrigin: string | null;
  varyOrigin: boolean;
}

const LOCAL_ORIGIN_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i;

function normalizeOriginEntry(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Parses comma-separated origin entries from FRONTEND_URL and ALLOWED_ORIGINS.
 */
export function parseAllowedOrigins(env: {
  FRONTEND_URL?: string;
  ALLOWED_ORIGINS?: string;
}): string[] {
  const combined = [env.FRONTEND_URL ?? '', env.ALLOWED_ORIGINS ?? '']
    .join(',')
    .split(',')
    .map(normalizeOriginEntry)
    .filter(Boolean);

  return Array.from(new Set(combined));
}

function matchesOriginPattern(origin: string, pattern: string): boolean {
  const normOrigin = normalizeOriginEntry(origin).toLowerCase();
  const normPattern = normalizeOriginEntry(pattern).toLowerCase();

  if (!normOrigin || !normPattern) return false;
  if (normPattern === '*') return true;
  if (normPattern === normOrigin) return true;

  // Support subdomain wildcard patterns like https://*.vercel.app
  const wildcardMatch = /^(https?:\/\/)\*\.([a-z0-9.-]+(?::\d+)?)$/i.exec(normPattern);
  if (wildcardMatch) {
    const [, scheme, suffixHost] = wildcardMatch;
    if (!normOrigin.startsWith(scheme)) return false;
    const originHost = normOrigin.slice(scheme.length);
    if (!originHost || originHost.includes('/')) return false;
    return originHost.endsWith(`.${suffixHost}`) && originHost.length > suffixHost.length + 1;
  }

  return false;
}

/**
 * Resolves CORS headers for incoming API requests.
 * - When FRONTEND_URL or ALLOWED_ORIGINS is configured, restricts browser origins to that allowlist.
 * - When unconfigured (stateless public demo mode), allows cross-origin browser fetches via "*".
 */
export function resolveCorsHeaders(
  origin: string | undefined,
  options: { allowedOrigins: string[]; isProduction: boolean }
): CorsHeadersResult {
  if (!origin || typeof origin !== 'string') {
    return { allowOrigin: null, varyOrigin: false };
  }

  const cleanOrigin = normalizeOriginEntry(origin);
  if (!cleanOrigin) {
    return { allowOrigin: null, varyOrigin: false };
  }

  if (options.allowedOrigins.length === 0) {
    return { allowOrigin: '*', varyOrigin: false };
  }

  const matchesConfigured = options.allowedOrigins.some((pattern) =>
    matchesOriginPattern(cleanOrigin, pattern)
  );
  const matchesLocalDev = !options.isProduction && LOCAL_ORIGIN_RE.test(cleanOrigin);

  if (matchesConfigured || matchesLocalDev) {
    return { allowOrigin: cleanOrigin, varyOrigin: true };
  }

  return { allowOrigin: null, varyOrigin: true };
}

export interface CorsHeadersResult {
  allowOrigin: string | null;
  varyOrigin: boolean;
  rejected: boolean;
}

const LOCAL_ORIGIN_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i;

function normalizeOriginEntry(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Parses comma-separated origin entries from FRONTEND_ORIGINS.
 */
export function parseAllowedOrigins(env: {
  FRONTEND_ORIGINS?: string;
}): string[] {
  const entries = (env.FRONTEND_ORIGINS ?? '')
    .split(',')
    .map(normalizeOriginEntry)
    .filter(Boolean);

  return Array.from(new Set(entries));
}

function matchesOriginPattern(origin: string, pattern: string): boolean {
  const normOrigin = normalizeOriginEntry(origin).toLowerCase();
  const normPattern = normalizeOriginEntry(pattern).toLowerCase();

  if (!normOrigin || !normPattern) return false;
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

function isSameHostOrigin(origin: string, requestHosts?: string | Array<string | undefined>): boolean {
  if (!requestHosts) return false;
  const hostList = (Array.isArray(requestHosts) ? requestHosts : [requestHosts])
    .flatMap((h) => (h ? h.split(',') : []))
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (hostList.length === 0) return false;
  try {
    const originUrl = new URL(origin);
    const originHostWithPort = originUrl.host.toLowerCase();
    const originHostname = originUrl.hostname.toLowerCase();
    return hostList.some((h) => h === originHostWithPort || h === originHostname);
  } catch {
    return false;
  }
}

/**
 * Resolves CORS headers for incoming API requests using FRONTEND_ORIGINS:
 * - If FRONTEND_ORIGINS is set: allows ONLY the listed origins (exact or *.domain wildcard).
 * - If FRONTEND_ORIGINS is unset: allows local development (localhost / 127.0.0.1) in non-production
 *   and same-origin requests, while rejecting unlisted cross-origin browser requests.
 */
export function resolveCorsHeaders(
  origin: string | undefined,
  options: {
    allowedOrigins: string[];
    isProduction: boolean;
    requestHost?: string | Array<string | undefined>;
  }
): CorsHeadersResult {
  if (!origin || typeof origin !== 'string') {
    return { allowOrigin: null, varyOrigin: false, rejected: false };
  }

  const cleanOrigin = normalizeOriginEntry(origin);
  if (!cleanOrigin) {
    return { allowOrigin: null, varyOrigin: false, rejected: false };
  }

  if (isSameHostOrigin(cleanOrigin, options.requestHost)) {
    return { allowOrigin: cleanOrigin, varyOrigin: true, rejected: false };
  }

  if (options.allowedOrigins.length > 0) {
    const matchesConfigured = options.allowedOrigins.some((pattern) =>
      matchesOriginPattern(cleanOrigin, pattern)
    );
    if (matchesConfigured) {
      return { allowOrigin: cleanOrigin, varyOrigin: true, rejected: false };
    }
    return { allowOrigin: null, varyOrigin: true, rejected: true };
  }

  if (!options.isProduction && LOCAL_ORIGIN_RE.test(cleanOrigin)) {
    return { allowOrigin: cleanOrigin, varyOrigin: true, rejected: false };
  }

  return { allowOrigin: null, varyOrigin: true, rejected: true };
}

export type ChatErrorCode =
  | 'rate_limit'
  | 'quota_exceeded'
  | 'auth_error'
  | 'network_error'
  | 'server_error'
  | 'empty_response'
  | 'invalid_response'
  | 'model_not_found'
  | 'unknown_error';

export interface MappedGeminiError {
  status: number;
  code: ChatErrorCode;
  message: string;
  retryable: boolean;
  retryAfterSeconds: number;
}

export const RATE_LIMIT_MESSAGE =
  'CampusGenie is currently busy. Please wait a moment and try again.';

export const QUOTA_EXCEEDED_MESSAGE =
  'CampusGenie has reached its daily usage limit right now. Please try again later or check the API plan in Settings > Secrets.';

export const NETWORK_ERROR_MESSAGE =
  'Could not connect to the chat service right now. Please check your connection and try again.';

export const SERVER_ERROR_MESSAGE =
  'CampusGenie ran into a temporary server issue. Please wait a moment and try again.';

export const EMPTY_RESPONSE_MESSAGE =
  'CampusGenie received an empty reply. Please try asking your question again.';

export const INVALID_RESPONSE_MESSAGE =
  'CampusGenie received an unexpected reply format. Please try again.';

export const AUTH_ERROR_MESSAGE =
  'CampusGenie cannot reach the chat service because the API key is invalid or missing permissions. Please check Settings > Secrets.';

export const MODEL_NOT_FOUND_MESSAGE =
  'The configured chat model is currently unavailable. Please try again later.';

/**
 * Extracts a numeric HTTP status code from SDK or generic error objects.
 */
export function extractErrorStatus(err: unknown): number {
  if (typeof err === 'object' && err !== null) {
    const obj = err as {
      status?: unknown;
      statusCode?: unknown;
      response?: { status?: unknown };
    };
    for (const candidate of [obj.status, obj.statusCode, obj.response?.status]) {
      const parsed = Number(candidate);
      if (Number.isFinite(parsed) && parsed >= 100 && parsed <= 599) {
        return parsed;
      }
    }
  }
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const prefixMatch = /^\s*([45]\d{2})\b/.exec(raw);
  if (prefixMatch) {
    return Number(prefixMatch[1]);
  }
  return NaN;
}

/**
 * Extracts a retry delay (in seconds) when the API indicates one, e.g.
 * "Please retry in 12s" or "retry in 1m30s". Returns null if absent.
 */
export function parseRetryDelaySeconds(raw: string): number | null {
  const fullMatch = /retry\s+in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i.exec(
    raw
  );
  if (!fullMatch) return null;
  const hours = fullMatch[1] ? Number(fullMatch[1]) : 0;
  const minutes = fullMatch[2] ? Number(fullMatch[2]) : 0;
  const seconds = fullMatch[3] ? Math.ceil(Number(fullMatch[3])) : 0;
  const total = hours * 3600 + minutes * 60 + seconds;
  return total > 0 ? total : null;
}

/**
 * Maps upstream Gemini SDK, network, and validation errors into clean,
 * user-friendly HTTP responses without exposing secrets or raw stack traces.
 */
export function mapGeminiError(err: unknown): MappedGeminiError {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const statusCode = extractErrorStatus(err);

  // Invalid or missing permissions / API key
  if (
    statusCode === 401 ||
    statusCode === 403 ||
    /PERMISSION_DENIED|API_KEY_INVALID|invalid api key|unauthenticated/i.test(raw)
  ) {
    return {
      status: 502,
      code: 'auth_error',
      message: AUTH_ERROR_MESSAGE,
      retryable: false,
      retryAfterSeconds: 0,
    };
  }

  // Daily / billing quota exhaustion vs temporary per-minute rate limit
  if (
    statusCode === 429 ||
    /RESOURCE_EXHAUSTED|rate[\s_-]?limit|quota|too many requests/i.test(raw)
  ) {
    const isDailyOrHardQuota =
      /per[\s_-]?day|daily|billing|exceeded your current quota|upgrade your tier|free tier.*limit.*day/i.test(
        raw
      );
    const parsedDelay = parseRetryDelaySeconds(raw);

    if (isDailyOrHardQuota) {
      return {
        status: 429,
        code: 'quota_exceeded',
        message: QUOTA_EXCEEDED_MESSAGE,
        retryable: true,
        retryAfterSeconds: parsedDelay && parsedDelay <= 30 ? parsedDelay : 15,
      };
    }

    return {
      status: 429,
      code: 'rate_limit',
      message: RATE_LIMIT_MESSAGE,
      retryable: true,
      retryAfterSeconds: Math.min(Math.max(parsedDelay ?? 5, 3), 30),
    };
  }

  // Model not found
  if (statusCode === 404 || /NOT_FOUND|model.*not found/i.test(raw)) {
    return {
      status: 502,
      code: 'model_not_found',
      message: MODEL_NOT_FOUND_MESSAGE,
      retryable: false,
      retryAfterSeconds: 0,
    };
  }

  // Network / connection / timeout errors
  if (
    /fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|UND_ERR|AbortError|aborted|timeout|timed out|network/i.test(
      raw
    )
  ) {
    return {
      status: 504,
      code: 'network_error',
      message: NETWORK_ERROR_MESSAGE,
      retryable: true,
      retryAfterSeconds: 3,
    };
  }

  // Upstream 5xx server errors
  if (
    (Number.isFinite(statusCode) && statusCode >= 500 && statusCode <= 599) ||
    /INTERNAL|UNAVAILABLE|DEADLINE_EXCEEDED|server error/i.test(raw)
  ) {
    return {
      status: 503,
      code: 'server_error',
      message: SERVER_ERROR_MESSAGE,
      retryable: true,
      retryAfterSeconds: 5,
    };
  }

  return {
    status: 500,
    code: 'unknown_error',
    message: SERVER_ERROR_MESSAGE,
    retryable: true,
    retryAfterSeconds: 4,
  };
}

/**
 * Validates that a Gemini Interaction object matches the expected shape and
 * contains a non-empty text response.
 */
export function extractValidInteractionReply(interaction: unknown):
  | { ok: true; text: string }
  | { ok: false; error: MappedGeminiError } {
  if (!interaction || typeof interaction !== 'object') {
    return {
      ok: false,
      error: {
        status: 502,
        code: 'invalid_response',
        message: INVALID_RESPONSE_MESSAGE,
        retryable: true,
        retryAfterSeconds: 4,
      },
    };
  }

  const candidate = (interaction as { output_text?: unknown }).output_text;

  if (candidate !== undefined && candidate !== null && typeof candidate !== 'string') {
    return {
      ok: false,
      error: {
        status: 502,
        code: 'invalid_response',
        message: INVALID_RESPONSE_MESSAGE,
        retryable: true,
        retryAfterSeconds: 4,
      },
    };
  }

  const text = typeof candidate === 'string' ? candidate.trim() : '';
  if (!text) {
    return {
      ok: false,
      error: {
        status: 502,
        code: 'empty_response',
        message: EMPTY_RESPONSE_MESSAGE,
        retryable: true,
        retryAfterSeconds: 3,
      },
    };
  }

  return { ok: true, text };
}

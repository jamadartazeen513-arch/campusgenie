import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_RESPONSE_MESSAGE,
  extractValidInteractionReply,
  INVALID_RESPONSE_MESSAGE,
  mapGeminiError,
  NETWORK_ERROR_MESSAGE,
  parseRetryDelaySeconds,
  QUOTA_EXCEEDED_MESSAGE,
  RATE_LIMIT_MESSAGE,
  SERVER_ERROR_MESSAGE,
} from './geminiErrors';

test('maps temporary 429 rate limits to busy message with bounded retry delay', () => {
  const mapped = mapGeminiError(
    Object.assign(new Error('429 Too Many Requests. Please retry in 8s.'), {
      status: 429,
    })
  );
  assert.equal(mapped.status, 429);
  assert.equal(mapped.code, 'rate_limit');
  assert.equal(mapped.message, RATE_LIMIT_MESSAGE);
  assert.equal(mapped.retryable, true);
  assert.equal(mapped.retryAfterSeconds, 8);
});

test('distinguishes daily quota exhaustion from temporary rate limits', () => {
  const mapped = mapGeminiError(
    Object.assign(
      new Error(
        '429 Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier). Please retry in 2h43m58s.'
      ),
      { status: 429 }
    )
  );
  assert.equal(mapped.status, 429);
  assert.equal(mapped.code, 'quota_exceeded');
  assert.equal(mapped.message, QUOTA_EXCEEDED_MESSAGE);
  assert.equal(mapped.retryable, true);
  assert.equal(mapped.retryAfterSeconds, 15);
});

test('maps network, timeout, and 500 server errors properly', () => {
  const netErr = mapGeminiError(new Error('fetch failed: ECONNRESET'));
  assert.equal(netErr.code, 'network_error');
  assert.equal(netErr.message, NETWORK_ERROR_MESSAGE);

  const timeoutErr = mapGeminiError(new Error('Request timed out after 20000ms'));
  assert.equal(timeoutErr.code, 'network_error');
  assert.equal(timeoutErr.message, NETWORK_ERROR_MESSAGE);

  const serverErr = mapGeminiError(
    Object.assign(new Error('500 Internal error encountered'), { status: 500 })
  );
  assert.equal(serverErr.status, 503);
  assert.equal(serverErr.code, 'server_error');
  assert.equal(serverErr.message, SERVER_ERROR_MESSAGE);
});

test('validates empty and malformed interaction responses', () => {
  const empty = extractValidInteractionReply({ output_text: '   ' });
  assert.equal(empty.ok, false);
  if (!empty.ok) {
    assert.equal(empty.error.code, 'empty_response');
    assert.equal(empty.error.message, EMPTY_RESPONSE_MESSAGE);
  }

  const invalidObj = extractValidInteractionReply(null);
  assert.equal(invalidObj.ok, false);
  if (!invalidObj.ok) {
    assert.equal(invalidObj.error.code, 'invalid_response');
    assert.equal(invalidObj.error.message, INVALID_RESPONSE_MESSAGE);
  }

  const invalidField = extractValidInteractionReply({ output_text: 12345 });
  assert.equal(invalidField.ok, false);
  if (!invalidField.ok) {
    assert.equal(invalidField.error.code, 'invalid_response');
  }

  const ok = extractValidInteractionReply({ output_text: '  Hello student!  ' });
  assert.deepEqual(ok, { ok: true, text: 'Hello student!' });
});

test('parses retry delay strings accurately', () => {
  assert.equal(parseRetryDelaySeconds('Please retry in 12s'), 12);
  assert.equal(parseRetryDelaySeconds('Please retry in 1m30s'), 90);
  assert.equal(parseRetryDelaySeconds('Please retry in 2h10s'), 7210);
  assert.equal(parseRetryDelaySeconds('No delay hint'), null);
});

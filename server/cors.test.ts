import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAllowedOrigins, resolveCorsHeaders } from './cors';

test('parseAllowedOrigins merges FRONTEND_URL and ALLOWED_ORIGINS cleanly', () => {
  const origins = parseAllowedOrigins({
    FRONTEND_URL: 'https://campusgenie.vercel.app/',
    ALLOWED_ORIGINS: 'https://*.vercel.app, http://localhost:5173 , https://campusgenie.vercel.app',
  });
  assert.deepEqual(origins, [
    'https://campusgenie.vercel.app',
    'https://*.vercel.app',
    'http://localhost:5173',
  ]);
});

test('resolveCorsHeaders allows wildcard "*" when no allowlist is configured', () => {
  assert.deepEqual(
    resolveCorsHeaders('https://campusgenie.vercel.app', {
      allowedOrigins: [],
      isProduction: true,
    }),
    { allowOrigin: '*', varyOrigin: false }
  );
  assert.deepEqual(
    resolveCorsHeaders(undefined, { allowedOrigins: [], isProduction: true }),
    { allowOrigin: null, varyOrigin: false }
  );
});

test('resolveCorsHeaders enforces configured exact and wildcard Vercel origins', () => {
  const allowedOrigins = ['https://campusgenie.vercel.app', 'https://*.vercel.app'];

  assert.deepEqual(
    resolveCorsHeaders('https://campusgenie.vercel.app', {
      allowedOrigins,
      isProduction: true,
    }),
    { allowOrigin: 'https://campusgenie.vercel.app', varyOrigin: true }
  );

  assert.deepEqual(
    resolveCorsHeaders('https://campusgenie-preview-123.vercel.app', {
      allowedOrigins,
      isProduction: true,
    }),
    { allowOrigin: 'https://campusgenie-preview-123.vercel.app', varyOrigin: true }
  );

  assert.deepEqual(
    resolveCorsHeaders('https://evil-vercel.app', {
      allowedOrigins,
      isProduction: true,
    }),
    { allowOrigin: null, varyOrigin: true }
  );

  assert.deepEqual(
    resolveCorsHeaders('http://localhost:3000', {
      allowedOrigins,
      isProduction: false,
    }),
    { allowOrigin: 'http://localhost:3000', varyOrigin: true }
  );
});

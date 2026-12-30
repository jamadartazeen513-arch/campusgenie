import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAllowedOrigins, resolveCorsHeaders } from './cors';

test('parseAllowedOrigins parses comma-separated FRONTEND_ORIGINS cleanly', () => {
  const origins = parseAllowedOrigins({
    FRONTEND_ORIGINS:
      'https://campusgenie.vercel.app/, https://*.vercel.app , http://localhost:5173, https://campusgenie.vercel.app',
  });
  assert.deepEqual(origins, [
    'https://campusgenie.vercel.app',
    'https://*.vercel.app',
    'http://localhost:5173',
  ]);
});

test('resolveCorsHeaders allows local dev and same-origin when FRONTEND_ORIGINS is unset', () => {
  assert.deepEqual(
    resolveCorsHeaders('http://localhost:5173', {
      allowedOrigins: [],
      isProduction: false,
    }),
    { allowOrigin: 'http://localhost:5173', varyOrigin: true, rejected: false }
  );

  assert.deepEqual(
    resolveCorsHeaders('https://campusgenie-api.onrender.com', {
      allowedOrigins: [],
      isProduction: true,
      requestHost: 'campusgenie-api.onrender.com',
    }),
    {
      allowOrigin: 'https://campusgenie-api.onrender.com',
      varyOrigin: true,
      rejected: false,
    }
  );

  assert.deepEqual(
    resolveCorsHeaders('https://unlisted-site.example.com', {
      allowedOrigins: [],
      isProduction: true,
      requestHost: 'campusgenie-api.onrender.com',
    }),
    { allowOrigin: null, varyOrigin: true, rejected: true }
  );

  assert.deepEqual(
    resolveCorsHeaders(undefined, { allowedOrigins: [], isProduction: true }),
    { allowOrigin: null, varyOrigin: false, rejected: false }
  );
});

test('resolveCorsHeaders allows ONLY origins listed in FRONTEND_ORIGINS', () => {
  const allowedOrigins = ['https://campusgenie.vercel.app', 'https://*.vercel.app'];

  assert.deepEqual(
    resolveCorsHeaders('https://campusgenie.vercel.app', {
      allowedOrigins,
      isProduction: true,
    }),
    { allowOrigin: 'https://campusgenie.vercel.app', varyOrigin: true, rejected: false }
  );

  assert.deepEqual(
    resolveCorsHeaders('https://campusgenie-preview-123.vercel.app', {
      allowedOrigins,
      isProduction: true,
    }),
    {
      allowOrigin: 'https://campusgenie-preview-123.vercel.app',
      varyOrigin: true,
      rejected: false,
    }
  );

  assert.deepEqual(
    resolveCorsHeaders('https://evil-vercel.app', {
      allowedOrigins,
      isProduction: true,
    }),
    { allowOrigin: null, varyOrigin: true, rejected: true }
  );

  assert.deepEqual(
    resolveCorsHeaders('http://localhost:3000', {
      allowedOrigins,
      isProduction: false,
      requestHost: 'localhost:5000',
    }),
    { allowOrigin: null, varyOrigin: true, rejected: true }
  );
});

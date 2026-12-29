import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApiUrl, normalizeApiBaseUrl } from './api';

test('normalizeApiBaseUrl trims whitespace and trailing slashes', () => {
  assert.equal(normalizeApiBaseUrl(undefined), '');
  assert.equal(normalizeApiBaseUrl('   '), '');
  assert.equal(
    normalizeApiBaseUrl('  https://campusgenie-api.onrender.com/// '),
    'https://campusgenie-api.onrender.com'
  );
});

test('buildApiUrl falls back to same-origin relative paths when VITE_API_BASE_URL is unset', () => {
  assert.equal(buildApiUrl('/api/status', ''), '/api/status');
  assert.equal(buildApiUrl('api/chat/stream', ''), '/api/chat/stream');
});

test('buildApiUrl prepends Render backend origin when VITE_API_BASE_URL is configured', () => {
  assert.equal(
    buildApiUrl('/api/chat/stream', 'https://campusgenie-api.onrender.com/'),
    'https://campusgenie-api.onrender.com/api/chat/stream'
  );
  assert.equal(
    buildApiUrl('api/notice', 'https://campusgenie-api.onrender.com'),
    'https://campusgenie-api.onrender.com/api/notice'
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SECURITY_HEADERS, withSecurityHeaders } from '../src/security.js';
import { createApp, handleApi } from '../src/server.js';
import entry from '../pages/entry.js';

const app = createApp();

test('the header table covers the checks a static page needs', () => {
  assert.equal(SECURITY_HEADERS['x-content-type-options'], 'nosniff');
  assert.equal(SECURITY_HEADERS['x-frame-options'], 'DENY');
  assert.equal(SECURITY_HEADERS['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.match(SECURITY_HEADERS['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(SECURITY_HEADERS['content-security-policy'], /script-src 'self'/);
  assert.match(SECURITY_HEADERS['permissions-policy'], /camera=\(\)/);
});

test('withSecurityHeaders keeps the status and the headers already set', () => {
  const original = new Response('{"ok":true}', {
    status: 201,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
  const secured = withSecurityHeaders(original);
  assert.equal(secured.status, 201);
  assert.equal(secured.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(secured.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(secured.headers.get('x-frame-options'), 'DENY');
});

test('an API response carries the headers and still parses as JSON', async () => {
  const response = await handleApi(new Request('https://netraindio.test/api/health'), app);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal((await response.json()).ok, true);
});

test('a preflight carries the headers as well as the CORS ones', async () => {
  const response = await handleApi(
    new Request('https://netraindio.test/api/translate', { method: 'OPTIONS' }),
    app,
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
});

test('the published function adds the headers to whatever it returns', async () => {
  const health = await entry.fetch(new Request('https://netraindio.test/api/health'), {});
  assert.equal(health.headers.get('x-frame-options'), 'DENY');
  assert.equal(health.headers.get('content-security-policy') !== null, true);

  // No assets binding and no embedded table in the test process: the 404 must
  // still be a hardened response, not a bare one.
  const missing = await entry.fetch(new Request('https://netraindio.test/nope'), {});
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('x-content-type-options'), 'nosniff');
});

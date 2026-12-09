import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createApp, handleApi } from '../src/server.js';

const app = createApp();

function get(path) {
  return handleApi(new Request(`https://netraindio.test${path}`), app);
}

function post(path, payload) {
  return handleApi(
    new Request(`https://netraindio.test${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    app,
  );
}

test('non-api paths fall through to static assets', async () => {
  assert.equal(await handleApi(new Request('https://netraindio.test/index.html'), app), null);
});

test('health reports the catalogue', async () => {
  const response = await get('/api/health');
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.catalogue.languages, 35);
  assert.equal(data.kind, 'first-party-agentic-translation-workbench');
  assert.equal(data.engine, 'netraindio/4.2.0');
  assert.equal(data.packAssets.independentFiles, 35);
});

test('the language list carries coverage for every pack', async () => {
  const data = await (await get('/api/languages')).json();
  assert.equal(data.languages.length, 35);
  const hindi = data.languages.find((language) => language.code === 'hi');
  assert.ok(hindi.stats.lexicon > 70);
});

test('one pack can be read on its own', async () => {
  const data = await (await get('/api/language/ta')).json();
  assert.equal(data.name, 'Tamil');
  assert.equal(data.script, 'Taml');
  assert.ok(data.sample.water);
  assert.equal((await get('/api/language/zz')).status, 404);
});

test('translate accepts a POST and returns the pipeline', async () => {
  const response = await post('/api/translate', { text: 'water', to: 'ta' });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.output, 'தண்ணீர்');
  assert.ok(Array.isArray(data.trace));
});

test('translate validates its input', async () => {
  assert.equal((await post('/api/translate', { text: 'water' })).status, 400);
  assert.equal((await post('/api/translate', { to: 'hi' })).status, 400);
  const bad = await post('/api/translate', { text: 'water', to: 'zz' });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /No language pack/);
});

test('translate rejects a GET', async () => {
  assert.equal((await get('/api/translate')).status, 405);
});

test('ask answers a plain-language request', async () => {
  const data = await (await post('/api/ask', { text: 'say thank you in Tamil' })).json();
  assert.equal(data.intent, 'translate');
  assert.match(data.reply, /நன்றி/);
  assert.equal(data.question, 'say thank you in Tamil');
});

test('lookup and detect read query parameters', async () => {
  const found = await (await get('/api/lookup?term=water&to=ta')).json();
  assert.equal(found.rows[0].form, 'தண்ணீர்');

  const guess = await (await get(`/api/detect?text=${encodeURIComponent('நான் தண்ணீர்')}`)).json();
  assert.equal(guess.code, 'ta');
});

test('the concept space is exposed with per-concept language counts', async () => {
  const data = await (await get('/api/concepts')).json();
  assert.ok(data.total >= 70);
  const water = data.concepts.find((concept) => concept.id === 'water');
  assert.ok(water.languages >= 15);
});

test('unknown routes and CORS preflight behave', async () => {
  assert.equal((await get('/api/nope')).status, 404);
  const preflight = await handleApi(
    new Request('https://netraindio.test/api/translate', { method: 'OPTIONS' }),
    app,
  );
  assert.equal(preflight.status, 204);
});

test('a body over the limit is refused, and a payload naming the sentinel is not', async () => {
  const big = await handleApi(
    new Request('https://netraindio.test/api/translate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'x'.repeat(70 * 1024), to: 'ta' }),
    }),
    app,
  );
  assert.equal(big.status, 413);

  // The size guard is a sentinel, so a client may use this key in its own JSON.
  const named = await post('/api/translate', { text: 'water', to: 'ta', tooLarge: true });
  assert.equal(named.status, 200);
  assert.equal((await named.json()).ok, true);
});


test('a complete language pack can be fetched independently', async () => {
  const response = await handleApi(new Request('https://example.test/api/language/hi?full=1'), app);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.code, 'hi');
  assert.ok(data.lexicon.water);
  assert.ok(data.grammar);
  assert.ok(Array.isArray(data.signals));
});


test('agent capabilities are exposed by the API', async () => {
  const data = await (await get('/api/agent/capabilities')).json();
  assert.equal(data.externalModel, false);
  assert.equal(data.remoteTranslationApi, false);
  assert.ok(data.tools.includes('translate'));
});

test('agent endpoint executes a local plain-language translation task', async () => {
  const response = await post('/api/agent', { action: 'command', command: 'say thank you in Tamil' });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.intent, 'translate');
  assert.match(data.answer, /நன்றி/);
  assert.ok(data.plan.length > 0);
});

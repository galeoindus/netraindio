import { test } from 'node:test';
import assert from 'node:assert/strict';

import { translate, lookup } from '../src/translate/engine.js';
import { understand } from '../src/translate/understand.js';
import { identify } from '../src/nlp/identify.js';
import { createApp, handleApi } from '../src/server.js';

// Five of the six packs that shipped as templates now carry sourced vocabulary;
// Kashmiri is the one still waiting for a contributor.
const TEMPLATES = ['ks'];

/* ── empty and degenerate input ─────────────────────────────── */

test('empty and whitespace-only input fail without throwing', () => {
  for (const input of ['', '   ', '\n\t ', '\u200b\u200c']) {
    const result = translate(input, { to: 'hi' });
    assert.equal(result.ok, false, JSON.stringify(input));
    assert.ok(result.error);
  }
});

test('punctuation-only input round-trips as punctuation', () => {
  const result = translate('...', { to: 'hi' });
  assert.equal(result.ok, true);
  assert.equal(result.total, 0);
  assert.equal(result.output, '...');
});

test('digits the pack does not name pass through unchanged', () => {
  const result = translate('12345', { to: 'hi' });
  assert.equal(result.ok, true);
  assert.equal(result.output, '12345');
});

test('a word repeated 300 times is still one pass', () => {
  const result = translate('water '.repeat(300), { to: 'hi' });
  assert.equal(result.ok, true);
  assert.equal(result.coverage, 1);
  assert.equal(result.unknown.length, 0);
});

/* ── scripts and direction ──────────────────────────────────── */

test('mixed-script input keeps the foreign word and translates the rest', () => {
  const result = translate('hello தண்ணீர்', { to: 'hi' });
  assert.equal(result.ok, true);
  assert.match(result.output, /पानी/);
  assert.ok(result.unknown.some((word) => word.surface === 'hello'));
});

test('an RTL target is marked as RTL and uses the Arabic question mark', () => {
  const result = translate('water?', { to: 'ur' });
  assert.equal(result.target.direction, 'rtl');
  assert.equal(result.output, 'پانی؟');
});

test('one character is enough for a single-script language', () => {
  const guess = identify('அ');
  assert.equal(guess.code, 'ta');
  assert.equal(guess.method, 'script');
});

test('digits alone identify as nothing in particular, honestly', () => {
  const guess = identify('12345');
  assert.equal(guess.code, 'en');
  assert.equal(guess.method, 'no-pack-for-script');
  assert.ok(guess.confidence <= 0.3);
});

/* ── template packs ─────────────────────────────────────────── */

test('every template pack answers without pretending', () => {
  for (const code of TEMPLATES) {
    const result = translate('water', { to: code });
    assert.equal(result.ok, true, code);
    assert.equal(result.coverage, 0, code);
    assert.equal(result.output, 'water', code);
    assert.ok(result.notes.some((note) => /template pack/.test(note)), code);
  }
});

/* ── unknown ground ─────────────────────────────────────────── */

test('text the engine cannot identify still translates to something honest', () => {
  const result = translate('zzzqqq', { to: 'hi' });
  assert.equal(result.ok, true);
  assert.equal(result.coverage, 0);
  assert.equal(result.unknown.length, 1);
});

test('a lookup miss says so instead of returning an empty form', () => {
  const result = lookup('zzzqqq');
  assert.equal(result.ok, false);
});

/* ── the ask layer on hostile input ─────────────────────────── */

test('hostile and half-finished questions get an answer, never an exception', () => {
  const inputs = [
    '',
    '😀😀😀',
    'translate',
    'in Tamil',
    '""',
    'x'.repeat(600),
    '???',
    'तमिल',
    'translate "" to Hindi',
  ];
  for (const input of inputs) {
    const answer = understand(input);
    assert.ok(typeof answer.intent === 'string' && answer.intent.length > 0, JSON.stringify(input));
    assert.equal(typeof answer.reply, 'string');
    assert.ok(Array.isArray(answer.trace));
  }
});

test('a bare "translate" asks which target rather than guessing', () => {
  const answer = understand('translate');
  assert.equal(answer.intent, 'translate');
  assert.equal(answer.data.needsTarget, true);
});

/* ── HTTP boundaries ────────────────────────────────────────── */

const app = createApp();

function post(path, raw, headers = { 'content-type': 'application/json' }) {
  return handleApi(
    new Request(`https://netraindio.test${path}`, { method: 'POST', headers, body: raw }),
    app,
  );
}

test('malformed JSON is a 400, not a crash', async () => {
  const response = await post('/api/translate', '{"text": "water", ');
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /JSON/);
});

test('a GET to a POST-only route is a 405', async () => {
  assert.equal((await handleApi(new Request('https://netraindio.test/api/ask'), app)).status, 405);
});

test('an unknown target is refused with the code the user sent', async () => {
  const response = await post('/api/translate', JSON.stringify({ text: 'water', to: 'zz' }));
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /"zz"/);
});

test('an oversized body is truncated, not rejected or buffered forever', async () => {
  const response = await post('/api/translate', JSON.stringify({ text: 'water '.repeat(1000), to: 'hi' }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.ok(data.input.length <= 2000);
});

test('a traversal-shaped language code cannot escape the registry', async () => {
  const response = await handleApi(
    new Request('https://netraindio.test/api/language/..%2F..%2Fetc%2Fpasswd'),
    app,
  );
  assert.equal(response.status, 404);
});

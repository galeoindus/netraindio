/**
 * Regressions from the defect audit. Each test names the defect it pins down, so a
 * future change that reintroduces one fails here instead of in a user's hands.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { translate } from '../src/translate/engine.js';
import { understand } from '../src/translate/understand.js';
import { identify } from '../src/nlp/identify.js';
import { tokenize } from '../src/nlp/text.js';
import { createApp, handleApi } from '../src/server.js';

test('the verb lands inside its clause, before the full stop', () => {
  const one = translate('I eat rice.', { from: 'en', to: 'hi' });
  assert.ok(one.output.endsWith('।'), one.output);
  assert.ok(one.output.indexOf('खाता') < one.output.indexOf('।'), one.output);

  const two = translate('I eat rice. He drinks water.', { from: 'en', to: 'hi' });
  const clauses = two.output.split('।').filter((part) => part.trim());
  assert.equal(clauses.length, 2, two.output);
  assert.match(clauses[0], /खाता हूँ/, 'first clause keeps its own verb');
  assert.match(clauses[1], /पीता है/, 'second clause keeps its own verb');
});

test('a one-word phrase is reachable, not shadowed by the word list', () => {
  const result = translate('welcome', { to: 'hi' });
  assert.equal(result.output, 'स्वागत है');
  assert.equal(result.coverage, 1);
});

test('a decimal number survives the danda rule intact', () => {
  assert.equal(translate('3.5', { to: 'hi' }).output, '3.5');
  assert.equal(tokenize('3.5')[0].type, 'number');
  assert.equal(tokenize('3.5').length, 1);
});

test('-s plurals are not mistaken for -es plurals', () => {
  assert.equal(translate('eyes', { to: 'hi' }).output, 'आँख');
  assert.equal(translate('names', { to: 'hi' }).output, 'नाम');
});

test('a digit is carried exactly, and a spelled-out number still needs a form', () => {
  // A numeral is a do-not-translate span, the way every production engine treats it:
  // "2024" is checked by a reader, so it is never re-written as a word.
  const digits = translate('2024', { to: 'hi' });
  assert.equal(digits.output, '2024');
  assert.equal(digits.coverage, 1);
  assert.equal(digits.unknown.length, 0);

  // A number the writer spelled out is vocabulary, and a pack without it says so.
  const words = translate('seventeen', { to: 'doi', numerals: 'words' });
  assert.equal(words.output, 'seventeen');
  assert.equal(words.unknown.length, 1);
});

test('a Devanagari greeting is a greeting, not a fallback', () => {
  assert.equal(understand('नमस्ते').intent, 'greeting');
  assert.equal(understand('नमस्कार').intent, 'greeting');
});

test('a Devanagari help question reaches the help answer', () => {
  assert.equal(understand('क्या कर सकते हो').intent, 'help');
});

test('"the word water" is stripped, not translated as content', () => {
  const answer = understand('translate the word water into Tamil');
  assert.equal(answer.intent, 'translate');
  assert.equal(answer.translation.output, 'தண்ணீர்');
});

test('a three-way tie does not report high confidence', () => {
  const guess = identify('ते');
  assert.ok(guess.confidence < 0.8, `confidence ${guess.confidence}`);
});

/* ── HTTP hardening ─────────────────────────────────────────── */

test('an oversized body is refused with 413 before it is parsed', async () => {
  const app = createApp();
  const response = await handleApi(
    new Request('https://netraindio.test/api/translate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'x'.repeat(70_000), to: 'hi' }),
    }),
    app,
  );
  assert.equal(response.status, 413);
});

test('truncated input is declared in the notes', async () => {
  const app = createApp();
  const response = await handleApi(
    new Request('https://netraindio.test/api/translate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'water '.repeat(400), to: 'hi' }),
    }),
    app,
  );
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.ok(data.notes.some((note) => /cut to 2000 characters/.test(note)), JSON.stringify(data.notes));
});

test('the rate limit counts the platform header, not a client-supplied one', async () => {
  const app = createApp();
  let last = 200;
  for (let i = 0; i < 61; i += 1) {
    const response = await handleApi(
      new Request('https://netraindio.test/api/health', {
        // A rotating x-forwarded-for must not buy extra requests.
        headers: { 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': `10.0.0.${i}` },
      }),
      app,
    );
    last = response.status;
  }
  assert.equal(last, 429);
});

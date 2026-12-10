/**
 * The corpus tests: what the expanded vocabulary promises.
 *
 * Each block pins one thing a reader would notice if it broke — a new word that does
 * not translate, a number that stops at ten, a link that gets translated, a phrase
 * that only works in Hindi.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { translate, lookup } from '../src/translate/engine.js';
import { getPack, coreConcepts } from '../src/languages/registry.js';

/* ── the vocabulary really grew ────────────────────────────── */

test('the core tier is the promise, and it is small on purpose', () => {
  assert.equal(coreConcepts.length, 86);
  const pack = getPack('hi');
  assert.equal(coreConcepts.filter((id) => !pack.lexicon[id]).length, 0);
});

test('an extended word translates in the core packs', () => {
  const cases = [
    ['rice', 'hi', 'चावल'],
    ['salt', 'bn', 'লবণ'],
    ['mountain', 'ta', 'மலை'],
    ['cat', 'te', 'పిల్లి'],
    ['elephant', 'kn', 'ಆನೆ'],
    ['rainbow-sky', 'en', null],
    ['red', 'ml', 'ചുവപ്പ്'],
    ['doctor', 'gu', 'ડૉક્ટર'],
    ['mango', 'pa', 'ਅੰਬ'],
    ['river', 'ur', 'دریا'],
    ['today', 'or', 'ଆଜି'],
    ['mother', 'as', 'মা'],
  ];
  for (const [word, to, expected] of cases) {
    if (!expected) continue;
    const result = translate(word, { to });
    assert.equal(result.output, expected, `${word} → ${to}: ${result.output}`);
  }
});

test('a verb added to the table conjugates nothing but is found', () => {
  assert.equal(translate('wash', { to: 'hi' }).output, 'धोना');
  assert.equal(translate('washing', { to: 'hi' }).output, 'धोना');
  assert.equal(translate('teach', { to: 'ta' }).output, 'கற்பி');
});

test('numbers run past ten', () => {
  // Digits stay digits by default; a caller who wants the target's number words asks
  // for them, and a number the writer spelled out is always read as vocabulary.
  assert.equal(translate('15', { to: 'hi', numerals: 'words' }).output, 'पंद्रह');
  assert.equal(translate('50', { to: 'ta', numerals: 'words' }).output, 'ஐம்பது');
  assert.equal(translate('100', { to: 'bn', numerals: 'words' }).output, 'একশো');
  assert.equal(translate('seventeen', { to: 'kn' }).output, 'ಹದಿನೇಳು');
  assert.equal(translate('15', { to: 'hi' }).output, '15');
});

test('a phrase is one unit, not four words', () => {
  const result = translate('nice to meet you', { to: 'ta' });
  assert.equal(result.total, 1);
  assert.equal(result.output, 'உங்களை சந்தித்ததில் மகிழ்ச்சி');
});

test('every core pack carries all 29 phrases, plus the multi-word concepts', () => {
  for (const code of ['hi', 'bn', 'mr', 'ta', 'te', 'kn', 'ml', 'gu', 'pa', 'or', 'ur', 'ne']) {
    // A concept whose form is more than one word ("बंद करना", "how many") is matched
    // as a phrase too, so the count is 29 plus those. It can never be fewer.
    assert.ok(Object.keys(getPack(code).phrases).length >= 29, code);
  }
});

/* ── do-not-translate spans ────────────────────────────────── */

test('a link is never translated', () => {
  const result = translate('visit https://netraindio.example today', { to: 'hi' });
  assert.ok(result.output.includes('https://netraindio.example'), result.output);
  assert.deepEqual(result.protected, ['https://netraindio.example']);
});

test('an email address survives intact', () => {
  const result = translate('mail bhola@example.com', { to: 'ta' });
  assert.ok(result.output.includes('bhola@example.com'), result.output);
});

test('a price keeps its symbol and its digits', () => {
  const result = translate('it costs ₹500', { to: 'hi' });
  assert.ok(result.output.includes('₹500'), result.output);
  assert.equal(result.protected.length, 1);
});

test('a percentage and a clock time are held, not parsed as words', () => {
  const percent = translate('about 40% of people', { to: 'hi' });
  assert.ok(percent.output.includes('40%'), percent.output);
  const time = translate('meet at 10:30', { to: 'hi' });
  assert.ok(time.output.includes('10:30'), time.output);
});

test('a held span is not reported as a missing word', () => {
  const result = translate('open https://x.example', { to: 'hi' });
  const surfaces = result.unknown.map((word) => word.surface);
  assert.ok(!surfaces.some((word) => word.includes('http')), JSON.stringify(surfaces));
});

/* ── unknown words now suggest a readable form ─────────────── */

test('an unknown word carries a transliteration instead of a dead end', () => {
  const result = translate('blockchain', { to: 'hi' });
  assert.equal(result.unknown.length, 1);
  assert.ok(result.unknown[0].suggestion, 'expected a suggestion');
  assert.match(result.unknown[0].suggestion, /[\u0900-\u097F]/);
});

/* ── names at scale ────────────────────────────────────────── */

test('a name added with the expanded gazetteer travels', () => {
  const result = translate('Aditya is my friend', { to: 'ta' });
  assert.ok(result.names.some((name) => name.surface === 'Aditya'));
  assert.ok(result.output.includes('ஆதித்ய'), result.output);
});

test('an Indian state is a name, not a common word', () => {
  const result = translate('Maharashtra is big', { to: 'hi' });
  assert.ok(result.output.startsWith('महाराष्ट्र'), result.output);
});

test('a country with a native name uses it', () => {
  assert.equal(lookup('Pakistan', { to: 'ta' }).rows[0].form, 'பாகிஸ்தான்');
  assert.equal(lookup('Nepal', { to: 'hi' }).rows[0].form, 'नेपाल');
});

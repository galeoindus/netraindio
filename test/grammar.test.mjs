/**
 * Grammar is what makes a translated sentence read as a sentence. These tests pin
 * the copula and the case marker — the two places where a word list alone produced
 * "मैं नाम Bhola होना" instead of "मेरा नाम भोला है".
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { translate } from '../src/translate/engine.js';
import { getPack } from '../src/languages/registry.js';
import { applyGrammar, grammarOf, roleOf, placeMarker } from '../src/translate/grammar.js';

/* ── the copula ────────────────────────────────────────────── */

test('a nominal predicate takes the target copula, at the end', () => {
  assert.equal(translate('Delhi is a city', { to: 'hi' }).output, 'दिल्ली शहर है');
  assert.equal(translate('the sun is hot', { to: 'bn' }).output, 'সূর্য গরম');
});

test('a language with no copula writes none', () => {
  for (const code of ['ta', 'te', 'kn', 'ml']) {
    const result = translate('the sun is hot', { to: code });
    assert.ok(!/[ ](is|है)$/.test(result.output), `${code}: ${result.output}`);
    assert.equal(grammarOf(getPack(code)).copula, '');
  }
});

test('"is" before a main verb is an auxiliary and is dropped', () => {
  const result = translate('I am going to school', { to: 'hi' });
  // A place you go to is written bare in the Hindi family, and the verb agrees.
  assert.equal(result.output, 'मैं स्कूल जा रहा हूँ');
  assert.ok(!result.output.includes('है'), result.output);
});

test('the dictionary form of "to be" never leaks into a copula slot', () => {
  const result = translate('my name is Bhola', { to: 'hi' });
  assert.ok(!result.output.includes('होना'), result.output);
  assert.ok(result.output.endsWith('है'), result.output);
});

/* ── case markers ──────────────────────────────────────────── */

test('a preposition becomes the target marker, after the noun', () => {
  const result = translate('I go to school', { to: 'hi' });
  assert.equal(result.output, 'मैं स्कूल जाता हूँ');
  // The marker still appears for a recipient, where the dative belongs.
  assert.equal(translate('water for my friend', { to: 'hi' }).output, 'पानी मेरा मित्र के लिए');
});

test('an agglutinative target writes the marker onto the word', () => {
  const result = translate('I go to school', { to: 'ta' });
  assert.ok(result.output.includes('பள்ளிக்கு'), result.output);
});

test('an SVO target keeps the marker in front', () => {
  const result = translate('पानी', { from: 'hi', to: 'en' });
  assert.equal(result.ok, true);
  assert.equal(placeMarker('school', 'dat', getPack('en')), 'to school');
});

test('"to" before a verb is an infinitive marker, not a case marker', () => {
  const result = translate('I want to go', { to: 'hi' });
  assert.ok(!result.output.includes('को'), result.output);
});

test('roles are read from the English preposition', () => {
  assert.equal(roleOf('to'), 'dat');
  assert.equal(roleOf('in'), 'loc');
  assert.equal(roleOf('from'), 'abl');
  assert.equal(roleOf('with'), 'com');
  assert.equal(roleOf('for'), 'ben');
  assert.equal(roleOf('because'), null);
});

test('a language without a grammar table says so instead of guessing', () => {
  const units = [
    { kind: 'concept', id: 'water', pos: 'noun', surface: 'water' },
    { kind: 'prep', role: 'dat', surface: 'to' },
  ];
  const result = applyGrammar(units, getPack('sat'));
  assert.ok(result.note, 'expected a note');
  assert.equal(result.markers, 0);
});

/* ── word order, both directions ───────────────────────────── */

test('a verb-final source moves its verb out of the end for English', () => {
  const result = translate('मैं किताब पढ़ना', { from: 'hi', to: 'en' });
  assert.equal(result.output, 'I read book');
});

test('a Hindi copula sentence reads in English order', () => {
  const result = translate('मेरा नाम भोला है', { from: 'hi', to: 'en' });
  assert.match(result.output, /^my name is/i, result.output);
});

test('the grammar step is visible in the trace', () => {
  const result = translate('my name is Bhola', { to: 'hi' });
  const step = result.trace.find((entry) => entry.step === 'grammar');
  assert.ok(step, 'no grammar step');
  assert.match(step.detail, /copula written/);
});

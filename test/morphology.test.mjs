/**
 * test/morphology.test.mjs — a verb comes out as a verb.
 *
 * Before 4.6 every target wrote the dictionary form: "I read a book" was
 * "मैं किताब पढ़ना". Each case below is a sentence whose translation was wrong for that
 * reason, in a language the morphology table covers. The forms are the everyday ones a
 * speaker of each language would write, not a generated pattern.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../src/translate/engine.js';
import { inflectVerb, inflects, subjectOf } from '../src/translate/morphology.js';
import { getPack } from '../src/languages/registry.js';

const say = (text, to) => translate(text, { from: 'en', to }).output;

test('the languages with a morphology table are the six that were written', () => {
  for (const code of ['hi', 'ur', 'pa', 'mr', 'bn', 'ne']) assert.ok(inflects(code), code);
  for (const code of ['ta', 'te', 'kn', 'ml', 'gu', 'en']) assert.equal(inflects(code), false, code);
});

test('Hindi present tense agrees with its subject', () => {
  assert.equal(say('I go to school', 'hi'), 'मैं स्कूल जाता हूँ');
  assert.equal(say('we eat food', 'hi'), 'हम खाना खाते हैं');
  assert.equal(say('she reads a book', 'hi'), 'वह किताब पढ़ती है');
  assert.equal(say('he drinks water', 'hi'), 'वह पानी पीता है');
  assert.equal(say('they speak Hindi', 'hi'), 'वे हिंदी बोलते हैं');
});

test('Hindi progressive is written where the source was progressive', () => {
  assert.equal(say('I am going to school', 'hi'), 'मैं स्कूल जा रहा हूँ');
  assert.equal(say('she is reading a book', 'hi'), 'वह किताब पढ़ रही है');
});

test('the copula agrees too, so "I am happy" is not मैं खुश है', () => {
  assert.equal(say('I am happy', 'hi'), 'मैं खुश हूँ');
  assert.equal(say('we are happy', 'hi'), 'हम खुश हैं');
  assert.equal(say('she is happy', 'hi'), 'वह खुश है');
});

test('the other five languages conjugate their own way', () => {
  assert.equal(say('I read a book', 'ur'), 'میں کتاب پڑھتا ہوں');
  assert.equal(say('I go to school', 'pa'), 'ਮੈਂ ਸਕੂਲ ਜਾਂਦਾ ਹਾਂ');
  assert.equal(say('I read a book', 'mr'), 'मी पुस्तक वाचतो');
  assert.equal(say('I read a book', 'bn'), 'আমি বই পড়ি');
  assert.equal(say('I go home', 'ne'), 'म घर जान्छु');
});

test('a progressive with a vowel stem takes the vowel form', () => {
  // Bengali যাওয়া → যাচ্ছি, not যাইচ্ছি; Nepali जानु → जाँदै छु, not जान्छु.
  assert.equal(say('I am eating rice', 'bn'), 'আমি ভাত খাচ্ছি');
  assert.equal(say('I am going home', 'ne'), 'म घर जाँदै छु');
});

test('a clause with no subject is left in its dictionary form', () => {
  // "for your help" has no subject: conjugating it would invent a person.
  const result = translate('Thank you very much for your help', { to: 'hi', from: 'en' });
  assert.ok(result.output.includes('करना'), result.output);
});

test('an imperative is not conjugated as a statement', () => {
  assert.equal(say('come here', 'hi'), 'यहाँ आना');
  const result = translate('come here', { to: 'hi', from: 'en' });
  assert.ok(result.notes.some((note) => /imperative/.test(note)), result.notes.join(' | '));
});

test('a language without a table keeps the dictionary form and says so', () => {
  const result = translate('I read a book', { to: 'ta', from: 'en' });
  assert.equal(result.output, 'நான் புத்தகம் படி');
  assert.ok(result.notes.some((note) => /no verb morphology table/.test(note)), result.notes.join(' | '));
});

test('a verb the table cannot reach is reported, not guessed', () => {
  // Nepali पिउनु has an irregular stem, so it is listed under `skip`.
  const form = inflectVerb(getPack('ne').lexicon.drink, { person: '1s', gender: 'm', aspect: 'present', id: 'drink' }, 'ne');
  assert.equal(form, null);
});

test('the subject of a clause is the pronoun, not the first noun', () => {
  const units = [
    { kind: 'concept', id: 'book', pos: 'noun' },
    { kind: 'concept', id: 'she', pos: 'pron' },
  ];
  assert.deepEqual(subjectOf(units), { person: '3s', gender: 'f' });
});

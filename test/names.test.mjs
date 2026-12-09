/**
 * Names are the one thing a concept-space translator breaks in a way a reader sees
 * at once: a person's name left in Latin script, or worse, translated as a common
 * word. Every test here pins one half of that guarantee.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { translate, lookup, analyse } from '../src/translate/engine.js';
import { getPack } from '../src/languages/registry.js';
import { transliterate, toRoman, toScript } from '../src/nlp/translit.js';
import { knownName, nameInScript } from '../src/nlp/names.js';

/* ── the defect: a name was left in Latin script ───────────── */

test('a name is written in the target script, never left in Latin', () => {
  const result = translate('my name is Bhola', { to: 'hi' });
  assert.equal(result.output, 'मेरा नाम भोला है');
  assert.equal(result.names.length, 1);
  assert.equal(result.names[0].form, 'भोला');
  assert.equal(result.coverage, 1);
});

test('the same name travels to every script', () => {
  const expected = {
    hi: 'भोला', bn: 'ভোলা', ta: 'போலா', te: 'భోలా', kn: 'ಭೋಲಾ',
    ml: 'ഭോലാ', gu: 'ભોલા', pa: 'ਭੋਲਾ', ur: 'بھولا', or: 'ଭୋଲା',
  };
  for (const [code, form] of Object.entries(expected)) {
    const result = translate('Bhola', { to: code });
    assert.equal(result.output, form, `${code}: ${result.output}`);
  }
});

test('a name inside a sentence is a name, not the word it resembles', () => {
  const result = translate('Grace is my friend', { to: 'hi' });
  assert.match(result.output, /ग्र/);
  assert.ok(result.names.some((name) => name.surface === 'Grace'));
  assert.ok(!result.output.includes('Grace'), result.output);
});

test('a name is never counted as a missing word', () => {
  const result = translate('Rahul is my friend', { to: 'ta' });
  assert.equal(result.unknown.length, 0, JSON.stringify(result.unknown));
  // The gazetteer carries the Tamil form of the name: ராகுல், not a letter-by-letter ராஹுல்.
  assert.ok(result.output.includes('ராகுல்'), result.output);
});

/* ── the second half: possessives were folded into pronouns ── */

test('"my" is a possessive, not "I"', () => {
  const result = translate('my name', { to: 'hi' });
  assert.equal(result.output, 'मेरा नाम');
  assert.notEqual(result.output, 'मैं नाम');
});

test('every possessive reaches its own concept', () => {
  const cases = [
    ['my house', 'hi', 'मेरा घर'],
    ['your house', 'hi', 'तुम्हारा घर'],
    ['our house', 'hi', 'हमारा घर'],
    ['their house', 'hi', 'उनका घर'],
    ['her name', 'hi', 'उसकी नाम'],
  ];
  for (const [text, to, expected] of cases) {
    assert.equal(translate(text, { to }).output, expected, text);
  }
});

test('negation is its own word, not "no"', () => {
  const unit = analyse('not', getPack('en'))[0];
  assert.equal(unit.id, 'not');
  assert.equal(translate('not', { to: 'hi' }).output, 'नहीं');
});

/* ── the gazetteer ─────────────────────────────────────────── */

test('a place with a native name uses it, not a transliteration', () => {
  const result = translate('India is beautiful', { to: 'hi' });
  assert.ok(result.output.startsWith('भारत'), result.output);
  assert.ok(!result.output.includes('इंडिया'), result.output);
});

test('a place is found in every script it ships in', () => {
  const forms = { hi: 'भारत', bn: 'ভারত', ta: 'இந்தியா', te: 'భారతదేశం', kn: 'ಭಾರತ' };
  for (const [code, form] of Object.entries(forms)) {
    assert.equal(nameInScript('India', 'bhaarata', getPack(code).script, code).form, form, code);
  }
});

test('a name is recognised from its native form as well as its roman one', () => {
  assert.ok(knownName('भारत'));
  assert.ok(knownName('bhaarata'));
  assert.ok(knownName('india'));
});

test('a dictionary lookup on a name answers with its forms', () => {
  const result = lookup('Bhola', { to: 'ta' });
  assert.equal(result.ok, true);
  assert.equal(result.concept, null);
  assert.equal(result.name, 'bholaa');
  assert.equal(result.rows[0].form, 'போலா');
});

/* ── transliteration itself ────────────────────────────────── */

test('roman → script keeps long vowels and clusters', () => {
  assert.equal(toScript('bholaa', 'Deva'), 'भोला');
  assert.equal(toScript('kumaara', 'Deva'), 'कुमार');
  assert.equal(toScript('priyaa', 'Deva'), 'प्रिया');
  assert.equal(toScript('lakSmii', 'Deva'), 'लक्ष्मी');
});

test('script → roman reads a name back out', () => {
  assert.equal(toRoman('भोला', 'Deva'), 'bholaa');
  assert.equal(toRoman('குமார்', 'Taml'), 'kumaar');
});

test('a name can travel Indic → Indic without an English hop', () => {
  const result = translate('मेरा नाम भोला है', { from: 'hi', to: 'ta' });
  assert.ok(result.output.includes('போலா'), result.output);
  assert.ok(result.output.includes('என்'), result.output);
});

test('an unknown Latin word is not invented into a name when it is ordinary text', () => {
  const result = translate('blockchain', { to: 'hi' });
  assert.equal(result.output, 'blockchain');
  assert.equal(result.unknown.length, 1);
});

test('a name keeps its sound even where the script has fewer sounds', () => {
  // Tamil has no aspirates: bh is written ப.
  assert.equal(transliterate('bholaa', 'Latn', 'Taml'), 'போலா');
  assert.equal(transliterate('bholaa', 'Latn', 'Guru'), 'ਭੋਲਾ');
});

/**
 * test/matrix.test.mjs — every language talks to every other language.
 *
 * The promise of the concept space is that any pack can read any other pack's word
 * for a concept. That promise is only true if it is tested pair by pair, so this
 * file walks the whole matrix: 29 populated packs, every ordered pair, a spread of
 * concepts through the table. A homograph is not a failure — वह is he, she and that
 * — but a word that comes back untranslated, or as the wrong concept's form, is.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../src/translate/engine.js';
import { identify } from '../src/nlp/identify.js';
import { PACKS, PACK_CODES } from '../src/languages/packs.generated.js';

const active = PACK_CODES.filter(
  (code) => PACKS[code].status !== 'template' && Object.keys(PACKS[code].lexicon ?? {}).length > 0,
);

/** Every surface form a pack uses for a concept, so a homograph is not called wrong. */
function sensesOf(code) {
  const map = new Map();
  for (const [concept, surface] of Object.entries(PACKS[code].lexicon ?? {})) {
    if (!map.has(surface)) map.set(surface, []);
    map.get(surface).push(concept);
  }
  return map;
}
const SENSES = new Map(active.map((code) => [code, sensesOf(code)]));

test('the matrix covers every populated pack', () => {
  assert.equal(active.length, 29, `expected 29 populated packs, saw ${active.length}`);
});

test('every ordered pair translates a spread of concepts exactly', () => {
  const failures = [];
  let checked = 0;
  for (const from of active) {
    for (const to of active) {
      if (from === to) continue;
      const source = PACKS[from];
      const target = PACKS[to];
      const entries = Object.entries(source.lexicon ?? {});
      // A stride keeps the run short while still touching the whole table.
      for (let index = 0; index < entries.length; index += 11) {
        const [concept, form] = entries[index];
        const expected = target.lexicon?.[concept];
        if (!expected) continue;
        checked += 1;
        const result = translate(form, { from, to });
        const got = String(result.output ?? '').trim();
        if (got === expected) continue;
        const senses = SENSES.get(from).get(form) ?? [concept];
        const acceptable = new Set(senses.map((sense) => target.lexicon?.[sense]).filter(Boolean));
        if (acceptable.has(got)) continue;
        failures.push(`${from}->${to} "${form}" (${concept}) expected "${expected}" got "${got}" coverage=${result.coverage}`);
      }
    }
  }
  assert.ok(checked > 8000, `only ${checked} pairs were checked`);
  assert.deepEqual(failures.slice(0, 10), []);
});

test('a multi-word concept travels as one unit, not as two guesses', () => {
  // Hindi "बंद करना" (close) is one entry; split into "बंद" + "करना" it became two
  // unknowns and the sentence fell apart.
  assert.equal(translate('बंद करना', { from: 'hi', to: 'en' }).output, 'close');
  assert.equal(translate('how many', { from: 'en', to: 'hi' }).output, 'कितना');
  assert.equal(translate('por favor', { from: 'es', to: 'en' }).output, 'please');
  assert.equal(translate('براہ کرم', { from: 'ur', to: 'en' }).output, 'please');
});

test('an apostrophe inside a word is part of the word', () => {
  // Assamese ক’ব, ল’ৰা, ম’হ: the ʼ is a letter, not a separator.
  assert.equal(translate('ক’ব', { from: 'as', to: 'en' }).output, 'speak');
  assert.equal(translate('ল’ৰা', { from: 'as', to: 'en' }).output, 'boy');
});

test('source and target the same pack is a pass-through, not a failure', () => {
  const result = translate('good morning my friend', { from: 'en', to: 'en' });
  assert.equal(result.ok, true);
  assert.equal(result.sameLanguage, true);
  assert.equal(result.output, 'good morning my friend');
  assert.equal(result.coverage, 1);
});

test('a source that cannot read the text suggests the one that can', () => {
  const result = translate('শুভ ৰাতিপুৱা মোৰ বন্ধু', { from: 'en', to: 'hi' });
  assert.ok(result.suggestion, 'no suggestion was offered');
  assert.equal(result.suggestion.code, 'as');
  // And auto-detection alone already reads it correctly.
  assert.equal(translate('শুভ ৰাতিপুৱা মোৰ বন্ধু', { to: 'en' }).output, 'good morning my friend');
});

test('detection separates the languages that share a script', () => {
  const cases = [
    ['Hola amigo mío, ¿cómo estás?', 'es'],
    ['Bonjour mon ami, comment allez-vous?', 'fr'],
    ['Guten Morgen, wie geht es dir?', 'de'],
    ['Buongiorno, come stai?', 'it'],
    ['Bom dia, como você está?', 'pt'],
    ['Merhaba, nasılsın?', 'tr'],
    ['Selamat pagi, apa kabar?', 'id'],
    ['আমি ভাত খাই', 'bn'],
    ['শুভ ৰাতিপুৱা মোৰ বন্ধু', 'as'],
    ['आप कैसे हैं', 'hi'],
    ['こんにちは、元気ですか', 'ja'],
    ['你好，你怎么样？', 'zh'],
    ['안녕하세요 어떻게 지내세요', 'ko'],
    ['Привет, как дела?', 'ru'],
  ];
  const wrong = [];
  for (const [text, expected] of cases) {
    const guess = identify(text);
    if (guess.code !== expected) wrong.push(`${JSON.stringify(text)} → ${guess.code} (expected ${expected})`);
  }
  assert.deepEqual(wrong, []);
});

test('short text is never reported as a confident call', () => {
  for (const text of ['ते', 'de', 'no', 'a']) {
    const guess = identify(text);
    assert.ok(guess.confidence < 0.8, `${text} reported ${guess.confidence}`);
  }
});

test('a name keeps its sound through three scripts', () => {
  const pairs = [
    ['राहुल', 'hi', 'ta', 'ராகுல்'],
    ['ராகுல்', 'ta', 'hi', 'राहुल'],
    ['Rahul', 'en', 'bn', 'রাহুল'],
    ['Rahul', 'en', 'ur', 'راہول'],
    ['Krishna', 'en', 'ta', 'கிருஷ்ணா'],
    ['Gandhi', 'en', 'ml', 'ഗാന്ധി'],
    ['लंदन', 'hi', 'en', 'London'],
  ];
  const wrong = [];
  for (const [text, from, to, expected] of pairs) {
    const got = translate(text, { from, to }).output;
    if (got !== expected) wrong.push(`${from}->${to} ${text} → ${got} (expected ${expected})`);
  }
  assert.deepEqual(wrong, []);
});

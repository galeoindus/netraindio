/**
 * test/quality.test.mjs — the defects a reader notices first.
 *
 * Each test here failed on the commit before it: a name written as ग्रके, a word that
 * vanished from the output, a numeral spelled out as a word, "is" written twice. They
 * are grouped so a later change can see what the engine is now promising.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translate, analyse } from '../src/translate/engine.js';
import { getPack, listLanguages, PACKS } from '../src/languages/registry.js';
import { englishToRoman, looksEnglish, nameRoman } from '../src/nlp/english.js';
import { transliterate } from '../src/nlp/translit.js';

/* ── names ─────────────────────────────────────────────────── */

test('an English name keeps its sound, not its spelling', () => {
  // "Grace" used to come out as ग्रके: the "c" read as क and the silent "e" written े.
  assert.equal(transliterate('Grace', 'Latn', 'Deva'), 'ग्रेस');
  assert.equal(transliterate('Michael', 'Latn', 'Deva'), 'मिचेल');
  assert.equal(transliterate('Sarah', 'Latn', 'Deva'), 'सारा');
  assert.equal(translate('My name is Grace', { to: 'hi', from: 'en' }).output, 'मेरा नाम ग्रेस है');
});

test('an Indic name keeps the reading its own spelling needs', () => {
  assert.equal(transliterate('Bhola', 'Latn', 'Deva'), 'भोला');
  // The rule set reads the spelling; the gazetteer corrects a name it knows, which is
  // why "Rahul is my friend" still comes out राहुल in a sentence.
  assert.equal(transliterate('Rahul', 'Latn', 'Deva'), 'रहुल');
  assert.equal(translate('Rahul is my friend', { to: 'hi', from: 'en' }).output, 'राहुल मेरा मित्र है');
  assert.equal(transliterate('Kumar', 'Latn', 'Deva'), 'कुमर');
  assert.equal(translate('Kumar is my friend', { to: 'hi', from: 'en' }).output, 'कुमार मेरा मित्र है');
  // A retroflex mark in the roman scheme is not an English capital: it survives.
  assert.equal(nameRoman('mahaaraaStra'), 'mahaaraaStra');
});

test('the gazetteer still wins over the rule set', () => {
  const result = translate('I live in Paris', { to: 'hi', from: 'en' });
  assert.ok(result.output.includes('पेरिस'), result.output);
  assert.equal(result.names[0].method, 'native');
});

test('an English spelling is read as sound, not as roman letters', () => {
  assert.equal(looksEnglish('grace'), true);
  assert.equal(looksEnglish('bhola'), false);
  assert.equal(englishToRoman('grace'), 'gres');
  assert.equal(englishToRoman('peter'), 'piiter');
});

/* ── nothing silently disappears ───────────────────────────── */

const SENTENCES = [
  'the meeting is at 11 am tomorrow',
  'Thank you very much for your help',
  'I am going to school',
  'Grace is my friend and she is happy',
  'the blockchain is new',
];

test('every content word of the source is in the output or in the unknown list', () => {
  for (const sentence of SENTENCES) {
    const result = translate(sentence, { to: 'hi', from: 'en' });
    const units = analyse(sentence, getPack('en'))
      .filter((unit) => !['punct', 'filler'].includes(unit.kind));
    const known = new Set(result.unknown.map((row) => row.surface));
    for (const unit of units) {
      if (unit.kind === 'prep' || unit.kind === 'particle' || unit.kind === 'copula') continue; // grammar, not a word
      if (unit.kind === 'verbatim') continue;
      const surface = unit.surface ?? unit.en ?? unit.id;
      const target = unit.kind === 'concept'
        ? getPack('hi').lexicon[unit.id]
        : unit.kind === 'phrase'
          ? getPack('hi').phrases[unit.en]
          : null;
      // A verb comes out conjugated (जाना → जा रहा हूँ), so the stem is what survives.
      const stem = unit.pos === 'verb' && target ? target.slice(0, Math.max(2, target.length - 2)) : null;
      const present = result.output.includes(surface)
        || (target && result.output.includes(target))
        || (stem && result.output.includes(stem))
        || known.has(surface)
        || result.names.some((name) => name.surface === surface);
      assert.ok(present, `"${surface}" vanished from "${sentence}" → "${result.output}"`);
    }
  }
});

test('a word the pack cannot say is kept, and says so', () => {
  const result = translate('the blockchain is new', { to: 'hi', from: 'en' });
  assert.ok(result.output.includes('blockchain'), result.output);
  assert.equal(result.unknown.length, 1);
  assert.equal(result.unknown[0].surface, 'blockchain');
  assert.ok(result.notes.some((note) => /Unknown words stay in the source/.test(note)));
});

test('one copula per clause, never two', () => {
  const result = translate('the meeting is at 11 am tomorrow', { to: 'hi', from: 'en' });
  assert.equal((result.output.match(/है/g) ?? []).length, 1, result.output);
});

/* ── numbers ───────────────────────────────────────────────── */

test('a numeral is carried exactly; a number word is vocabulary', () => {
  assert.equal(translate('the meeting is at 11 am', { to: 'hi', from: 'en' }).output.includes('11'), true);
  assert.equal(translate('11', { to: 'hi' }).output, '11');
  assert.equal(translate('11', { to: 'hi', numerals: 'words' }).output, 'ग्यारह');
  assert.equal(translate('eleven', { to: 'hi' }).output, 'ग्यारह');
});

test('a price, a time and a link survive untouched', () => {
  const result = translate('the ticket costs ₹1,200 at 09:30 — see https://example.com', { to: 'hi', from: 'en' });
  assert.ok(result.output.includes('₹1,200'), result.output);
  assert.ok(result.output.includes('09:30'), result.output);
  assert.ok(result.output.includes('https://example.com'), result.output);
});

/* ── the six languages added in 4.5 ────────────────────────── */

test('the new world packs carry the core tier, numbers and phrases', () => {
  for (const code of ['nl', 'pl', 'uk', 'vi', 'fa', 'sw']) {
    const pack = PACKS[code];
    assert.ok(pack, `${code} is missing`);
    assert.ok(Object.keys(pack.lexicon).length >= 86, `${code} lexicon`);
    assert.ok(Object.keys(pack.numbers).length >= 29, `${code} numbers`);
    assert.ok(Object.keys(pack.phrases).length >= 29, `${code} phrases`);
  }
});

test('each new pack translates the everyday words it promises', () => {
  const expected = {
    nl: 'water', pl: 'woda', uk: 'вода', vi: 'nước', fa: 'آب', sw: 'maji',
  };
  for (const [code, word] of Object.entries(expected)) {
    assert.equal(translate('water', { from: 'en', to: code }).output, word, code);
  }
});

test('a verb-final language that writes its marker in front does both', () => {
  // Persian is SOV and still says در خانه, so marker order and word order are decided
  // separately.
  const result = translate('water in the house', { from: 'en', to: 'fa' });
  assert.ok(result.output.includes('در'), result.output);
  assert.ok(result.output.indexOf('در') < result.output.indexOf('خانه'), result.output);
});

test('the catalogue grew without losing a pack', () => {
  const codes = listLanguages().map((language) => language.code);
  for (const code of ['as', 'bn', 'brx', 'doi', 'gu', 'hi', 'kn', 'ks', 'kok', 'mai', 'ml', 'mni', 'mr', 'ne', 'or', 'pa', 'sa', 'sat', 'sd', 'ta', 'te', 'ur']) {
    assert.ok(codes.includes(code), `scheduled language ${code} is missing`);
  }
  assert.equal(codes.length, 41);
  assert.equal(new Set(codes).size, 41);
});

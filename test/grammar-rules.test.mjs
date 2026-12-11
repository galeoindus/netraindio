/**
 * test/grammar-rules.test.mjs — the clause rules a word list cannot carry.
 *
 * Every case here failed before the rule it names: a long word left unknown, a
 * pronoun in the wrong case, "than" dropped so a comparison read as a plain
 * statement, a question word left at the front of a verb-final sentence.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translate, analyse } from '../src/translate/engine.js';
import { derive } from '../src/nlp/derive.js';
import { getPack } from '../src/languages/registry.js';

const say = (text, to) => translate(text, { from: 'en', to }).output;

/* ── a long word, taken apart ──────────────────────────────── */

test('a negating prefix becomes "not" plus the word', () => {
  assert.equal(say('unhappy', 'hi'), 'नहीं खुश');
  assert.equal(say('impossible', 'hi'), 'impossible'); // "possible" is not in the pack: reported, not guessed
});

test('an adverb made from an adjective is the adjective', () => {
  assert.equal(say('quickly', 'hi'), 'तेज़');
  assert.equal(say('she runs quickly', 'hi'), 'वह तेज़ दौड़ती है');
});

test('a comparison on an adjective keeps its degree', () => {
  const unit = analyse('bigger', getPack('en')).find((entry) => entry.kind === 'concept');
  assert.equal(unit.id, 'big');
  assert.equal(unit.degree, 'comparative');
  assert.equal(say('the biggest house', 'hi'), 'सबसे बड़ा घर');
});

test('two words joined are read as two words', () => {
  assert.equal(say('sunflower', 'hi'), 'सूरज फूल');
  const pieces = derive('sunflower', (form) => {
    const pack = getPack('en');
    const id = Object.keys(pack.lexicon).find((key) => pack.lexicon[key].toLowerCase() === form);
    return id ? { id, pos: pack.pos[id] } : null;
  });
  assert.equal(pieces.length, 2);
});

test('a noun made from a noun is that noun', () => {
  assert.equal(say('friendship', 'hi'), 'मित्र');
  assert.equal(say('happiness', 'hi'), 'खुश');
});

test('a word that does not come apart stays unknown', () => {
  const result = translate('toothbrush', { to: 'hi', from: 'en' });
  assert.equal(result.unknown.length, 1);
  assert.equal(result.output, 'toothbrush');
});

/* ── pronouns ──────────────────────────────────────────────── */

test('an object pronoun takes the object case', () => {
  assert.equal(say('give me water', 'hi'), 'मुझे पानी देना');
  assert.equal(say('she saw him', 'hi'), 'वह उसे देखती है');
  assert.equal(say('we help them', 'hi'), 'हम उन्हें मदद करते हैं');
  assert.equal(say('they gave us a book', 'hi'), 'वे हमें किताब देते हैं');
});

test('"her" is possessive before a noun and an object after a verb', () => {
  assert.equal(say('her book is new', 'hi'), 'उसकी किताब नया है');
  assert.ok(say('I saw her', 'hi').includes('उसे'));
});

/* ── comparison ────────────────────────────────────────────── */

test('a comparison is built the way the target builds it', () => {
  assert.equal(say('Rahul is taller than Mohan', 'hi'), 'राहुल मोहन से ऊँचा है');
  assert.equal(say('my house is bigger than your house', 'hi'), 'मेरा घर तुम्हारा घर से बड़ा है');
  assert.equal(say('this book is better than that book', 'hi'), 'यह किताब वह किताब से अच्छा है');
  assert.equal(say('she is more beautiful than her sister', 'hi'), 'वह उसकी बहन से सुंदर है');
  assert.equal(say('Rahul is taller than Mohan', 'bn'), 'রাহুল মোহন চেয়ে উঁচু');
});

test('a language with no comparison rule keeps the words and says nothing false', () => {
  const result = translate('Rahul is taller than Mohan', { to: 'ta', from: 'en' });
  assert.ok(result.output.includes('ராகுல்'));
  assert.ok(!result.output.includes('से'));
});

/* ── questions ─────────────────────────────────────────────── */

test('a question word stands before the verb in a verb-final language', () => {
  assert.equal(say('where is my book', 'hi'), 'मेरा किताब कहाँ है');
  assert.equal(say('what is your name', 'hi'), 'आपका नाम क्या है');
});

test('a language that writes no copula puts the question word last', () => {
  assert.equal(say('where is my book', 'bn'), 'আমার বই কোথায়');
  assert.equal(say('where is my book', 'ta'), 'என் புத்தகம் எங்கே');
});

/* ── modals ────────────────────────────────────────────────── */

test('a modal is dropped and the result says so', () => {
  const result = translate('I will go tomorrow', { to: 'hi', from: 'en' });
  assert.equal(result.output, 'मैं कल जाता हूँ');
  assert.ok(!result.output.includes('will'));
  assert.ok(result.notes.some((note) => /tense or a mood/.test(note)), result.notes.join(' | '));
});

/* ── names and nouns added with the rules ──────────────────── */

test('a gazetteer roman is not cleaned twice', () => {
  // "mohana" is already written in the project's scheme; adding a final -aa gave मोहना.
  assert.equal(say('Rahul is taller than Mohan', 'hi').includes('मोहन से'), true);
});

test('the word added with this pass translates inside a sentence', () => {
  assert.equal(say('the book is on the table', 'hi'), 'किताब मेज़ में है');
});

/* ── address ───────────────────────────────────────────────── */

test('a greeting addresses the person, so the possessive takes its vocative form', () => {
  assert.equal(say('good morning my friend', 'hi'), 'सुप्रभात मेरे मित्र');
  assert.equal(say('good night my dear', 'hi'), 'शुभ रात्रि मेरे प्रिय');
  assert.equal(say('thank you my friend', 'hi'), 'धन्यवाद मेरे मित्र');
  assert.equal(say('good morning my friend', 'ur'), 'صبح بخیر میرے دوست');
  assert.equal(say('good morning my friend', 'pa'), 'ਸ਼ੁਭ ਸਵੇਰ ਮੇਰੇ ਦੋਸਤ');
});

test('a statement about somebody is not a form of address', () => {
  assert.equal(say('my friend is a doctor', 'hi'), 'मेरा मित्र डॉक्टर है');
  assert.equal(say('my house is small', 'hi'), 'मेरा घर छोटा है');
});

/* ── the words added with this pass ────────────────────────── */

test('the everyday words the corpus showed missing now translate', () => {
  assert.equal(say('hello my friend', 'hi'), 'नमस्ते मेरे मित्र');
  assert.equal(say('every day', 'hi'), 'हर दिन');
  assert.equal(say('the weather is good', 'hi'), 'मौसम अच्छा है');
  assert.equal(say('the train is late', 'hi'), 'ट्रेन देर है');
});

/* ── the packs filled from sources ─────────────────────────── */

test('the five packs that shipped empty now carry sourced words', () => {
  const expected = { doi: 'पानी', sd: 'پاڻي', brx: 'दै', sat: 'ᱫᱟᱜ', mni: 'ইশিং' };
  for (const [code, water] of Object.entries(expected)) {
    assert.equal(getPack(code).lexicon.water, water, code);
    assert.equal(translate('water', { to: code }).output, water, code);
  }
});

test('Kashmiri is the one pack still waiting for words, and it says so', () => {
  const result = translate('water', { to: 'ks' });
  assert.equal(result.coverage, 0);
  assert.equal(result.output, 'water');
  assert.ok(result.notes.some((note) => /template pack/.test(note)));
});

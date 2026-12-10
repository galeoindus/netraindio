import { test } from 'node:test';
import assert from 'node:assert/strict';

import { translate, lookup, analyse } from '../src/translate/engine.js';
import { getPack, coreConcepts } from '../src/languages/registry.js';

test('one word, one concept, one form', () => {
  const result = translate('water', { to: 'hi' });
  assert.equal(result.ok, true);
  assert.equal(result.output, 'पानी');
  assert.equal(result.coverage, 1);
  assert.equal(result.unknown.length, 0);
});

test('a phrase beats two words translated separately', () => {
  const result = translate('good morning', { to: 'ta' });
  assert.equal(result.output, 'காலை வணக்கம்');
  assert.equal(result.total, 1, 'the phrase counts as one unit');
});

test('verb-final targets get the verb moved to the end', () => {
  const result = translate('i read book', { to: 'hi' });
  // The verb is conjugated for its subject now: पढ़ना is the dictionary form.
  assert.equal(result.output, 'मैं किताब पढ़ता हूँ');
  const reorder = result.trace.find((step) => step.step === 'reorder');
  assert.match(reorder.detail, /Verb moved/);
});

test('English targets keep source order', () => {
  const result = translate('मैं किताब पढ़ना', { to: 'en' });
  assert.equal(result.ok, true);
  assert.match(result.output, /read/);
});

test('translation moves through concepts, not through English words', () => {
  // Hindi → Tamil: both packs are keyed by the same concept id.
  const result = translate('पानी', { to: 'ta' });
  assert.equal(result.output, 'தண்ணீர்');
  assert.equal(result.source.code, 'hi');
  assert.equal(result.target.code, 'ta');
});

test('unknown words stay in the source and are reported', () => {
  const result = translate('blockchain', { to: 'hi' });
  assert.equal(result.ok, true);
  assert.equal(result.output, 'blockchain');
  assert.equal(result.coverage, 0);
  assert.equal(result.unknown.length, 1);
  assert.match(result.unknown[0].reason, /not in the Hindi pack/);
});

test('a template pack says so instead of pretending', () => {
  const result = translate('water', { to: 'sat' });
  assert.equal(result.ok, true);
  assert.equal(result.coverage, 0);
  assert.ok(result.notes.some((note) => /template pack/.test(note)));
});

test('same language is an identity, not a round trip', () => {
  const result = translate('पानी', { from: 'hi', to: 'hi' });
  assert.equal(result.sameLanguage, true);
  assert.equal(result.output, 'पानी');
});

test('a digit is kept, a number word is translated', () => {
  assert.equal(translate('5', { to: 'ta' }).output, '5');
  assert.equal(translate('5', { to: 'ta', numerals: 'words' }).output, 'ஐந்து');
  assert.equal(translate('five', { to: 'ta' }).output, 'ஐந்து');
});

test('an English plural still finds its concept', () => {
  const result = translate('books', { to: 'hi' });
  assert.equal(result.output, 'किताब');
  const unit = analyse('books', getPack('en')).find((entry) => entry.kind === 'concept');
  assert.equal(unit.id, 'book');
});

test('inflections and synonyms resolve without a stemmer guessing', () => {
  for (const [word, concept] of [['went', 'go'], ['huge', 'big'], ['ate', 'eat'], ['kids', null], ['lovely', 'beautiful']]) {
    const unit = analyse(word, getPack('en'))[0];
    if (concept) assert.equal(unit.id, concept, word);
  }
  assert.equal(translate('she saw a huge bird', { to: 'bn' }).coverage, 1);
});

test('empty input and unknown targets fail loudly', () => {
  assert.equal(translate('   ', { to: 'hi' }).ok, false);
  assert.match(translate('water', { to: 'xx' }).error, /No language pack/);
});

test('every core pack carries the whole core concept set', () => {
  for (const code of ['hi', 'bn', 'mr', 'ta', 'te', 'kn', 'ml', 'gu', 'pa', 'or', 'ur', 'ne']) {
    const pack = getPack(code);
    const missing = coreConcepts.filter((concept) => !pack.lexicon[concept]);
    assert.equal(missing.length, 0, `${code} is missing ${missing.join(', ')}`);
  }
});

test('lookup answers "the word for X"', () => {
  const result = lookup('water', { to: 'ta' });
  assert.equal(result.ok, true);
  assert.equal(result.concept, 'water');
  assert.equal(result.rows[0].form, 'தண்ணீர்');
});

test('lookup without a target returns every pack that has it', () => {
  const result = lookup('moon', {});
  assert.ok(result.rows.length > 10);
  assert.ok(result.rows.some((row) => row.code === 'bn' && row.form === 'চাঁদ'));
});

test('the trace explains every step it took', () => {
  const result = translate('my friend', { to: 'bn' });
  const steps = result.trace.map((step) => step.step);
  assert.deepEqual(steps, ['detect', 'analyse', 'grammar', 'transfer', 'reorder', 'render']);
});


test('unspaced Chinese text is segmented and translated from its own pack', () => {
  const result = translate('我喝水', { to: 'en' });
  assert.equal(result.source.code, 'zh');
  assert.equal(result.output, 'I drink water');
  assert.equal(result.coverage, 1);
  assert.equal(result.unknown.length, 0);
});

test('unspaced Japanese text skips grammatical particles in coverage', () => {
  const result = translate('私は水を飲む', { to: 'en' });
  assert.equal(result.source.code, 'ja');
  assert.equal(result.output, 'I drink water');
  assert.equal(result.coverage, 1);
  assert.equal(result.total, 3);
  assert.equal(result.unknown.length, 0);
});

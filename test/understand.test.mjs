import { test } from 'node:test';
import assert from 'node:assert/strict';

import { understand, catalogue } from '../src/translate/understand.js';

test('"translate X to Y" translates', () => {
  const answer = understand('translate good morning to Tamil');
  assert.equal(answer.intent, 'translate');
  assert.equal(answer.translation.output, 'காலை வணக்கம்');
  assert.equal(answer.translation.target.code, 'ta');
});

test('"say X in Y" is the same request in different words', () => {
  const answer = understand('how do you say thank you in Bengali');
  assert.equal(answer.intent, 'translate');
  assert.equal(answer.translation.output, 'ধন্যবাদ');
});

test('quoted text is taken verbatim', () => {
  const answer = understand('translate "water and milk" into Hindi');
  assert.equal(answer.intent, 'translate');
  assert.match(answer.translation.output, /पानी/);
  assert.match(answer.translation.output, /दूध/);
});

test('a Hindi request is understood too', () => {
  const answer = understand('पानी को तमिल में क्या कहते हैं');
  assert.equal(answer.intent, 'translate');
  assert.equal(answer.translation.output, 'தண்ணீர்');
});

test('a dictionary question is answered with the word', () => {
  const answer = understand('what is the Tamil word for water');
  assert.equal(answer.intent, 'lookup');
  assert.match(answer.reply, /தண்ணீர்/);
  assert.equal(answer.lookup.concept, 'water');
});

test('identification questions name the language', () => {
  const answer = understand('what language is this: நான் தண்ணீர் குடிக்கிறேன்');
  assert.equal(answer.intent, 'detect');
  assert.match(answer.reply, /Tamil/);
});

test('catalogue questions list the packs', () => {
  const answer = understand('which languages do you have');
  assert.equal(answer.intent, 'languages');
  assert.match(answer.reply, /41 language packs/);
  assert.match(answer.reply, /Templates awaiting native-speaker vocabulary/);
  assert.match(answer.reply, /no external translation API/i);
  assert.equal(answer.data.languages.length, 41);
});

test('bare non-English text comes back in English', () => {
  const answer = understand('நான் தண்ணீர்');
  assert.equal(answer.intent, 'translate');
  assert.equal(answer.translation.target.code, 'en');
});

test('a target is asked for when it is missing', () => {
  const answer = understand('translate water');
  assert.equal(answer.intent, 'translate');
  assert.equal(answer.data.needsTarget, true);
});

test('empty and unrecognised input get help, never a crash', () => {
  assert.equal(understand('').intent, 'empty');
  // English that names no language is not a translation request, and saying so is
  // better than answering "In English: xyzzy".
  assert.equal(understand('xyzzy').intent, 'unknown');
  assert.match(understand('xyzzy').reply, /translate .* to /);
  assert.match(understand('help me').reply, /41 language packs/);
  assert.match(understand('help me').reply, /the rest are templates/);
});

test('the catalogue counts what is installed', () => {
  const facts = catalogue();
  assert.equal(facts.languages, 41);
  assert.equal(facts.core + facts.partial + facts.template, 41);
  assert.ok(facts.words > 1000);
});

test('one-to-many requests translate into each explicitly named language', () => {
  const answer = understand('translate "good morning" to Hindi and Tamil and Bengali');
  assert.equal(answer.intent, 'multi-translate');
  assert.deepEqual(answer.translations.map((row) => row.code), ['hi', 'ta', 'bn']);
  assert.equal(answer.translations[0].result.output, 'सुप्रभात');
  assert.equal(answer.translations[1].result.output, 'காலை வணக்கம்');
  assert.equal(answer.translations[2].result.output, 'সুপ্রভাত');
  assert.equal(answer.summary.completed, 3);
  assert.ok(answer.translations.every((row) => Number.isFinite(row.coveragePercent)));
});

test('all-language requests include only packs with vocabulary and keep coverage visible', () => {
  const answer = understand('translate water to all languages');
  assert.equal(answer.intent, 'multi-translate');
  assert.equal(answer.summary.allAvailable, true);
  assert.equal(answer.translations.length, 40);
  assert.ok(answer.translations.every((row) => row.result.ok && row.result.target.code !== 'ks'));
  assert.ok(answer.translations.some((row) => row.code === 'ta' && row.result.output === 'தண்ணீர்'));
});

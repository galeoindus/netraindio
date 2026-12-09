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
  assert.match(answer.reply, /35 language packs/);
  assert.match(answer.reply, /Templates awaiting native-speaker vocabulary/);
  assert.match(answer.reply, /no external translation API/i);
  assert.equal(answer.data.languages.length, 35);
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
  assert.match(understand('help me').reply, /35 language packs/);
  assert.match(understand('help me').reply, /six are still templates/);
});

test('the catalogue counts what is installed', () => {
  const facts = catalogue();
  assert.equal(facts.languages, 35);
  assert.equal(facts.core + facts.partial + facts.template, 35);
  assert.ok(facts.words > 1000);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normalize, tokenize, tokenizeForPack, splitSentences, wordCount } from '../src/nlp/text.js';
import { getPack } from '../src/languages/registry.js';
import { detectScript, scriptOfChar, inScript } from '../src/nlp/script.js';
import { identify } from '../src/nlp/identify.js';

test('normalise turns a danda into a full stop and collapses space', () => {
  assert.equal(normalize('यह घर है।  अच्छा'), 'यह घर है. अच्छा');
  assert.equal(normalize('  a\t\tb \n'), 'a b');
});

test('tokenise keeps offsets and separates punctuation', () => {
  const tokens = tokenize('मैं पानी पीता हूँ.');
  assert.equal(tokens[0].surface, 'मैं');
  assert.equal(tokens[0].start, 0);
  assert.equal(tokens.at(-1).type, 'punct');
  assert.equal(wordCount('मैं पानी पीता हूँ.'), 4);
});

test('sentences split on full stop, question mark and blank line', () => {
  assert.deepEqual(splitSentences('one. two? three'), ['one.', 'two?', 'three']);
  assert.deepEqual(splitSentences('a\n\nb'), ['a', 'b']);
});

test('script detection names the writing system', () => {
  assert.equal(scriptOfChar('அ'), 'Taml');
  assert.equal(scriptOfChar('क'), 'Deva');
  assert.equal(scriptOfChar(' '), null);
  assert.equal(detectScript('நான் தண்ணீர்').script, 'Taml');
  assert.equal(detectScript('నేను నీరు').script, 'Telu');
  assert.equal(detectScript('hello world').script, 'Latn');
  assert.equal(inScript('தமிழ்', 'Taml'), true);
  assert.equal(inScript('தமிழ்', 'Deva'), false);
});

test('identification: one script, one language', () => {
  assert.equal(identify('நான் தண்ணீர் குடி').code, 'ta');
  assert.equal(identify('ನಾನು ನೀರು').code, 'kn');
  assert.equal(identify('ഞാൻ വെള്ളം').code, 'ml');
  assert.equal(identify('నేను నీరు').code, 'te');
  assert.equal(identify('હું પાણી').code, 'gu');
  assert.equal(identify('ਮੈਂ ਪਾਣੀ').code, 'pa');
});

test('identification: shared scripts are decided by vocabulary', () => {
  assert.equal(identify('मैं पानी').code, 'hi');
  assert.equal(identify('আমি পানি').code, 'bn');
  assert.equal(identify('میں پانی').code, 'ur');
  assert.equal(identify('मी पाणी').code, 'mr');
});

test('identification admits when it is only guessing from the script', () => {
  const guess = identify('ज़्ज़्क');
  assert.equal(guess.script, 'Deva');
  assert.equal(guess.method, 'script-default');
  assert.ok(guess.confidence < 0.5);
});

test('identification of English text lands on the English pack', () => {
  assert.equal(identify('water and food').code, 'en');
  assert.equal(identify('').method, 'empty');
});


test('language signals resolve common Latin-script languages without a remote detector', () => {
  assert.equal(identify('agua y comida').code, 'es');
  assert.equal(identify('bonjour et merci').code, 'fr');
  assert.equal(identify('Guten Morgen und danke').code, 'de');
});

test('CJK dictionary tokenisation segments unspaced text with pack vocabulary', () => {
  const chinese = tokenizeForPack('我喝水', getPack('zh')).map((token) => token.surface);
  const japanese = tokenizeForPack('私は水を飲む', getPack('ja')).map((token) => token.surface);
  assert.deepEqual(chinese, ['我', '喝', '水']);
  assert.deepEqual(japanese, ['私', 'は', '水', 'を', '飲む']);
  assert.equal(identify('私は水を飲む').code, 'ja');
});

test('a shared-script guess without evidence is explicitly marked uncertain', () => {
  const guess = identify('xyz');
  assert.equal(guess.script, 'Latn');
  assert.equal(guess.needsConfirmation, true);
  assert.ok(guess.confidence < 0.62);
});

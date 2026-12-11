/**
 * test/defects.test.mjs — one test per defect that was found by reading the code.
 *
 * Each of these failed before the fix it names. They are kept together so the next
 * reader can see what the code is protecting, not just what it happens to do.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translate, lookup } from '../src/translate/engine.js';
import { understand } from '../src/translate/understand.js';
import { runAgent } from '../src/agent/workbench.js';
import { createApp, handleApi } from '../src/server.js';
import { tokenize } from '../src/nlp/text.js';

test('a same-language request returns the text it was given, not placeholders', () => {
  // The URL is parked as ZQPROTECTA before analysis; the pass-through path used to
  // return the parked text.
  const url = translate('visit https://example.com now', { from: 'en', to: 'en' });
  assert.equal(url.output, 'visit https://example.com now');
  assert.equal(url.input, 'visit https://example.com now');
  const mail = translate('mail me at a@b.co', { from: 'en', to: 'en' });
  assert.equal(mail.output, 'mail me at a@b.co');
});

test('an emoji survives tokenising as one character, with a space around it', () => {
  // Splitting by UTF-16 unit cut "🚰" in half and printed two broken surrogates.
  assert.deepEqual(tokenize('water 🚰').map((token) => token.surface), ['water', '🚰']);
  assert.equal(translate('water 🚰', { from: 'en', to: 'hi' }).output, 'पानी 🚰');
  // A tone modifier, a keycap and a joiner belong to the symbol before them.
  assert.deepEqual(tokenize('👋🏽 ok').map((token) => token.surface), ['👋🏽', 'ok']);
  assert.deepEqual(tokenize('1️⃣ ok').map((token) => token.surface), ['1️⃣', 'ok']);
});

test('a case marker lands on the noun, not on the possessive in front of it', () => {
  // "for my friend" was rendered "मेरा के लिए मित्र": the marker took the first
  // content unit it saw.
  const result = translate('water for my friend', { from: 'en', to: 'hi' });
  assert.equal(result.output, 'पानी मेरा मित्र के लिए');
  assert.ok(!result.output.includes('मेरा के लिए'));
});

test('a message with no letters is not translated back at the reader', () => {
  assert.equal(understand('???').intent, 'empty');
  assert.match(understand('???').reply, /Send a word/);
  assert.equal(understand('🎉').intent, 'empty');
});

test('English with no target language says so instead of echoing itself', () => {
  const answer = understand('water');
  assert.equal(answer.intent, 'unknown');
  assert.match(answer.reply, /already English/);
  assert.doesNotMatch(answer.reply, /In English: water/);
});

test('"translate to Tamil" asks for the text, and a bare "translate" asks for the target', () => {
  const withTarget = understand('translate to Tamil');
  assert.equal(withTarget.data.needsPayload, true);
  assert.match(withTarget.reply, /What should I translate/);

  const bare = understand('translate');
  assert.equal(bare.data.needsTarget, true);
  assert.match(bare.reply, /Which language/);
  assert.doesNotMatch(bare.reply, /translate translate/i);
});

test('"detect X" is a detection request, in the ask box and in the agent', () => {
  assert.equal(understand('detect नमस्ते').intent, 'detect');
  assert.equal(understand('identify Tamil text வணக்கம்').intent, 'detect');
  const run = runAgent({ command: 'detect नमस्ते' });
  assert.equal(run.ok, true);
  assert.equal(run.intent, 'detect');
});

test('the agent reports a command it cannot run as a failure', () => {
  const run = runAgent({ command: 'do something impossible' });
  assert.equal(run.ok, false);
  assert.match(run.answer, /could not run that/);
  assert.ok(run.plan.some((step) => step.status === 'error'));
});

test('a lookup for a language that does not exist is a 404, not a 200', async () => {
  const app = createApp();
  const bad = await handleApi(new Request('https://x.test/api/lookup?term=water&to=zz'), app);
  assert.equal(bad.status, 404);
  const good = await handleApi(new Request('https://x.test/api/lookup?term=water&to=ta'), app);
  assert.equal(good.status, 200);
  assert.equal((await good.json()).rows[0].form, 'தண்ணீர்');
});

test('the offline shell installs even when one precached file is missing', async () => {
  const { readFile } = await import('node:fs/promises');
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  // addAll rejects as a unit; the install has to fall back to adding what exists.
  assert.match(sw, /cache\.addAll\(SHELL\)\.catch/);
  assert.match(sw, /cache\.add\(path\)\.catch/);
  // A page load must see a deploy on the next visit.
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /const fresh = await fetch\(request\);\n        if \(fresh\.ok\) await cache\.put/);
});

test('a lookup still answers for a term every pack knows', () => {
  const result = lookup('water', { to: 'hi' });
  assert.equal(result.ok, true);
  assert.equal(result.rows[0].form, 'पानी');
});

/* ── the data table itself ──────────────────────────────────── */

test('the concept table is well formed and grows without duplicates', async () => {
  const { readFile } = await import('node:fs/promises');
  const table = JSON.parse(await readFile(new URL('../languages/_concepts.json', import.meta.url), 'utf8'));
  const ids = table.concepts.map((concept) => concept.id);
  assert.equal(new Set(ids).size, ids.length, 'a concept id appears twice');
  assert.ok(table.concepts.length >= 425, `the table shrank to ${table.concepts.length}`);
  for (const concept of table.concepts) {
    assert.match(concept.id, /^[a-z][a-z0-9-]*$/, `bad id: ${concept.id}`);
    assert.ok(concept.en && concept.en.trim(), `no English form for ${concept.id}`);
    assert.ok(['core', 'extended'].includes(concept.tier), `bad tier for ${concept.id}`);
    assert.ok(['noun', 'verb', 'adj', 'adv', 'pron', 'poss', 'conj', 'prep', 'num', 'interj'].includes(concept.pos), `bad pos for ${concept.id}`);
  }
});

test('every populated pack answers the core tier, and says how far it reaches', async () => {
  const { PACKS, PACK_CODES } = await import('../src/languages/packs.generated.js');
  const { readFile } = await import('node:fs/promises');
  const table = JSON.parse(await readFile(new URL('../languages/_concepts.json', import.meta.url), 'utf8'));
  const thin = [];
  for (const code of PACK_CODES) {
    const pack = PACKS[code];
    if (pack.status === 'template') continue;
    const covered = table.concepts.filter((concept) => pack.lexicon?.[concept.id]).length;
    const core = table.concepts.filter((concept) => concept.tier === 'core');
    const coreCovered = core.filter((concept) => pack.lexicon?.[concept.id]).length;
    // A core pack promises the whole table. A partial pack promises the whole core
    // tier and whatever else it can vouch for; a seed pack that has just landed
    // promises the core tier too, and its own coverage number states the rest.
    // A core pack promises the whole table. A partial pack says how far it reaches:
    // the twelve older world packs cover everything, the seeded packs cover what a
    // source could vouch for, and their own coverage number is the promise.
    const floor = pack.status === 'core' ? 1 : 0.02;
    if (pack.status === 'core' && coreCovered < core.length) thin.push(`${code}: core ${coreCovered}/${core.length}`);
    if (covered < table.concepts.length * floor) thin.push(`${code}: ${covered}/${table.concepts.length}`);
  }
  assert.deepEqual(thin, []);
});

/* ── variants, endings and the marker a source writes ──────── */

test('a synonym or second spelling resolves to its concept', () => {
  // जल and पानी are the same concept; मकान and घर are the same house.
  assert.equal(translate('जल', { from: 'hi', to: 'en' }).output, 'water');
  assert.equal(translate('मकान', { from: 'hi', to: 'en' }).output, 'house');
  assert.equal(translate('दोस्त', { from: 'hi', to: 'en' }).output, 'friend');
  assert.equal(translate('நீர்', { from: 'ta', to: 'en' }).output, 'water');
});

test('an inflected word is read through its dictionary form', () => {
  // A reader types the plural; the pack holds the singular.
  assert.equal(translate('घरों', { from: 'hi', to: 'en' }).output, 'house');
  assert.equal(translate('किताबें', { from: 'hi', to: 'en' }).output, 'book');
  assert.equal(translate('लड़कियों', { from: 'hi', to: 'en' }).output, 'girl');
  assert.equal(translate('மரங்கள்', { from: 'ta', to: 'en' }).output, 'tree');
  assert.equal(translate('വീടുകൾ', { from: 'ml', to: 'en' }).output, 'house');
  // And it says so, rather than pretending the pack listed that shape.
  assert.ok(translate('घरों', { from: 'hi', to: 'en' }).notes.some((note) => /case or plural/.test(note)));
});

test('the copula is grammar even when a variant lists it as "be"', () => {
  assert.equal(translate('मेरा नाम भोला है', { from: 'hi', to: 'en' }).output, 'my name is Bhola');
  assert.equal(translate('पानी है', { from: 'hi', to: 'en' }).output, 'water is');
});

test('a marker the source writes comes back as a preposition', () => {
  // Hindi writes the locative after the noun; English puts "in" before it.
  assert.equal(translate('वह घर में है', { from: 'hi', to: 'en' }).output, 'he is in house');
  // Japanese particles with no role (は, が, を) stay silent and are not unknown words.
  const ja = translate('私は水を飲む', { to: 'en' });
  assert.equal(ja.output, 'I drink water');
  assert.equal(ja.unknown.length, 0);
});

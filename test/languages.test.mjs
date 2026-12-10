import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { listLanguages, getPack, resolveLanguage, codes, coverageOf } from '../src/languages/registry.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('all 22 scheduled languages plus English are installed', () => {
  const scheduled = ['as', 'bn', 'brx', 'doi', 'gu', 'hi', 'kn', 'ks', 'kok', 'mai', 'ml', 'mni', 'mr', 'ne', 'or', 'pa', 'sa', 'sat', 'sd', 'ta', 'te', 'ur'];
  for (const code of scheduled) assert.ok(codes.includes(code), `missing ${code}`);
  assert.ok(codes.includes('en'));
  // 22 scheduled Indian languages + English + 12 world languages
  assert.equal(codes.length, 41);
});

test('every pack carries the fields the engine reads', () => {
  for (const code of codes) {
    const pack = getPack(code);
    for (const field of ['code', 'name', 'native', 'script', 'direction', 'family', 'wordOrder', 'punctuation', 'status']) {
      assert.ok(pack[field], `${code} has no ${field}`);
    }
    assert.ok(['core', 'partial', 'template'].includes(pack.status));
    assert.ok(['ltr', 'rtl'].includes(pack.direction));
  }
});

test('the committed pack file matches the registry', async () => {
  const raw = JSON.parse(await readFile(resolve(ROOT, 'languages/hi.json'), 'utf8'));
  const pack = getPack('hi');
  assert.equal(raw.name, pack.name);
  assert.deepEqual(raw.lexicon, pack.lexicon);
});

test('coverage counts what a pack can actually say', () => {
  const stats = coverageOf(getPack('hi'));
  assert.ok(stats.lexicon >= 70);
  assert.ok(stats.phrases >= 8);
  assert.ok(stats.numbers >= 11);
  assert.equal(coverageOf(getPack('sat')).total, 0);
});

test('languages resolve by code, English name and native name', () => {
  assert.equal(resolveLanguage('ta').code, 'ta');
  assert.equal(resolveLanguage('Tamil').code, 'ta');
  assert.equal(resolveLanguage('தமிழ்').code, 'ta');
  assert.equal(resolveLanguage('bangla').code, 'bn');
  assert.equal(resolveLanguage('oriya').code, 'or');
  assert.equal(resolveLanguage('nonsense'), null);
});

test('the list is ordered by coverage so the usable packs come first', () => {
  const list = listLanguages();
  assert.equal(list.length, 41);
  assert.ok(list[0].stats.total >= list.at(-1).stats.total);
  assert.equal(list[0].code, 'en');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const ASSET_DIR = resolve(ROOT, 'public/packs');
const MAX_ASSET_BYTES = 25 * 1024 * 1024;

const manifest = JSON.parse(await readFile(resolve(ASSET_DIR, 'manifest.json'), 'utf8'));

test('manifest lists every independent language pack under the Cloudflare per-file limit', async () => {
  assert.equal(manifest.packs.length, 41);
  assert.equal(manifest.maxAssetBytes, MAX_ASSET_BYTES);
  const codes = new Set();
  for (const entry of manifest.packs) {
    assert.ok(!codes.has(entry.code), `duplicate pack ${entry.code}`);
    codes.add(entry.code);
    assert.ok(entry.bytes > 0 && entry.bytes <= MAX_ASSET_BYTES, `${entry.code} size is invalid`);
    const path = resolve(ASSET_DIR, `${entry.code}.json`);
    const bytes = await readFile(path);
    const size = (await stat(path)).size;
    assert.equal(size, entry.bytes, `${entry.code} byte count drifted`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, `${entry.code} checksum drifted`);
  }
});

test('each language asset carries a complete first-party pack schema', async () => {
  for (const entry of manifest.packs) {
    const pack = JSON.parse(await readFile(resolve(ASSET_DIR, `${entry.code}.json`), 'utf8'));
    assert.equal(pack.packFormat, 'netraindio.language-pack');
    assert.equal(pack.code, entry.code);
    assert.equal(pack.engineVersion, manifest.engineVersion);
    for (const section of ['profile', 'grammar', 'lexicon', 'phrases', 'numbers', 'signals', 'sources']) {
      assert.ok(Object.hasOwn(pack, section), `${entry.code} missing ${section}`);
    }
    for (const section of ['identity', 'orthography', 'tokenization', 'syntax', 'morphology', 'transliteration', 'languageIdentification', 'content', 'quality']) {
      assert.ok(Object.hasOwn(pack.profile, section), `${entry.code} profile missing ${section}`);
    }
  }
});

test('the remaining template pack has a real schema and an explicit empty-vocabulary status', async () => {
  for (const code of ['ks']) {
    const pack = JSON.parse(await readFile(resolve(ASSET_DIR, `${code}.json`), 'utf8'));
    assert.equal(pack.status, 'template');
    assert.equal(pack.stats.lexicon, 0);
    assert.equal(pack.profile.quality.automaticFabrication, false);
    assert.equal(pack.profile.morphology.status, 'not-implemented');
    assert.equal(pack.profile.morphology.rules.length, 0);
    assert.equal(pack.profile.content.vocabularyStatus, 'awaiting-first-party-language-review');
    assert.equal(pack.sources[0].type, 'first-party');
    assert.equal(pack.sources[0].externalRuntimeDependency, false);
  }
});


test('published language packs do not carry external data-source or runtime dependencies', async () => {
  for (const entry of manifest.packs) {
    const pack = JSON.parse(await readFile(resolve(ASSET_DIR, `${entry.code}.json`), 'utf8'));
    assert.equal(pack.sources.length, 1);
    assert.equal(pack.sources[0].type, 'first-party');
    assert.equal(pack.sources[0].externalRuntimeDependency, false);
    assert.equal(pack.profile.model.neuralInference, false);
  }
});

test('the packs filled from sources carry words and say they are partial', async () => {
  const expected = { doi: 60, sd: 39, brx: 50, sat: 19, mni: 13 };
  for (const [code, minimum] of Object.entries(expected)) {
    const pack = JSON.parse(await readFile(resolve(ASSET_DIR, `${code}.json`), 'utf8'));
    assert.equal(pack.status, 'partial', code);
    assert.equal(pack.stats.lexicon, minimum, code);
    assert.ok(Object.keys(pack.numbers).length >= 10, `${code} numbers`);
    assert.equal(pack.profile.quality.automaticFabrication, false);
    assert.equal(pack.sources[0].externalRuntimeDependency, false);
  }
});

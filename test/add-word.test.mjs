/**
 * test/add-word.test.mjs — the contribution path for a pack that has no vocabulary.
 *
 * The six template packs stay empty because nobody has contributed to them. This tool
 * is how a speaker fills one in seconds; these tests pin the two things that make it
 * safe — it refuses a word written in the wrong script, and it refuses a concept the
 * table does not have. Both refusals happen before anything is written.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);

/** Run the CLI and return { status, out } without throwing on a non-zero exit. */
function run(args) {
  try {
    const out = execFileSync(process.execPath, [resolve(ROOT, 'scripts/add-word.mjs'), ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, out };
  } catch (error) {
    return { status: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

test('a template pack reports what it is missing', () => {
  const { status, out } = run(['--list', 'doi']);
  assert.equal(status, 0);
  assert.match(out, /Dogri \(doi\) · Deva · 60\/440 concepts/);
  // What the pack still lacks is listed, so a speaker knows what to add next.
  assert.match(out, /\bmeeting\b/);
});

test('a filled pack says so instead of listing nothing', () => {
  const { out } = run(['--list', 'hi']);
  assert.match(out, /440\/440 concepts/);
  assert.match(out, /nothing missing/);
});

test('a form in the wrong script is refused before it is written', () => {
  const { status, out } = run(['--lang', 'doi', '--concept', 'water', '--form', 'water']);
  assert.equal(status, 1);
  assert.match(out, /not written in Deva/);
});

test('a concept the table does not have is refused', () => {
  const { status, out } = run(['--lang', 'doi', '--concept', 'watr', '--form', 'पानी']);
  assert.equal(status, 2);
  assert.match(out, /no concept "watr"/);
});

test('an unknown language is refused', () => {
  const { status, out } = run(['--lang', 'zz', '--concept', 'water', '--form', 'x']);
  assert.equal(status, 2);
  assert.match(out, /no language "zz"/);
});

test('the same tool reads the world table, not only the Indian one', () => {
  // Dutch lives in languages/_world.json; Hindi lives in _concepts.json. A speaker
  // should not have to know which file their language is in.
  const world = run(['--list', 'nl']);
  assert.equal(world.status, 0);
  assert.match(world.out, /Dutch \(nl\) · Latn · 440\/440 concepts/);
  const indian = run(['--list', 'hi']);
  assert.match(indian.out, /Hindi \(hi\) · Deva · 440\/440 concepts/);
});

test('a Latin pack refuses a Devanagari form', () => {
  const { status, out } = run(['--lang', 'nl', '--concept', 'water', '--form', 'पानी']);
  assert.equal(status, 1);
  assert.match(out, /not written in Latn/);
});

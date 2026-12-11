import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const { translate } = await import('../public/engine/translate/engine.js');
const ENGINE = resolve(ROOT, 'public/engine');
const MODULES = [
  'nlp/script.js', 'nlp/text.js', 'nlp/translit.js', 'nlp/english.js', 'nlp/derive.js', 'nlp/identify.js', 'nlp/names.js',
  'languages/packs.generated.js', 'languages/names.generated.js', 'languages/grammar.generated.js', 'languages/morphology.generated.js', 'languages/registry.js',
  'translate/grammar.js', 'translate/morphology.js', 'translate/engine.js', 'translate/understand.js', 'agent/workbench.js',
];

test('browser build contains all first-party engine modules used by the site', async () => {
  for (const module of MODULES) {
    const path = resolve(ENGINE, module);
    assert.ok((await stat(path)).isFile(), `missing browser engine module ${module}`);
  }
});

test('browser engine executes a translation using its own local packs', () => {
  const result = translate('water', { from: 'en', to: 'ta' });
  assert.equal(result.ok, true);
  assert.equal(result.output, 'தண்ணீர்');
  assert.equal(result.coverage, 1);
});

test('the app imports the local engine and does not use translation API routes', async () => {
  const app = await readFile(resolve(ROOT, 'public/app.js'), 'utf8');
  assert.match(app, /from '\.\/engine\/translate\/engine\.js'/);
  // The page is a translator, not an agent console: the command box runs the same
  // local understand/translate modules, and the workbench stays an API and CLI tool.
  assert.doesNotMatch(app, /engine\/agent\/workbench\.js/);
  assert.doesNotMatch(app, /api\('\/api\/(?:translate|ask|agent)/);
  assert.match(app, /registerOfflineWorker\(\)/);
});

test('service worker precaches the app shell but caches language packs only on demand', async () => {
  const sw = await readFile(resolve(ROOT, 'public/sw.js'), 'utf8');
  assert.match(sw, /cache\.addAll\(SHELL\)/);
  assert.match(sw, /cache\.put\(request, fresh\.clone\(\)\)/);
  assert.doesNotMatch(sw, /cache\.addAll\(urls\)/);
  assert.match(sw, /future packs may grow close to Cloudflare's per-file limit/);
});

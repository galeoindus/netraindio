import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');

const read = (path) => readFile(path, 'utf8');
const exists = async (path) => {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
};

/* ── the engine published to the browser ──────────────────── */

test('every published engine module is a copy of its source', async () => {
  const dirs = ['nlp', 'languages', 'translate'];
  for (const dir of dirs) {
    const sources = (await readdir(join(ROOT, 'src', dir))).filter((name) => name.endsWith('.js'));
    for (const name of sources) {
      const source = await read(join(ROOT, 'src', dir, name));
      const published = await read(join(PUBLIC, 'engine', dir, name));
      const banner = `/* Generated from src/${dir}/${name} by scripts/build-client.mjs — do not edit here. */\n`;
      assert.equal(published, banner + source, `public/engine/${dir}/${name} is stale — run npm run build:client`);
    }
  }
});

test('the browser copy keeps the relative imports the engine needs', async () => {
  const engine = await read(join(PUBLIC, 'engine', 'translate', 'engine.js'));
  assert.match(engine, /from '\.\.\/nlp\/text\.js'/);
  assert.match(engine, /from '\.\.\/languages\/registry\.js'/);
});

test('the server-only modules are not published', async () => {
  assert.equal(await exists(join(PUBLIC, 'engine', 'server.js')), false);
  assert.equal(await exists(join(PUBLIC, 'engine', 'security.js')), false);
});

/* ── the offline shell ────────────────────────────────────── */

test('every path the service worker precaches exists in public/', async () => {
  const sw = await read(join(PUBLIC, 'sw.js'));
  const block = sw.slice(sw.indexOf('const PRECACHE = ['), sw.indexOf('];', sw.indexOf('const PRECACHE = [')));
  const paths = [...block.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.ok(paths.length >= 20, 'the precache list should cover the shell and the engine');
  for (const path of paths) {
    const file = path === '/' ? 'index.html' : path.replace(/^\//, '');
    assert.ok(await exists(join(PUBLIC, file)), `sw.js precaches ${path}, but public/${file} does not exist`);
  }
});

test('the service worker handles install, activate and fetch', async () => {
  const sw = await read(join(PUBLIC, 'sw.js'));
  for (const event of ['install', 'activate', 'fetch']) {
    assert.match(sw, new RegExp(`addEventListener\\('${event}'`));
  }
  // A cached shell must never answer a POST: the engine result would be a lie.
  assert.match(sw, /request\.method !== 'GET'\) return;/);
});

test('the page registers the worker and imports the engine', async () => {
  const app = await read(join(PUBLIC, 'app.js'));
  assert.match(app, /serviceWorker\.register\('\/sw\.js'\)/);
  assert.match(app, /import\('\/engine\/translate\/engine\.js'\)/);
  // The API stays reachable: the engine is the fast path, not the only path.
  assert.match(app, /api\('\/api\/translate'/);
});

/* ── discoverability ──────────────────────────────────────── */

test('the page carries a canonical URL, a robots directive and site verification', async () => {
  const html = await read(join(PUBLIC, 'index.html'));
  assert.match(html, /<link rel="canonical" href="https:\/\/netraindio\.pages\.dev\/" \/>/);
  assert.match(html, /<meta name="robots" content="index,follow" \/>/);
  assert.match(html, /<meta name="msvalidate\.01" content="[0-9A-F]{32}" \/>/);
});

test('the structured data on the page is valid JSON and describes this app', async () => {
  const html = await read(join(PUBLIC, 'index.html'));
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'index.html should carry JSON-LD');
  const data = JSON.parse(match[1]);
  assert.equal(data['@type'], 'SoftwareApplication');
  assert.equal(data.name, 'netraindio');
  assert.ok(Array.isArray(data.inLanguage) && data.inLanguage.length > 1);
});

test('robots.txt and sitemap.xml agree on the canonical host', async () => {
  const robots = await read(join(PUBLIC, 'robots.txt'));
  const sitemap = await read(join(PUBLIC, 'sitemap.xml'));
  assert.match(robots, /Sitemap: https:\/\/netraindio\.pages\.dev\/sitemap\.xml/);
  assert.match(robots, /Disallow: \/api\//);
  assert.match(sitemap, /<loc>https:\/\/netraindio\.pages\.dev\/<\/loc>/);
});

test('the manifest names the same app the page does', async () => {
  const manifest = JSON.parse(await read(join(PUBLIC, 'manifest.webmanifest')));
  assert.equal(manifest.short_name, 'netraindio');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    assert.ok(await exists(join(PUBLIC, icon.src.replace(/^\//, ''))), `manifest lists ${icon.src}, which is missing`);
  }
});

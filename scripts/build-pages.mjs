/**
 * scripts/build-pages.mjs — produce a Cloudflare Pages deployment directory.
 *
 *   dist/            the whole site: static files + _worker.js (Pages advanced mode)
 *
 * `_worker.js` is the filename Cloudflare Pages loads for every request in advanced
 * mode — it is the site's own API handler, not a separate Worker service. It answers
 * /api/* and everything else falls through to the static assets.
 */

import { mkdir, readFile, writeFile, readdir, copyFile, stat, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = resolve(ROOT, 'dist');
const PUBLIC = resolve(ROOT, 'public');
const MAX_PAGES_ASSET_BYTES = 25 * 1024 * 1024;
const MAX_FUNCTION_BYTES = 64 * 1024 * 1024;

// 1. Regenerate the packs from the concept table, so a deploy can never ship stale data.
execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-languages.mjs')], { stdio: 'inherit' });

// 2. Build the single-file bundle.
execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-bundle.mjs')], { stdio: 'inherit' });

// 2b. Publish the same first-party engine as browser ESM for local/offline execution.
execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-browser.mjs')], { stdio: 'inherit' });

// 3. Lay out Pages recursively. The former shallow copy skipped nested /packs assets.
const bundle = await readFile(join(DIST, 'bundle.js'), 'utf8');
await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });

async function copyTree(from, to, relative = '') {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name.endsWith('.map')) continue;
    const source = join(from, entry.name);
    const destination = join(to, entry.name);
    const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await copyTree(source, destination, childRelative);
      continue;
    }
    const { size } = await stat(source);
    if (size > MAX_PAGES_ASSET_BYTES) {
      throw new Error(`Pages asset ${childRelative} is ${(size / 1024 / 1024).toFixed(2)} MiB; maximum per static asset is 25 MiB.`);
    }
    await copyFile(source, destination);
  }
}
await copyTree(PUBLIC, DIST);

const bundleBytes = Buffer.byteLength(bundle, 'utf8');
if (bundleBytes > MAX_FUNCTION_BYTES) {
  throw new Error(`Pages _worker.js is ${(bundleBytes / 1024 / 1024).toFixed(2)} MiB; the platform guard is 64 MiB uncompressed.`);
}
await writeFile(join(DIST, '_worker.js'), bundle, 'utf8');

// 4. Stamp the build.
//
// Nothing under public/ carries a content hash, so a browser is free to keep an old
// app.js next to a new index.html — which is exactly how a deploy can look broken.
// The stamp is a hash of the three files that make up the shell, so it changes when
// they change and never when they do not. It goes into the URL of each shell asset,
// into the service worker's cache name, and into the page as a meta tag a reader can
// check.
const stamp = createHash('sha256')
  .update(await readFile(join(PUBLIC, 'app.js'), 'utf8'))
  .update(await readFile(join(PUBLIC, 'styles.css'), 'utf8'))
  .update(await readFile(join(PUBLIC, 'index.html'), 'utf8'))
  .digest('hex')
  .slice(0, 8);
const version = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')).version;
const BUILD = `${version}-${stamp}`;

const indexPath = join(DIST, 'index.html');
let html = await readFile(indexPath, 'utf8');
html = html
  .replaceAll('/styles.css', `/styles.css?v=${BUILD}`)
  .replaceAll('/app.js', `/app.js?v=${BUILD}`)
  .replaceAll('/engine/', `/engine/`)
  .replace('__BUILD__', BUILD);
await writeFile(indexPath, html, 'utf8');

const swPath = join(DIST, 'sw.js');
const sw = await readFile(swPath, 'utf8');
await writeFile(swPath, sw.replaceAll('__BUILD__', BUILD), 'utf8');

console.log(`build stamp ${BUILD}`);
// The bundle is emitted only as _worker.js; nothing else is published from dist/.

// Pages also wants a 404 page for unknown paths.
await writeFile(
  join(DIST, '404.html'),
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Not found — netraindio</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="/favicon.ico" sizes="any">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0a09;color:#f2ede6;
font-family:system-ui,sans-serif;text-align:center;padding:24px}a{color:#e0976d}img{width:56px;height:56px;margin-bottom:18px}</style></head>
<body><div><img src="/logo-96.png" alt="netraindio"><h1 style="font-weight:500">Page not found</h1>
<p style="color:#9b9287">That path does not exist on netraindio.</p>
<p><a href="/">Back to the translator</a></p></div></body></html>
`,
  'utf8',
);

// A sitemap without lastmod tells a crawler nothing about freshness. Stamp the build
// date so a deploy is visible to the search engines that read this file.
const today = new Date().toISOString().slice(0, 10);
const sitemapPath = join(DIST, 'sitemap.xml');
try {
  const sitemap = await readFile(sitemapPath, 'utf8');
  await writeFile(sitemapPath, sitemap.replace('<url>', `<url>\n    <lastmod>${today}</lastmod>`), 'utf8');
} catch {
  // No sitemap in this build: nothing to stamp.
}

const packFiles = (await readdir(join(DIST, 'packs'))).filter((file) => file.endsWith('.json'));
console.log(`dist/ ready for Pages: ${((await stat(join(DIST, '_worker.js'))).size / 1024 / 1024).toFixed(3)} MiB function + ${packFiles.length - 1} language assets (each ≤25 MiB)`);

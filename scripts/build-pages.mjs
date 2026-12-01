/**
 * scripts/build-pages.mjs — produce a Cloudflare Pages deployment directory.
 *
 *   dist/            the whole site: static files + _worker.js (advanced mode)
 *
 * Pages serves `_worker.js` for every request, so the same handler that runs on
 * Workers answers /api/* here, and static files fall through to env.ASSETS.
 */

import { mkdir, readFile, writeFile, readdir, copyFile, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = resolve(ROOT, 'dist');
const PUBLIC = resolve(ROOT, 'public');

// 1. Regenerate the packs from the concept table, so a deploy can never ship stale data.
execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-languages.mjs')], { stdio: 'inherit' });

// 2. Build the single-file bundle.
execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-worker.mjs')], { stdio: 'inherit' });

// 3. Lay out the Pages directory: static assets beside _worker.js.
await mkdir(DIST, { recursive: true });
for (const file of await readdir(PUBLIC)) {
  if (file.endsWith('.map')) continue;
  await copyFile(join(PUBLIC, file), join(DIST, file));
}

const bundle = await readFile(join(DIST, 'worker.js'), 'utf8');
await writeFile(join(DIST, '_worker.js'), bundle, 'utf8');
// The bundle is the worker, not a download: it must not also sit at /worker.js.
await unlink(join(DIST, 'worker.js'));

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

console.log('dist/ ready for Pages: index.html, _worker.js, 404.html and the rest (no raw bundle served)');

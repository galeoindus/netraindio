/**
 * scripts/build-pages.mjs — produce a Cloudflare Pages deployment directory.
 *
 *   dist/            the whole site: static files + _worker.js (advanced mode)
 *
 * Pages serves `_worker.js` for every request, so the same handler that runs on
 * Workers answers /api/* here, and static files fall through to env.ASSETS.
 */

import { mkdir, readFile, writeFile, readdir, copyFile, unlink, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = resolve(ROOT, 'dist');
const PUBLIC = resolve(ROOT, 'public');
const MAX_PAGES_ASSET_BYTES = 25 * 1024 * 1024;
const MAX_WORKER_BYTES = 64 * 1024 * 1024;

// 1. Regenerate the packs from the concept table, so a deploy can never ship stale data.
execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-languages.mjs')], { stdio: 'inherit' });

// 2. Build the single-file bundle.
execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-worker.mjs')], { stdio: 'inherit' });

// 3. Lay out the Pages directory: static assets beside _worker.js.
//    public/engine/ is a directory, so the copy walks the tree rather than one level.
await mkdir(DIST, { recursive: true });
async function copyTree(from, to, prefix = '') {
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name.endsWith('.map')) continue;
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    const label = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      await mkdir(target, { recursive: true });
      await copyTree(source, target, `${label}/`);
      continue;
    }
    const { size } = await stat(source);
    if (size > MAX_PAGES_ASSET_BYTES) {
      throw new Error(`Pages asset ${label} is ${(size / 1024 / 1024).toFixed(2)} MiB; maximum per static asset is 25 MiB.`);
    }
    await copyFile(source, target);
  }
}
await copyTree(PUBLIC, DIST);

const bundle = await readFile(join(DIST, 'worker.js'), 'utf8');
const bundleBytes = Buffer.byteLength(bundle, 'utf8');
if (bundleBytes > MAX_WORKER_BYTES) {
  throw new Error(`Pages _worker.js is ${(bundleBytes / 1024 / 1024).toFixed(2)} MiB; Worker bundle guard is 64 MiB uncompressed.`);
}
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

console.log(`dist/ ready for Pages: ${((await stat(join(DIST, '_worker.js'))).size / 1024 / 1024).toFixed(3)} MiB worker + static assets (each ≤25 MiB)`);

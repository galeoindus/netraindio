/**
 * scripts/build-client.mjs — publish the engine to the browser.
 *
 * The API and the page must never disagree about what the engine did, so the page
 * does not get a second implementation: it gets the same modules, served as plain
 * ES modules under /engine/. Relative imports are preserved, so a copy is exact.
 *
 *   src/nlp/*.js          script, text, translit, identify, names
 *   src/languages/*.js    packs.generated, names.generated, grammar.generated, registry
 *   src/translate/*.js    engine, grammar, understand
 *
 * src/server.js and src/security.js are not published: one is the HTTP surface, the
 * other sets response headers, and neither has anything to do inside a browser tab.
 *
 * The output is committed. That keeps a deploy dependency-free — the assets
 * directory already contains what the page imports — and CI fails if the copies
 * drift from their source, exactly as it does for the generated language packs.
 */

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(ROOT, 'src');
const OUT = resolve(ROOT, 'public/engine');

const DIRS = ['nlp', 'languages', 'translate'];

const BANNER = (file) =>
  `/* Generated from src/${file} by scripts/build-client.mjs — do not edit here. */\n`;

await rm(OUT, { recursive: true, force: true });

let files = 0;
let bytes = 0;
for (const dir of DIRS) {
  await mkdir(join(OUT, dir), { recursive: true });
  for (const name of (await readdir(join(SRC, dir))).sort()) {
    if (!name.endsWith('.js')) continue;
    const rel = `${dir}/${name}`;
    const body = await readFile(join(SRC, rel), 'utf8');
    const text = BANNER(rel) + body;
    await writeFile(join(OUT, dir, name), text, 'utf8');
    files += 1;
    bytes += Buffer.byteLength(text);
  }
}

console.log(`public/engine/ ready: ${files} modules, ${(bytes / 1024).toFixed(0)} KiB, straight from src/`);

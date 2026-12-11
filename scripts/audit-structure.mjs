/**
 * scripts/audit-structure.mjs — the mistakes a test suite does not catch.
 *
 * The engine has tests for behaviour. This checks the shell: ids the script asks for
 * but the page does not have, classes the page uses but the stylesheet never defines,
 * CSS that nothing references any more, buttons without a type, images without alt
 * text, links that open a tab without rel="noreferrer", duplicate ids, and docs that
 * point at files which no longer exist. It reports; it exits non-zero only on the
 * errors that would break the page for a reader.
 *
 *   node scripts/audit-structure.mjs
 */
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFile(join(ROOT, path), 'utf8');

const html = await read('public/index.html');
const css = await read('public/styles.css');
const app = await read('public/app.js');
const server = await read('src/server.js');
const pkg = JSON.parse(await read('package.json'));

const errors = [];
const warnings = [];

/* ── 1. the page ─────────────────────────────────────────────── */

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicateIds.length) errors.push(`duplicate id(s): ${[...new Set(duplicateIds)].join(', ')}`);

// Every $('id') the script uses must exist in the page.
const asked = [...new Set([...app.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((match) => match[1]))];
const missingIds = asked.filter((id) => !ids.includes(id));
if (missingIds.length) errors.push(`app.js asks for id(s) the page does not have: ${missingIds.join(', ')}`);

// A <button> inside a form defaults to submit; none of ours is in a form, but the
// explicit type is what keeps that true after an edit.
const untyped = [...html.matchAll(/<button\b([^>]*)>/g)]
  .filter((match) => !/\btype="/.test(match[1]))
  .map((match) => match[0].slice(0, 60));
if (untyped.length) errors.push(`button without type: ${untyped.join(' | ')}`);

const images = [...html.matchAll(/<img\b([^>]*)>/g)].map((match) => match[1]);
const noAlt = images.filter((attrs) => !/\balt="/.test(attrs));
if (noAlt.length) errors.push(`${noAlt.length} image(s) without alt text`);

const blankLinks = [...html.matchAll(/<a\b([^>]*target="_blank"[^>]*)>/g)]
  .filter((match) => !/rel="[^"]*noreferrer/.test(match[1]));
if (blankLinks.length) errors.push(`${blankLinks.length} target="_blank" link(s) without rel="noreferrer"`);

const labelled = [...html.matchAll(/<label\b[^>]*for="([^"]+)"/g)].map((match) => match[1]);
const orphanLabels = labelled.filter((id) => !ids.includes(id));
if (orphanLabels.length) errors.push(`label points at missing id(s): ${orphanLabels.join(', ')}`);

/* ── 2. the stylesheet ───────────────────────────────────────── */

const defined = new Set([...css.matchAll(/\.([a-z][a-z0-9-]*)/gi)].map((match) => match[1]));
const usedInPage = new Set([...`${html}${app}`.matchAll(/(?:class="|classList\.add\('|el\('[a-z]+', ')([a-z0-9 -]+)/g)]
  .flatMap((match) => match[1].split(/\s+/))
  .filter(Boolean));

const unstyled = [...usedInPage].filter((name) => !defined.has(name) && !['is-on', 'is-done', 'sr-only'].includes(name));
if (unstyled.length) warnings.push(`class used but not styled: ${unstyled.join(', ')}`);

// State classes are composed at runtime (`is-${kind}`), so a static search cannot see
// them; they are listed here rather than reported as dead every run.
const DYNAMIC = ['skip-link', 'sr-only', 'is-on', 'is-done', 'is-live', 'is-busy', 'is-error', 'is-low', 'is-bad', 'is-warning', 'is-clear'];
const dead = [...defined].filter((name) => !usedInPage.has(name) && !DYNAMIC.includes(name));
if (dead.length) warnings.push(`CSS rule with no user (${dead.length}): ${dead.join(', ')}`);

/* ── 3. the script ───────────────────────────────────────────── */

for (const smell of ['console.log', 'debugger', 'TODO', 'FIXME', 'XXX']) {
  const hits = [...app.matchAll(new RegExp(smell.replace('.', '\\.'), 'g'))].length;
  if (hits) warnings.push(`${smell} appears ${hits}× in public/app.js`);
}

/* ── 4. the data ─────────────────────────────────────────────── */

const concepts = JSON.parse(await read('languages/_concepts.json'));
const seen = new Set();
for (const row of concepts.concepts) {
  if (seen.has(row.id)) errors.push(`duplicate concept id "${row.id}"`);
  seen.add(row.id);
  if (!row.pos) errors.push(`concept "${row.id}" has no part of speech`);
  if (!row.en) errors.push(`concept "${row.id}" has no English gloss`);
}

/* ── 5. docs and scripts ─────────────────────────────────────── */

const docs = (await readdir(join(ROOT, 'docs'))).map((file) => `docs/${file}`);
for (const file of ['README.md', ...docs]) {
  const text = await read(file);
  for (const match of text.matchAll(/\]\(([./][^)#]+)\)/g)) {
    const target = match[1];
    if (target.startsWith('http')) continue;
    const path = resolve(dirname(join(ROOT, file)), target);
    if (!existsSync(path)) errors.push(`${file} links to a missing file: ${target}`);
  }
}

const scripts = (await readdir(join(ROOT, 'scripts'))).filter((file) => file.endsWith('.mjs'));
const wired = Object.values(pkg.scripts ?? {}).join(' ');
for (const script of scripts) {
  if (!wired.includes(script)) warnings.push(`scripts/${script} is not wired into package.json`);
}

/* ── 6. the API surface the README promises ──────────────────── */

const readme = await read('README.md');
const promised = [...new Set([...readme.matchAll(/\|\s*`(GET|POST) (\/api\/[a-z/:]+)`/g)].map((match) => match[2].replace(/:[a-z]+/g, '')))];
for (const route of promised) {
  const stem = route.replace(/\/$/, '').replace('/api/', '');
  if (!server.includes(`/api/${stem}`)) errors.push(`README promises ${route} but src/server.js does not route it`);
}

/* ── report ──────────────────────────────────────────────────── */

for (const warning of warnings) console.log(`warn  ${warning}`);
for (const error of errors) console.error(`error ${error}`);
console.log(`\n${errors.length} error(s), ${warnings.length} warning(s) · ${ids.length} ids · ${defined.size} CSS classes · ${concepts.concepts.length} concepts`);
process.exit(errors.length ? 1 : 0);

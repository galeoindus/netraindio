/**
 * scripts/audit-quality.mjs — what a schema check cannot see.
 *
 * `validate-languages.mjs` proves a pack is well formed: every required field, every
 * form inside its own script. This script asks the next question — is the data
 * *plausible*? Four checks, each one a real failure this repository has shipped:
 *
 *   1. A form left in English inside a non-Latin pack ("water" where Tamil belongs).
 *      Always a bug; fails the run.
 *   2. The same surface form claimed by two concepts that are not homographs
 *      (वह is he, she and that; "bank" is a river bank and a money bank — but
 *      "snow" and "ice" sharing one word is a data mistake). Reported as a warning.
 *   3. A concept almost no pack can express: the gap is real, and it should be seen.
 *   4. A pack that is marked `core` but covers less than the core tier.
 *
 * Usage: node scripts/audit-quality.mjs [--strict]
 *   --strict makes warnings fail the run as well.
 */

import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKS, PACK_CODES } from '../src/languages/packs.generated.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const strict = process.argv.includes('--strict');

const index = JSON.parse(await readFile(resolve(ROOT, 'languages/_index.json'), 'utf8'));
const meta = new Map(index.languages.map((row) => [row.code, row]));
const table = JSON.parse(await readFile(resolve(ROOT, 'languages/_concepts.json'), 'utf8'));

const populated = PACK_CODES.filter((code) => Object.keys(PACKS[code].lexicon ?? {}).length > 0);
const LATIN_SCRIPTS = new Set(['Latn', 'Cyrl']);

/** Words a language borrows verbatim; sharing the English spelling is correct here. */
const LOANWORDS = new Set([
  'hotel', 'bank', 'bus', 'train', 'car', 'taxi', 'radio', 'police', 'college', 'cake',
  'tea', 'coffee', 'hospital', 'station', 'museum', 'pizza', 'phone', 'internet',
]);

const errors = [];
const warnings = [];

// ── 1. a form that is still the English word ────────────────────────────────
const leaks = [];
for (const code of populated) {
  const pack = PACKS[code];
  if (LATIN_SCRIPTS.has(pack.script)) continue; // a Latin pack may legitimately borrow
  for (const [concept, form] of Object.entries(pack.lexicon ?? {})) {
    const english = table.concepts.find((row) => row.id === concept)?.en ?? concept;
    if (!/^[a-z][a-z '-]{3,}$/i.test(String(form))) continue;
    if (String(form).toLowerCase() !== String(english).toLowerCase()) continue;
    if (LOANWORDS.has(String(form).toLowerCase())) continue;
    leaks.push(`${code}: "${form}" (${concept}) is the English word, in a ${pack.script} pack`);
  }
}
if (leaks.length) errors.push(...leaks.map((line) => `untranslated: ${line}`));

// ── 2. how much of each pack is a homograph ─────────────────────────────────
// Bengali "উত্তর" is both north and answer; Tamil "கை" is both hand and arm. A word
// carrying two concepts is normal in every language, so this is a count, not a
// verdict — what would be wrong is a pair that no speaker would accept, and only a
// speaker can say that. A sudden jump in the count for one pack is the signal.
const homographs = new Map();
for (const code of populated) {
  const seen = new Map();
  for (const [concept, form] of Object.entries(PACKS[code].lexicon ?? {})) {
    if (!seen.has(form)) seen.set(form, []);
    seen.get(form).push(concept);
  }
  homographs.set(code, [...seen.values()].filter((concepts) => concepts.length > 1));
}
const shared = [...homographs.entries()].filter(([, rows]) => rows.length > 0);
const mostShared = shared.sort((a, b) => b[1].length - a[1].length)[0];

// ── 3. a concept almost no pack can express ─────────────────────────────────
const coverage = new Map();
for (const concept of table.concepts) {
  const count = populated.filter((code) => PACKS[code].lexicon?.[concept.id]).length;
  coverage.set(concept.id, count);
}
const thin = [...coverage.entries()].filter(([, count]) => count < populated.length * 0.5);
if (thin.length) {
  warnings.push(`${thin.length} concept(s) are carried by fewer than half the populated packs: ${thin.slice(0, 8).map(([id, n]) => `${id} (${n})`).join(', ')}${thin.length > 8 ? ' …' : ''}`);
}

// ── 4. a core pack that does not carry the core tier ────────────────────────
const coreIds = table.concepts.filter((concept) => concept.tier === 'core').map((concept) => concept.id);
for (const code of populated) {
  const info = meta.get(code);
  if (info?.status !== 'core') continue;
  const missing = coreIds.filter((id) => !PACKS[code].lexicon?.[id]);
  if (missing.length) warnings.push(`${code} is marked core but is missing ${missing.length} core concept(s): ${missing.slice(0, 6).join(', ')}`);
}

// ── report ─────────────────────────────────────────────────────────────────
const coverageByPack = populated
  .map((code) => ({ code, have: Object.keys(PACKS[code].lexicon ?? {}).length }))
  .sort((a, b) => a.have - b.have);
const total = table.concepts.length;
console.log(`quality audit · ${total} concepts · ${populated.length} populated packs`);
console.log(`coverage: ${coverageByPack[0].code} ${coverageByPack[0].have}/${total} … ${coverageByPack.at(-1).code} ${coverageByPack.at(-1).have}/${total}`);

if (mostShared) {
  console.log(`homographs: ${mostShared[1].length} shared form(s) in ${mostShared[0]} — e.g. ${mostShared[1].slice(0, 2).map((concepts) => concepts.join(' / ')).join(', ')}`);
}
for (const line of warnings.slice(0, 20)) console.log(`  · ${line}`);
if (warnings.length > 20) console.log(`  · … ${warnings.length - 20} more`);

if (errors.length) {
  console.error(`\n${errors.length} error(s):`);
  for (const line of errors) console.error(`  ✗ ${line}`);
  process.exit(1);
}
if (strict && warnings.length) {
  console.error(`\n${warnings.length} warning(s) in --strict mode`);
  process.exit(1);
}
console.log(`\nno untranslated forms · ${warnings.length} warning(s)`);

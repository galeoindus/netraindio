/**
 * scripts/build-languages.mjs — expand the concept table into one pack per language.
 *
 *   languages/_index.json      one row per language (script, family, word order, status)
 *   languages/_concepts.json   one row per concept, with a form per language that can vouch for it
 *   languages/_names.json      one canonical roman spelling per person and place
 *   languages/_grammar.json    copula and case markers, per language
 *   languages/_signals.json    source-language clues, never used as translation words
 *        │
 *        ├── languages/<code>.json              the human-readable pack, committed to the repo
 *        ├── src/languages/packs.generated.js   the same packs as an ES module the runtime imports
 *        ├── src/languages/names.generated.js   the name gazetteer, keyed for lookup
 *        └── src/languages/grammar.generated.js copula and case markers, keyed by language
 *
 * Nothing is invented here. A language with no form for a concept simply has no entry
 * for it, and the engine reports the gap instead of guessing.
 */

import { readFile, writeFile, readdir, unlink, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LANG_DIR = resolve(ROOT, 'languages');
const OUT_DIR = resolve(ROOT, 'src/languages');
await mkdir(OUT_DIR, { recursive: true });

const index = JSON.parse(await readFile(resolve(LANG_DIR, '_index.json'), 'utf8'));
const table = JSON.parse(await readFile(resolve(LANG_DIR, '_concepts.json'), 'utf8'));
const world = JSON.parse(await readFile(resolve(LANG_DIR, '_world.json'), 'utf8'));
const english = JSON.parse(await readFile(resolve(LANG_DIR, '_english.json'), 'utf8'));
const names = JSON.parse(await readFile(resolve(LANG_DIR, '_names.json'), 'utf8'));
const grammar = JSON.parse(await readFile(resolve(LANG_DIR, '_grammar.json'), 'utf8'));
const signals = JSON.parse(await readFile(resolve(LANG_DIR, '_signals.json'), 'utf8'));

// World-language rows and English surface forms live in their own files so the
// Indian-language table stays readable; merge them here, once.
for (const concept of table.concepts) {
  for (const [code, block] of Object.entries(world.languages)) {
    const form = block.forms?.[concept.id];
    if (form && !concept.forms[code]) concept.forms[code] = form;
  }
}
for (const [english_, row] of Object.entries(world.languages)) {
  for (const [digit, form] of Object.entries(row.numbers ?? {})) {
    if (!table.numbers[digit]) table.numbers[digit] = {};
    if (!table.numbers[digit][english_]) table.numbers[digit][english_] = form;
  }
  for (const [en, form] of Object.entries(row.phrases ?? {})) {
    const row2 = table.phrases.find((phrase) => phrase.en === en);
    if (row2 && !row2.forms[english_]) row2.forms[english_] = form;
  }
}

const codes = index.languages.map((language) => language.code);

function buildPack(meta) {
  const lexicon = {};
  const phrases = {};
  const numbers = {};
  const pos = {};

  for (const concept of table.concepts) {
    const form = concept.forms[meta.code] ?? (meta.code === 'en' ? concept.en : undefined);
    if (form) {
      lexicon[concept.id] = form;
      pos[concept.id] = concept.pos;
    }
  }
  for (const phrase of table.phrases) {
    const form = phrase.forms[meta.code] ?? (meta.code === 'en' ? phrase.en : undefined);
    if (form) phrases[phrase.en] = form;
  }
  for (const [digit, row] of Object.entries(table.numbers)) {
    const form = row[meta.code] ?? (meta.code === 'en' ? row.en : undefined);
    if (form) numbers[digit] = form;
  }

  return {
    code: meta.code,
    name: meta.name,
    native: meta.native,
    script: meta.script,
    direction: meta.direction,
    family: meta.family,
    wordOrder: meta.wordOrder,
    punctuation: meta.punctuation,
    status: meta.status,
    region: meta.region,
    version: 1,
    generated: 'scripts/build-languages.mjs — edit languages/_concepts.json, not this file',
    stats: { lexicon: Object.keys(lexicon).length, phrases: Object.keys(phrases).length, numbers: Object.keys(numbers).length, signals: (signals.languages[meta.code] ?? []).length },
    signals: signals.languages[meta.code] ?? [],
    pos,
    variants: meta.code === 'en' ? english.variants : undefined,
    grammar: grammar.languages[meta.code] ?? null,
    lexicon,
    phrases,
    numbers,
  };
}

const packs = {};
for (const meta of index.languages) {
  const pack = buildPack(meta);
  packs[meta.code] = pack;
  await writeFile(resolve(LANG_DIR, `${meta.code}.json`), `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
}

// Remove packs for languages that are no longer in the index.
for (const file of await readdir(LANG_DIR)) {
  if (!file.endsWith('.json') || file.startsWith('_')) continue;
  const code = file.slice(0, -5);
  if (!codes.includes(code)) await unlink(resolve(LANG_DIR, file));
}

const banner = `/**
 * packs.generated.js — generated by scripts/build-languages.mjs. Do not edit.
 *
 * Every language pack, keyed by ISO code. Generated from languages/_index.json and
 * languages/_concepts.json so the runtime never has to fetch a file at request time.
 */`;

const module = `${banner}

export const PACKS = ${JSON.stringify(packs, null, 2)};

export const PACK_CODES = ${JSON.stringify(codes)};

/** The concepts every core pack must carry; the rest is the extended vocabulary. */
export const CORE_CONCEPTS = ${JSON.stringify(table.concepts.filter((concept) => (concept.tier ?? 'core') === 'core').map((concept) => concept.id))};
`;

await writeFile(resolve(OUT_DIR, 'packs.generated.js'), module, 'utf8');

/** The gazetteer, flattened to one lowercased key per name for a single Map lookup. */
const gazetteer = { people: {}, places: {} };
const titleCase = (word) => word.charAt(0).toUpperCase() + word.slice(1);
for (const [name, roman] of Object.entries(names.people)) {
  gazetteer.people[name.toLowerCase()] = { roman, latin: titleCase(name), type: 'person' };
}
for (const [name, row] of Object.entries(names.places)) {
  gazetteer.places[name.toLowerCase()] = {
    roman: row.roman,
    latin: titleCase(name),
    type: 'place',
    forms: row.forms ?? {},
  };
}

const namesModule = `/**
 * names.generated.js — generated by scripts/build-languages.mjs. Do not edit.
 *
 * Source: languages/_names.json. One canonical roman spelling per name, plus the
 * native form of a place where a transliteration would be wrong (India is भारत).
 */

export const NAMES = ${JSON.stringify(gazetteer, null, 2)};
`;

const grammarModule = `/**
 * grammar.generated.js — generated by scripts/build-languages.mjs. Do not edit.
 *
 * Source: languages/_grammar.json. Copula and case markers per language. A language
 * with no entry is translated word by word, and the engine says so.
 */

export const GRAMMAR = ${JSON.stringify(grammar.languages, null, 2)};
`;

await writeFile(resolve(OUT_DIR, 'names.generated.js'), namesModule, 'utf8');
await writeFile(resolve(OUT_DIR, 'grammar.generated.js'), grammarModule, 'utf8');

const total = codes.length;
const withLexicon = codes.filter((code) => packs[code].stats.lexicon > 0).length;
console.log(`built ${total} packs (${withLexicon} with a lexicon) → languages/*.json, src/languages/packs.generated.js`);
console.log(`built ${Object.keys(names.people).length} people + ${Object.keys(names.places).length} places, grammar for ${Object.keys(grammar.languages).length} languages`);
for (const code of codes) {
  const stats = packs[code].stats;
  console.log(`  ${code.padEnd(4)} ${String(stats.lexicon).padStart(3)} concepts · ${String(stats.phrases).padStart(2)} phrases · ${String(stats.numbers).padStart(2)} numbers  ${packs[code].status}`);
}

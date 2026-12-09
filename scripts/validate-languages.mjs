/**
 * scripts/validate-languages.mjs — check every pack before it reaches a user.
 *
 * Catches the mistakes a concept table invites: a form in the wrong script, a
 * stray Latin letter in a Devanagari pack, a duplicate surface form mapping to two
 * concepts, a pack that drifted from the generated copy — and, since names and
 * grammar are data too, a gazetteer spelling the transliterator cannot read and a
 * copula or case marker written in the wrong script.
 *
 *   node scripts/validate-languages.mjs      # exit 1 on any error
 */

import { readFile } from 'node:fs/promises';
import { parseRoman } from '../src/nlp/translit.js';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LANG_DIR = resolve(ROOT, 'languages');

const RANGES = {
  Latn: [[0x0041, 0x024f], [0x1e00, 0x1eff]],
  Deva: [[0x0900, 0x097f], [0xa8e0, 0xa8ff]],
  Beng: [[0x0980, 0x09ff]],
  Guru: [[0x0a00, 0x0a7f]],
  Gujr: [[0x0a80, 0x0aff]],
  Orya: [[0x0b00, 0x0b7f]],
  Taml: [[0x0b80, 0x0bff]],
  Telu: [[0x0c00, 0x0c7f]],
  Knda: [[0x0c80, 0x0cff]],
  Mlym: [[0x0d00, 0x0d7f]],
  Arab: [[0x0600, 0x06ff], [0x0750, 0x077f], [0xfb50, 0xfdff], [0xfe70, 0xfeff]],
  Olck: [[0x1c50, 0x1c7f]],
  Mtei: [[0xabc0, 0xabff]],
  Cyrl: [[0x0400, 0x04ff], [0x0500, 0x052f]],
  Hans: [[0x4e00, 0x9fff], [0x3400, 0x4dbf], [0xf900, 0xfaff]],
  Jpan: [[0x3040, 0x309f], [0x30a0, 0x30ff], [0x4e00, 0x9fff], [0x31f0, 0x31ff]],
  Kore: [[0xac00, 0xd7af], [0x1100, 0x11ff], [0x3130, 0x318f]],
};

// Characters allowed in any pack: space, digits, common punctuation, the danda,
// the Devanagari abbreviation sign, and the zero-width joiner/non-joiner.
const COMMON = new Set([
  0x20, 0x09, 0x2d, 0x2e, 0x2c, 0x3f, 0x21, 0x3a, 0x3b, 0x27, 0x2018, 0x2019,
  0x201c, 0x201d, 0x0964, 0x0965, 0x0970, 0x200c, 0x200d, 0x060c, 0x061f, 0x0640,
]);
const isDigit = (cp) => cp >= 0x30 && cp <= 0x39;
const isAsciiLetter = (cp) => (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);

const index = JSON.parse(await readFile(resolve(LANG_DIR, '_index.json'), 'utf8'));
const table = JSON.parse(await readFile(resolve(LANG_DIR, '_concepts.json'), 'utf8'));
const world = JSON.parse(await readFile(resolve(LANG_DIR, '_world.json'), 'utf8'));
const signals = JSON.parse(await readFile(resolve(LANG_DIR, '_signals.json'), 'utf8'));

// The build merges world-language seed forms before generating the packs. Validate
// the same merged data here, or the validator would report real packs as empty.
for (const concept of table.concepts) {
  for (const [code, block] of Object.entries(world.languages)) {
    const form = block.forms?.[concept.id];
    if (form && !concept.forms[code]) concept.forms[code] = form;
  }
}
for (const [code, row] of Object.entries(world.languages)) {
  for (const [digit, form] of Object.entries(row.numbers ?? {})) {
    if (!table.numbers[digit]) table.numbers[digit] = {};
    if (!table.numbers[digit][code]) table.numbers[digit][code] = form;
  }
  for (const [english, form] of Object.entries(row.phrases ?? {})) {
    const phrase = table.phrases.find((item) => item.en === english);
    if (phrase && !phrase.forms[code]) phrase.forms[code] = form;
  }
}
const names = JSON.parse(await readFile(resolve(LANG_DIR, '_names.json'), 'utf8'));
const grammar = JSON.parse(await readFile(resolve(LANG_DIR, '_grammar.json'), 'utf8'));

const errors = [];
const warnings = [];
const codes = new Set(index.languages.map((language) => language.code));
const REQUIRED = ['code', 'name', 'native', 'script', 'direction', 'family', 'wordOrder', 'punctuation', 'status', 'region'];

for (const meta of index.languages) {
  for (const field of REQUIRED) {
    if (!meta[field]) errors.push(`${meta.code}: missing field "${field}"`);
  }
  if (!RANGES[meta.script]) errors.push(`${meta.code}: unknown script "${meta.script}"`);
  if (!['core', 'partial', 'template'].includes(meta.status)) errors.push(`${meta.code}: bad status "${meta.status}"`);
}

// Language-identification signals must be in the writing system they claim to identify.
for (const [code, entries] of Object.entries(signals.languages ?? {})) {
  const meta = index.languages.find((language) => language.code === code);
  if (!meta) {
    errors.push(`signals: unknown language "${code}"`);
    continue;
  }
  if (!Array.isArray(entries)) {
    errors.push(`signals: ${code} must be an array`);
    continue;
  }
  const seen = new Set();
  for (const signal of entries) {
    if (typeof signal !== 'string' || !signal.trim()) {
      errors.push(`signals: ${code} has an empty or non-string entry`);
      continue;
    }
    if (seen.has(signal)) errors.push(`signals: ${code} repeats "${signal}"`);
    seen.add(signal);
    checkScript(code, meta.script, 'language signal', signal);
  }
}

// A surface form must sit in the script the language declares.
function checkScript(code, script, where, value) {
  const ranges = RANGES[script];
  if (!ranges) return;
  for (const char of value) {
    const cp = char.codePointAt(0);
    if (COMMON.has(cp) || isDigit(cp)) continue;
    if (script === 'Latn' && isAsciiLetter(cp)) continue;
    const inRange = ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
    if (!inRange) {
      errors.push(`${code}: "${value}" (${where}) has ${char} U+${cp.toString(16).toUpperCase().padStart(4, '0')} outside ${script}`);
      return;
    }
  }
}

const seenConcepts = new Set();
for (const concept of table.concepts) {
  if (seenConcepts.has(concept.id)) errors.push(`duplicate concept id "${concept.id}"`);
  seenConcepts.add(concept.id);
  if (!concept.en) errors.push(`concept "${concept.id}" has no English form`);
  const POS = table.meta?.posValues ?? ['pron', 'noun', 'verb', 'adj', 'adv'];
  if (!POS.includes(concept.pos)) errors.push(`concept "${concept.id}" has bad pos "${concept.pos}"`);
  for (const [code, form] of Object.entries(concept.forms)) {
    if (!codes.has(code)) errors.push(`concept "${concept.id}" has a form for unknown language "${code}"`);
    if (!form.trim()) errors.push(`concept "${concept.id}" has an empty ${code} form`);
    const meta = index.languages.find((language) => language.code === code);
    if (meta) checkScript(code, meta.script, `concept ${concept.id}`, form);
  }
}

for (const phrase of table.phrases) {
  for (const [code, form] of Object.entries(phrase.forms)) {
    if (!codes.has(code)) errors.push(`phrase "${phrase.en}" has a form for unknown language "${code}"`);
    const meta = index.languages.find((language) => language.code === code);
    if (meta) checkScript(code, meta.script, `phrase ${phrase.en}`, form);
  }
}

for (const [digit, row] of Object.entries(table.numbers)) {
  for (const [code, form] of Object.entries(row)) {
    if (code === 'en') continue;
    if (!codes.has(code)) errors.push(`number ${digit} has a form for unknown language "${code}"`);
    const meta = index.languages.find((language) => language.code === code);
    if (meta) checkScript(code, meta.script, `number ${digit}`, form);
  }
}

// Every core pack must carry the whole concept space: a hole here is a word the
// engine would report as missing for a language that claims to be complete.
const CORE = index.languages.filter((language) => language.status === 'core').map((language) => language.code);
for (const code of CORE) {
  const missing = table.concepts
    .filter((concept) => (concept.tier ?? 'core') === 'core')
    .filter((concept) => !concept.forms[code] && code !== 'en')
    .map((concept) => concept.id);
  if (missing.length) errors.push(`${code}: core pack is missing ${missing.length} core concept(s) — ${missing.join(', ')}`);
}

// ── names ────────────────────────────────────────────────────
// A name is written in one roman scheme and rewritten into every script, so a
// character outside that scheme silently produces a broken name everywhere.
// Every unit of a roman spelling must be a sound the transliterator knows.
// A space is a word break inside a name ("dakShiNa afrikaa"); everything else must
// be a sound the transliterator knows.
const romanIsReadable = (roman) => parseRoman(roman).every((unit) => unit.type !== 'other' || unit.key === ' ');
const nameByCode = new Map(index.languages.map((language) => [language.code, language]));

for (const [name, row] of Object.entries(names.people)) {
  // A person is either a bare roman spelling or { roman, forms } when a script needs
  // its own spelling (Tamil ராகுல், Urdu راہول).
  const roman = typeof row === 'string' ? row : row.roman;
  if (!roman || !String(roman).trim()) errors.push(`name "${name}": empty roman spelling`);
  else if (!romanIsReadable(String(roman))) errors.push(`name "${name}": roman "${roman}" has characters the scheme cannot read`);
  for (const [code, form] of Object.entries(typeof row === 'object' && row ? (row.forms ?? {}) : {})) {
    const meta = nameByCode.get(code);
    if (!meta) {
      errors.push(`name "${name}" has a form for unknown language "${code}"`);
      continue;
    }
    checkScript(code, meta.script, `name ${name}`, form);
  }
}

for (const [name, row] of Object.entries(names.places)) {
  if (!romanIsReadable(row.roman ?? '')) errors.push(`place "${name}": roman "${row.roman}" has characters the scheme cannot read`);
  for (const [code, form] of Object.entries(row.forms ?? {})) {
    const meta = nameByCode.get(code);
    if (!meta) {
      errors.push(`place "${name}" has a form for unknown language "${code}"`);
      continue;
    }
    checkScript(code, meta.script, `place ${name}`, form);
  }
}

// ── grammar ──────────────────────────────────────────────────
for (const [code, row] of Object.entries(grammar.languages)) {
  const meta = nameByCode.get(code);
  if (!meta) {
    errors.push(`grammar: unknown language "${code}"`);
    continue;
  }
  if (row.copula) checkScript(code, meta.script, 'grammar copula', row.copula);
  for (const [role, marker] of Object.entries(row.post ?? {})) {
    if (!['dat', 'loc', 'abl', 'com', 'ben', 'gen'].includes(role)) errors.push(`${code}: unknown case role "${role}"`);
    checkScript(code, meta.script, `grammar ${role}`, marker);
  }
}

// The committed packs must match the table they claim to come from.
for (const meta of index.languages) {
  let pack;
  try {
    pack = JSON.parse(await readFile(resolve(LANG_DIR, `${meta.code}.json`), 'utf8'));
  } catch {
    errors.push(`${meta.code}: languages/${meta.code}.json is missing or unreadable — run npm run languages`);
    continue;
  }
  if (pack.name !== meta.name) errors.push(`${meta.code}: pack name drifted from the index`);
  const expectedSignals = signals.languages?.[meta.code] ?? [];
  if (JSON.stringify(pack.signals ?? []) !== JSON.stringify(expectedSignals)) errors.push(`${meta.code}: generated language signals drifted — run npm run languages`);
  const expectedLexicon = table.concepts.filter((concept) => concept.forms[meta.code] ?? meta.code === 'en').length;
  if (Object.keys(pack.lexicon).length !== expectedLexicon) {
    warnings.push(`${meta.code}: pack has ${Object.keys(pack.lexicon).length} concepts, table has ${expectedLexicon} — run npm run languages`);
  }
}

// Two concepts sharing one surface form inside a language is usually a mistake.
for (const meta of index.languages) {
  let pack;
  try {
    pack = JSON.parse(await readFile(resolve(LANG_DIR, `${meta.code}.json`), 'utf8'));
  } catch {
    continue;
  }
  const byForm = new Map();
  for (const [id, form] of Object.entries(pack.lexicon)) {
    const key = form.trim();
    if (!byForm.has(key)) byForm.set(key, []);
    byForm.get(key).push(id);
  }
  for (const [form, ids] of byForm) {
    if (ids.length > 1) warnings.push(`${meta.code}: "${form}" is used for ${ids.join(', ')}`);
  }
}

const summary = `${index.languages.length} packs · ${table.concepts.length} concepts · ${table.phrases.length} phrases · ${table.numbers ? Object.keys(table.numbers).length : 0} numbers · ${Object.keys(names.people).length} people · ${Object.keys(names.places).length} places · grammar for ${Object.keys(grammar.languages).length}`;
if (warnings.length) {
  console.log(`warnings (${warnings.length}):`);
  for (const warning of warnings) console.log(`  · ${warning}`);
}
if (errors.length) {
  console.error(`errors (${errors.length}):`);
  for (const error of errors) console.error(`  ✗ ${error}`);
  console.error(`\n${summary}`);
  process.exit(1);
}
console.log(`ok — ${summary}, no errors`);

/**
 * scripts/build-languages.mjs — expand the concept table into one pack per language.
 *
 *   languages/_index.json      one row per language (script, family, word order, status)
 *   languages/_concepts.json   one row per concept, with a form per language that can vouch for it
 *   languages/_names.json      one canonical roman spelling per person and place
 *   languages/_grammar.json    copula and case markers, per language
 *   languages/_morphology.json present-tense verb endings, per language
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
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LANG_DIR = resolve(ROOT, 'languages');
const OUT_DIR = resolve(ROOT, 'src/languages');
const PUBLIC_PACK_DIR = resolve(ROOT, 'public/packs');
await mkdir(OUT_DIR, { recursive: true });
await mkdir(PUBLIC_PACK_DIR, { recursive: true });

const index = JSON.parse(await readFile(resolve(LANG_DIR, '_index.json'), 'utf8'));
const table = JSON.parse(await readFile(resolve(LANG_DIR, '_concepts.json'), 'utf8'));
const world = JSON.parse(await readFile(resolve(LANG_DIR, '_world.json'), 'utf8'));
const english = JSON.parse(await readFile(resolve(LANG_DIR, '_english.json'), 'utf8'));
const variants = JSON.parse(await readFile(resolve(LANG_DIR, '_variants.json'), 'utf8'));
const names = JSON.parse(await readFile(resolve(LANG_DIR, '_names.json'), 'utf8'));
const grammar = JSON.parse(await readFile(resolve(LANG_DIR, '_grammar.json'), 'utf8'));
const morphology = JSON.parse(await readFile(resolve(LANG_DIR, '_morphology.json'), 'utf8'));
const signals = JSON.parse(await readFile(resolve(LANG_DIR, '_signals.json'), 'utf8'));
const packageMeta = JSON.parse(await readFile(resolve(ROOT, 'package.json'), 'utf8'));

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

/**
 * Pack-level execution profile. Only stable facts already represented in this
 * repository are asserted; missing morphology/grammar is explicitly marked as
 * unimplemented rather than filled with fabricated linguistic rules.
 */
function buildProfile(meta, lexicon, phrases, numbers, languageGrammar, languageSignals) {
  const noSpaceScript = ['Hans', 'Jpan'].includes(meta.script);
  const count = (value) => Object.keys(value ?? {}).length;
  const hasGrammar = Boolean(languageGrammar);
  const vocabularyExists = count(lexicon) > 0;
  const pending = 'awaiting-first-party-language-review';
  return {
    identity: {
      code: meta.code, name: meta.name, nativeName: meta.native,
      family: meta.family, region: meta.region, script: meta.script,
      direction: meta.direction, wordOrder: meta.wordOrder,
    },
    orthography: {
      primaryScript: meta.script,
      direction: meta.direction,
      normalization: 'NFC',
      punctuation: meta.punctuation,
      alternateScripts: [],
      abbreviationRules: { status: 'not-implemented', entries: [] },
      orthographicVariants: { status: 'not-implemented', entries: [] },
      reviewState: 'primary-script-from-project-catalogue',
    },
    alphabet: {
      status: pending,
      unicodeScript: meta.script,
      graphemeInventory: [],
      note: 'A reviewed grapheme/letter inventory has not yet been added to the first-party tables.',
    },
    phonology: {
      status: 'not-implemented',
      phonemes: [],
      syllablePatterns: [],
      stressRules: [],
      toneRules: [],
    },
    tokenization: {
      strategy: noSpaceScript ? 'longest-dictionary-match' : 'unicode-word-boundary',
      phraseMatching: 'longest-first',
      unicodeNormalization: 'NFC-plus-lookup-normalization',
      whitespaceRequired: !noSpaceScript,
      trieBuiltAtRuntime: noSpaceScript,
      punctuationAware: true,
    },
    syntax: {
      canonicalWordOrder: meta.wordOrder,
      grammarRules: languageGrammar ? Object.keys(languageGrammar.post ?? {}) : [],
      grammarStatus: hasGrammar ? 'project-rules-present' : 'no-verified-rules',
      sentencePatterns: [],
      sentencePatternStatus: pending,
    },
    morphology: {
      status: 'not-implemented',
      rules: [],
      inflections: [],
      derivations: [],
      agreement: [],
      note: 'No morphology is generated or guessed. Add reviewed rules with native-speaker examples before enabling this section.',
    },
    semantics: {
      representation: 'shared-first-party-concept-ids',
      conceptCount: count(lexicon),
      wordSenseDisambiguation: 'not-implemented',
      semanticRoles: [],
    },
    transliteration: {
      nameSupport: 'Netraindio first-party phonetic name transfer',
      generalTextTransliteration: 'not-a-translation-mode',
      schemes: [],
      note: 'Names may be carried into the target script; this does not imply general text transliteration support.',
    },
    languageIdentification: {
      signals: languageSignals,
      method: 'script-plus-pack-vocabulary-and-signal-scoring',
      needsManualConfirmationWhenAmbiguous: true,
    },
    dialects: { status: pending, variants: [] },
    stopwords: { status: 'not-implemented', entries: [] },
    idioms: { status: 'not-implemented', entries: [] },
    compounds: { status: 'not-implemented', entries: [] },
    examples: { status: 'not-implemented', sentencePairs: [] },
    content: {
      lexiconEntries: count(lexicon),
      phraseEntries: count(phrases),
      numberEntries: count(numbers),
      vocabularyStatus: vocabularyExists ? 'first-party-project-vocabulary' : 'awaiting-first-party-language-review',
      dataCompleteness: vocabularyExists ? 'partial-or-core-see-pack-status' : 'metadata-schema-only',
      idiomEntries: 0,
      compoundEntries: 0,
      sentencePairEntries: 0,
    },
    model: {
      engineType: 'first-party-dictionary-and-rules',
      modelWeightsBundled: false,
      neuralInference: false,
      runtime: 'Netraindio JavaScript engine',
      trainingCorpus: 'not-included',
    },
    quality: {
      unknownTerms: 'preserved-and-reported',
      coverage: 'measured-per-request',
      automaticFabrication: false,
      nativeSpeakerReview: meta.status === 'template' ? 'required-before-translation-claims' : 'recommended-for-expansion',
    },
  };
}

/** Surface variants for one language: a second spelling, a synonym, an inflection. */
function variantsFor(code) {
  const out = {};
  for (const [concept, forms] of Object.entries(variants.variants ?? {})) {
    const list = forms[code];
    if (!list) continue;
    const parts = list.split('|').map((form) => form.trim()).filter(Boolean);
    if (parts.length) out[concept] = parts;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A case marker the source language writes is a role the engine can carry across. */
function sourceParticlesFor(rule) {
  const out = {};
  for (const [role, marker] of Object.entries(rule?.post ?? {})) {
    if (marker && !out[marker]) out[marker] = role;
  }
  return Object.keys(out).length ? out : undefined;
}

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
  // A dictionary form that is more than one word is matched the way a phrase is:
  // "बंद करना" (close), "por favor" (please), "how many". Without this the analyser
  // split it into words the target pack may not hold, and the entry never matched.
  for (const [concept, form] of Object.entries(lexicon)) {
    if (!phrases[concept] && /\s/.test(String(form).trim())) phrases[concept] = form;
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
    version: 3,
    schemaVersion: 1,
    packFormat: 'netraindio.language-pack',
    engineVersion: packageMeta.version,
    resourceState: meta.status === 'template' ? 'awaiting-first-party-language-review' : 'first-party-project-data',
    sources: [{ name: 'Netraindio repository language tables', type: 'first-party', files: ['languages/_index.json', 'languages/_concepts.json', 'languages/_world.json', 'languages/_grammar.json', 'languages/_signals.json', 'languages/_variants.json'], externalRuntimeDependency: false }],
    generated: 'scripts/build-languages.mjs — edit languages/_concepts.json, not this file',
    stats: { lexicon: Object.keys(lexicon).length, phrases: Object.keys(phrases).length, numbers: Object.keys(numbers).length, signals: (signals.languages[meta.code] ?? []).length },
    signals: signals.languages[meta.code] ?? [],
    pos,
    variants: meta.code === 'en' ? english.variants : variantsFor(meta.code),
    grammar: (() => {
      const rule = grammar.languages[meta.code];
      if (!rule) return null;
      // The marker a language writes after a noun is also the marker a reader types:
      // giving it a role lets "घर में" come back as "in the house".
      // A curated list wins: Japanese marks は / が / を as "particle, no role" on
      // purpose, and a derived table must not turn them into unknown words.
      return { ...rule, sourceParticles: { ...sourceParticlesFor(rule), ...(rule.sourceParticles ?? {}) } };
    })(),
    profile: buildProfile(meta, lexicon, phrases, numbers, grammar.languages[meta.code] ?? null, signals.languages[meta.code] ?? []),
    lexicon,
    phrases,
    numbers,
  };
}

const packs = {};
const manifestPacks = [];
for (const meta of index.languages) {
  const pack = buildPack(meta);
  packs[meta.code] = pack;
  const readable = `${JSON.stringify(pack, null, 2)}\n`;
  const asset = `${JSON.stringify(pack)}\n`;
  const bytes = Buffer.byteLength(asset, 'utf8');
  const sha256 = createHash('sha256').update(asset).digest('hex');
  await writeFile(resolve(LANG_DIR, `${meta.code}.json`), readable, 'utf8');
  // Public assets are compact and independently cacheable; source JSON remains readable.
  await writeFile(resolve(PUBLIC_PACK_DIR, `${meta.code}.json`), asset, 'utf8');
  manifestPacks.push({
    code: meta.code, name: meta.name, native: meta.native, script: meta.script, direction: meta.direction,
    status: meta.status, resourceState: pack.resourceState, stats: pack.stats,
    url: `/packs/${meta.code}.json`, file: `${meta.code}.json`, bytes, mib: Number((bytes / 1024 / 1024).toFixed(4)), sha256,
    maxBytes: 25 * 1024 * 1024, withinCloudflareLimit: bytes <= 25 * 1024 * 1024,
    independentlyCacheable: true, includes: ['identity', 'orthography', 'alphabet', 'phonology', 'tokenization', 'syntax', 'morphology', 'semantics', 'transliteration', 'languageIdentification', 'dialects', 'stopwords', 'idioms', 'compounds', 'examples', 'model', 'quality', 'grammar', 'lexicon', 'phrases', 'numbers'],
  });
}

// Remove packs for languages that are no longer in the index.
for (const file of await readdir(LANG_DIR)) {
  if (!file.endsWith('.json') || file.startsWith('_')) continue;
  const code = file.slice(0, -5);
  if (!codes.includes(code)) await unlink(resolve(LANG_DIR, file));
}
for (const file of await readdir(PUBLIC_PACK_DIR)) {
  if (!file.endsWith('.json') || file === 'manifest.json') continue;
  const code = file.slice(0, -5);
  if (!codes.includes(code)) await unlink(resolve(PUBLIC_PACK_DIR, file));
}
const maxPackBytes = 25 * 1024 * 1024;
const oversize = manifestPacks.filter((pack) => pack.bytes > maxPackBytes);
if (oversize.length) throw new Error(`Language pack(s) exceed 25 MiB: ${oversize.map((pack) => `${pack.code} (${(pack.bytes / 1024 / 1024).toFixed(2)} MiB)`).join(', ')}`);
const manifest = {
  format: 'netraindio.language-pack-manifest', version: 2, engineVersion: packageMeta.version,
  maxAssetBytes: maxPackBytes,
  policy: '25 MiB is a per-static-asset maximum, not a required padding size. Each pack contains only real project data and explicit empty/review fields.',
  totalPackBytes: manifestPacks.reduce((sum, pack) => sum + pack.bytes, 0),
  packs: manifestPacks,
};
await writeFile(resolve(PUBLIC_PACK_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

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
for (const [name, row] of Object.entries(names.people)) {
  // A person is either a bare roman spelling or { roman, forms } when the script a
  // name lands in cannot be produced by the rule table alone (Tamil Rahul, Urdu Krishna).
  const roman = typeof row === 'string' ? row : row.roman;
  gazetteer.people[name.toLowerCase()] = {
    roman,
    latin: titleCase(name),
    type: 'person',
    forms: typeof row === 'object' && row ? (row.forms ?? {}) : {},
  };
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

const morphologyModule = `/**
 * morphology.generated.js — generated by scripts/build-languages.mjs. Do not edit.
 *
 * Source: languages/_morphology.json. Present-tense endings per language, so a verb
 * comes out as a verb and not as a dictionary form. A language with no entry keeps
 * its dictionary form and the result says so.
 */

export const MORPHOLOGY = ${JSON.stringify(morphology.languages, null, 2)};
`;

await writeFile(resolve(OUT_DIR, 'names.generated.js'), namesModule, 'utf8');
await writeFile(resolve(OUT_DIR, 'grammar.generated.js'), grammarModule, 'utf8');
await writeFile(resolve(OUT_DIR, 'morphology.generated.js'), morphologyModule, 'utf8');

const total = codes.length;
const withLexicon = codes.filter((code) => packs[code].stats.lexicon > 0).length;
console.log(`built ${total} independent language packs (${withLexicon} with a lexicon) → languages/*.json, public/packs/*.json, src/languages/packs.generated.js`);
console.log(`built pack manifest → public/packs/manifest.json (${manifestPacks.length} separate assets, max 25 MiB each)`);
console.log(`built ${Object.keys(names.people).length} people + ${Object.keys(names.places).length} places, grammar for ${Object.keys(grammar.languages).length} languages, verb morphology for ${Object.keys(morphology.languages).length}`);
for (const code of codes) {
  const stats = packs[code].stats;
  console.log(`  ${code.padEnd(4)} ${String(stats.lexicon).padStart(3)} concepts · ${String(stats.phrases).padStart(2)} phrases · ${String(stats.numbers).padStart(2)} numbers  ${packs[code].status}`);
}

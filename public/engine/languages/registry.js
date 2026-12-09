/* Generated from src/languages/registry.js by scripts/build-client.mjs — do not edit here. */
/**
 * src/languages/registry.js — the one place that knows which packs exist.
 *
 * The packs are generated at build time (scripts/build-languages.mjs) and imported,
 * so a request never waits on a file read. Everything the API and the engine need
 * about a language is derived here.
 */

import { PACKS, PACK_CODES, CORE_CONCEPTS } from './packs.generated.js';

export const codes = PACK_CODES;

/** The concept ids a core pack promises; everything else is the extended set. */
export const coreConcepts = CORE_CONCEPTS;

export function getPack(code) {
  const normalised = String(code ?? '').trim().toLowerCase();
  return PACKS[normalised] ?? null;
}

export function hasPack(code) {
  return Boolean(getPack(code));
}

/** What a pack can do, in numbers a user can act on. */
export function coverageOf(pack) {
  const lexicon = Object.keys(pack.lexicon).length;
  const core = CORE_CONCEPTS.filter((id) => pack.lexicon[id]).length;
  const phrases = Object.keys(pack.phrases).length;
  const numbers = Object.keys(pack.numbers).length;
  return { lexicon, core, phrases, numbers, total: lexicon + phrases + numbers };
}

export function summarise(pack) {
  return {
    code: pack.code,
    name: pack.name,
    native: pack.native,
    script: pack.script,
    direction: pack.direction,
    family: pack.family,
    wordOrder: pack.wordOrder,
    status: pack.status,
    region: pack.region,
    stats: coverageOf(pack),
  };
}

/** Every language, ordered by coverage then name — the order the UI shows. */
export function listLanguages() {
  return codes
    .map((code) => summarise(PACKS[code]))
    .sort((a, b) => {
      if (a.code === 'en') return -1;
      if (b.code === 'en') return 1;
      return b.stats.total - a.stats.total || a.name.localeCompare(b.name);
    });
}

/** The languages the system can translate into with real data (not templates). */
export function usableLanguages() {
  return listLanguages().filter((language) => language.stats.lexicon > 0);
}

/** Look a language up by code, English name or native name, case-insensitively. */
export function resolveLanguage(reference) {
  const needle = String(reference ?? '').trim().toLowerCase();
  if (!needle) return null;
  if (PACKS[needle]) return PACKS[needle];
  for (const code of codes) {
    const pack = PACKS[code];
    if (pack.name.toLowerCase() === needle) return pack;
    if (pack.native.toLowerCase() === needle) return pack;
  }
  // Tolerate the common English spellings people actually type.
  const aliases = {
    oriya: 'or',
    odiya: 'or',
    bangla: 'bn',
    bengali: 'bn',
    gurmukhi: 'pa',
    panjabi: 'pa',
    hindustani: 'hi',
    'sanskrit': 'sa',
    'assamese': 'as',
    'manipuri': 'mni',
    'meitei': 'mni',
    'bodo': 'brx',
    'santali': 'sat',
    'kashmiri': 'ks',
    'sindhi': 'sd',
    'konkani': 'kok',
    'maithili': 'mai',
    'dogri': 'doi',
    'nepali': 'ne',
    'tamil': 'ta',
    'telugu': 'te',
    'kannada': 'kn',
    'malayalam': 'ml',
    'gujarati': 'gu',
    'punjabi': 'pa',
    'marathi': 'mr',
    'urdu': 'ur',
    'hindi': 'hi',
    'english': 'en',
    // Names as people actually type them in Devanagari, so "पानी को तमिल में"
    // finds its target without a separate table.
    'हिंदी': 'hi', 'हिन्दी': 'hi', 'अंग्रेज़ी': 'en', 'अंग्रेजी': 'en',
    'तमिल': 'ta', 'बंगाली': 'bn', 'बांग्ला': 'bn', 'मराठी': 'mr', 'तेलुगु': 'te',
    'कन्नड़': 'kn', 'कन्नड': 'kn', 'मलयालम': 'ml', 'गुजराती': 'gu', 'पंजाबी': 'pa',
    'उड़िया': 'or', 'ओड़िया': 'or', 'उर्दू': 'ur', 'असमिया': 'as', 'आसामी': 'as',
    'नेपाली': 'ne', 'संस्कृत': 'sa', 'मैथिली': 'mai', 'कोंकणी': 'kok', 'डोगरी': 'doi',
    'सिंधी': 'sd', 'कश्मीरी': 'ks', 'मणिपुरी': 'mni', 'बोडो': 'brx', 'संताली': 'sat',
  };
  return aliases[needle] ? PACKS[aliases[needle]] : null;
}

export { PACKS };

/**
 * src/nlp/names.js — recognise a name, and carry it into the target script.
 *
 * A name is the one thing a concept-space translator gets wrong in a way a reader
 * notices at once: "my name is Bhola" came out as "मैं नाम Bhola होना" — the name left
 * in Latin, and "my" translated as "I". This module fixes the first half.
 *
 * Three signals, cheapest first:
 *   1. the gazetteer (languages/_names.json) — an exact name we know
 *   2. a capital letter — English and the Latin-script packs mark a name that way
 *   3. a name cue — the word right after "name" / "नाम" / "பெயர்"
 *
 * A recognised name is never translated. It keeps its sound and changes its script,
 * so Bhola stays Bhola in every one of the 35 packs.
 */

import { NAMES } from '../languages/names.generated.js';
import { transliterate, toRoman, inTable } from './translit.js';

/** One flat index: a name is a name whether it is a person or a place. */
const INDEX = new Map();
for (const [key, entry] of Object.entries(NAMES.people)) {
  INDEX.set(key, entry);
  INDEX.set(entry.roman, entry); // "bholaa" finds the entry as surely as "bhola"
  // A name already written in its own script finds its own entry: ராகுல் → Rahul.
  for (const form of Object.values(entry.forms ?? {})) INDEX.set(String(form).toLowerCase(), entry);
}
for (const [key, entry] of Object.entries(NAMES.places)) {
  INDEX.set(key, entry);
  INDEX.set(entry.roman, entry);
  // A place written in its own script finds its own entry: भारत → India.
  for (const form of Object.values(entry.forms ?? {})) INDEX.set(String(form).toLowerCase(), entry);
}

/** Words that introduce a name, so an unknown word after them is still a name. */
const CUES = new Set([
  'name', 'named', 'called', 'am', 'is', 'are',
  'नाम', 'नाम:', 'कहते', 'பெயர்', 'పేరు', 'ಹೆಸರು', 'പേര്', 'নাম', 'নাম।', 'નામ',
  'ਨਾਮ', 'ନାମ', 'নাম', 'नाव', 'نام',
]);

export function knownName(word) {
  const key = String(word ?? '').trim().toLowerCase();
  if (!key) return null;
  // The reverse transliteration writes the inherent final "a" out ("raahula"), so a
  // name read back out of a script has to find its own entry both ways.
  return INDEX.get(key)
    ?? INDEX.get(key.replace(/a$/, ''))
    ?? INDEX.get(`${key}a`)
    ?? null;
}

/** Is the word a cue that a name follows? */
export function isNameCue(word) {
  return CUES.has(String(word ?? '').trim().toLowerCase());
}

/**
 * A Latin-script word that carries a capital letter and is not sentence-initial is a
 * name far more often than it is vocabulary — "Grace", "Will", "Rose" are all people
 * before they are nouns.
 */
export function looksLikeName(surface, sentenceInitial) {
  const text = String(surface ?? '');
  if (text.length < 2) return false;
  const first = text[0];
  if (first !== first.toUpperCase() || first === first.toLowerCase()) return false;
  if (!/^[A-Za-z][A-Za-z'.-]*$/.test(text)) return false;
  // Sentence-initial capitals are ordinary words: "Water is good".
  return !sentenceInitial;
}

/** The canonical roman spelling of a name: the gazetteer's, or one derived from its script. */
export function romanOf(word, script) {
  const entry = knownName(word);
  if (entry) return entry.roman;
  if (script === 'Latn') return String(word ?? '').toLowerCase();
  if (!inTable(word, script)) return String(word ?? '');
  return toRoman(word, script);
}

/**
 * Write a name in the target script.
 * @returns {{form:string, method:'native'|'transliterated'|'kept'}}
 */
export function nameInScript(name, roman, script, code) {
  const entry = knownName(name);
  if (code && entry?.forms?.[code]) return { form: entry.forms[code], method: 'native' };
  const written = transliterate(roman, 'Latn', script);
  if (written) return { form: written, method: 'transliterated' };
  return { form: roman || name, method: 'kept' };
}

/** Every gazetteer form for one name, used by the API and the UI. */
export function nameForms(name) {
  const entry = knownName(name);
  if (!entry) return null;
  return { roman: entry.roman, type: entry.type, forms: entry.forms ?? {} };
}

export { NAMES };

/**
 * src/translate/engine.js — the translator.
 *
 * The design is a small, explicit pipeline rather than one opaque call, because a
 * translation you cannot inspect is a translation you cannot correct:
 *
 *   normalise → analyse (source pack) → grammar (copula, case markers)
 *            → transfer (concept space) → reorder (word order)
 *            → render (target pack) → score (coverage, unknowns, names)
 *
 * The "concept space" is the part that makes this the system's own: every language
 * pack is keyed by the same concept ids, so Hindi → Tamil never passes through English
 * words. English is just another pack, and is used only when a text arrives in it.
 *
 * Two kinds of word are deliberately outside the concept space:
 *   · a name — carried by sound into the target script, never translated (names.js)
 *   · a copula and a case marker — grammar, not vocabulary (grammar.js)
 *
 * What this engine does not do: it does not inflect a verb for person, tense or
 * number. A dictionary form comes out as a dictionary form, and that limit is
 * reported per result instead of being hidden.
 */

import { normalize, tokenizeForPack, lookupKey, lookupKeyCased } from '../nlp/text.js';
import { identify, readingScore } from '../nlp/identify.js';
import { getPack, PACKS } from '../languages/registry.js';
import { detectScript } from '../nlp/script.js';
import { knownName, looksLikeName, romanOf, nameInScript } from '../nlp/names.js';
import { transliterate, toScript } from '../nlp/translit.js';
import { derive } from '../nlp/derive.js';
import { applyGrammar, placeMarker, roleOf, grammarOf } from './grammar.js';
import { inflectVerb, inflects, negationOf } from './morphology.js';

const MAX_PHRASE_WORDS = 4;

/**
 * English function words carry grammar, not meaning. Articles, conjunctions and
 * the few adverbs a target expresses by word order are dropped rather than left
 * untranslated — and they do not count against coverage. Prepositions are *not*
 * here: they become case markers in grammar.js.
 */
const FILLER = new Set([
  'a', 'an', 'the', 'if', 'then', 'as',
  'some', 'any', 'about', 'after', 'before', 'over', 'under', 'very much',
]);

/** am / is / are are the present copula; was / were / been stay verbs. */
const COPULA_FORMS = new Set(['am', 'is', 'are', "'s", 're']);

/** do / does / did only carry tense and negation; the target writes neither. */
const AUXILIARY_FORMS = new Set(['do', 'does', 'did', "don't", "doesn't", "didn't"]);
/** Modal auxiliaries: dropped, and reported, because no tense or mood is written. */
const MODAL_FORMS = new Set(['will', 'shall', 'would', 'can', 'could', 'may', 'might', 'must', "won't", 'cannot']);

/** English object pronouns carry case: "me" is not "I". */
const OBJECT_FORMS = new Map([['me', 'i'], ['him', 'he'], ['us', 'we'], ['them', 'they']]);

/**
 * Spans that must survive untouched: a URL, an email, a handle, a money amount, a
 * measurement, a percentage. Translating them is always wrong, so they are lifted out
 * before analysis and put back afterwards — the same idea a neural system expresses
 * with a "do not translate" tag, done here with a plain placeholder.
 */
const PROTECT = [
  /\b(?:https?:\/\/|www\.)[^\s<>"']+/giu,
  /\b[\w.+-]+@[\w-]+\.[\w.]{2,}\b/giu,
  /[@#][\p{L}\p{N}_]{2,}/gu,
  /(?:₹|\$|€|£)\s?\d+(?:[.,]\d+)?\b/giu,
  /\b\d+(?:[.,]\d+)?\s?(?:%|km|kg|ml|GB|MB|TB)(?![\p{L}])/giu,
  /\b\d{1,2}:\d{2}(?:\s?[ap]\.?m\.?)?\b/giu,
  // "11 am" is one span: the "am" is a time marker, not the verb "to be".
  /\b\d{1,2}\s?[ap]\.?m\.?\b/giu,
  // A number written in digits stays in digits: "the meeting is at 11" is not
  // "ग्यारह", and "₹1,200" must not become "एक हज़ार दो सौ". Every production
  // engine treats a numeral as a do-not-translate span for the same reason.
  /\b\d+(?:[.,]\d+)*\b/gu,
];

const HOLD = /^ZQPROTECT([A-Z])$/;

function protectSpans(text, { numerals = 'digits' } = {}) {
  const kept = [];
  let out = text;
  const patterns = numerals === 'words' ? PROTECT.filter((pattern) => pattern.source !== '\\b\\d+(?:[.,]\\d+)*\\b') : PROTECT;
  for (const pattern of patterns) {
    out = out.replace(pattern, (match) => {
      const index = kept.length;
      if (index >= 26) return match;
      kept.push(match);
      return `ZQPROTECT${String.fromCharCode(65 + index)}`;
    });
  }
  return { text: out, kept };
}

const indexCache = new Map();

/** Per-pack lookup tables, built once per isolate. */
function packIndex(pack) {
  if (indexCache.has(pack.code)) return indexCache.get(pack.code);

  const bySurface = new Map(); // lowercased surface -> concept id
  const bySurfaceCased = new Map(); // exact-case surface -> concept id (Latin packs)
  const byPhrase = new Map(); // lowercased surface -> english phrase key
  const byNumber = new Map(); // lowercased surface -> digit

  for (const [concept, surface] of Object.entries(pack.lexicon)) {
    const form = lookupKey(surface);
    if (!bySurface.has(form)) bySurface.set(form, concept);
    const cased = lookupKeyCased(surface);
    if (!bySurfaceCased.has(cased)) bySurfaceCased.set(cased, concept);
  }
  // English ships every inflection and synonym of a concept, so "went", "eyes"
  // and "huge" all reach the right entry without a stemmer guessing.
  for (const [concept, forms] of Object.entries(pack.variants ?? {})) {
    for (const form of forms) {
      const key = lookupKey(form);
      if (!bySurface.has(key)) bySurface.set(key, concept);
    }
  }
  for (const [english, surface] of Object.entries(pack.phrases)) {
    byPhrase.set(lookupKey(surface), english);
  }
  for (const [digit, surface] of Object.entries(pack.numbers)) {
    byNumber.set(lookupKey(surface), digit);
  }

  // The copula a pack writes is a word a speaker types: "है", "আছে", "ہے".
  const copulaForms = new Set(
    [pack.grammar?.copula, ...(pack.grammar?.copulas ?? [])]
      .filter(Boolean)
      .map(lookupKey),
  );
  const copula = pack.grammar?.copula ? lookupKey(pack.grammar.copula) : null;

  const index = { bySurface, bySurfaceCased, byPhrase, byNumber, copula, copulaForms };
  indexCache.set(pack.code, index);
  return index;
}

/** English suffixes a lexicon does not list: "washing" → "wash", "cooked" → "cook". */
function inflections(word) {
  const out = [];
  if (word.length > 4 && word.endsWith('ing')) out.push(word.slice(0, -3), `${word.slice(0, -3)}e`);
  if (word.length > 3 && word.endsWith('ed')) out.push(word.slice(0, -2), `${word.slice(0, -2)}e`);
  if (word.length > 3 && word.endsWith('ies')) out.push(`${word.slice(0, -3)}y`);
  if (word.length > 3 && word.endsWith('es')) out.push(word.slice(0, -2));
  if (word.length > 2 && word.endsWith('s') && !word.endsWith('ss')) out.push(word.slice(0, -1));
  return out;
}

/**
 * Case and plural endings, per script, longest first, each with the vowel the stem
 * ends on once the ending comes off.
 *
 * A dictionary holds dictionary forms; a reader types घरों, किताबें, மரங்கள். Without
 * this the engine calls those unknown and reports 0% on a sentence it could almost
 * read. It tries the base form — once, conservatively — and only succeeds when the
 * stripped word is one the pack already has. Nothing is invented: an ending that
 * does not lead to a known word changes nothing, and the result says when it helped.
 */
const AFFIXES = {
  Deva: [['ियों', ['ी']], ['ियाँ', ['ी']], ['ों', ['ा', 'ी', '']], ['ें', ['ा', '']], ['ीं', ['ी']], ['े', ['ा', '']], ['ी', ['ा']], ['ो', ['ा']], ['ा', ['']]],
  Beng: [['গুলোর', ['']], ['গুলো', ['']], ['দের', ['']], ['ের', ['']], ['ায়', ['']], ['টি', ['']], ['টা', ['']], ['রা', ['']], ['ে', ['া', '']], ['র', ['']]],
  Guru: [['ਾਂ', ['ਾ', '']], ['ੇ', ['ਾ', '']], ['ੀ', ['ਾ']], ['ਨੂੰ', ['']], ['ਵਿੱਚ', ['']], ['ਤੋਂ', ['']]],
  Gujr: [['નું', ['']], ['ની', ['']], ['નો', ['']], ['માં', ['']], ['થી', ['']], ['ો', ['']], ['ે', ['']], ['ી', ['']]],
  Orya: [['ଗୁଡ଼ିକ', ['']], ['ମାନଙ୍କ', ['']], ['ରେ', ['']], ['କୁ', ['']], ['ର', ['']], ['େ', ['']]],
  Taml: [['ங்கள்', ['']], ['கள்', ['']], ['க்கு', ['']], ['யில்', ['']], ['ில்', ['']], ['ுடன்', ['']], ['ோடு', ['']], ['ின்', ['']], ['ை', ['']], ['ஐ', ['']]],
  Telu: [['ాలలో', ['ం']], ['ాలను', ['ం']], ['ాలకు', ['ం']], ['ాలు', ['ం']], ['లలో', ['']], ['లను', ['']], ['లకు', ['']], ['లు', ['ం', '']], ['లో', ['ం', '']], ['కి', ['']], ['ను', ['ం', '']], ['తో', ['']]],
  Knda: [['ಗಳಲ್ಲಿ', ['']], ['ಗಳಿಗೆ', ['']], ['ಗಳು', ['']], ['ದಲ್ಲಿ', ['']], ['ಕ್ಕೆ', ['']], ['ನ್ನು', ['']], ['ಿಂದ', ['']], ['ಗೆ', ['']]],
  Mlym: [['കളിൽ', ['']], ['കളുടെ', ['']], ['കൾ', ['്', '']], ['യിൽ', ['']], ['ക്ക്', ['']], ['ന്റെ', ['']], ['ഇൽ', ['']], ['ഉടെ', ['']]],
  Arab: [['وں', ['']], ['یں', ['']], ['ات', ['ہ', '']], ['ے', ['ہ', '']], ['ں', ['']]],
};

/**
 * A nasal that changes class when a plural arrives: Tamil மரம் → மரங்கள், where the
 * ம் becomes the ங் that belongs to the க in கள். Trying the other nasals of the
 * script recovers the dictionary form without a full sandhi engine.
 */
const NASAL_SWAP = {
  Taml: ['ம்', 'ங்', 'ஞ்', 'ண்', 'ந்', 'ன்'],
  Mlym: ['ം', 'ങ', 'ഞ', 'ണ', 'ന'],
  Knda: ['ಂ', 'ಙ', 'ಞ', 'ಣ', 'ನ'],
  Telu: ['ం', 'ఙ', 'ఞ', 'ణ', 'న'],
  Deva: ['ं', 'ङ', 'ञ', 'ण', 'न', 'म्'],
  Beng: ['ং', 'ঙ', 'ঞ', 'ণ', 'ন'],
};

/** A dependent vowel sign, which a plural sometimes replaces with a final consonant. */
const VOWEL_SIGN = /[\u093e-\u094c\u09be-\u09cc\u0a3e-\u0a4c\u0abe-\u0acc\u0b3e-\u0b4c\u0bbe-\u0bcc\u0c3e-\u0c4c\u0cbe-\u0ccc\u0d3e-\u0d4c\u0d57\u0d62-\u0d63]/u;

/** The base form a surface might be an inflection of, or null. */
function stemFor(word, pack, bySurface) {
  const endings = AFFIXES[pack.script];
  if (!endings) return null;
  const key = lookupKey(word);
  for (const [ending, tails] of endings) {
    const suffix = lookupKey(ending);
    if (!suffix || !key.endsWith(suffix)) continue;
    const stem = key.slice(0, key.length - suffix.length);
    if (stem.length < 2) continue;
    // The stem may keep its vowel (घर + ों) or lose it to the ending (വീടു + കൾ → വീട്).
    const bare = VOWEL_SIGN.test(stem.slice(-1)) ? stem.slice(0, -1) : stem;
    const candidates = [stem, ...tails.map((tail) => stem + tail), ...tails.map((tail) => bare + tail)];
    // மரங + ம் → மரம்: a nasal that changed class when the plural was added.
    const nasals = NASAL_SWAP[pack.script] ?? [];
    for (const nasal of nasals) {
      if (!stem.endsWith(nasal)) continue;
      const head = stem.slice(0, stem.length - nasal.length);
      for (const other of nasals) candidates.push(head + other);
    }
    for (const candidate of candidates) {
      if (bySurface.has(candidate)) return { stem: candidate, id: bySurface.get(candidate) };
    }
  }
  return null;
}

/** English plurals the lexicon does not list: "books" → "book". */
function singular(word) {
  if (word.length > 3 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  // Only sibilants take "-es": eyes, shoes and names are -s plurals.
  if (word.length > 3 && /(?:s|x|z|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 2 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return null;
}

function wordsAhead(tokens, start) {
  let count = 0;
  for (let i = start; i < tokens.length && count < MAX_PHRASE_WORDS; i += 1) {
    if (tokens[i].type === 'punct') break;
    count += 1;
  }
  return count;
}

/** True when nothing but space separates this token from the start of a sentence. */
function atSentenceStart(text, offset) {
  const before = text.slice(0, offset);
  const lastBreak = Math.max(
    before.lastIndexOf('.'),
    before.lastIndexOf('!'),
    before.lastIndexOf('?'),
    before.lastIndexOf('\n'),
  );
  return before.slice(lastBreak + 1).trim() === '';
}

/**
 * Turn text into units using one pack.
 * A unit is one of: phrase, concept, copula, prep, name, number, unknown, punct.
 */
export function analyse(text, pack) {
  const index = packIndex(pack);
  const clean = normalize(text);
  const tokens = tokenizeForPack(clean, pack);
  const script = detectScript(clean).script ?? pack.script;
  const units = [];
  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i];
    const tokenKey = lookupKey(token.surface);

    if (token.type === 'punct') {
      units.push({ kind: 'punct', surface: token.surface });
      i += 1;
      continue;
    }

    if (pack.code === 'en' && AUXILIARY_FORMS.has(token.lower)) {
      units.push({ kind: 'auxiliary', surface: token.surface });
      i += 1;
      continue;
    }

    if (pack.code === 'en' && MODAL_FORMS.has(token.lower)) {
      units.push({ kind: 'auxiliary', surface: token.surface, modal: true });
      i += 1;
      continue;
    }

    // "than" is the hinge of a comparison, not a word to translate.
    // "more beautiful", "the most beautiful": the degree is the adjective's, and the
    // target's grammar table writes the marker.
    if (pack.code === 'en' && (token.lower === 'most' || token.lower === 'more')) {
      units.push({ kind: 'degree', degree: token.lower === 'most' ? 'superlative' : 'comparative', surface: token.surface });
      i += 1;
      continue;
    }

    if (pack.code === 'en' && token.lower === 'than') {
      units.push({ kind: 'than', surface: token.surface });
      i += 1;
      continue;
    }

    if (HOLD.test(token.surface)) {
      units.push({ kind: 'verbatim', surface: token.surface });
      i += 1;
      continue;
    }

    // A single-token phrase such as "welcome" is still a phrase.
    if (index.byPhrase.has(tokenKey)) {
      units.push({ kind: 'phrase', en: index.byPhrase.get(tokenKey), surface: token.surface });
      i += 1;
      continue;
    }

    // Longest phrase first, so "good morning" never becomes "good" + "morning".
    let matched = 0;
    for (let span = Math.min(MAX_PHRASE_WORDS, wordsAhead(tokens, i)); span >= 2; span -= 1) {
      const window = tokens.slice(i, i + span);
      if (window.some((t) => t.type === 'punct')) continue;
      const joined = lookupKey(window.map((t) => t.surface).join(' '));
      if (index.byPhrase.has(joined)) {
        units.push({ kind: 'phrase', en: index.byPhrase.get(joined), surface: window.map((t) => t.surface).join(' ') });
        matched = span;
        break;
      }
    }
    if (matched) {
      i += matched;
      continue;
    }

    // The copula is grammar, not vocabulary. It has to be recognised before a
    // dictionary hit, or a variant that lists "be" (है) turns "मेरा नाम भोला है" into
    // "my name be Bhola" instead of "my name is Bhola".
    if (index.copulaForms.has(tokenKey) || (pack.code === 'en' && COPULA_FORMS.has(token.lower))) {
      units.push({ kind: 'copula', surface: token.surface });
      i += 1;
      continue;
    }

    // An object pronoun keeps its case: "give me water" is मुझे पानी, not मैं पानी.
    // "her" is the possessive when a noun follows it and the object otherwise.
    if (pack.code === 'en') {
      const nextWord = tokens.slice(i + 1).find((entry) => entry.type !== 'punct');
      const nextId = nextWord ? index.bySurface.get(lookupKey(nextWord.surface)) : null;
      const nextIsNoun = nextId ? pack.pos?.[nextId] === 'noun' : false;
      const objectId = OBJECT_FORMS.get(token.lower) ?? (token.lower === 'her' && !nextIsNoun ? 'she' : null);
      if (objectId) {
        units.push({ kind: 'concept', id: objectId, pos: 'pron', surface: token.surface, object: true });
        i += 1;
        continue;
      }
    }

    // ── a long word, taken apart ────────────────────────────────
    // A dictionary holds "happy", not "unhappy" or "happiness": the pieces are looked
    // up one by one, and only when every piece is a word the pack really has.
    if (pack.code === 'en') {
      const lookup = (form) => {
        const id = index.bySurface.get(lookupKey(form));
        return id ? { id, pos: pack.pos?.[id] ?? null } : null;
      };
      const pieces = derive(token.lower, lookup);
      if (pieces) {
        for (const piece of pieces) units.push({ ...piece, surface: token.surface });
        i += 1;
        continue;
      }
    }

    // Exact case first: "Essen" is the German noun, "essen" the verb.
    const casedHit = index.bySurfaceCased.get(lookupKeyCased(token.surface));
    if (casedHit !== undefined || index.bySurface.has(tokenKey)) {
      const id = casedHit !== undefined ? casedHit : index.bySurface.get(tokenKey);
      // "am / is / are" is the copula, not the verb "to be" — a target writes it
      // after the predicate, or not at all.
      if (id === 'be' && (COPULA_FORMS.has(token.lower) || pack.code === 'en')) {
        if (COPULA_FORMS.has(token.lower)) {
          units.push({ kind: 'copula', surface: token.surface });
          i += 1;
          continue;
        }
      }
      // A comparison the pack lists as a variant ("better", "higher") still carries
      // its degree, so the clause can be built the way the target builds it.
      const listed = (pack.variants?.[id] ?? []).includes(token.lower);
      const degree = pack.code === 'en' && /(er|est)$/i.test(token.lower) && listed
        ? (/est$/i.test(token.lower) ? 'superlative' : 'comparative')
        : undefined;
      units.push({ kind: 'concept', id, pos: pack.pos?.[id] ?? null, surface: token.surface, plural: false, ...(degree ? { degree } : {}) });
      i += 1;
      continue;
    }

    if (index.byNumber.has(tokenKey)) {
      units.push({ kind: 'number', digit: index.byNumber.get(tokenKey), surface: token.surface });
      i += 1;
      continue;
    }

    if (token.type === 'number') {
      units.push({ kind: 'number', digit: token.surface, surface: token.surface });
      i += 1;
      continue;
    }

    if (Object.hasOwn(pack.grammar?.sourceParticles ?? {}, tokenKey)) {
      units.push({ kind: 'particle', role: pack.grammar.sourceParticles[tokenKey], surface: token.surface });
      i += 1;
      continue;
    }

    // "the meeting" is a noun; "I am meeting" is a verb. Only the second is read as
    // the verb's gerund, so a determiner in front blocks the stem.
    const previousUnit = [...units].reverse().find((unit) => unit.kind !== 'punct');
    const afterDeterminer = previousUnit?.kind === 'filler';

    if (pack.code === 'en' && !afterDeterminer) {
      const stem = inflections(token.lower).find((candidate) => index.bySurface.has(candidate));
      if (stem) {
        const id = index.bySurface.get(stem);
        units.push({ kind: 'concept', id, pos: pack.pos?.[id] ?? null, surface: token.surface, plural: token.lower.endsWith('s') });
        i += 1;
        continue;
      }
    }

    const stem = singular(token.lower);
    if (stem && index.bySurface.has(stem)) {
      const id = index.bySurface.get(stem);
      units.push({ kind: 'concept', id, pos: pack.pos?.[id] ?? null, surface: token.surface, plural: true });
      i += 1;
      continue;
    }

    if (pack.code === 'en') {
      const role = roleOf(token.lower);
      if (role) {
        units.push({ kind: 'prep', role, surface: token.surface });
        i += 1;
        continue;
      }
      if (FILLER.has(token.lower)) {
        units.push({ kind: 'filler', surface: token.surface });
        i += 1;
        continue;
      }
    }

    // ── a name, before an unknown word ─────────────────────────
    const previous = [...units].reverse().find((unit) => unit.kind !== 'punct' && unit.kind !== 'filler');
    const afterNameCue = previous?.kind === 'concept' && previous.id === 'name';

    const entry = knownName(token.surface) ?? knownName(romanOf(token.surface, script));
    if (entry) {
      units.push({ kind: 'name', surface: token.surface, roman: entry.roman, type: entry.type });
      i += 1;
      continue;
    }

    const sentenceInitial = atSentenceStart(clean, token.start);
    const capitalised = /^[A-Z]/.test(token.surface);
    if (looksLikeName(token.surface, sentenceInitial) || (capitalised && script === 'Latn') || (afterNameCue && token.type === 'word')) {
      units.push({ kind: 'name', surface: token.surface, roman: romanOf(token.surface, script), type: 'person' });
      i += 1;
      continue;
    }

    // A case or plural ending: घरों → घर, மரங்கள் → மரம்.
    const stemmed = stemFor(token.surface, pack, index.bySurface);
    if (stemmed) {
      units.push({ kind: 'concept', id: stemmed.id, pos: pack.pos?.[stemmed.id] ?? null, surface: token.surface, plural: true, via: 'affix' });
      i += 1;
      continue;
    }

    // A hyphenated word the packs do not hold as one entry is read part by part:
    // "कौन-सा" is कौन + सा, and each half may be known on its own.
    if (/[-\u2010\u2011]/.test(token.surface)) {
      const parts = token.surface.split(/[-\u2010\u2011]/).filter(Boolean);
      if (parts.length > 1) {
        for (const part of parts) {
          for (const unit of analyse(part, pack)) {
            if (unit.kind !== 'punct') units.push(unit);
          }
        }
        i += 1;
        continue;
      }
    }

    units.push({ kind: 'unknown', surface: token.surface });
    i += 1;
  }

  // "the most beautiful" is one adjective in the superlative, not a word plus an
  // adjective: the marker is written by the target's grammar table at render time.
  const folded = [];
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index];
    if (unit.kind === 'degree') {
      const next = units[index + 1];
      if (next && next.kind === 'concept' && next.pos === 'adj') {
        folded.push({ ...next, degree: unit.degree });
        index += 1;
        continue;
      }
      continue; // a stray "more"/"most" with nothing to modify is dropped
    }
    folded.push(unit);
  }
  return folded;
}

/** Concept id → surface in the target pack, or null. */
function renderUnit(unit, target, numerals = 'digits') {
  // A concept and a phrase are the same thing at render time: one concept id, one
  // form in the target. "please" is a single word in English and two in Urdu, so the
  // lookup has to cross both tables in both directions.
  if (unit.kind === 'phrase') return target.phrases[unit.en] ?? target.lexicon[unit.en] ?? null;
  if (unit.kind === 'concept') {
    // An object pronoun takes the case form the language uses for an object:
    // Hindi मुझे for "me", not मैं.
    if (unit.object) {
      const object = grammarOf(target)?.objects?.[unit.id];
      if (object) return object;
    }
    if (unit.vocative) {
      const vocative = grammarOf(target)?.vocative?.[unit.id];
      if (vocative) return vocative;
    }
    const form = target.lexicon[unit.id] ?? target.phrases[unit.id] ?? null;
    // A verb arrives with the clause's person and aspect; the morphology table turns
    // the dictionary form into the form that clause needs. A form the table cannot
    // reach is left as it is and reported.
    if (form && unit.verb && unit.pos === 'verb') {
      return inflectVerb(form, { ...unit.verb, id: unit.id }, target.code) ?? form;
    }
    return form;
  }
  if (unit.kind === 'number') {
    // A number the writer typed as a digit is a do-not-translate span by default:
    // a reader checks it, and "11" must not come back as a word. A number the writer
    // typed as a word ("eleven") is vocabulary and takes the target's word.
    if (numerals !== 'words' && /^\d+$/.test(String(unit.surface ?? ''))) return unit.surface;
    // A pack with no form for this number is a gap, not a translation: return null so
    // the word is reported instead of being counted as covered.
    return target.numbers[unit.digit] ?? null;
  }
  return null;
}

/** A name keeps its sound: native form from the gazetteer, else a transliteration. */
function renderName(unit, target) {
  // The gazetteer entry may be found from the surface (Tamil ராகுல்), or from the
  // roman spelling the source script was read back into (Hindi राहुल → raahul).
  const entry = knownName(unit.surface) ?? knownName(unit.roman);
  const native = entry?.forms?.[target.code];
  if (native) return { form: native, method: 'native' };
  if (target.script === 'Latn') {
    return { form: entry?.latin ?? unit.surface, method: 'kept' };
  }
  // A gazetteer roman ("mohana", "kumaara") is already written in the project's scheme,
  // so it goes straight to the script table. A name read off the page is cleaned first.
  const written = entry?.roman
    ? toScript(entry.roman, target.script)
    : transliterate(unit.roman, 'Latn', target.script);
  if (written) return { form: written, method: 'transliterated' };
  return { form: unit.surface, method: 'kept' };
}

/**
 * Move the verb to the end when the target language is verb-final, and out of the
 * end when the source was verb-final and the target is not.
 * One clause, one verb: enough for the short sentences this vocabulary can carry,
 * and reported in the trace rather than done silently.
 */
function reorderForTarget(units, target, source) {
  const verbFinalTarget = target.wordOrder === 'SOV';
  const verbFinalSource = source?.wordOrder === 'SOV';
  if (!verbFinalTarget && !verbFinalSource) return { units, moved: false, direction: 'none' };

  const out = [];
  let clause = [];
  let moved = false;
  let direction = 'none';

  const isVerb = (unit) => (unit.kind === 'concept' && unit.pos === 'verb') || unit.kind === 'copula';

  const flush = () => {
    const contentIdx = clause.map((unit, index) => (unit.kind === 'punct' ? -1 : index)).filter((index) => index >= 0);

    if (verbFinalTarget) {
      if (contentIdx.length >= 2) {
        const lastContent = clause[contentIdx[contentIdx.length - 1]];
        const verbIdx = contentIdx.find((index) => isVerb(clause[index]));
        if (!isVerb(lastContent) && verbIdx != null) {
          const verb = clause[verbIdx];
          const rest = clause.filter((_, index) => index !== verbIdx);
          let at = rest.length;
          while (at > 0 && rest[at - 1].kind === 'punct') at -= 1;
          rest.splice(at, 0, verb);
          clause = rest;
          moved = true;
          direction = 'to-end';
        }
      }
    } else if (contentIdx.length >= 2) {
      // SOV source, SVO target: the verb sits last and has to come out of the end.
      const lastContent = clause[contentIdx[contentIdx.length - 1]];
      if (isVerb(lastContent)) {
        const verb = lastContent;
        const rest = clause.filter((unit) => unit !== verb);
        // The subject is one unit, or a possessive plus its noun ("मेरा नाम").
        let subject = 1;
        const first = rest.find((unit) => unit.kind !== 'punct');
        const second = rest.filter((unit) => unit.kind !== 'punct')[1];
        if (first?.kind === 'concept' && first.pos === 'poss' && second) subject = 2;
        const positions = rest.map((unit, index) => (unit.kind === 'punct' ? -1 : index)).filter((index) => index >= 0);
        // After the subject when there is one, at the end when the clause is a bare
        // predicate: "पानी है" is "water is", not "is water".
        const at = subject < positions.length ? positions[subject] : rest.length;
        rest.splice(at, 0, verb);
        clause = rest;
        moved = true;
        direction = 'to-middle';
      }
    }

    out.push(...clause);
    clause = [];
  };

  for (const unit of units) {
    clause.push(unit);
    if (unit.kind === 'punct' && /[.!?]/.test(unit.surface)) flush();
  }
  if (clause.length) flush();

  return { units: out, moved, direction };
}

/** An opening that greets somebody, so what follows is being addressed. */
const GREETING = new Set([
  'good morning', 'good night', 'good evening', 'good afternoon', 'hello', 'welcome',
  'thank you', 'sorry', 'excuse me', 'goodbye', 'see you tomorrow', 'nice to meet you',
]);

/** Words that make a clause a question. */
const WH = new Set(['what', 'where', 'when', 'why', 'how', 'which', 'who', 'howmany']);

/**
 * "Rahul is taller than Mohan" → राहुल मोहन से बड़ा है.
 *
 * English marks the comparison on the adjective and puts "than" in front of the base.
 * Hindi marks the base with से and leaves the adjective plain, so the base has to move
 * in front of the adjective and take the marker. Only a language with a `comparative`
 * rule does this; the others keep the words and lose the comparison, which the notes say.
 */
function placeComparative(units, target) {
  const rule = grammarOf(target)?.comparative;
  if (!rule) return units;

  const out = [];
  let clause = [];
  const flush = () => {
    const thanIndex = clause.findIndex((unit) => unit.kind === 'than');
    if (thanIndex >= 0) {
      // The base is the phrase after "than": "your house", not just "your".
      let runEnd = thanIndex + 1;
      while (runEnd < clause.length && ['concept', 'name', 'phrase'].includes(clause[runEnd].kind)) runEnd += 1;
      const run = clause.slice(thanIndex + 1, runEnd);
      const adjIndex = clause.findIndex((unit) => unit.degree === 'comparative');
      if (run.length && adjIndex >= 0) {
        const marked = run.map((unit, index) => (index === run.length - 1 ? { ...unit, comparativeBase: true } : unit));
        clause = clause.filter((unit, index) => index !== thanIndex && !(index > thanIndex && index < runEnd));
        const at = clause.findIndex((unit) => unit.degree === 'comparative');
        clause.splice(at, 0, ...marked);
      } else {
        clause = clause.filter((unit, index) => index !== thanIndex);
      }
    }
    out.push(...clause);
    clause = [];
  };

  for (const unit of units) {
    clause.push(unit);
    if (unit.kind === 'punct' && /[.!?।]/.test(unit.surface)) flush();
  }
  if (clause.length) flush();
  return out;
}

/**
 * "good morning my friend" is not "सुप्रभात मेरा मित्र": the friend is being addressed,
 * so the possessive takes its vocative form (मेरे). The rule fires only when a clause
 * opens with a greeting, has a possessive before a noun, and has no verb — that is a
 * form of address, not a statement about somebody's friend.
 */
function placeVocative(units, target) {
  if (!grammarOf(target)?.vocative) return units;

  const out = [];
  let clause = [];
  const flush = () => {
    const first = clause.find((unit) => unit.kind !== 'punct');
    const opensWithGreeting = first && (
      (first.kind === 'phrase' && GREETING.has(first.en))
      || (first.kind === 'concept' && GREETING.has(first.id))
    );
    const hasVerb = clause.some((unit) => (unit.kind === 'concept' && unit.pos === 'verb') || unit.kind === 'copula');
    if (opensWithGreeting && !hasVerb) {
      for (let index = 0; index < clause.length; index += 1) {
        const unit = clause[index];
        const next = clause.slice(index + 1).find((entry) => entry.kind !== 'punct');
        // "my friend" and "my dear" are both forms of address.
        if (unit.kind === 'concept' && unit.pos === 'poss' && next && next.kind === 'concept' && ['noun', 'adj'].includes(next.pos)) {
          // The surface was already written during transfer, so the addressed form is
          // substituted here rather than flagged for a later step.
          const form = grammarOf(target)?.vocative?.[unit.id];
          if (form) clause[index] = { ...unit, surface: form, vocative: true };
        }
      }
    }
    out.push(...clause);
    clause = [];
  };

  for (const unit of units) {
    clause.push(unit);
    if (unit.kind === 'punct' && /[.!?।]/.test(unit.surface)) flush();
  }
  if (clause.length) flush();
  return out;
}

/**
 * In a verb-final language the question word stands immediately before the verb:
 * "where is my book" is मेरी किताब कहाँ है, not कहाँ मेरी किताब है.
 */
function placeQuestion(units, target) {
  if (target.wordOrder !== 'SOV') return units;

  const out = [];
  let clause = [];
  const flush = () => {
    const asked = clause.some((unit) => unit.kind === 'punct' && unit.surface === '?');
    const whIndex = clause.findIndex((unit) => unit.kind === 'concept' && WH.has(unit.id));
    const verbIndex = clause.findIndex((unit) => unit.kind === 'copula' || (unit.kind === 'concept' && unit.pos === 'verb'));
    if (whIndex >= 0 && (asked || whIndex === 0)) {
      const [word] = clause.splice(whIndex, 1);
      if (verbIndex >= 0) {
        // before the verb: मेरी किताब कहाँ है
        const at = clause.findIndex((unit) => unit.kind === 'copula' || (unit.kind === 'concept' && unit.pos === 'verb'));
        clause.splice(at, 0, word);
      } else {
        // a language that writes no copula (Bengali, Tamil) still puts it last:
        // আমার বই কোথায়
        let at = clause.length;
        while (at > 0 && clause[at - 1].kind === 'punct') at -= 1;
        clause.splice(at, 0, word);
      }
    }
    out.push(...clause);
    clause = [];
  };

  for (const unit of units) {
    clause.push(unit);
    if (unit.kind === 'punct' && /[.!?।]/.test(unit.surface)) flush();
  }
  if (clause.length) flush();
  return out;
}

/**
 * Put the negation where the target language puts it.
 *
 * English writes "I do not read"; Hindi writes मैं नहीं पढ़ता हूँ (before the verb) and
 * Bengali writes আমি পড়ি না (after it). The word itself is the pack's own; only its
 * position is decided here, per clause, and only when the clause has a verb or a
 * copula to stand next to.
 */
function placeNegation(units, target) {
  const rule = negationOf(target.code);
  if (!rule?.word) return units;

  const out = [];
  let clause = [];
  const flush = () => {
    const negative = clause.findIndex((unit) => unit.kind === 'concept' && unit.id === 'not');
    const verb = clause.findIndex((unit) => (unit.kind === 'concept' && unit.pos === 'verb') || unit.kind === 'copula');
    if (negative >= 0 && verb >= 0) {
      const [notUnit] = clause.splice(negative, 1);
      const at = clause.findIndex((unit) => (unit.kind === 'concept' && unit.pos === 'verb') || unit.kind === 'copula');
      clause.splice(rule.position === 'after' ? at + 1 : at, 0, { ...notUnit, surface: rule.word });
    }
    out.push(...clause);
    clause = [];
  };

  for (const unit of units) {
    clause.push(unit);
    if (unit.kind === 'punct' && /[.!?।]/.test(unit.surface)) flush();
  }
  if (clause.length) flush();
  return out;
}

/** The nearest readable form of an unknown word, so a reader is not left with a dead end. */
function suggest(surface, fromScript, toScript) {
  if (!surface || fromScript === toScript) return null;
  const written = transliterate(surface, fromScript, toScript);
  if (!written || written === surface) return null;
  return written;
}

const DEFAULTS = { from: 'auto' };

function brief(pack) {
  return {
    code: pack.code,
    name: pack.name,
    native: pack.native,
    script: pack.script,
    direction: pack.direction,
    status: pack.status,
    wordOrder: pack.wordOrder,
  };
}

/**
 * A danda replaces a sentence-final full stop — not the dots in an ellipsis and not
 * the separator in 3.5. Both are parked on a placeholder, swapped back afterwards.
 */
function toDanda(text) {
  const parked = [];
  const hold = (match) => {
    parked.push(match);
    return `\u0000${parked.length - 1}\u0000`;
  };
  return text
    .replace(/\.{2,}/g, hold)
    .replace(/(?<=\d)\.(?=\d)/g, hold)
    .replace(/\./g, '।')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => parked[Number(index)]);
}

/** Punctuation that hugs the word before it; anything else is a symbol with its own space. */
const TIGHT = new Set([...'.,!?;:।॥؟\'"”’)]}»…、。，！？：；']);

function render(units, target) {
  let out = '';
  for (const unit of units) {
    if (unit.kind === 'punct') {
      // "पानी🚰" is a defect, "पानी." is not: a symbol gets a space, punctuation does not.
      if (!TIGHT.has(unit.surface) && out && !out.endsWith(' ')) out += ' ';
      out += unit.surface;
      continue;
    }
    if (out && !out.endsWith(' ')) out += ' ';
    if (unit.degree === 'superlative') {
      const rule = grammarOf(target)?.superlative;
      if (rule) {
        out += rule.position === 'post' ? `${unit.surface} ${rule.marker}` : `${rule.marker} ${unit.surface}`;
        continue;
      }
    }
    if (unit.comparativeBase) {
      const rule = grammarOf(target)?.comparative;
      out += rule?.position === 'pre'
        ? `${rule.marker} ${unit.surface}`
        : `${unit.surface} ${rule?.marker ?? ''}`.trim();
      continue;
    }
    out += unit.marker ? placeMarker(unit.surface, unit.marker, target) : unit.surface;
  }
  let text = out.replace(/\s+([.,!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
  if (target.punctuation === 'danda') text = toDanda(text);
  if (target.direction === 'rtl') text = text.replace(/\?/g, '؟');
  return text;
}

/**
 * Translate text.
 *
 * @param {string} text
 * @param {{from?:string, to:string}} options
 * @returns {object} translation with a step trace, coverage and unknowns
 */
export function translate(text, options = {}) {
  const started = Date.now();
  const trace = [];
  const notes = [];
  const raw = normalize(text);
  const numerals = options.numerals === 'words' ? 'words' : 'digits';
  const held = protectSpans(raw, { numerals });
  const input = held.text;
  const to = String(options.to ?? '').trim();
  const from = String(options.from ?? DEFAULTS.from).trim() || 'auto';

  if (!input) return { ok: false, error: 'Nothing to translate — send some text.', input: '', trace };

  const target = getPack(to);
  if (!target) return { ok: false, error: `No language pack for "${to}".`, input, trace };

  // 1. Source language
  let source;
  let detection = null;
  if (from === 'auto') {
    const guess = identify(input);
    detection = guess;
    source = getPack(guess.code) ?? getPack('en');
    // Detection is evidence, not a verdict: if the winning pack cannot read the
    // text but a runner-up can, the runner-up is the source. Saying so in the trace
    // keeps the decision inspectable instead of magic.
    if (guess.needsConfirmation) {
      const alternates = (guess.alternatives ?? [])
        .filter((row) => row.code !== source.code)
        .slice(0, 3)
        .map((row) => getPack(row.code))
        .filter(Boolean);
      let best = { pack: source, score: readingScore(source, input) };
      for (const pack of alternates) {
        const score = readingScore(pack, input);
        if (score > best.score + 0.15) best = { pack, score };
      }
      if (best.pack.code !== source.code) {
        trace.push({
          step: 'detect',
          label: 'Identify the language',
          detail: `${guess.name} was the best script match at ${Math.round(guess.confidence * 100)}%, but ${best.pack.name} reads more of this text — using ${best.pack.name}.`,
        });
        source = best.pack;
        detection = { ...guess, code: source.code, name: source.name, native: source.native, method: 'detected-then-rechecked', overriddenFrom: guess.code };
      }
    }
    if (!trace.some((row) => row.step === 'detect')) {
      trace.push({
        step: 'detect',
        label: 'Identify the language',
        detail: `${source.name}${guess.scriptName ? ` · ${guess.scriptName} script` : ''} · confidence ${Math.round(guess.confidence * 100)}% via ${guess.method}`,
      });
    }
  } else {
    source = getPack(from);
    if (!source) return { ok: false, error: `No language pack for "${from}".`, input, trace };
    trace.push({ step: 'detect', label: 'Source given', detail: `${source.name} · ${source.script}` });
  }

  if (source.code === target.code) {
    trace.push({ step: 'done', label: 'Same language', detail: 'Source and target are the same pack — nothing to transfer.' });
    return {
      ok: true,
      sameLanguage: true,
      source: brief(source),
      target: brief(target),
      input: raw,
      // The text was parked span by span before analysis; put them back, or a
      // same-language request would return "ZQPROTECTA" where the link was.
      output: held.kept.reduce(
        (text, value, index) => text.replaceAll(`ZQPROTECT${String.fromCharCode(65 + index)}`, value),
        input,
      ),
      coverage: 1,
      translated: 0,
      total: 0,
      unknown: [],
      names: [],
      trace,
      notes: ['Source and target are the same language.'],
      ...(detection ? { detection } : {}),
      ms: Date.now() - started,
    };
  }

  // 2. Analyse
  const units = analyse(input, source);
  const content = units.filter((unit) => !['punct', 'filler', 'particle'].includes(unit.kind));

  // A source the user picked by hand is respected, but never silently: if this pack
  // recognises almost nothing and another pack recognises a lot, the result carries
  // the alternative so the interface can offer it in one click.
  let suggestion = null;
  const known = content.filter((unit) => ['concept', 'phrase', 'name', 'number', 'copula'].includes(unit.kind)).length;
  const knownRatio = content.length ? known / content.length : 0;
  if (content.length && knownRatio < 0.25) {
    const guess = identify(input);
    const candidate = getPack(guess.code);
    if (candidate && candidate.code !== source.code) {
      const score = readingScore(candidate, input);
      if (score > knownRatio + 0.2) {
        suggestion = { code: candidate.code, name: candidate.name, native: candidate.native, confidence: guess.confidence, reads: Number(score.toFixed(2)) };
      }
    }
  }
  const phraseHits = content.filter((unit) => unit.kind === 'phrase').length;
  const nameUnits = content.filter((unit) => unit.kind === 'name');
  trace.push({
    step: 'analyse',
    label: 'Read it with the source pack',
    detail: `${content.length} unit${content.length === 1 ? '' : 's'} · ${phraseHits} phrase match${phraseHits === 1 ? '' : 'es'} · ${nameUnits.length} name${nameUnits.length === 1 ? '' : 's'} · ${Object.keys(source.lexicon).length} concepts in the ${source.name} pack`,
  });

  // 3. Grammar: copula and case markers
  const grammar = applyGrammar(units, target, source);
  const markerCount = grammar.markers;
  trace.push({
    step: 'grammar',
    label: 'Fit the target grammar',
    detail: [
      grammar.copula ? 'copula written' : 'no copula written',
      markerCount ? `${markerCount} case marker${markerCount === 1 ? '' : 's'}` : 'no case markers',
    ].join(' · '),
  });
  if (grammar.note) notes.push(grammar.note);

  // 4. Transfer
  const rendered = [];
  const unknown = [];
  const names = [];
  let translated = 0;
  for (const unit of grammar.units) {
    if (unit.kind === 'punct') {
      rendered.push({ kind: 'punct', surface: unit.surface });
      continue;
    }
    if (unit.kind === 'filler') continue;

    if (unit.kind === 'verbatim') {
      translated += 1;
      rendered.push({ kind: 'verbatim', surface: unit.surface });
      continue;
    }

    // "than" is the hinge of a comparison: it is kept for the clause pass, not translated.
    if (unit.kind === 'than') {
      rendered.push({ kind: 'than', surface: unit.surface });
      continue;
    }

    if (unit.kind === 'name') {
      const { form, method } = renderName(unit, target);
      names.push({ surface: unit.surface, form, roman: unit.roman, method });
      translated += 1;
      rendered.push({ kind: 'name', surface: form, marker: unit.marker });
      continue;
    }

    if (unit.kind === 'copula') {
      translated += 1;
      rendered.push({ kind: 'copula', surface: unit.surface, pos: 'verb', marker: unit.marker });
      continue;
    }

    const surface = renderUnit(unit, target, numerals);
    if (surface == null) {
      const suggestion = suggest(unit.surface, source.script, target.script);
      unknown.push({
        surface: unit.surface,
        reason: unit.kind === 'concept' ? `concept "${unit.id}" is not in the ${target.name} pack` : `not in the ${target.name} pack`,
        ...(suggestion ? { suggestion } : {}),
      });
      rendered.push({ kind: 'unknown', surface: unit.surface, marker: unit.marker });
      continue;
    }
    translated += 1;
    // `verb` travels with the unit so the notes can say what the verb step actually did.
    rendered.push({ kind: unit.kind, id: unit.id, en: unit.en, surface, pos: unit.pos, plural: unit.plural, marker: unit.marker, verb: unit.verb, degree: unit.degree });
  }
  trace.push({
    step: 'transfer',
    label: 'Move through the concept space',
    detail: `${translated}/${content.length} units found a ${target.name} form · ${unknown.length} left in the source`,
  });

  // 5. Reorder
  const ordered = reorderForTarget(rendered, target, source);
  trace.push({
    step: 'reorder',
    label: 'Fit the target word order',
    detail: ordered.moved
      ? `Verb moved ${ordered.direction === 'to-end' ? 'to the clause end' : 'out of the clause end'} for a ${target.wordOrder} target`
      : `${target.wordOrder} target · source order kept`,
  });

  // Clause-level passes, in the order a reader would apply them: the comparison first
  // (it moves a noun), then the negation, then the question word.
  const addressed = placeVocative(ordered.units, target);
  const compared = placeComparative(addressed, target);
  const negated = placeNegation(compared, target);
  const placed = placeQuestion(negated, target);

  // 6. Render
  let output = render(placed, target);
  let protectedCount = 0;
  if (held.kept.length) {
    output = output.replace(/ZQPROTECT([A-Z])/g, (match, letter) => {
      const value = held.kept[letter.charCodeAt(0) - 65];
      if (value == null) return match;
      protectedCount += 1;
      return value;
    });
  }
  const coverage = content.length ? translated / content.length : 1;
  trace.push({
    step: 'render',
    label: 'Write it out',
    detail: `${target.script} script · ${target.punctuation === 'danda' ? 'danda' : 'full stop'} · coverage ${Math.round(coverage * 100)}%`,
  });

  if (detection?.needsConfirmation) {
    const alternatives = detection.alternatives?.slice(0, 3).map((row) => row.name).filter((name) => name !== source.name) ?? [];
    notes.unshift(`Source-language detection is uncertain (${Math.round(detection.confidence * 100)}%). The text uses a shared script; the current guess is ${source.name}${alternatives.length ? `, with ${alternatives.join(', ')} also possible` : ''}. Choose the source language manually before relying on this result.`);
  }
  if (target.status === 'template') {
    notes.push(`${target.name} is a template pack: its language structure is present, but no approved vocabulary has been contributed. Unknown words and numerals are preserved in their source form; they are not translated.`);
  }
  if (target.status === 'partial') {
    notes.push(`${target.name} carries a partial vocabulary — treat the output as a draft for a speaker to check.`);
  }
  const affixed = grammar.units.filter((unit) => unit.via === 'affix').length;
  if (affixed) {
    notes.push(`${affixed} word${affixed === 1 ? '' : 's'} were matched after dropping a case or plural ending (घरों → घर); the pack's dictionary form is what came out.`);
  }
  if (names.length) {
    notes.push(`Names are not translated: ${names.map((name) => `${name.surface} → ${name.form}`).join(', ')}. Each one keeps its sound and changes only its script.`);
  }
  if (protectedCount) {
    notes.push(`${protectedCount} span${protectedCount === 1 ? '' : 's'} were kept exactly as written (a link, an address, a price or a measurement) — those are never translated.`);
  }
  if (unknown.length) {
    notes.push('Unknown words stay in the source language and are listed with the result; the engine does not invent a form for them.');
  }
  // A modal says "will", "can", "must" — tense and mood this engine does not write.
  // The word is dropped rather than left in the sentence, and the result says so.
  const modals = (grammar.dropped ?? []).filter((unit) => unit.modal).map((unit) => unit.surface);
  if (modals.length) {
    const listed = modals.map((word) => `“${word}”`).join(', ');
    notes.push(`${listed} carr${modals.length === 1 ? 'ies' : 'y'} a tense or a mood this engine does not write. Only the present tense exists, so the sentence is written as a present statement.`);
  }

  // What the verb step did, said once and in the target's own terms.
  const verbs = rendered.filter((unit) => unit.kind === 'concept' && unit.pos === 'verb');
  if (verbs.length) {
    const inflected = verbs.filter((unit) => unit.verb);
    if (!inflects(target.code)) {
      notes.push(`${target.name} has no verb morphology table yet, so a verb comes out in its dictionary form rather than a conjugated one. Add the language to languages/_morphology.json and it conjugates.`);
    } else if (!inflected.length) {
      notes.push('A clause that opens with its verb is an imperative, and an imperative is left in its dictionary form.');
    } else {
      const progressive = inflected.some((unit) => unit.verb.aspect === 'progressive');
      notes.push(`The verb is present tense${progressive ? ', progressive where the language has one' : ''}. Past, future and the negative are not applied.`);
      const assumed = inflected.filter((unit) => unit.verb.fromSubject === false).length;
      if (assumed) {
        notes.push(`${assumed} verb${assumed === 1 ? '' : 's'} agreed with a noun subject and assumed masculine — "she" is feminine, but a name carries no gender here.`);
      }
    }
  }

  return {
    ok: true,
    source: brief(source),
    target: brief(target),
    input: raw,
    output,
    protected: held.kept,
    coverage: Number(coverage.toFixed(2)),
    translated,
    total: content.length,
    unknown,
    names,
    ...(detection ? { detection } : {}),
    ...(suggestion ? { suggestion } : {}),
    trace,
    notes,
    ms: Date.now() - started,
  };
}

/**
 * Dictionary lookup for one term across every pack — the "word for water in Tamil"
 * path. Reads the term with the English pack (or the given source), then asks every
 * pack that has the concept. A name is answered with its forms in each script.
 */
export function lookup(term, { to, from = 'en' } = {}) {
  const source = getPack(from) ?? getPack('en');
  const units = analyse(normalize(term), source).filter((unit) => unit.kind !== 'punct');
  if (!units.length) return { ok: false, error: 'No word to look up.' };

  const unit = units[0];
  const targets = to ? [getPack(to)].filter(Boolean) : Object.values(PACKS);
  const rows = [];

  if (unit.kind === 'name') {
    for (const pack of targets) {
      const { form, method } = renderName(unit, pack);
      rows.push({
        code: pack.code, name: pack.name, native: pack.native, form,
        script: pack.script, status: pack.status, method,
      });
    }
    return {
      ok: rows.length > 0,
      term: unit.surface,
      concept: null,
      name: unit.roman,
      pos: null,
      rows: rows.sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.name.localeCompare(b.name))),
    };
  }

  for (const pack of targets) {
    const surface = renderUnit(unit, pack);
    if (surface) {
      rows.push({ code: pack.code, name: pack.name, native: pack.native, form: surface, script: pack.script, status: pack.status });
    }
  }

  return {
    ok: rows.length > 0,
    term: unit.surface ?? term,
    concept: unit.kind === 'concept' ? unit.id : unit.kind === 'phrase' ? `phrase:${unit.en}` : null,
    pos: unit.pos ?? null,
    rows: rows.sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.name.localeCompare(b.name))),
  };
}

export { grammarOf };

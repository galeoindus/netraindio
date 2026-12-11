/**
 * src/nlp/derive.js — read a long English word as the pieces it is built from.
 *
 * A dictionary holds "happy", not "unhappy", "happily" or "happiness". A reader types
 * all four. Rather than leave three of them as unknown, the word is taken apart with
 * the rules English actually uses, and each piece is looked up in the pack:
 *
 *   unhappy     → not + happy          (a negating prefix)
 *   quickly     → fast                 (an adverb made from an adjective)
 *   bigger      → big, comparative     (-er on an adjective)
 *   happiness   → happy                (-ness on an adjective)
 *   sunflower   → sun + flower         (two words joined)
 *
 * Three limits keep it honest. A suffix is only stripped when what is left is a word
 * the pack actually has, with the part of speech the suffix needs (so "teacher" is not
 * "teach + -er", because an agent noun is not a verb). A word that does not come apart
 * cleanly stays unknown and is reported. Nothing here guesses a meaning it cannot
 * point at in the data.
 */

/** Prefixes that negate the word after them. Longest first. */
const NEGATING = ['un', 'in', 'im', 'ir', 'il', 'dis', 'non', 'anti'];

/** Suffixes that make an adverb out of an adjective: "quickly" is "quick". */
const ADVERB = ['ily', 'ly'];

/** Suffixes that make a noun out of an adjective: "happiness" is "happy". */
const NOUN_FROM_ADJ = ['ness', 'ity'];

/** Suffixes that make a noun out of another noun: "friendship" is "friend". */
const NOUN_FROM_NOUN = ['ship', 'hood'];

/** A compound is only split when both halves are words this pack knows. */
const MIN_PART = 3;

/**
 * @param {string} word      the lowercased surface the pack did not recognise
 * @param {(form:string) => {id:string, pos:string}|null} lookup  pack lookup
 * @returns {Array<{kind:string, id?:string, pos?:string, degree?:string, via:string}>|null}
 */
export function derive(word, lookup) {
  const text = String(word ?? '').toLowerCase();
  if (text.length < 4) return null;

  // 1. a negating prefix: "unhappy" is "not happy"
  for (const prefix of NEGATING) {
    if (!text.startsWith(prefix) || text.length <= prefix.length + 2) continue;
    const rest = text.slice(prefix.length);
    const hit = lookup(rest);
    if (hit && (hit.pos === 'adj' || hit.pos === 'adv')) {
      return [
        { kind: 'concept', id: 'not', pos: 'adv', via: `prefix:${prefix}` },
        { kind: 'concept', id: hit.id, pos: hit.pos, via: `prefix:${prefix}` },
      ];
    }
  }

  // 2. an adverb made from an adjective: "quickly" → quick
  for (const suffix of ADVERB) {
    if (!text.endsWith(suffix) || text.length <= suffix.length + 2) continue;
    const stem = text.slice(0, -suffix.length);
    // "happily" → "happi" → "happy": the y comes back before the i.
    const candidates = suffix === 'ily'
      ? [`${stem.slice(0, -1)}y`, `${stem}y`, stem]
      : [stem, `${stem}e`];
    for (const candidate of candidates) {
      const hit = lookup(candidate);
      if (hit && hit.pos === 'adj') {
        return [{ kind: 'concept', id: hit.id, pos: 'adv', via: `suffix:${suffix}` }];
      }
    }
  }

  // 3. a comparison on an adjective: "bigger", "biggest"
  for (const [suffix, degree] of [['est', 'superlative'], ['er', 'comparative']]) {
    if (!text.endsWith(suffix) || text.length <= suffix.length + 2) continue;
    const stem = text.slice(0, -suffix.length);
    // "bigger" → "bigg" → "big": a doubled consonant is one consonant.
    const candidates = [stem, `${stem}e`, `${stem}${stem.slice(-1)}`];
    if (/([bcdfgklmnprstvz])\1$/.test(stem)) candidates.push(stem.slice(0, -1));
    for (const candidate of candidates) {
      const hit = lookup(candidate);
      // Only an adjective compares. "reader" is not "read" with a comparison on it.
      if (hit && hit.pos === 'adj') {
        return [{ kind: 'concept', id: hit.id, pos: 'adj', degree, via: `suffix:${suffix}` }];
      }
    }
  }

  // 4. a noun made from an adjective: "happiness" → happy
  for (const suffix of NOUN_FROM_ADJ) {
    if (!text.endsWith(suffix) || text.length <= suffix.length + 2) continue;
    const stem = text.slice(0, -suffix.length);
    // "happi" + ness: the y is written back before the i, not after it.
    const candidates = stem.endsWith('i') ? [`${stem.slice(0, -1)}y`, stem] : [`${stem}y`, stem, `${stem}e`];
    for (const candidate of candidates) {
      const hit = lookup(candidate);
      if (hit && hit.pos === 'adj') {
        return [{ kind: 'concept', id: hit.id, pos: 'noun', via: `suffix:${suffix}` }];
      }
    }
  }

  // 5. a noun made from a noun: "friendship" → friend
  for (const suffix of NOUN_FROM_NOUN) {
    if (!text.endsWith(suffix) || text.length <= suffix.length + 2) continue;
    const hit = lookup(text.slice(0, -suffix.length));
    if (hit && hit.pos === 'noun') {
      return [{ kind: 'concept', id: hit.id, pos: 'noun', via: `suffix:${suffix}` }];
    }
  }

  // 6. two words joined: "sunflower" → sun + flower, "bookshop" → book + shop
  for (let cut = MIN_PART; cut <= text.length - MIN_PART; cut += 1) {
    const head = lookup(text.slice(0, cut));
    const tail = lookup(text.slice(cut));
    if (head && tail) {
      return [
        { kind: 'concept', id: head.id, pos: head.pos, via: 'compound' },
        { kind: 'concept', id: tail.id, pos: tail.pos, via: 'compound' },
      ];
    }
  }

  return null;
}

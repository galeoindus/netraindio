/**
 * src/translate/grammar.js — the small amount of grammar a word list cannot carry.
 *
 * Two things make a translated sentence look wrong even when every word is right:
 *
 *   1. the copula. "my name is Bhola" is मेरा नाम भोला है — the है goes at the end, and
 *      Tamil, Telugu, Kannada and Malayalam do not write one at all. Translating "is"
 *      as the dictionary form होना ("to be") is the defect this step removes.
 *   2. the marker English puts in front of a noun (to, in, on, from, with, for). Hindi
 *      puts it after the noun, as a postposition; Tamil writes it onto the noun.
 *
 * Both come from languages/_grammar.json, per language. Where a language has no
 * entry, the step changes nothing and says so — it never invents a marker.
 */

import { GRAMMAR } from '../languages/grammar.generated.js';

/** English preposition → the role a target language marks. */
const ROLE = new Map([
  ['to', 'dat'], ['into', 'dat'], ['towards', 'dat'], ['toward', 'dat'],
  ['in', 'loc'], ['on', 'loc'], ['at', 'loc'], ['inside', 'loc'],
  ['from', 'abl'], ['by', 'abl'],
  ['with', 'com'], ['without', 'abl'],
  ['for', 'ben'],
  ['of', 'gen'],
]);

export function roleOf(preposition) {
  return ROLE.get(String(preposition ?? '').toLowerCase()) ?? null;
}

export function grammarOf(pack) {
  return GRAMMAR[pack?.code] ?? null;
}

const CONTENT = new Set(['concept', 'name', 'phrase', 'number']);

/**
 * Rewrite the analysed units for one target language.
 *
 * @param {Array} units     units from analyse()
 * @param {object} target   the target pack
 * @returns {{units:Array, copula:boolean, markers:number, note:string|null}}
 */
export function applyGrammar(units, target, source = null) {
  const grammar = grammarOf(target);
  const out = [];
  let pending = null; // a preposition waiting for the noun it belongs to
  let copulaUsed = false;
  let markers = 0;

  // Split into clauses first: "I am going to school" keeps its verb, so the copula
  // is an auxiliary and must be dropped — which is only visible with the whole
  // clause in hand.
  const clauses = [];
  let clause = [];
  for (const unit of units) {
    clause.push(unit);
    if (unit.kind === 'punct' && /[.!?]/.test(unit.surface)) {
      clauses.push(clause);
      clause = [];
    }
  }
  if (clause.length) clauses.push(clause);

  for (const parts of clauses) {
    const clauseHasVerb = parts.some((unit) => (unit.kind === 'concept' && unit.pos === 'verb') || unit.kind === 'copula');
    // A clause whose only verb *is* the copula keeps it; one with a real verb does not.
    const onlyCopula = clauseHasVerb && !parts.some((unit) => unit.kind === 'concept' && unit.pos === 'verb');

    for (const unit of parts) {
      if (unit.kind === 'punct') {
        pending = null;
        out.push(unit);
        continue;
      }

      if (unit.kind === 'prep' || unit.kind === 'particle') {
        // A marker table places it after the noun; English has none and puts the
        // preposition in front, so a Hindi "घर में" still comes back as "in house"
        // rather than losing the meaning.
        if (unit.role && (grammar?.post?.[unit.role] || (target.code === 'en' && PREPOSITION[unit.role]))) {
          // In a verb-final language the marker follows the noun it marks (घर में), so
          // it attaches backwards; in English it precedes the noun (in the house), so
          // it waits for the next content unit.
          if (source?.wordOrder === 'SOV') {
            for (let back = out.length - 1; back >= 0; back -= 1) {
              const previous = out[back];
              if (previous.kind === 'punct') continue;
              if (CONTENT.has(previous.kind) && !(previous.kind === 'concept' && previous.pos === 'verb')) {
                out[back] = { ...previous, marker: unit.role };
                markers += 1;
              }
              break;
            }
          } else {
            pending = unit.role;
          }
        }
        continue;
      }

      if (unit.kind === 'copula') {
        if (!onlyCopula || !grammar || grammar.copula === undefined || grammar.copula === '') continue;
        copulaUsed = true;
        out.push({ ...unit, kind: 'copula', pos: 'verb', surface: grammar.copula });
        continue;
      }

      if (pending != null && CONTENT.has(unit.kind) && !(unit.kind === 'concept' && unit.pos === 'verb')) {
        // "for my friend" marks the friend, not the "my": a possessive belongs to the
        // noun after it, so the marker waits one unit.
        if (unit.kind === 'concept' && unit.pos === 'poss') {
          out.push(unit);
          continue;
        }
        out.push({ ...unit, marker: pending });
        pending = null;
        markers += 1;
        continue;
      }

      out.push(unit);
    }
  }

  return {
    units: out,
    copula: copulaUsed,
    markers,
    note: grammar ? null : `${target.name} has no grammar table yet, so prepositions and the copula are handled word by word.`,
  };
}

/** The English word for a role, used when the target is English and has no markers. */
const PREPOSITION = { dat: 'to', loc: 'in', abl: 'from', com: 'with', ben: 'for', gen: 'of' };

/** How the marker is written for one target: joined, after the noun, or before it. */
export function placeMarker(surface, role, target) {
  const grammar = grammarOf(target);
  const marker = grammar?.post?.[role];
  if (!marker) {
    const preposition = target.code === 'en' ? PREPOSITION[role] : null;
    return preposition ? `${preposition} ${surface}` : surface;
  }
  if (target.wordOrder === 'SOV') return grammar.join ? `${surface}${marker}` : `${surface} ${marker}`;
  return `${marker} ${surface}`;
}

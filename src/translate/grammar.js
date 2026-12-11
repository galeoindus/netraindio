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
import { inflects, verbContext } from './morphology.js';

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
  const dropped = [];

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

  // Verbs that take a bare destination in the Hindi family: "स्कूल जाना", not
  // "स्कूल को जाना". The dative is for a recipient, not a place you go to.
  const MOTION = new Set(['go', 'come', 'walk', 'run', 'arrive', 'return', 'travel', 'fly', 'climb', 'leave']);

  for (const parts of clauses) {
    const clauseVerbs = parts.filter((unit) => unit.kind === 'concept' && unit.pos === 'verb').map((unit) => unit.id);
    const bareDestination = grammar?.destination === 'bare' && clauseVerbs.some((id) => MOTION.has(id));

    // The verb needs to know who does it, and whether the clause is progressive:
    // "I am going" says so with its auxiliary, "I go" does not.
    const hasCopula = parts.some((unit) => unit.kind === 'copula');
    const auxiliary = clauseVerbs.length > 0 && hasCopula;
    // The context is needed for the verb's ending and for the copula's agreement, so
    // a clause with either one carries it.
    const context = clauseVerbs.length > 0 || hasCopula
      ? verbContext(parts, { aspect: auxiliary ? 'progressive' : 'present' })
      : null;
    const clauseHasVerb = parts.some((unit) => (unit.kind === 'concept' && unit.pos === 'verb') || unit.kind === 'copula');
    // A clause whose only verb *is* the copula keeps it; one with a real verb does not.
    const onlyCopula = clauseHasVerb && !parts.some((unit) => unit.kind === 'concept' && unit.pos === 'verb');

    for (const unit of parts) {
      if (unit.kind === 'punct') {
        pending = null;
        out.push(unit);
        continue;
      }

      // do / does / did carry English tense and nothing else: the target writes the
      // tense on the verb and never writes the auxiliary as a word.
      if (unit.kind === 'auxiliary') {
        dropped.push({ surface: unit.surface, reason: 'auxiliary', modal: Boolean(unit.modal) });
        continue;
      }

      if (unit.kind === 'prep' || unit.kind === 'particle') {
        if (bareDestination && unit.role === 'dat') {
          // The destination is written bare; the meaning is carried by the verb.
          out.push({ kind: 'verbatim', surface: '', note: 'bare-destination' });
          continue;
        }
        // A marker table places it after the noun; English has none and puts the
        // preposition in front, so a Hindi "घर में" still comes back as "in house"
        // rather than losing the meaning.
        // A particle whose role is null in the source table (Japanese は, が, を) is
        // grammar the target writes by position, not a word: it is skipped on purpose.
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
        // One copula per clause. "the meeting is at 11 am tomorrow" has one "is";
        // a second one is an auxiliary the target does not write twice.
        if (!onlyCopula || !grammar || grammar.copula === undefined || grammar.copula === '' || copulaUsed) {
          dropped.push({ surface: unit.surface, reason: 'auxiliary' });
          continue;
        }
        copulaUsed = true;
        // "I am happy" is मैं खुश हूँ, not मैं खुश है: the copula agrees with its subject
        // wherever the language has a table for it.
        const agreed = context?.fromSubject !== false
          ? grammar.copulaByPerson?.[context?.person ?? '3s']
          : null;
        out.push({ ...unit, kind: 'copula', pos: 'verb', surface: agreed ?? grammar.copula });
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

      out.push(context && unit.kind === 'concept' && unit.pos === 'verb'
        ? { ...unit, verb: context }
        : unit);
    }

    // A marker with no noun left to mark is attached to the last word of the clause
    // rather than thrown away: "for your help" must not lose its "for".
    if (pending != null) {
      for (let back = out.length - 1; back >= 0; back -= 1) {
        if (out[back].kind === 'punct') continue;
        out[back] = { ...out[back], marker: pending };
        markers += 1;
        break;
      }
      pending = null;
    }
  }

  return {
    units: out,
    copula: copulaUsed,
    markers,
    dropped,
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
  // Marker order is its own decision: Persian is verb-final and still writes the
  // marker in front of the noun (در خانه), so `pre` overrides the word order.
  if (grammar.pre) return `${marker} ${surface}`;
  if (target.wordOrder === 'SOV') return grammar.join ? `${surface}${marker}` : `${surface} ${marker}`;
  return `${marker} ${surface}`;
}

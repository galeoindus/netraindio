/**
 * src/translate/morphology.js — the present tense a word list cannot carry.
 *
 * A pack stores a verb in its dictionary form: Hindi जाना, Bengali যাওয়া, Nepali जानु.
 * Handing that form back inside a sentence is the defect a reader hears first —
 * "मैं किताब पढ़ना" is not a sentence. This module turns the dictionary form into the
 * shape the clause needs, from a table of endings (`languages/_morphology.json`):
 *
 *   जाना  + 1s masculine, present     → जाता हूँ
 *   जाना  + 1s masculine, progressive → जा रहा हूँ
 *   যাওয়া + 1s                       → যাই
 *   जानु  + 1s                       → जान्छु
 *
 * Three rules keep it honest:
 *   · a language with no row here is left alone, and the result says so;
 *   · a verb the strip rule cannot reach (an irregular stem, a phrase) keeps its
 *     dictionary form and is listed as uninflected;
 *   · only the present tense and the progressive exist. Past, future, imperative and
 *     the negative are not invented.
 */

import { MORPHOLOGY } from '../languages/morphology.generated.js';

/** Person keys the table uses, in the order a clause is likely to need them. */
const PERSONS = ['1s', '2', '3s', '1p', '3p'];

/** Subject pronoun concept → person and gender. */
const SUBJECT = {
  i: { person: '1s', gender: null },
  you: { person: '2', gender: null },
  he: { person: '3s', gender: 'm' },
  she: { person: '3s', gender: 'f' },
  we: { person: '1p', gender: null },
  they: { person: '3p', gender: null },
};

/** The person a clause is written in, from its subject. */
export function subjectOf(units) {
  for (const unit of units) {
    if (unit.kind !== 'concept') continue;
    const subject = SUBJECT[unit.id];
    if (subject) return subject;
  }
  return null;
}

/** How this language writes "not": { word, position } or null. */
export function negationOf(code) {
  return MORPHOLOGY[code]?.negation ?? null;
}

export function morphologyOf(code) {
  return MORPHOLOGY[code] ?? null;
}

/** Does this target inflect its verbs at all? */
export function inflects(code) {
  return Boolean(MORPHOLOGY[code]?.present);
}

/**
 * Dictionary form → the form this clause needs.
 *
 * @param {string} form      the target pack's dictionary form
 * @param {{person:string, gender:string, aspect:string, id:string}} context
 * @param {string} code      target language code
 * @returns {string|null}    the inflected form, or null when the table cannot say
 */
export function inflectVerb(form, context, code) {
  const table = MORPHOLOGY[code];
  if (!table?.present || !form) return null;
  if (table.skip?.includes(context.id)) return null;

  const stem = stemOf(form, table);
  if (!stem) return null;

  const aspect = context.aspect === 'progressive' && table.progressive ? 'progressive' : 'present';
  const block = table[aspect];
  const endings = pickEndings(stem, table, block, aspect);
  const person = PERSONS.includes(context.person) ? context.person : '3s';
  const row = endings?.[person];
  if (!row) return null;

  const ending = row[context.gender === 'f' ? 'f' : 'm'] ?? row.m;
  if (!ending) return null;
  return `${stem}${ending}`;
}

/** Strip the infinitive ending; a form that does not match is not inflectable. */
function stemOf(form, table) {
  // "পান করা" is a phrase: the last word is the verb.
  const parts = String(form).split(' ');
  const word = parts[parts.length - 1];
  const ending = [...(table.infinitive ?? [])]
    .sort((a, b) => b.length - a.length)
    .find((suffix) => word.length > suffix.length && word.endsWith(suffix));
  if (!ending) return null;
  const stem = word.slice(0, -ending.length);
  if (!stem) return null;
  return parts.length > 1 ? `${parts.slice(0, -1).join(' ')} ${stem}` : stem;
}

/** A stem that ends in a vowel takes the vowel table when the language has one. */
function pickEndings(stem, table, block, aspect) {
  const last = String(stem).slice(-1);
  const vowelStem = (table.vowelChars ?? '').includes(last);
  if (!vowelStem) return block;
  // A progressive can take its own vowel form (Bengali যাচ্ছি, Nepali जाँदै छु), so the
  // table says which rows to use instead of assuming the present-tense ones.
  if (aspect === 'progressive' && table.progressiveVowel) return table.progressiveVowel;
  return table.vowelEndings ?? block;
}

/**
 * What a clause tells us about its verb: who does it, and is it progressive.
 * Exported so the grammar step and its tests agree on one definition.
 */
export function verbContext(units, { aspect = 'present' } = {}) {
  const first = units.find((unit) => unit.kind !== 'punct');
  const opensWithVerb = first?.kind === 'concept' && first.pos === 'verb';
  if (opensWithVerb) return null; // an imperative: "come here" is not "you come"

  const subject = subjectOf(units);
  if (subject) {
    return { person: subject.person, gender: subject.gender ?? 'm', aspect, fromSubject: true };
  }

  // A noun or a name in front of the verb is a third-person subject: "Rahul goes to
  // school" is जाता है. A clause with no subject at all — "for your help" — is left in
  // its dictionary form rather than being given a person it never had.
  const verbIndex = units.findIndex((unit) => unit.kind === 'concept' && unit.pos === 'verb');
  const before = verbIndex >= 0 ? units.slice(0, verbIndex) : units;
  const noun = before.find((unit) => unit.kind === 'name' || (unit.kind === 'concept' && unit.pos === 'noun'));
  if (!noun) return null;
  return { person: '3s', gender: 'm', aspect, fromSubject: false };
}

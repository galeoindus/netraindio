/**
 * src/translate/engine.js — the translator.
 *
 * The design is a small, explicit pipeline rather than one opaque call, because a
 * translation you cannot inspect is a translation you cannot correct:
 *
 *   normalise → analyse (source pack) → transfer (concept space) → reorder (word order)
 *            → render (target pack) → score (coverage, unknowns)
 *
 * The "concept space" is the part that makes this the system's own: every language
 * pack is keyed by the same concept ids, so Hindi → Tamil never passes through English
 * words. English is just another pack, and is used only when a text arrives in it.
 *
 * What this engine does not do: it does not inflect. A dictionary form comes out as a
 * dictionary form. That limit is reported, per result, instead of being hidden.
 */

import { normalize, tokenize } from '../nlp/text.js';
import { identify } from '../nlp/identify.js';
import { getPack, PACKS } from '../languages/registry.js';

const MAX_PHRASE_WORDS = 4;

/**
 * English function words carry grammar, not meaning. Every target here expresses the
 * relationship with a case marker or word order instead, so these are dropped rather
 * than left untranslated — and they do not count against coverage.
 */
const FILLER = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'into',
  'about', 'after', 'before', 'over', 'under', 'and', 'or', 'but', 'if', 'then',
  'than', 'as', 'there is', 'there are', 'some', 'any',
]);
const indexCache = new Map();

/** Per-pack lookup tables, built once per isolate. */
function packIndex(pack) {
  if (indexCache.has(pack.code)) return indexCache.get(pack.code);

  const bySurface = new Map(); // lowercased surface -> concept id
  const byPhrase = new Map(); // lowercased surface -> english phrase key
  const byNumber = new Map(); // lowercased surface -> digit

  for (const [concept, surface] of Object.entries(pack.lexicon)) {
    const form = surface.toLowerCase();
    if (!bySurface.has(form)) bySurface.set(form, concept);
  }
  // English ships every inflection and synonym of a concept, so "went", "eyes"
  // and "huge" all reach the right entry without a stemmer guessing.
  for (const [concept, forms] of Object.entries(pack.variants ?? {})) {
    for (const form of forms) {
      const key = String(form).toLowerCase();
      if (!bySurface.has(key)) bySurface.set(key, concept);
    }
  }
  for (const [english, surface] of Object.entries(pack.phrases)) {
    byPhrase.set(surface.toLowerCase(), english);
  }
  for (const [digit, surface] of Object.entries(pack.numbers)) {
    byNumber.set(surface.toLowerCase(), digit);
  }

  const index = { bySurface, byPhrase, byNumber };
  indexCache.set(pack.code, index);
  return index;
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

/**
 * Turn text into units using one pack.
 * A unit is one of: phrase, concept, number, unknown, punct.
 */
export function analyse(text, pack) {
  const index = packIndex(pack);
  const tokens = tokenize(text);
  const units = [];
  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i];

    if (token.type === 'punct') {
      units.push({ kind: 'punct', surface: token.surface });
      i += 1;
      continue;
    }

    // A single-token phrase such as "welcome" is still a phrase.
    if (index.byPhrase.has(token.lower)) {
      units.push({ kind: 'phrase', en: index.byPhrase.get(token.lower), surface: token.surface });
      i += 1;
      continue;
    }

    // Longest phrase first, so "good morning" never becomes "good" + "morning".
    let matched = 0;
    for (let span = Math.min(MAX_PHRASE_WORDS, wordsAhead(tokens, i)); span >= 2; span -= 1) {
      const window = tokens.slice(i, i + span);
      if (window.some((t) => t.type === 'punct')) continue;
      const joined = window.map((t) => t.lower).join(' ');
      if (index.byPhrase.has(joined)) {
        units.push({ kind: 'phrase', en: index.byPhrase.get(joined), surface: joined });
        matched = span;
        break;
      }
    }
    if (matched) {
      i += matched;
      continue;
    }

    if (index.bySurface.has(token.lower)) {
      const id = index.bySurface.get(token.lower);
      units.push({ kind: 'concept', id, pos: pack.pos?.[id] ?? null, surface: token.surface, plural: false });
      i += 1;
      continue;
    }

    if (index.byNumber.has(token.lower)) {
      units.push({ kind: 'number', digit: index.byNumber.get(token.lower), surface: token.surface });
      i += 1;
      continue;
    }

    if (token.type === 'number') {
      units.push({ kind: 'number', digit: token.surface, surface: token.surface });
      i += 1;
      continue;
    }

    const stem = singular(token.lower);
    if (stem && index.bySurface.has(stem)) {
      const id = index.bySurface.get(stem);
      units.push({ kind: 'concept', id, pos: pack.pos?.[id] ?? null, surface: token.surface, plural: true });
      i += 1;
      continue;
    }

    if (pack.code === 'en' && FILLER.has(token.lower)) {
      units.push({ kind: 'filler', surface: token.surface });
      i += 1;
      continue;
    }

    units.push({ kind: 'unknown', surface: token.surface });
    i += 1;
  }

  return units;
}

/** Concept id → surface in the target pack, or null. */
function renderUnit(unit, target) {
  if (unit.kind === 'phrase') return target.phrases[unit.en] ?? null;
  if (unit.kind === 'concept') return target.lexicon[unit.id] ?? null;
  if (unit.kind === 'number') return target.numbers[unit.digit] ?? null;
  return null;
}

/**
 * Move the verb to the end when the target language is verb-final.
 * One clause, one verb: enough for the short sentences this vocabulary can carry,
 * and reported in the trace rather than done silently.
 */
function reorderForTarget(units, target) {
  if (target.wordOrder !== 'SOV') return { units, moved: false };

  const out = [];
  let clause = [];
  let moved = false;

  // One clause at a time: a verb belongs at the end of its own clause, before
  // that clause's closing punctuation — never after the full stop.
  const flush = () => {
    const contentIdx = clause.map((unit, index) => (unit.kind === 'punct' ? -1 : index)).filter((index) => index >= 0);
    if (contentIdx.length >= 2) {
      const lastContent = clause[contentIdx[contentIdx.length - 1]];
      const verbAlreadyLast = lastContent.kind === 'concept' && lastContent.pos === 'verb';
      const verbIdx = contentIdx.find((index) => clause[index].kind === 'concept' && clause[index].pos === 'verb');
      if (!verbAlreadyLast && verbIdx != null) {
        const verb = clause[verbIdx];
        const rest = clause.filter((_, index) => index !== verbIdx);
        let at = rest.length;
        while (at > 0 && rest[at - 1].kind === 'punct') at -= 1;
        rest.splice(at, 0, verb);
        clause = rest;
        moved = true;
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

  return { units: out, moved };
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

function render(units, target) {
  let out = '';
  for (const unit of units) {
    if (unit.kind === 'punct') {
      out += unit.surface;
      continue;
    }
    if (out && !out.endsWith(' ')) out += ' ';
    out += unit.surface;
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
  const input = normalize(text);
  const to = String(options.to ?? '').trim();
  const from = String(options.from ?? DEFAULTS.from).trim() || 'auto';

  if (!input) return { ok: false, error: 'Nothing to translate — send some text.', input: '', trace };

  const target = getPack(to);
  if (!target) return { ok: false, error: `No language pack for "${to}".`, input, trace };

  // 1. Source language
  let source;
  if (from === 'auto') {
    const guess = identify(input);
    source = getPack(guess.code) ?? getPack('en');
    trace.push({
      step: 'detect',
      label: 'Identify the language',
      detail: `${source.name}${guess.scriptName ? ` · ${guess.scriptName} script` : ''} · confidence ${Math.round(guess.confidence * 100)}% via ${guess.method}`,
    });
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
      input,
      output: input,
      coverage: 1,
      translated: 0,
      total: 0,
      unknown: [],
      trace,
      notes: ['Source and target are the same language.'],
      ms: Date.now() - started,
    };
  }

  // 2. Analyse
  const units = analyse(input, source);
  const content = units.filter((unit) => unit.kind !== 'punct' && unit.kind !== 'filler');
  const phraseHits = content.filter((unit) => unit.kind === 'phrase').length;
  trace.push({
    step: 'analyse',
    label: 'Read it with the source pack',
    detail: `${content.length} unit${content.length === 1 ? '' : 's'} · ${phraseHits} phrase match${phraseHits === 1 ? '' : 'es'} · ${Object.keys(source.lexicon).length} concepts in the ${source.name} pack`,
  });

  // 3. Transfer
  const rendered = [];
  const unknown = [];
  let translated = 0;
  for (const unit of units) {
    if (unit.kind === 'punct') {
      rendered.push({ kind: 'punct', surface: unit.surface });
      continue;
    }
    if (unit.kind === 'filler') continue;
    const surface = renderUnit(unit, target);
    if (surface == null) {
      unknown.push({
        surface: unit.surface,
        reason: unit.kind === 'concept' ? `concept "${unit.id}" is not in the ${target.name} pack` : `not in the ${target.name} pack`,
      });
      rendered.push({ kind: 'unknown', surface: unit.surface });
      continue;
    }
    translated += 1;
    rendered.push({ kind: unit.kind, surface, pos: unit.pos, plural: unit.plural });
  }
  trace.push({
    step: 'transfer',
    label: 'Move through the concept space',
    detail: `${translated}/${content.length} units found a ${target.name} form · ${unknown.length} left in the source`,
  });

  // 4. Reorder
  const ordered = reorderForTarget(rendered, target);
  trace.push({
    step: 'reorder',
    label: 'Fit the target word order',
    detail: ordered.moved
      ? `Verb moved to the clause end for a ${target.wordOrder} language`
      : `${target.wordOrder} target · source order kept`,
  });

  // 5. Render
  const output = render(ordered.units, target);
  const coverage = content.length ? translated / content.length : 1;
  trace.push({
    step: 'render',
    label: 'Write it out',
    detail: `${target.script} script · ${target.punctuation === 'danda' ? 'danda' : 'full stop'} · coverage ${Math.round(coverage * 100)}%`,
  });

  if (target.status === 'template') {
    notes.push(`${target.name} is a template pack: the structure is wired in but no vocabulary has been contributed yet, so only numbers pass through.`);
  }
  if (target.status === 'partial') {
    notes.push(`${target.name} carries a partial vocabulary — treat the output as a draft for a speaker to check.`);
  }
  if (unknown.length) {
    notes.push('Unknown words stay in the source language and are listed with the result; the engine does not invent a form for them.');
  }
  if (target.wordOrder === 'SOV' && translated > 1) {
    notes.push('Word order is set for a verb-final language, but case markers and verb agreement are not applied — this is a dictionary form, not a finished sentence.');
  }

  return {
    ok: true,
    source: brief(source),
    target: brief(target),
    input,
    output,
    coverage: Number(coverage.toFixed(2)),
    translated,
    total: content.length,
    unknown,
    trace,
    notes,
    ms: Date.now() - started,
  };
}

/**
 * Dictionary lookup for one term across every pack — the "word for water in Tamil"
 * path. Reads the term with the English pack (or the given source), then asks every
 * pack that has the concept.
 */
export function lookup(term, { to, from = 'en' } = {}) {
  const source = getPack(from) ?? getPack('en');
  const units = analyse(normalize(term), source).filter((unit) => unit.kind !== 'punct');
  if (!units.length) return { ok: false, error: 'No word to look up.' };

  const unit = units[0];
  const targets = to ? [getPack(to)].filter(Boolean) : Object.values(PACKS);
  const rows = [];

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

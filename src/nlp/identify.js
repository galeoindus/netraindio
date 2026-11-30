/**
 * src/nlp/identify.js — name the language of a piece of text using the packs themselves.
 *
 * Two signals, in order:
 *   1. Script. Tamil, Telugu, Kannada, Malayalam, Gujarati, Gurmukhi, Odia and Ol Chiki
 *      each belong to one scheduled language, so the answer is immediate.
 *   2. Vocabulary. Devanagari, Bengali and Arabic are shared by several languages, so
 *      each candidate pack scores the text against its own lexicon, phrases and numbers.
 *
 * The score is honest about its strength: `confidence` is the winner's share of the
 * evidence, and `method` says whether script alone decided it.
 */

import { detectScript } from './script.js';
import { tokenize } from './text.js';
import { PACKS, PACK_CODES } from '../languages/packs.generated.js';

/** Packs keyed by script, so a script can narrow the field to a handful. */
const BY_SCRIPT = new Map();
for (const code of PACK_CODES) {
  const pack = PACKS[code];
  if (!BY_SCRIPT.has(pack.script)) BY_SCRIPT.set(pack.script, []);
  BY_SCRIPT.get(pack.script).push(code);
}

/** When evidence is absent, prefer the language with the most speakers in that script. */
const DEFAULT_FOR_SCRIPT = { Deva: 'hi', Beng: 'bn', Arab: 'ur', Latn: 'en' };

const reverseCache = new Map();

function reverse(pack) {
  if (reverseCache.has(pack.code)) return reverseCache.get(pack.code);
  const index = new Map();
  for (const [concept, surface] of Object.entries(pack.lexicon)) {
    const form = surface.toLowerCase();
    if (!index.has(form)) index.set(form, concept);
  }
  for (const [english, surface] of Object.entries(pack.phrases)) {
    const form = surface.toLowerCase();
    if (!index.has(form)) index.set(form, `phrase:${english}`);
  }
  reverseCache.set(pack.code, index);
  return index;
}

function score(pack, tokens) {
  const index = reverse(pack);
  let hits = 0;
  let seen = 0;
  for (const token of tokens) {
    if (token.type !== 'word') continue;
    seen += 1;
    if (index.has(token.lower)) hits += 1;
    else if (pack.numbers[token.lower]) hits += 0.5;
  }
  return { hits, seen };
}

/**
 * @returns {{code:string,name:string,native:string,confidence:number,method:string,
 *            script:string|null,alternatives:Array<{code:string,name:string,score:number}>}}
 */
export function identify(text) {
  const clean = String(text ?? '').trim();
  if (!clean) {
    return { code: 'en', name: 'English', native: 'English', confidence: 0, method: 'empty', script: null, alternatives: [] };
  }

  const { script, scriptName, share } = detectScript(clean);
  const candidates = script ? (BY_SCRIPT.get(script) ?? []) : [];

  if (!candidates.length) {
    return {
      code: 'en',
      name: 'English',
      native: 'English',
      confidence: 0.2,
      method: 'no-pack-for-script',
      script,
      alternatives: [],
    };
  }

  const tokens = tokenize(clean);

  if (candidates.length === 1) {
    const pack = PACKS[candidates[0]];
    const { hits, seen } = score(pack, tokens);
    const support = seen ? hits / seen : 0;
    return {
      code: pack.code,
      name: pack.name,
      native: pack.native,
      confidence: Number((0.72 + 0.26 * Math.min(1, support)).toFixed(2)),
      method: hits ? 'script+vocabulary' : 'script',
      script,
      scriptName,
      share,
      alternatives: [],
    };
  }

  const ranked = candidates
    .map((code) => {
      const pack = PACKS[code];
      const { hits } = score(pack, tokens);
      return { code, name: pack.name, native: pack.native, score: hits };
    })
    .sort((a, b) => b.score - a.score || (DEFAULT_FOR_SCRIPT[script] === a.code ? -1 : 1));

  const total = ranked.reduce((sum, row) => sum + row.score, 0);
  const winner = ranked[0];
  const runnerUp = ranked[1];

  if (!total) {
    const fallback = PACKS[DEFAULT_FOR_SCRIPT[script] ?? ranked[0].code];
    return {
      code: fallback.code,
      name: fallback.name,
      native: fallback.native,
      confidence: 0.35,
      method: 'script-default',
      script,
      scriptName,
      share,
      alternatives: ranked.slice(0, 3).map((row) => ({ code: row.code, name: row.name, score: row.score })),
    };
  }

  const margin = runnerUp ? (winner.score - runnerUp.score) / winner.score : 1;
  const coverage = Math.min(1, winner.score / Math.max(1, tokens.filter((t) => t.type === 'word').length));
  // Margin scales the vocabulary evidence: a three-way tie keeps the floor, a clear
  // winner earns the full amount.
  const confidence = 0.45 + 0.35 * coverage * (0.5 + 0.5 * margin);

  return {
    code: winner.code,
    name: winner.name,
    native: winner.native,
    confidence: Number(Math.min(0.98, confidence).toFixed(2)),
    method: 'vocabulary',
    script,
    scriptName,
    share,
    alternatives: ranked.slice(0, 3).map((row) => ({ code: row.code, name: row.name, score: row.score })),
  };
}

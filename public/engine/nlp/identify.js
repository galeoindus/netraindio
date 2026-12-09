/* Generated from src/nlp/identify.js by scripts/build-client.mjs — do not edit here. */
/**
 * src/nlp/identify.js — source-language detection driven by the local language packs.
 *
 * Decision order:
 *   1. Unicode script narrows the candidate set.
 *   2. Pack vocabulary, phrase matches, inflections and per-language function-word
 *      signals rank languages that share a script.
 *   3. A low-evidence result is explicitly marked as uncertain so the UI can ask the
 *      user to verify it instead of presenting a guess as fact.
 *
 * No remote detector, API key or third-party runtime is involved.
 */

import { detectScript } from './script.js';
import { tokenizeForPack, lookupKey } from './text.js';
import { PACKS, PACK_CODES } from '../languages/packs.generated.js';

const BY_SCRIPT = new Map();
for (const code of PACK_CODES) {
  const pack = PACKS[code];
  if (!BY_SCRIPT.has(pack.script)) BY_SCRIPT.set(pack.script, []);
  BY_SCRIPT.get(pack.script).push(code);
}

const DEFAULT_FOR_SCRIPT = { Deva: 'hi', Beng: 'bn', Arab: 'ur', Latn: 'en', Cyrl: 'ru', Hans: 'zh', Jpan: 'ja', Kore: 'ko' };
const reverseCache = new Map();

function reverse(pack) {
  if (reverseCache.has(pack.code)) return reverseCache.get(pack.code);
  const index = new Map();
  const add = (surface, kind) => {
    const form = lookupKey(surface);
    if (form && !index.has(form)) index.set(form, kind);
  };
  for (const surface of Object.values(pack.lexicon ?? {})) add(surface, 'lexicon');
  for (const forms of Object.values(pack.variants ?? {})) {
    for (const surface of forms) add(surface, 'lexicon');
  }
  for (const surface of Object.values(pack.phrases ?? {})) add(surface, 'phrase');
  for (const surface of Object.values(pack.numbers ?? {})) add(surface, 'number');
  const signals = new Set((pack.signals ?? []).map(lookupKey));
  const value = { index, signals };
  reverseCache.set(pack.code, value);
  return value;
}

function score(pack, text) {
  const { index, signals } = reverse(pack);
  const tokens = tokenizeForPack(text, pack).filter((token) => token.type === 'word');
  const unique = new Set(tokens.map((token) => lookupKey(token.surface)));
  let lexicalHits = 0;
  let phraseHits = 0;
  let signalHits = 0;

  for (const token of unique) {
    const kind = index.get(token);
    if (kind === 'lexicon') lexicalHits += 1;
    else if (kind === 'phrase') phraseHits += 1;
  }

  for (const signal of signals) {
    // CJK languages have no obligatory spaces. Signals there can be particles or
    // single characters that the vocabulary segmenter intentionally leaves grouped.
    if (signal && (unique.has(signal) || (['Hans', 'Jpan'].includes(pack.script) && lookupKey(text).includes(signal)))) {
      signalHits += 1;
    }
  }

  const seen = Math.max(1, unique.size);
  const total = lexicalHits + phraseHits * 2.2 + signalHits * 2.8;
  return { score: total, lexicalHits, phraseHits, signalHits, seen };
}

function resultFor(pack, fields) {
  return {
    code: pack.code,
    name: pack.name,
    native: pack.native,
    confidence: Number(fields.confidence.toFixed(2)),
    method: fields.method,
    script: fields.script ?? null,
    scriptName: fields.scriptName ?? null,
    share: fields.share ?? 0,
    needsConfirmation: Boolean(fields.needsConfirmation),
    reason: fields.reason ?? null,
    evidence: fields.evidence ?? { lexicalHits: 0, phraseHits: 0, signalHits: 0, tokensSeen: 0 },
    alternatives: fields.alternatives ?? [],
  };
}

/** @returns {{code:string,name:string,native:string,confidence:number,method:string,needsConfirmation:boolean,alternatives:Array}} */
export function identify(text) {
  const clean = String(text ?? '').trim();
  if (!clean) {
    return resultFor(PACKS.en, {
      confidence: 0, method: 'empty', needsConfirmation: true, reason: 'empty-input',
    });
  }

  const detected = detectScript(clean);
  const { script, scriptName, share } = detected;
  const candidates = script ? (BY_SCRIPT.get(script) ?? []) : [];

  if (!candidates.length) {
    return resultFor(PACKS.en, {
      confidence: 0.2, method: 'no-pack-for-script', script, scriptName, share,
      needsConfirmation: true, reason: 'unsupported-script',
    });
  }

  if (candidates.length === 1) {
    const pack = PACKS[candidates[0]];
    const evidence = score(pack, clean);
    const support = Math.min(1, evidence.score / Math.max(1, evidence.seen * 1.25));
    return resultFor(pack, {
      confidence: pack.status === 'template' ? 0.72 : 0.78 + 0.18 * support,
      method: evidence.score ? 'script+vocabulary' : 'script',
      script, scriptName, share,
      needsConfirmation: false,
      reason: pack.status === 'template' ? 'script-only-template-pack' : null,
      evidence: { lexicalHits: evidence.lexicalHits, phraseHits: evidence.phraseHits, signalHits: evidence.signalHits, tokensSeen: evidence.seen },
    });
  }

  const ranked = candidates
    .map((code) => {
      const pack = PACKS[code];
      return { pack, ...score(pack, clean) };
    })
    .filter((row) => row.pack.status !== 'template')
    .sort((a, b) => b.score - a.score || a.pack.name.localeCompare(b.pack.name));

  const winner = ranked[0];
  const runnerUp = ranked[1];
  const total = ranked.reduce((sum, row) => sum + row.score, 0);
  const fallback = PACKS[DEFAULT_FOR_SCRIPT[script] ?? candidates[0]];

  if (!winner || !total) {
    return resultFor(fallback, {
      confidence: 0.35, method: 'script-default', script, scriptName, share,
      needsConfirmation: true, reason: 'shared-script-no-vocabulary-evidence',
      alternatives: ranked.slice(0, 4).map((row) => ({ code: row.pack.code, name: row.pack.name, score: row.score })),
    });
  }

  const margin = runnerUp ? Math.max(0, (winner.score - runnerUp.score) / Math.max(1, winner.score)) : 1;
  const evidenceWeight = winner.lexicalHits + winner.phraseHits * 2.2 + winner.signalHits * 2.8;
  const support = Math.min(1, evidenceWeight / Math.max(1, winner.seen * 1.25));
  const confidence = Math.min(0.98, 0.3 + 0.62 * support * (0.42 + 0.58 * margin));
  const needsConfirmation = confidence < 0.62;

  return resultFor(winner.pack, {
    confidence,
    method: winner.signalHits ? 'vocabulary+language-signals' : 'vocabulary',
    script, scriptName, share,
    needsConfirmation,
    reason: needsConfirmation ? 'shared-script-ambiguous' : null,
    evidence: { lexicalHits: winner.lexicalHits, phraseHits: winner.phraseHits, signalHits: winner.signalHits, tokensSeen: winner.seen },
    alternatives: ranked.slice(0, 4).map((row) => ({ code: row.pack.code, name: row.pack.name, score: Number(row.score.toFixed(2)) })),
  });
}

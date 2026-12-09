/**
 * src/nlp/identify.js — source-language detection driven by the local language packs.
 *
 * Decision order:
 *   1. Unicode script narrows the candidate set.
 *   2. Inside a shared script, four kinds of evidence are weighed: dictionary hits,
 *      phrase hits, function-word signals and characters only one language writes
 *      (ñ, ã, ß, ı, ữ …). Repetition counts, because a word said twice is two
 *      pieces of evidence, not one.
 *   3. The margin over the runner-up becomes the confidence. A low margin is
 *      reported as uncertain so the interface can ask instead of assert.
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

const DEFAULT_FOR_SCRIPT = { Deva: 'hi', Beng: 'bn', Arab: 'ur', Latn: 'en', Cyrl: 'ru', Hans: 'zh', Jpan: 'ja', Kore: 'ko', Taml: 'ta', Telu: 'te', Knda: 'kn', Mlym: 'ml', Gujr: 'gu', Guru: 'pa', Orya: 'or' };

/**
 * Characters one language writes and its neighbours in the same script do not.
 * One of these is worth more than a dictionary hit, because it cannot be shared.
 */
const DIACRITICS = {
  es: ['ñ', '¿', '¡'],
  pt: ['ã', 'õ', 'â', 'ê', 'ô', 'ç'],
  fr: ['è', 'ê', 'ç', 'œ', 'à', 'ù', 'â', 'î', 'ô', 'û', 'ë', 'ï'],
  de: ['ß', 'ä', 'ö', 'ü'],
  it: ['ò', 'à', 'ù', 'ì', 'è'],
  tr: ['ı', 'ş', 'ğ', 'İ'],
  id: [],
  ru: ['ы', 'э', 'ё', 'ъ'],
  ar: ['ة', 'ى', 'ئ', 'ؤ'],
  ur: ['ٹ', 'ڈ', 'ڑ', 'ں', 'ے', 'ھ', 'چ', 'ژ', 'گ'],
};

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
  // A phrase is matched as a whole in the translator, but a detector sees words:
  // "शुभ रात्रि" is evidence for Hindi one word at a time.
  const phraseWords = new Set();
  for (const surface of Object.values(pack.phrases ?? {})) {
    const key = lookupKey(surface);
    if (!/\s/.test(key)) continue;
    for (const word of key.split(/\s+/)) if (word) phraseWords.add(word);
  }
  const signals = new Set((pack.signals ?? []).map(lookupKey).filter(Boolean));
  const diacritics = new Set(DIACRITICS[pack.code] ?? []);
  const value = { index, signals, diacritics, phraseWords };
  reverseCache.set(pack.code, value);
  return value;
}

const WEIGHT = { lexicon: 1, phrase: 2.2, number: 0.8, signal: 1.8, diacritic: 1.4 };
const REPEAT = 0.3;

/**
 * Evidence for one pack. Every hit counts once at full weight and every repeat at
 * a third: "the the the" is not three times the evidence of "the".
 */
function score(pack, text, tokens) {
  const { index, signals, diacritics, phraseWords } = reverse(pack);
  const counts = new Map();
  for (const token of tokens) {
    const key = lookupKey(token.surface);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  let evidence = 0;
  let lexicalHits = 0;
  let phraseHits = 0;
  let signalHits = 0;
  let diacriticHits = 0;

  for (const [token, count] of counts) {
    const kind = index.get(token);
    if (kind) {
      const weight = WEIGHT[kind] ?? WEIGHT.lexicon;
      evidence += weight + REPEAT * (count - 1);
      if (kind === 'lexicon' || kind === 'number') lexicalHits += 1;
      else phraseHits += 1;
    }
    if (signals.has(token)) {
      evidence += WEIGHT.signal + REPEAT * (count - 1);
      signalHits += 1;
    } else if (phraseWords.has(token)) {
      // A word borrowed from a phrase is weaker evidence than a signal, and it
      // must not double-count a token the lexicon already matched.
      if (!kind) evidence += WEIGHT.number + REPEAT * (count - 1);
    }
  }

  // CJK languages have no obligatory spaces: a signal may sit inside a run of
  // characters the segmenter kept together, so the whole text is checked too.
  if (['Hans', 'Jpan'].includes(pack.script)) {
    const flat = lookupKey(text);
    for (const signal of signals) {
      if (signal.length > 1 && flat.includes(signal) && !counts.has(signal)) {
        evidence += WEIGHT.signal;
        signalHits += 1;
      }
    }
  }

  for (const char of diacritics) {
    if (text.includes(char) || text.includes(char.toLowerCase())) {
      evidence += WEIGHT.diacritic;
      diacriticHits += 1;
    }
  }

  return { evidence, lexicalHits, phraseHits, signalHits, diacriticHits, tokensSeen: counts.size };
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
    evidence: fields.evidence ?? { lexicalHits: 0, phraseHits: 0, signalHits: 0, diacriticHits: 0, tokensSeen: 0 },
    alternatives: fields.alternatives ?? [],
  };
}

/** How much of the text a pack actually recognises, 0–1. Used by the engine too. */
export function readingScore(pack, text) {
  const tokens = tokenizeForPack(String(text ?? ''), pack).filter((token) => token.type === 'word');
  if (!tokens.length) return 0;
  const { evidence } = score(pack, String(text ?? ''), tokens);
  return Math.min(1, evidence / Math.max(1, new Set(tokens.map((t) => lookupKey(t.surface))).size * 1.2));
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
    const tokens = tokenizeForPack(clean, pack).filter((token) => token.type === 'word');
    const evidence = score(pack, clean, tokens);
    const support = Math.min(1, evidence.evidence / Math.max(1, evidence.tokensSeen * 1.2));
    return resultFor(pack, {
      confidence: pack.status === 'template' ? 0.72 : 0.74 + 0.24 * support,
      method: evidence.evidence ? 'script+vocabulary' : 'script',
      script, scriptName, share,
      needsConfirmation: false,
      reason: pack.status === 'template' ? 'script-only-template-pack' : null,
      evidence: {
        lexicalHits: evidence.lexicalHits, phraseHits: evidence.phraseHits,
        signalHits: evidence.signalHits, diacriticHits: evidence.diacriticHits, tokensSeen: evidence.tokensSeen,
      },
    });
  }

  const ranked = candidates
    .map((code) => {
      const pack = PACKS[code];
      const tokens = tokenizeForPack(clean, pack).filter((token) => token.type === 'word');
      return { pack, ...score(pack, clean, tokens) };
    })
    .filter((row) => row.pack.status !== 'template')
    .sort((a, b) => b.evidence - a.evidence || a.pack.name.localeCompare(b.pack.name));

  const winner = ranked[0];
  const runnerUp = ranked[1];
  const fallback = PACKS[DEFAULT_FOR_SCRIPT[script] ?? candidates[0]];

  if (!winner || !winner.evidence) {
    return resultFor(fallback, {
      confidence: 0.34, method: 'script-default', script, scriptName, share,
      needsConfirmation: true, reason: 'shared-script-no-vocabulary-evidence',
      alternatives: ranked.slice(0, 4).map((row) => ({ code: row.pack.code, name: row.pack.name, score: row.evidence })),
    });
  }

  const seen = Math.max(1, winner.tokensSeen);
  const support = Math.min(1, winner.evidence / (seen * 1.25));
  const margin = runnerUp ? Math.max(0, (winner.evidence - runnerUp.evidence) / Math.max(1, winner.evidence)) : 1;
  // A single shared function word is a guess; several independent hits are a call.
  const raw = 0.34 + 0.44 * support + 0.22 * margin + 0.06 * Math.min(3, winner.signalHits + winner.diacriticHits);
  // Two words can look like four languages. Short text is never a confident call.
  const ceiling = seen >= 4 ? 0.97 : seen === 3 ? 0.88 : seen === 2 ? 0.74 : 0.66;
  const confidence = Math.min(ceiling, raw);
  const needsConfirmation = confidence < 0.58;

  const method = winner.diacriticHits && winner.signalHits ? 'vocabulary+signals+diacritics'
    : winner.diacriticHits ? 'vocabulary+diacritics'
      : winner.signalHits ? 'vocabulary+language-signals'
        : 'vocabulary';

  return resultFor(winner.pack, {
    confidence,
    method,
    script, scriptName, share,
    needsConfirmation,
    reason: needsConfirmation ? 'shared-script-ambiguous' : null,
    evidence: {
      lexicalHits: winner.lexicalHits, phraseHits: winner.phraseHits,
      signalHits: winner.signalHits, diacriticHits: winner.diacriticHits, tokensSeen: winner.tokensSeen,
    },
    alternatives: ranked.slice(0, 4).map((row) => ({ code: row.pack.code, name: row.pack.name, score: Number(row.evidence.toFixed(2)) })),
  });
}

/**
 * src/nlp/text.js — normalise, split and tokenise. No dependencies, no surprises.
 *
 * Everything downstream assumes one canonical shape: NFC, single spaces, danda
 * turned into a full stop, and tokens that carry their own offset so a caller can
 * point at the exact character range in the original text.
 */

const ZERO_WIDTH = /[\u200b\u200c\u200d\u2060\ufeff]/g;

/** Canonical form used for every lookup. Keeps the original for display. */
export function normalize(text) {
  return String(text ?? '')
    .replace(ZERO_WIDTH, '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0964\u0965]/g, '.') // danda and double danda
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

/** Lower-cased lookup key. Indic scripts have no case, so this only affects Latin. */
export function key(text) {
  return normalize(text).toLowerCase();
}

const SENTENCE_END = /([.!?]+|\n{2,})/;

export function splitSentences(text) {
  const clean = normalize(text);
  if (!clean) return [];
  const parts = clean.split(SENTENCE_END);
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    const body = parts[i];
    if (!body) continue;
    if (/^([.!?]+|\n{2,})$/.test(body)) {
      if (out.length) out[out.length - 1] += body.replace(/\n+/g, '');
      continue;
    }
    out.push(body);
  }
  return out.map((sentence) => sentence.trim()).filter(Boolean);
}

// A number keeps its decimal point: 3.5 is one token, not three.
const WORD = /\p{N}+(?:\.\p{N}+)*|[\p{L}\p{M}]+/gu;

/**
 * Tokenise into words, numbers and punctuation.
 * Every token keeps `start`/`end` offsets into `normalize(text)` — not into the
 * caller's raw string, which may differ by zero-width characters and dandas.
 */
export function tokenize(text) {
  const clean = normalize(text);
  const tokens = [];
  let last = 0;
  for (const match of clean.matchAll(WORD)) {
    const [surface] = match;
    const start = match.index;
    if (start > last) tokens.push(...punctuation(clean.slice(last, start), last));
    tokens.push({
      type: /^\p{N}/u.test(surface) && !/\p{L}/u.test(surface) ? 'number' : 'word',
      surface,
      lower: surface.toLowerCase(),
      start,
      end: start + surface.length,
    });
    last = start + surface.length;
  }
  if (last < clean.length) tokens.push(...punctuation(clean.slice(last), last));
  return tokens;
}

function punctuation(chunk, offset) {
  const out = [];
  for (let i = 0; i < chunk.length; i += 1) {
    const char = chunk[i];
    if (/\s/.test(char)) continue;
    out.push({ type: 'punct', surface: char, lower: char, start: offset + i, end: offset + i + 1 });
  }
  return out;
}

/** Just the words and numbers, in order. */
export function words(text) {
  return tokenize(text).filter((token) => token.type !== 'punct');
}

/** Word count that does not count punctuation. */
export function wordCount(text) {
  return words(text).length;
}

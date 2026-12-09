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
// An apostrophe inside a word belongs to the word: Assamese ক’ব, English don't.
// Splitting there turned a real dictionary entry into two unmatched fragments.
const WORD = /\p{N}+(?:\.\p{N}+)*|[\p{L}\p{M}]+(?:['\u2010\u2011-][\p{L}\p{M}]+)*/gu;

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

  // A joiner with nothing before it in this chunk still belongs to the token before
  // it: the keycap in "1️⃣" and the tone in "👍🏽" are marks on one symbol.
  const merged = [];
  for (const token of tokens) {
    const previous = merged[merged.length - 1];
    const isMarkOnly = token.type === 'word' && /^\p{M}+$/u.test(token.surface);
    if (previous && (isMarkOnly || (token.type === 'punct' && EMOJI_JOINER.test(token.surface[0])))) {
      previous.surface += token.surface;
      previous.end = token.end;
      continue;
    }
    merged.push(token);
  }
  return merged;
}


/**
 * A canonical comparison key for dictionary matching. NFKC folds presentation
 * variants (notably Arabic forms); the explicit mark removal makes unvowelled and
 * vocalised Arabic input compare consistently without changing displayed text.
 */
export function lookupKey(text) {
  return lookupKeyCased(text).toLowerCase();
}

/**
 * The same key without case folding. German writes "Essen" (food) and "essen"
 * (to eat) as two words, and English writes "May" and "may": a dictionary that
 * lowercases everything cannot tell them apart, so an exact-case match wins first.
 */
export function lookupKeyCased(text) {
  return normalize(text)
    .normalize('NFKC')
    .replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/gu, '');
}

const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const EMOJI_JOINER = /[\u200d\ufe0e\ufe0f\u20e3\u{1f3fb}-\u{1f3ff}]/u;
const noSpaceSegmenters = new Map();

function segmenterFor(pack) {
  if (noSpaceSegmenters.has(pack.code)) return noSpaceSegmenters.get(pack.code);
  const root = { next: new Map(), terminal: false };
  const forms = [
    ...Object.values(pack.lexicon ?? {}),
    ...Object.values(pack.phrases ?? {}),
    ...Object.values(pack.numbers ?? {}),
    ...Object.values(pack.variants ?? {}).flat(),
    pack.grammar?.copula,
    ...Object.keys(pack.grammar?.sourceParticles ?? {}),
  ].filter((form) => typeof form === 'string' && form && !/\s/u.test(form));

  for (const form of forms) {
    const chars = [...lookupKey(form)];
    if (!chars.length) continue;
    let node = root;
    for (const char of chars) {
      if (!node.next.has(char)) node.next.set(char, { next: new Map(), terminal: false });
      node = node.next.get(char);
    }
    node.terminal = true;
  }
  noSpaceSegmenters.set(pack.code, root);
  return root;
}

function hasMatchAt(chars, start, root) {
  let node = root;
  for (let index = start; index < chars.length; index += 1) {
    node = node.next.get(lookupKey(chars[index]));
    if (!node) return false;
    if (node.terminal) return true;
  }
  return false;
}

function longestMatch(chars, start, root) {
  let node = root;
  let best = -1;
  for (let index = start; index < chars.length; index += 1) {
    node = node.next.get(lookupKey(chars[index]));
    if (!node) break;
    if (node.terminal) best = index + 1;
  }
  return best;
}

/**
 * Split Chinese/Japanese text with a dictionary-aware longest match. Generic Unicode
 * tokenisation treats a whole no-space sentence as one word; that makes both language
 * identification and translation fail even when every word is already in the pack.
 * Unknown runs are preserved as one unit instead of being guessed character by char.
 */
export function tokenizeForPack(text, pack) {
  const base = tokenize(text);
  if (!pack || !['Hans', 'Jpan'].includes(pack.script)) return base;
  const trie = segmenterFor(pack);
  const out = [];

  for (const token of base) {
    if (token.type !== 'word' || !CJK_CHAR.test(token.surface)) {
      out.push(token);
      continue;
    }

    const chars = [...token.surface];
    let cursor = 0;
    while (cursor < chars.length) {
      if (!CJK_CHAR.test(chars[cursor])) {
        const start = cursor;
        cursor += 1;
        while (cursor < chars.length && !CJK_CHAR.test(chars[cursor])) cursor += 1;
        const surface = chars.slice(start, cursor).join('');
        out.push({ type: 'word', surface, lower: surface.toLowerCase(), start: token.start + start, end: token.start + cursor });
        continue;
      }

      const matchedEnd = longestMatch(chars, cursor, trie);
      if (matchedEnd > cursor) {
        const surface = chars.slice(cursor, matchedEnd).join('');
        out.push({ type: 'word', surface, lower: lookupKey(surface), start: token.start + cursor, end: token.start + matchedEnd });
        cursor = matchedEnd;
        continue;
      }

      const start = cursor;
      cursor += 1;
      while (cursor < chars.length && CJK_CHAR.test(chars[cursor]) && !hasMatchAt(chars, cursor, trie)) cursor += 1;
      const surface = chars.slice(start, cursor).join('');
      out.push({ type: 'word', surface, lower: lookupKey(surface), start: token.start + start, end: token.start + cursor });
    }
  }
  return out;
}

function punctuation(chunk, offset) {
  const out = [];
  let cursor = 0;
  // Iterate by code point: an emoji is one character in two UTF-16 units, and
  // splitting it produced two half-surrogates in the output.
  for (const char of chunk) {
    const width = char.length;
    if (/\s/.test(char)) {
      cursor += width;
      continue;
    }
    // A skin tone, a variation selector, a keycap or a joiner belongs to the symbol
    // before it: "👋🏽" is one emoji, not an emoji and a swatch.
    const previous = out[out.length - 1];
    if (previous && EMOJI_JOINER.test(char)) {
      previous.surface += char;
      previous.lower += char;
      previous.end += width;
      cursor += width;
      continue;
    }
    out.push({ type: 'punct', surface: char, lower: char, start: offset + cursor, end: offset + cursor + width });
    cursor += width;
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

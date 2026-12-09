/**
 * src/nlp/script.js — which writing system is this, and where does each character live.
 *
 * Script is the cheapest reliable signal in Indian-language identification: Tamil,
 * Telugu, Kannada, Malayalam, Gujarati, Gurmukhi and Ol Chiki each belong to exactly
 * one scheduled language, while Devanagari, Bengali and Arabic are shared. This module
 * answers the first half of that question without any data beyond Unicode.
 */

export const RANGES = {
  Latn: [[0x0041, 0x024f], [0x1e00, 0x1eff]],
  Deva: [[0x0900, 0x097f], [0xa8e0, 0xa8ff]],
  Beng: [[0x0980, 0x09ff]],
  Guru: [[0x0a00, 0x0a7f]],
  Gujr: [[0x0a80, 0x0aff]],
  Orya: [[0x0b00, 0x0b7f]],
  Taml: [[0x0b80, 0x0bff]],
  Telu: [[0x0c00, 0x0c7f]],
  Knda: [[0x0c80, 0x0cff]],
  Mlym: [[0x0d00, 0x0d7f]],
  Arab: [[0x0600, 0x06ff], [0x0750, 0x077f], [0xfb50, 0xfdff], [0xfe70, 0xfeff]],
  Olck: [[0x1c50, 0x1c7f]],
  Mtei: [[0xabc0, 0xabff]],
  Cyrl: [[0x0400, 0x04ff], [0x0500, 0x052f]],
  Hans: [[0x4e00, 0x9fff], [0x3400, 0x4dbf], [0xf900, 0xfaff]],
  // Kana, Han, the kana extension — plus the iteration marks (々 〆 〇) that only
  // Japanese writes, so 人々 is not reported as a character outside the script.
  Jpan: [[0x3040, 0x309f], [0x30a0, 0x30ff], [0x4e00, 0x9fff], [0x31f0, 0x31ff], [0x3005, 0x3007], [0x303b, 0x303b]],
  Kore: [[0xac00, 0xd7af], [0x1100, 0x11ff], [0x3130, 0x318f]],
};

export const SCRIPT_NAMES = {
  Latn: 'Latin',
  Deva: 'Devanagari',
  Beng: 'Bengali–Assamese',
  Guru: 'Gurmukhi',
  Gujr: 'Gujarati',
  Orya: 'Odia',
  Taml: 'Tamil',
  Telu: 'Telugu',
  Knda: 'Kannada',
  Mlym: 'Malayalam',
  Arab: 'Arabic',
  Olck: 'Ol Chiki',
  Mtei: 'Meitei Mayek',
  Cyrl: 'Cyrillic',
  Hans: 'Han (Simplified)',
  Jpan: 'Japanese',
  Kore: 'Hangul',
};

export const COMMON = new Set([
  0x20, 0x09, 0x0a, 0x2d, 0x2e, 0x2c, 0x3f, 0x21, 0x3a, 0x3b, 0x27, 0x22,
  0x2018, 0x2019, 0x201c, 0x201d, 0x0964, 0x0965, 0x0970, 0x200c, 0x200d,
  0x060c, 0x061f, 0x0640, 0x2026,
]);

/** The script a single character belongs to, or null for space, digits and punctuation. */
export function scriptOfChar(char) {
  const cp = char.codePointAt(0);
  if (COMMON.has(cp)) return null;
  if (cp >= 0x30 && cp <= 0x39) return null;
  if (cp >= 0x0660 && cp <= 0x0669) return null;
  for (const [script, ranges] of Object.entries(RANGES)) {
    for (const [lo, hi] of ranges) if (cp >= lo && cp <= hi) return script;
  }
  return null;
}

/**
 * Count characters per script. Returns the dominant script and its share of all
 * script-bearing characters, so "mostly Tamil with two English words" is visible.
 */
export function detectScript(text) {
  const counts = {};
  let total = 0;
  for (const char of String(text ?? '')) {
    const script = scriptOfChar(char);
    if (!script) continue;
    counts[script] = (counts[script] ?? 0) + 1;
    total += 1;
  }
  let dominant = null;
  let best = 0;
  for (const [script, count] of Object.entries(counts)) {
    if (count > best) {
      best = count;
      dominant = script;
    }
  }

  // Han characters are shared by Chinese and Japanese. Any Hiragana/Katakana
  // in an otherwise CJK-dominant sample is strong evidence for Japanese; without
  // kana, Han-only text stays ambiguous and is handled by language scoring.
  const cjk = (counts.Hans ?? 0) + (counts.Jpan ?? 0);
  const largestNonCjk = Math.max(0, ...Object.entries(counts)
    .filter(([script]) => script !== 'Hans' && script !== 'Jpan')
    .map(([, count]) => count));
  if ((counts.Jpan ?? 0) > 0 && cjk >= largestNonCjk) {
    dominant = 'Jpan';
    best = cjk;
  }

  return {
    script: dominant,
    scriptName: dominant ? SCRIPT_NAMES[dominant] : null,
    share: total ? best / total : 0,
    counts,
    total,
  };
}

/** True when every visible character in the value sits in one of the given scripts. */
export function inScript(value, ...scripts) {
  for (const char of String(value ?? '')) {
    const script = scriptOfChar(char);
    if (script && !scripts.includes(script)) return false;
  }
  return true;
}

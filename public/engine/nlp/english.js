/**
 * src/nlp/english.js — read an English spelling the way an English speaker says it.
 *
 * The transliterator in `translit.js` maps a *roman* spelling to a script: "bholaa"
 * → भोला. That is the right rule for a name written in an Indic roman scheme, and the
 * wrong rule for a name written in English, because English spelling is not
 * pronunciation. Feeding "Grace" straight in gave ग्रके — the "c" read as क and the
 * silent final "e" written as े — which is the defect a reader sees first.
 *
 * So an English spelling is first reduced to the sound it makes, in the same roman
 * scheme the rest of the project uses (long vowels doubled, "ph" for /f/), and only
 * then handed to the script tables. The rules are the ordinary English ones: silent
 * final e, "c" before e/i/y, "ck", "qu", "ph", doubled vowels, a final "y" that says
 * /iː/.
 *
 * This is a spelling-to-sound rule set, not a dictionary: it is right for most names
 * and it says nothing when it cannot tell. Nothing here changes a word that is not
 * recognised as English — an Indic name such as "Bhola" keeps the older path.
 */

/** Digraphs and trigraphs that must be read before single letters. */
const GROUPS = [
  ['ough', 'o'],
  ['augh', 'aa'],
  ['tion', 'shan'],
  ['tch', 'ch'],
  ['sch', 'sk'],
  ['ck', 'k'],
  ['ch', 'ch'],
  ['sh', 'sh'],
  ['ph', 'ph'],
  ['th', 'th'],
  ['wh', 'v'],
  ['qu', 'kv'],
  ['kn', 'n'],
  ['wr', 'r'],
  ['ee', 'ii'],
  ['ea', 'ii'],
  ['ie', 'ii'],
  ['oo', 'uu'],
  ['ou', 'au'],
  ['ow', 'au'],
  ['oi', 'au'],
  ['oy', 'au'],
  ['au', 'au'],
  ['aw', 'au'],
  ['oa', 'o'],
  ['ai', 'ai'],
  ['ay', 'e'],
  ['ae', 'e'],
  ['eo', 'o'],
  ['ei', 'ai'],
  ['ey', 'ii'],
  ['ue', 'yuu'],
  ['ew', 'yuu'],
];

const VOWELS = new Set([...'aeiouy']);

/**
 * Does this Latin spelling look English rather than Indic?
 *
 * Only the spellings that the two schemes read *differently* are evidence: a silent
 * final e, a "c" before e/i/y, "ck", "qu", "x", a doubled vowel, a final "y", an
 * initial "kn" or "wr". A word with none of them ("bhola", "rahul") is left to the
 * Indic reading, which is what a Hindi or Tamil name needs.
 */
export function looksEnglish(word) {
  const w = String(word ?? '').toLowerCase().trim();
  if (w.length < 2 || !/^[a-z][a-z'’-]*$/.test(w)) return false;
  if (/(ck|qu|oo|ee|ea|ou|ow|oi|oy|aw|ew|ae|ough|augh)/.test(w)) return true;
  if (/^k?n[a-z]/.test(w) && w.startsWith('kn')) return true;
  if (w.startsWith('wr')) return true;
  if (/[cx]/.test(w)) return true;
  if (/[a-z]e$/.test(w) && w.length > 2 && !/(ee|ie|ue|ae|oe)$/.test(w)) return true;
  if (/[bcdfgklmnprstvz]y$/.test(w)) return true;
  if (/[aeiou]h$/.test(w)) return true;
  if (/oh[bcdfghjklmnpqrstvwxz]/.test(w)) return true;
  if (/c[iey]/.test(w)) return true;
  return false;
}

/**
 * English spelling → the project's roman scheme.
 * "grace" → "greys" (ग्रेस) · "michael" → "michel" (मिचेल) · "yuki" → "yukii" (युकी)
 */
export function englishToRoman(word) {
  const raw = String(word ?? '').toLowerCase().trim();
  if (!raw) return '';
  let w = raw.replace(/[^a-z'’-]/g, '');
  // A final "h" after a vowel is not said (Sarah, Hannah), so it must go before the
  // vowel is read: otherwise the last "a" looks like an unstressed schwa.
  if (/[aeiou]h$/.test(w)) w = w.slice(0, -1);
  if (!w) return '';

  const out = [];
  let i = 0;
  while (i < w.length) {
    const rest = w.slice(i);
    const ch = w[i];

    // A hyphen or apostrophe is kept as written; a name is not two words.
    if (ch === '-' || ch === "'" || ch === '’') {
      out.push(ch === '’' ? "'" : ch);
      i += 1;
      continue;
    }

    // "gh" is silent after a vowel (night, Wright) and hard at the start (Ghana).
    if (rest.startsWith('gh')) {
      out.push(i === 0 ? 'g' : '');
      i += 2;
      continue;
    }

    let matched = null;
    for (const [pattern, roman] of GROUPS) {
      if (!rest.startsWith(pattern)) continue;
      // "kn" and "wr" only lose their first letter at the start of a word.
      if ((pattern === 'kn' || pattern === 'wr') && i !== 0) continue;
      matched = { pattern, roman };
      break;
    }
    if (matched) {
      // "ea" in "great"/"heart" is not /iː/, but a name is read the common way.
      out.push(matched.roman);
      i += matched.pattern.length;
      continue;
    }

    // A silent final "e" (Grace, Rose, Jane) — the vowel before it is long, and the
    // vowel letter itself is handled below by the open-syllable rule.
    const finalSilentE = ch === 'e' && i === w.length - 1 && w.length > 2 && !VOWELS.has(w[i - 1]);
    if (finalSilentE) {
      i += 1;
      continue;
    }

    // "ar" before a consonant or at the end says /ɑː/ (Charles, Mark, Barbara).
    if (ch === 'a' && w[i + 1] === 'r' && !VOWELS.has(w[i + 2] ?? '')) {
      out.push('aar');
      i += 2;
      continue;
    }

    if (ch === 'c') {
      out.push(/[iey]/.test(w[i + 1] ?? '') ? 's' : 'k');
      i += 1;
      continue;
    }
    if (ch === 'g') {
      out.push(/[iey]/.test(w[i + 1] ?? '') ? 'j' : 'g');
      i += 1;
      continue;
    }
    if (ch === 'x') {
      out.push('ks');
      i += 1;
      continue;
    }
    if (ch === 'q') {
      out.push('k');
      i += 1;
      continue;
    }
    if (ch === 'w') {
      out.push('v');
      i += 1;
      continue;
    }
    if (ch === 'z') {
      out.push('j');
      i += 1;
      continue;
    }
    if (ch === 'f') {
      out.push('ph');
      i += 1;
      continue;
    }
    if (ch === 'j') {
      out.push('j');
      i += 1;
      continue;
    }

    if (VOWELS.has(ch)) {
      out.push(readVowel(w, i, out.length === 0));
      i += 1;
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return out.join('').replace(/(.)\1\1+/g, '$1$1');
}

/**
 * The roman spelling to hand to a script table for a Latin-script name.
 *
 * An English spelling goes through `englishToRoman`; anything else is read as an Indic
 * roman spelling, with the two conventions a name needs: a final "a" is long (Bhola →
 * भोला, not भोल) and a final "h" after a vowel is silent (Sarah → सारा).
 */
export function nameRoman(word) {
  const text = String(word ?? '').trim();
  if (!text) return '';
  // A capital *inside* the word is the roman scheme's own mark for a retroflex or a
  // sibilant (महाराष्ट्र is "mahaaraaStra"): that is already a roman spelling. A
  // capital at the start is just a name written with a capital letter.
  if (/[A-Z]/.test(text.slice(1))) return text;
  // A doubled vowel or a retroflex R means the word is already written in this
  // project's roman scheme ("kumaara", "mahaaraaStra"), not in English spelling.
  if (/(aa|ii|uu)/.test(text)) return text;
  if (looksEnglish(text)) return englishToRoman(text);
  let roman = text.charAt(0).toLowerCase() + text.slice(1);
  if (/[aeiou]h$/.test(roman)) roman = roman.slice(0, -1);
  // A final short "a" is long in a name (Bhola → भोला); an "aa" already written long
  // (Kumaara → कुमार) must not be doubled again.
  if (/[^aeiou]a$/.test(roman) && !/aa$/.test(roman)) roman += 'a';
  // A final -i is long in a name as well: Hindi → हिन्दी, Devi → देवी, Yuki → युकी.
  if (/[^aeiou]i$/.test(roman) && !/ii$/.test(roman)) roman += 'i';
  return roman;
}

/** One vowel letter, with the length English gives it in this position. */
function readVowel(word, index, atStart) {
  const ch = word[index];
  const next = word[index + 1];
  const after = word[index + 2];
  const last = index === word.length - 1;
  const openSyllable = next && !VOWELS.has(next) && after && VOWELS.has(after);
  const magicE = next && !VOWELS.has(next) && after === 'e' && index + 2 === word.length - 1;

  if (ch === 'y') {
    if (last) return 'ii';
    return atStart ? 'y' : 'i';
  }
  if (ch === 'a') {
    // "Grace", "Jane", "Rose": the final e is silent and the a says /eɪ/, which this
    // scheme writes with a short "e" (े), not with "aa" (ा).
    if (magicE) return 'e';
    if (openSyllable || last) return 'aa';
    return 'a';
  }
  if (ch === 'e') {
    if (openSyllable) return 'ii';
    return 'e';
  }
  if (ch === 'i') {
    if (magicE) return 'aay';
    if (last) return 'ii';
    return 'i';
  }
  if (ch === 'o') {
    if (next === 'h' && after && !VOWELS.has(after)) return 'o';
    if (magicE || openSyllable) return 'o';
    return 'o';
  }
  if (ch === 'u') {
    if (magicE) return 'yuu';
    if (openSyllable) return 'uu';
    return 'u';
  }
  return ch;
}

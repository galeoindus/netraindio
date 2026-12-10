/**
 * src/nlp/translit.js — carry a name across scripts without translating it.
 *
 * A name is not vocabulary. "Bhola" has no concept id and never will, but leaving it
 * in Latin script inside a Hindi sentence is a defect a reader sees immediately. This
 * module rewrites the *sound* of a word in another script, both ways:
 *
 *   roman → script    bholaa   → भोला   · போலா  · ഭോല
 *   script → roman    भोला     → bholaa
 *
 * so a name can travel Hindi → Tamil without an English hop, exactly like a concept.
 *
 * The roman scheme is the one used by the name gazetteer (languages/_names.json):
 * ASCII, long vowels doubled (aa, ii, uu), retroflex written with a capital
 * (T, Th, D, Dh, N, S), and a word-final inherent "a" written out ("raama" → राम,
 * "raam" → राम्). Nothing here is a spelling checker: it is a sound mapping, and it
 * says so in the trace.
 */

/** Vowel keys, in the order every script table lists them. */
import { nameRoman } from './english.js';

export const VOWELS = ['a', 'aa', 'i', 'ii', 'u', 'uu', 'R', 'e', 'ai', 'o', 'au'];

/** Consonant keys, in the order every script table lists them. */
export const CONSONANTS = [
  'k', 'kh', 'g', 'gh', 'ng',
  'ch', 'chh', 'j', 'jh', 'ny',
  'T', 'Th', 'D', 'Dh', 'N',
  't', 'th', 'd', 'dh', 'n',
  'p', 'ph', 'b', 'bh', 'm',
  'y', 'r', 'l', 'L', 'v',
  'sh', 'S', 's', 'h',
];

/**
 * One table per script. `independent` and `matra` are aligned with VOWELS; `cons`
 * is keyed by CONSONANTS. A script that lacks a sound maps it to the nearest sound
 * it does have (Tamil writes kh as க), which is what a Tamil reader expects.
 */
const TABLE = {
  Latn: null,

  Deva: {
    independent: ['अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ऋ', 'ए', 'ऐ', 'ओ', 'औ'],
    matra: ['', 'ा', 'ि', 'ी', 'ु', 'ू', 'ृ', 'े', 'ै', 'ो', 'ौ'],
    cons: {
      k: 'क', kh: 'ख', g: 'ग', gh: 'घ', ng: 'ङ',
      ch: 'च', chh: 'छ', j: 'ज', jh: 'झ', ny: 'ञ',
      T: 'ट', Th: 'ठ', D: 'ड', Dh: 'ढ', N: 'ण',
      t: 'त', th: 'थ', d: 'द', dh: 'ध', n: 'न',
      p: 'प', ph: 'फ', b: 'ब', bh: 'भ', m: 'म',
      y: 'य', r: 'र', l: 'ल', L: 'ळ', v: 'व',
      sh: 'श', S: 'ष', s: 'स', h: 'ह',
    },
    virama: '्', anusvara: 'ं', candrabindu: 'ँ', visarga: 'ः',
    nasal: 'anusvara',
    finalVirama: false,
  },

  Beng: {
    independent: ['অ', 'আ', 'ই', 'ঈ', 'উ', 'ঊ', 'ঋ', 'এ', 'ঐ', 'ও', 'ঔ'],
    matra: ['', 'া', 'ি', 'ী', 'ু', 'ূ', 'ৃ', 'ে', 'ৈ', 'ো', 'ৌ'],
    cons: {
      k: 'ক', kh: 'খ', g: 'গ', gh: 'ঘ', ng: 'ঙ',
      ch: 'চ', chh: 'ছ', j: 'জ', jh: 'ঝ', ny: 'ঞ',
      T: 'ট', Th: 'ঠ', D: 'ড', Dh: 'ঢ', N: 'ণ',
      t: 'ত', th: 'থ', d: 'দ', dh: 'ধ', n: 'ন',
      p: 'প', ph: 'ফ', b: 'ব', bh: 'ভ', m: 'ম',
      y: 'য', r: 'র', l: 'ল', L: 'ল', v: 'ব',
      sh: 'শ', S: 'ষ', s: 'স', h: 'হ',
    },
    virama: '্', anusvara: 'ং', candrabindu: 'ঁ', visarga: 'ঃ',
    nasal: 'conjunct',
    finalVirama: false,
  },

  Guru: {
    independent: ['ਅ', 'ਆ', 'ਇ', 'ਈ', 'ਉ', 'ਊ', '੍ਰ', 'ਏ', 'ਐ', 'ਓ', 'ਔ'],
    matra: ['', 'ਾ', 'ਿ', 'ੀ', 'ੁ', 'ੂ', '੍ਰ', 'ੇ', 'ੈ', 'ੋ', 'ੌ'],
    cons: {
      k: 'ਕ', kh: 'ਖ', g: 'ਗ', gh: 'ਘ', ng: 'ਙ',
      ch: 'ਚ', chh: 'ਛ', j: 'ਜ', jh: 'ਝ', ny: 'ਞ',
      T: 'ਟ', Th: 'ਠ', D: 'ਡ', Dh: 'ਢ', N: 'ਣ',
      t: 'ਤ', th: 'ਥ', d: 'ਦ', dh: 'ਧ', n: 'ਨ',
      p: 'ਪ', ph: 'ਫ', b: 'ਬ', bh: 'ਭ', m: 'ਮ',
      y: 'ਯ', r: 'ਰ', l: 'ਲ', L: 'ਲ਼', v: 'ਵ',
      sh: 'ਸ਼', S: 'ਸ਼', s: 'ਸ', h: 'ਹ',
    },
    virama: '੍', anusvara: 'ੰ', candrabindu: 'ਁ', visarga: 'ਃ',
    nasal: 'anusvara',
    finalVirama: false,
  },

  Gujr: {
    independent: ['અ', 'આ', 'ઇ', 'ઈ', 'ઉ', 'ઊ', 'ઋ', 'એ', 'ઐ', 'ઓ', 'ઔ'],
    matra: ['', 'ા', 'િ', 'ી', 'ુ', 'ૂ', 'ૃ', 'ે', 'ૈ', 'ો', 'ૌ'],
    cons: {
      k: 'ક', kh: 'ખ', g: 'ગ', gh: 'ઘ', ng: 'ઙ',
      ch: 'ચ', chh: 'છ', j: 'જ', jh: 'ઝ', ny: 'ઞ',
      T: 'ટ', Th: 'ઠ', D: 'ડ', Dh: 'ઢ', N: 'ણ',
      t: 'ત', th: 'થ', d: 'દ', dh: 'ધ', n: 'ન',
      p: 'પ', ph: 'ફ', b: 'બ', bh: 'ભ', m: 'મ',
      y: 'ય', r: 'ર', l: 'લ', L: 'ળ', v: 'વ',
      sh: 'શ', S: 'ષ', s: 'સ', h: 'હ',
    },
    virama: '્', anusvara: 'ં', candrabindu: 'ઁ', visarga: 'ઃ',
    nasal: 'anusvara',
    finalVirama: false,
  },

  Orya: {
    independent: ['ଅ', 'ଆ', 'ଇ', 'ଈ', 'ଉ', 'ଊ', 'ଋ', 'ଏ', 'ଐ', 'ଓ', 'ଔ'],
    matra: ['', 'ା', 'ି', 'ୀ', 'ୁ', 'ୂ', 'ୃ', 'େ', 'ୈ', 'ୋ', 'ୌ'],
    cons: {
      k: 'କ', kh: 'ଖ', g: 'ଗ', gh: 'ଘ', ng: 'ଙ',
      ch: 'ଚ', chh: 'ଛ', j: 'ଜ', jh: 'ଝ', ny: 'ଞ',
      T: 'ଟ', Th: 'ଠ', D: 'ଡ', Dh: 'ଢ', N: 'ଣ',
      t: 'ତ', th: 'ଥ', d: 'ଦ', dh: 'ଧ', n: 'ନ',
      p: 'ପ', ph: 'ଫ', b: 'ବ', bh: 'ଭ', m: 'ମ',
      y: 'ଯ', r: 'ର', l: 'ଲ', L: 'ଳ', v: 'ଵ',
      sh: 'ଶ', S: 'ଷ', s: 'ସ', h: 'ହ',
    },
    virama: '୍', anusvara: 'ଂ', candrabindu: 'ଁ', visarga: 'ଃ',
    nasal: 'anusvara',
    finalVirama: false,
  },

  Taml: {
    independent: ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'ரு', 'ஏ', 'ஐ', 'ஓ', 'ஔ'],
    matra: ['', 'ா', 'ி', 'ீ', 'ு', 'ூ', 'ரு', 'ே', 'ை', 'ோ', 'ௌ'],
    cons: {
      k: 'க', kh: 'க', g: 'க', gh: 'க', ng: 'ங',
      ch: 'ச', chh: 'ச', j: 'ஜ', jh: 'ஜ', ny: 'ஞ',
      T: 'ட', Th: 'ட', D: 'ட', Dh: 'ட', N: 'ண',
      t: 'த', th: 'த', d: 'த', dh: 'த', n: 'ந',
      p: 'ப', ph: 'ப', b: 'ப', bh: 'ப', m: 'ம',
      y: 'ய', r: 'ர', l: 'ல', L: 'ள', v: 'வ',
      sh: 'ஷ', S: 'ஷ', s: 'ஸ', h: 'ஹ',
    },
    virama: '்', anusvara: 'ம்', candrabindu: '', visarga: 'ஃ',
    nasal: 'conjunct',

  },

  Telu: {
    independent: ['అ', 'ఆ', 'ఇ', 'ఈ', 'ఉ', 'ఊ', 'ఋ', 'ఏ', 'ఐ', 'ఓ', 'ఔ'],
    matra: ['', 'ా', 'ి', 'ీ', 'ు', 'ూ', 'ృ', 'ే', 'ై', 'ో', 'ౌ'],
    cons: {
      k: 'క', kh: 'ఖ', g: 'గ', gh: 'ఘ', ng: 'ఙ',
      ch: 'చ', chh: 'ఛ', j: 'జ', jh: 'ఝ', ny: 'ఞ',
      T: 'ట', Th: 'ఠ', D: 'డ', Dh: 'ఢ', N: 'ణ',
      t: 'త', th: 'థ', d: 'ద', dh: 'ధ', n: 'న',
      p: 'ప', ph: 'ఫ', b: 'బ', bh: 'భ', m: 'మ',
      y: 'య', r: 'ర', l: 'ల', L: 'ళ', v: 'వ',
      sh: 'శ', S: 'ష', s: 'స', h: 'హ',
    },
    virama: '్', anusvara: 'ం', candrabindu: 'ఁ', visarga: 'ః',
    nasal: 'anusvara',

  },

  Knda: {
    independent: ['ಅ', 'ಆ', 'ಇ', 'ಈ', 'ಉ', 'ಊ', 'ಋ', 'ಏ', 'ಐ', 'ಓ', 'ಔ'],
    matra: ['', 'ಾ', 'ಿ', 'ೀ', 'ು', 'ೂ', 'ೃ', 'ೇ', 'ೈ', 'ೋ', 'ೌ'],
    cons: {
      k: 'ಕ', kh: 'ಖ', g: 'ಗ', gh: 'ಘ', ng: 'ಙ',
      ch: 'ಚ', chh: 'ಛ', j: 'ಜ', jh: 'ಝ', ny: 'ಞ',
      T: 'ಟ', Th: 'ಠ', D: 'ಡ', Dh: 'ಢ', N: 'ಣ',
      t: 'ತ', th: 'ಥ', d: 'ದ', dh: 'ಧ', n: 'ನ',
      p: 'ಪ', ph: 'ಫ', b: 'ಬ', bh: 'ಭ', m: 'ಮ',
      y: 'ಯ', r: 'ರ', l: 'ಲ', L: 'ಳ', v: 'ವ',
      sh: 'ಶ', S: 'ಷ', s: 'ಸ', h: 'ಹ',
    },
    virama: '್', anusvara: 'ಂ', candrabindu: 'ಁ', visarga: 'ಃ',
    nasal: 'anusvara',

  },

  Mlym: {
    independent: ['അ', 'ആ', 'ഇ', 'ഈ', 'ഉ', 'ഊ', 'ഋ', 'ഏ', 'ഐ', 'ഓ', 'ഔ'],
    matra: ['', 'ാ', 'ി', 'ീ', 'ു', 'ൂ', 'ൃ', 'േ', 'ൈ', 'ോ', 'ൗ'],
    cons: {
      k: 'ക', kh: 'ഖ', g: 'ഗ', gh: 'ഘ', ng: 'ങ',
      ch: 'ച', chh: 'ഛ', j: 'ജ', jh: 'ഝ', ny: 'ഞ',
      T: 'ട', Th: 'ഠ', D: 'ഡ', Dh: 'ഢ', N: 'ണ',
      t: 'ത', th: 'ഥ', d: 'ദ', dh: 'ധ', n: 'ന',
      p: 'പ', ph: 'ഫ', b: 'ബ', bh: 'ഭ', m: 'മ',
      y: 'യ', r: 'ര', l: 'ല', L: 'ള', v: 'വ',
      sh: 'ശ', S: 'ഷ', s: 'സ', h: 'ഹ',
    },
    virama: '്', anusvara: 'ം', candrabindu: '', visarga: 'ഃ',
    nasal: 'conjunct',

  },

  /**
   * Urdu is written in the Arabic script, which joins letters by context and leaves
   * short vowels unwritten. So this table writes consonants and long vowels only —
   * the same convention an Urdu reader applies to a foreign name.
   */
  Arab: {
    independent: ['', 'ا', '', 'ی', '', 'و', '', 'ے', 'ائ', 'و', 'او'],
    matra: ['', 'ا', '', 'ی', '', 'و', '', 'ے', 'ائ', 'و', 'او'],
    cons: {
      k: 'ک', kh: 'خ', g: 'گ', gh: 'غ', ng: 'نگ',
      ch: 'چ', chh: 'چھ', j: 'ج', jh: 'جھ', ny: 'نج',
      T: 'ٹ', Th: 'ٹھ', D: 'ڈ', Dh: 'ڈھ', N: 'ن',
      t: 'ت', th: 'تھ', d: 'د', dh: 'دھ', n: 'ن',
      p: 'پ', ph: 'پھ', b: 'ب', bh: 'بھ', m: 'م',
      y: 'ی', r: 'ر', l: 'ل', L: 'ل', v: 'و',
      sh: 'ش', S: 'ص', s: 'س', h: 'ہ',
    },
    virama: '', anusvara: 'ں', candrabindu: '', visarga: '',
    nasal: 'anusvara',

  },
};

/** A capital M marks anusvara, so "tamiLnaaDu" and "siMdhaaniyaa" both read true. */
const ALIAS = { c: 'k', q: 'k', x: 'ks', w: 'v', f: 'ph', z: 'j' };

/**
 * The nasal a script writes before a stop of a given class. Tamil, Bengali and
 * Malayalam write the conjunct (காந்தி, গান্ধী, ഗാന്ധി); Devanagari, Telugu,
 * Kannada and the rest write the anusvara (गांधी, గాంధీ, ಗಾಂಧಿ). One rule per
 * script, not one rule for all of them — "gaandhii" is three different words
 * depending on which script has to write it.
 */
const NASAL_CLASS = {
  k: 'ng', kh: 'ng', g: 'ng', gh: 'ng',
  ch: 'ny', chh: 'ny', j: 'ny', jh: 'ny',
  T: 'N', Th: 'N', D: 'N', Dh: 'N',
  t: 'n', th: 'n', d: 'n', dh: 'n',
  p: 'm', ph: 'm', b: 'm', bh: 'm',
};

/** Longest key first, so "chh" wins over "ch" and "ch" over "c". */
const ROMAN_KEYS = [...CONSONANTS, ...VOWELS]
  .sort((a, b) => b.length - a.length || a.localeCompare(b));

/** Consonants after which a nasal is written as anusvara, not as a full letter. */
const NASAL_BEFORE = new Set([
  'k', 'kh', 'g', 'gh', 'ch', 'chh', 'j', 'jh',
  'T', 'Th', 'D', 'Dh', 't', 'th', 'd', 'dh', 'p', 'ph', 'b', 'bh',
]);

/**
 * Split a roman word into consonant and vowel units.
 * Unknown letters are returned as `other` so a caller can keep them verbatim.
 */
export function parseRoman(word) {
  const units = [];
  const text = String(word ?? '');
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const hit = ROMAN_KEYS.find((key) => rest.startsWith(key));
    if (hit) {
      units.push({ type: VOWELS.includes(hit) ? 'vowel' : 'cons', key: hit });
      i += hit.length;
      continue;
    }
    if (text[i] === 'M') {
      units.push({ type: 'nasal', key: 'M' });
      i += 1;
      continue;
    }
    const alias = ALIAS[text[i].toLowerCase()];
    units.push(alias ? { type: 'cons', key: alias } : { type: 'other', key: text[i] });
    i += 1;
  }
  return units;
}

/** Roman word → target script. Returns '' when the script has no table. */
export function toScript(word, script) {
  const table = TABLE[script];
  if (!table) return '';
  if (script === 'Latn') return String(word ?? '');

  const units = parseRoman(word);
  let out = '';
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i];
    const next = units[i + 1];

    if (unit.type === 'vowel') {
      const atStart = i === 0 || units[i - 1].type !== 'cons';
      // Two vowels in a row: the second "a" is a schwa a reader does not say.
      if (unit.key === 'a' && i > 0 && units[i - 1].type === 'vowel') continue;
      const form = atStart ? table.independent : table.matra;
      out += form[VOWELS.indexOf(unit.key)] ?? '';
      continue;
    }

    if (unit.type === 'cons') {
      const glyph = table.cons[unit.key];
      if (glyph == null) {
        out += unit.key;
        continue;
      }
      // A nasal before a stop is written the way this script writes it: anusvara
      // (संजय) or the class nasal with a virama (காந்தி).
      if ((unit.key === 'n' || unit.key === 'm') && next?.type === 'cons' && NASAL_BEFORE.has(next.key)) {
        if (table.nasal === 'conjunct' && table.cons[NASAL_CLASS[next.key]]) {
          out += table.cons[NASAL_CLASS[next.key]] + table.virama;
          continue;
        }
        if (table.anusvara) {
          out += table.anusvara;
          continue;
        }
      }
      out += glyph;
      if (next?.type === 'vowel' && next.key === 'a') {
        i += 1; // inherent vowel: the consonant alone already carries it
        // Tamil does not end a word on a bare inherent vowel: குமார், not குமார.
        if (script === 'Taml' && i === units.length - 1) out += table.virama;
      } else if (next?.type === 'vowel') {
        // handled on the next iteration, which writes the matra
      } else if (!(table.finalVirama === false && i === units.length - 1)) {
        out += table.virama;
      }
      continue;
    }

    if (unit.type === 'nasal') {
      out += table.anusvara || 'n';
      continue;
    }

    out += unit.key;
  }
  return out;
}

/** Build a script → roman reverse index once per isolate. */
const translitReverseCache = new Map();

function reverseIndex(script) {
  if (translitReverseCache.has(script)) return translitReverseCache.get(script);
  const table = TABLE[script];
  const index = new Map();
  if (table) {
    VOWELS.forEach((vowel, i) => {
      if (table.independent[i]) index.set(table.independent[i], vowel);
      if (table.matra[i]) index.set(table.matra[i], vowel);
    });
    for (const [key, glyph] of Object.entries(table.cons)) {
      // Keep the first key that produced a glyph, so Tamil's many-to-one mapping
      // comes back as its unmarked sound (k, not kh).
      if (!index.has(glyph)) index.set(glyph, key);
    }
    if (table.anusvara) index.set(table.anusvara, 'M');
    if (table.virama) index.set(table.virama, '');
    if (table.candrabindu) index.set(table.candrabindu, 'n');
  }
  translitReverseCache.set(script, index);
  return index;
}

/**
 * Script → roman. Good enough to carry a name back out of Hindi, Bengali, Tamil and
 * the rest; not a substitute for a dictionary.
 */
export function toRoman(word, script) {
  if (script === 'Latn' || !TABLE[script]) return String(word ?? '');
  const index = reverseIndex(script);
  const table = TABLE[script];
  const text = String(word ?? '');
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    const mapped = index.get(char);
    if (mapped == null) {
      out += char;
      continue;
    }
    out += mapped;
    // A bare consonant carries its inherent "a" unless a virama or a vowel sign
    // follows it — "भोला" is bho-laa, not bha-o-laaa.
    const nextIsVowelSign = next != null && table.matra.includes(next) && next !== '';
    if (table.cons[mapped] === char && next !== table.virama && !nextIsVowelSign) out += 'a';
  }
  return out;
}

/** True when every letter of the word belongs to the script's table. */
export function inTable(word, script) {
  const table = TABLE[script];
  if (!table) return false;
  const index = reverseIndex(script);
  return [...String(word ?? '')].every((char) => index.has(char) || /\s|-/.test(char));
}

/**
 * Move a word from one script to another.
 * @returns {string} the rewritten word, or '' when either script is unsupported
 */
export function transliterate(word, fromScript, toScript_) {
  const text = String(word ?? '').trim();
  if (!text) return '';
  if (fromScript === toScript_) return text;
  if (toScript_ === 'Latn') return toRoman(text, fromScript);
  if (!TABLE[toScript_]) return '';
  // A Latin spelling is not a roman spelling: English writes "Grace" for /greɪs/.
  // `nameRoman` reads it as sound first, then the script table writes it out.
  const roman = fromScript === 'Latn' ? nameRoman(text) : toRoman(text, fromScript);
  return toScript(roman, toScript_);
}

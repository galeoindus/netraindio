/**
 * src/translate/understand.js — read what the person asked for, then answer it.
 *
 * This is the layer that makes the site usable in plain language: "say good morning in
 * Tamil", "what is the Tamil word for water", "what language is this", "which languages
 * do you have". It is deterministic — a small set of patterns, each one tested — so the
 * answer never depends on a model being reachable.
 */

import { normalize, tokenize } from '../nlp/text.js';
import { identify } from '../nlp/identify.js';
import { resolveLanguage, listLanguages, getPack, coverageOf } from '../languages/registry.js';
import { translate, lookup } from './engine.js';
import { NAMES } from '../nlp/names.js';

const QUOTED = /["“”'‘’]([^"“”'‘’]{1,400})["“”'‘’]/u;

const INSTRUCTION_PREFIX =
  /^(?:please\s+)?(?:can you\s+)?(?:translate|convert|render|say|write|tell me|how do (?:you|i|we) say|how to say|what is|what's|meaning of|अनुवाद करो|अनुवाद कीजिए|बताओ|बता दो|कहो|कैसे कहते|क्या कहते)\s+/iu;

const TRAILING_INSTRUCTION =
  /\s*(?:in|into|to|में|मे)\s*$/iu;

const HINDI_SAY = /(?:को\s+)?([\p{L}\p{M}\s]+?)\s+में\s+(?:क्या|कैसे)\s+(?:कहते|बोलते)/u;

function findLanguage(text) {
  const tokens = tokenize(text).filter((token) => token.type === 'word');
  for (let i = 0; i < tokens.length; i += 1) {
    const pack = resolveLanguage(tokens[i].surface);
    if (pack) return { pack, start: tokens[i].start, end: tokens[i].end };
    // Two-word names such as "good morning" are phrases, not languages; skip.
  }
  return null;
}

function stripLanguageClause(text, found) {
  if (!found) return text;
  let out = `${text.slice(0, found.start)} ${text.slice(found.end)}`;
  out = out.replace(/\s+/g, ' ').trim();
  out = out.replace(TRAILING_INSTRUCTION, '').trim();
  return out.replace(/^[\s,:-]+|[\s,:-]+$/g, '');
}

function payloadOf(text, found) {
  const quoted = text.match(QUOTED);
  if (quoted) return quoted[1].trim();
  let body = stripLanguageClause(text, found);
  body = body.replace(INSTRUCTION_PREFIX, '').trim();
  // "translate to hindi: good morning" leaves "to : good morning" once the language
  // name is gone; the preposition and the colon belong to the request, not the text.
  body = body.replace(/^(?:to|into|in|as)\b[\s,:;-]*/iu, '');
  body = body.replace(/^(?:the\s+)?(?:word|translation)\s+(?:(?:for|of)\s+)?/iu, '');
  body = body.replace(/^(?:word|translation)\s+/iu, '');
  return body.replace(/^[\s,:-]+|[\s,:-?.]+$/g, '').trim();
}

function hindiPayload(text) {
  const match = text.match(HINDI_SAY);
  if (!match) return null;
  const body = match[1]
    .replace(/^(?:यह|ये|इसे|उसे|इसको|उसको)\s+/u, '')
    .replace(/(?:\s+(?:को|में|मे|का|की|के))+\s*$/u, '')
    .trim();
  return body || null;
}

function dropLanguageName(payload, text, found) {
  if (!found || !payload) return payload;
  const surface = text.slice(found.start, found.end).trim();
  if (!surface) return payload;
  return payload
    .split(surface)
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/(?:\s+(?:को|में|मे|का|की|के))+\s*$/u, '')
    .trim();
}

/**
 * Resolve a one-to-many request without guessing language names. The explicit
 * "all languages" route includes only packs that contain real vocabulary; an
 * empty template is never presented as a translation.
 */
function batchRequest(text) {
  const command = /^(?:please\s+)?(?:translate|convert|अनुवाद(?:\s+करो|\s+कीजिए)?)\s+([\s\S]+)$/iu.exec(text);
  if (!command) return null;

  const body = command[1].trim();
  const connectors = [...body.matchAll(/\s+(?:to|into|में|मे)\s+/giu)];
  const connector = connectors.at(-1);
  if (!connector) return null;

  const payload = body.slice(0, connector.index).trim().replace(/^[\s"“”'‘’]+|[\s"“”'‘’]+$/gu, '');
  const destination = body.slice(connector.index + connector[0].length).trim()
    .replace(/[?!।.]+$/u, '').trim();
  if (!payload || !destination) return null;

  if (/^(?:all|every)\s+(?:available\s+)?(?:languages?|language\s+packs?|packs?)$|^सभी\s+भाषा/iu.test(destination)) {
    const targets = listLanguages().filter((language) => language.stats.lexicon > 0);
    return { payload, targets, all: true };
  }

  const names = destination
    .split(/\s*(?:,|;|\band\b|\bor\b|और|तथा)\s*/iu)
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length < 2) return null;
  const targets = names.map((name) => resolveLanguage(name));
  if (targets.some((pack) => !pack)) return null;
  const unique = [...new Map(targets.map((pack) => [pack.code, pack])).values()];
  return unique.length > 1 ? { payload, targets: unique, all: false } : null;
}

function translateBatch(request) {
  const translations = request.targets.map((language) => {
    const result = translate(request.payload, { to: language.code });
    return {
      code: language.code,
      name: language.name,
      native: language.native,
      status: language.status,
      coverage: result.ok ? result.coverage : 0,
      coveragePercent: result.ok ? Math.round(result.coverage * 100) : 0,
      unknownCount: result.ok ? result.unknown.length : 0,
      result,
    };
  });
  const completed = translations.filter((row) => row.result.ok).length;
  const averageCoverage = completed
    ? Math.round(translations.reduce((sum, row) => sum + row.coverage, 0) / completed * 100)
    : 0;
  const trace = [
    { step: 'interpret', label: 'Interpret one-to-many request', detail: request.all ? 'All packs with vocabulary were selected; empty templates were excluded.' : `${translations.length} explicitly named language packs were resolved.` },
    { step: 'analyse', label: 'Analyse source once per local engine run', detail: `${request.payload.length} characters · dictionary, phrase and grammar rules only.` },
    { step: 'verify', label: 'Check every language result', detail: `${completed}/${translations.length} results created · average coverage ${averageCoverage}% · untranslated words stay visible.` },
  ];
  const summary = request.all
    ? `Built ${completed} local translations for every pack that currently has vocabulary. Average concept coverage: ${averageCoverage}%.`
    : `Built ${completed} translations. ${translations.map((row) => `${row.name} ${row.coveragePercent}%`).join(' · ')}.`;
  return {
    intent: 'multi-translate',
    reply: `${summary} These are first-party dictionary-and-rule results, not model-generated claims; review each coverage label and any retained source words.`,
    translations,
    summary: { requested: translations.length, completed, averageCoverage, allAvailable: request.all },
    trace,
  };
}

/** English prose starts with a capital, even when the pack stores "i" in lower case. */
function sentence(text) {
  const clean = String(text ?? '').trim();
  if (!clean) return clean;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/** Every language as one readable line, for the "what do you have" answer. */
export function languageLine() {
  const all = listLanguages();
  const core = all.filter((language) => language.status === 'core');
  const partial = all.filter((language) => language.status === 'partial');
  const template = all.filter((language) => language.status === 'template');
  return { all, core, partial, template };
}

const HELP = () => [
  `I have ${listLanguages().length} language packs: 22 scheduled Indian languages, English, and the rest from outside India. ${listLanguages().filter((language) => language.stats.lexicon > 0).length} of them carry vocabulary; the rest are templates that cannot yet translate meaningful text. No external translation API is called.`,
  'Try: “translate good morning to Tamil”, “translate water to all languages”, “translate hello to Hindi and Tamil”, “what is the Tamil word for water”, or “what language is this: नमस्ते”.',
  'Each answer shows its pipeline: which pack identified the text, how many words the target pack could cover, and which words it could not.',
].join('\n\n');

/**
 * @param {string} input the person's message
 * @returns {{intent:string, reply:string, translation?:object, lookup?:object, data?:object, trace:Array}}
 */
export function understand(input) {
  const text = normalize(input);
  const trace = [];
  if (!text) {
    return { intent: 'empty', reply: 'Send a word, a sentence, or a question like “translate water to Tamil”.', trace };
  }

  const lower = text.toLowerCase();
  const found = findLanguage(text);

  // Punctuation, symbols and emoji are not a question: say what to send instead of
  // answering "???" with "In English: ???".
  if (!/\p{L}/u.test(text)) {
    return { intent: 'empty', reply: 'Send a word, a sentence, or a question like “translate water to Tamil”.', trace };
  }

  // One source can now be sent to several explicitly named packs, or to every
  // installed pack with vocabulary. Results remain separate so coverage is honest.
  const batch = batchRequest(text);
  if (batch) return translateBatch(batch);

  // 1. What language is this?
  const detectRequest = /^(?:detect|identify|which language is|what language is)\s*[:：]?\s+/iu.exec(text);
  if (detectRequest || /(?:what|which)\s+language\s+(?:is|am|does)|identify\s+(?:the\s+)?language|कौन सी भाषा है/iu.test(text)) {
    const afterColon = text.split(/[:：]/).slice(1).join(':').trim();
    const sample = afterColon || (detectRequest ? text.slice(detectRequest[0].length).trim() : '') || text;
    const guess = identify(sample);
    const reply = guess.confidence >= 0.5
      ? `That looks like ${guess.name} (${guess.native}), written in ${guess.scriptName ?? 'Latin'} script. Confidence ${Math.round(guess.confidence * 100)}%, decided by ${guess.method}.`
      : `I can only narrow it to the ${guess.scriptName ?? 'Latin'} script. With ${Math.round(guess.confidence * 100)}% confidence it is closest to ${guess.name}, but the text carries too few words from my packs to be sure.`;
    trace.push({ step: 'detect', label: 'Identify the language', detail: `${guess.name} · ${Math.round(guess.confidence * 100)}% · ${guess.method}` });
    return { intent: 'detect', reply, data: { guess, sample }, trace };
  }

  // 2. Meta questions about the system itself.
  if (/(?:which|what|list|how many)\b[^?]*\blanguages?\b|languages?\s+(?:do|can)\s+you|कौन सी भाषा|कितनी भाषा/iu.test(text)) {
    const { all, core, partial, template } = languageLine();
    const names = core.map((language) => language.name).join(', ');
    const reply = [
      `${all.length} language packs are installed. Core vocabulary: ${names}.`,
      partial.length ? `Partial vocabulary: ${partial.map((language) => language.name).join(', ')}.` : '',
      template.length ? `Templates awaiting native-speaker vocabulary: ${template.map((language) => language.name).join(', ')}. These do not yet support meaningful translation.` : '',
      'Every pack is a file in this repository — the site reads it directly.',
      'Translation runs locally from these packs; no external translation API is called.',
    ]
      .filter(Boolean)
      .join(' ');
    trace.push({ step: 'understand', label: 'Catalogue question', detail: `${all.length} packs installed` });
    return { intent: 'languages', reply, data: { languages: all }, trace };
  }

  // 2b. The same question in romanised Hindi/Urdu: "water ko tamil me kya kehte hain",
  // "tamil me water kya hai". Without this the sentence is read as a translation
  // request and the whole question comes back translated, which answers nothing.
  const hinglish = /\b(?:kya|kyaa|kaise|kehte|kehtay|bolte|matlab|hai|hain|hoga)\b/iu.test(text)
    && /\b(?:ko|me|mein|men)\b/iu.test(text);
  if (hinglish) {
    const intoFirst = /^(.+?)\s+(?:ko|me|mein)\s+([\p{L}\p{M}]+)\s+(?:me|mein|men)?\s*(?:kya|kaise|kehte|kehtay|bolte)/iu.exec(text);
    const langFirst = /^([\p{L}\p{M}]+)\s+(?:me|mein|men)\s+(.+?)\s+(?:kya|kaise|kehte|kehtay|bolte)/iu.exec(text);
    // Both readings are tried: "water ko tamil me kya kehte hain" names the word first,
    // "hindi me water kya hai" names the language first, and only one of them resolves
    // to a language we have.
    const readings = [
      intoFirst ? { term: intoFirst[1], lang: intoFirst[2] } : null,
      langFirst ? { term: langFirst[2], lang: langFirst[1] } : null,
    ].filter(Boolean);
    const reading = readings
      .map((row) => ({ ...row, found: findLanguage(row.lang) }))
      .find((row) => row.found && row.term.trim());
    if (reading) {
      const lang = reading.found;
      const term = reading.term.replace(/\b(?:translate|convert|please)\b/giu, '').trim();
      if (term && lang) {
        const result = lookup(term, { to: lang.pack.code });
        if (result.ok) {
          const row = result.rows.find((candidate) => candidate.code === lang.pack.code) ?? result.rows[0];
          trace.push({ step: 'lookup', label: 'Dictionary lookup', detail: `${result.term} → ${row.name}` });
          return {
            intent: 'lookup',
            reply: `“${result.term}” in ${row.name} is ${row.form} (${row.script}).`,
            lookup: result,
            trace,
          };
        }
      }
    }
  }

  // 3. Dictionary: "the Tamil word for water"
  if (/(?:word|translation|meaning)\s+(?:for|of)\b|what(?:'s| is)\s+.+\s+in\s+|क्या (?:कहते|बोलते|मतलब)/iu.test(text) && !/(?:translate|अनुवाद)/iu.test(text)) {
    const payload = dropLanguageName(hindiPayload(text) || payloadOf(text, found), text, found);
    if (payload) {
      const result = lookup(payload, { to: found?.pack.code });
      if (result.ok) {
        const row = found ? result.rows.find((candidate) => candidate.code === found.pack.code) : null;
        const reply = row
          ? `“${result.term}” in ${row.name} is ${row.form} (${row.script}).`
          : `“${result.term}” exists in ${result.rows.length} packs — ${result.rows.slice(0, 4).map((candidate) => `${candidate.name}: ${candidate.form}`).join(' · ')}.`;
        trace.push({ step: 'lookup', label: 'Dictionary lookup', detail: `${result.term} → ${result.rows.length} forms` });
        return { intent: 'lookup', reply, lookup: result, trace };
      }
    }
  }

  // 4. Translate: "translate X to Y", "say X in Y", "X को तमिल में क्या कहते हैं"
  const looksLikeTranslate = /(?:translate|अनुवाद|तर्जुमा|say\s+.+\s+in\s+|how do (?:you|i|we) say)/iu.test(text) || Boolean(found && hindiPayload(text));
  if (looksLikeTranslate || (found && found.pack.code !== 'en' && text.split(/\s+/).length > 1)) {
    let payload = dropLanguageName(hindiPayload(text) || payloadOf(text, found) || text, text, found);
    // "translate to hindi: good morning" — the colon is punctuation of the request,
    // not of the sentence, so it must not survive into the translation.
    payload = String(payload ?? '').replace(/^\s*[:：-]+\s*/, '').replace(/\s*[:：]\s*$/, '').trim();
    // "translate to Tamil" has no text in it. Translating the instruction itself is
    // the kind of answer that makes a person distrust every other answer.
    const instructionOnly = /^(?:please\s+)?(?:translate|convert|render|say|write|अनुवाद|बताओ|कहो)$/iu.test(payload ?? '');
    if (instructionOnly) {
      // "translate to Tamil" is missing the text; a bare "translate" is missing the
      // target. Ask for the one that is missing instead of translating the verb.
      return found
        ? {
          intent: 'translate',
          reply: `What should I translate into ${found.pack.name}? Send the words too — for example “translate good morning to ${found.pack.name}”.`,
          data: { needsPayload: true },
          trace: [{ step: 'understand', label: 'Payload missing', detail: 'asked for the text to translate' }],
        }
        : {
          intent: 'translate',
          reply: 'Which language should I translate into? For example “translate water to Tamil”.',
          data: { needsTarget: true },
          trace: [{ step: 'understand', label: 'Target missing', detail: 'asked for the target language' }],
        };
    }
    if (!found) {
      const guess = identify(payload);
      return {
        intent: 'translate',
        reply: `Which language should I translate into? I read that as ${guess.name}. Try “translate ${payload} to Tamil”.`,
        data: { needsTarget: true, guess },
        trace: [{ step: 'understand', label: 'Target missing', detail: `read as ${guess.name}` }],
      };
    }
    const result = translate(payload, { to: found.pack.code });
    if (!result.ok) {
      return { intent: 'translate', reply: result.error ?? 'That did not translate.', translation: result, trace };
    }
    const carried = result.names?.length
      ? ` Name${result.names.length === 1 ? '' : 's'} kept by sound: ${result.names.map((name) => `${name.surface} → ${name.form}`).join(', ')}.`
      : '';
    const reply = result.unknown.length
      ? `${found.pack.name}: ${result.output} — ${result.translated} of ${result.total} words came from the pack; ${result.unknown.length} stayed in the source (${result.unknown.map((word) => word.surface).slice(0, 5).join(', ')}).${carried}`
      : `${found.pack.name}: ${result.output}.${carried}`;
    trace.push(...result.trace);
    return { intent: 'translate', reply, translation: result, trace };
  }

  if (/^(?:help|help me|what can you do|how do you work|क्या कर सकते|मदद)(?=\s|$|[^\p{L}\p{M}])/iu.test(text)) {
    return {
      intent: 'help',
      reply: HELP(),
      trace: [{ step: 'understand', label: 'Help', detail: 'showed the three entry points' }],
    };
  }

  if (/^(?:hi|hello|hey|namaste|नमस्ते|नमस्कार|வணக்கம்|నమస్కారం|নমস্কার)(?=\s|$|[^\p{L}\p{M}])/iu.test(lower)) {
    return {
      intent: 'greeting',
      reply: `Hello. ${HELP().split('\n\n')[0]} ${HELP().split('\n\n')[1]}`,
      trace: [{ step: 'understand', label: 'Greeting', detail: 'offered the two entry points' }],
    };
  }

  // 5. Bare text: translate it into English if it is not English, otherwise say hello.
  const guess = identify(text);
  if (guess.code !== 'en' && guess.confidence >= 0.5) {
    const result = translate(text, { to: 'en' });
    if (result.ok) {
      trace.push(...result.trace);
      return {
        intent: 'translate',
        reply: `You wrote ${guess.name}. In English: ${sentence(result.output)}`,
        translation: result,
        trace,
      };
    }
  }

  // 6. English that names no language and asks for nothing: say so, and show the way.
  const guessAgain = identify(text);
  if (guessAgain.code === 'en') {
    const sample = text.length > 60 ? `${text.slice(0, 57)}…` : text;
    return {
      intent: 'unknown',
      reply: `That is already English. Tell me where it should go — “translate ${sample} to Tamil” — or ask “what is the Tamil word for water”.`,
      trace: [{ step: 'understand', label: 'No task found', detail: 'text is already English and names no target' }],
    };
  }

  // 7. Last resort: read it as text in some other language and give the English.
  const toEnglish = translate(text, { to: 'en' });
  if (toEnglish.ok && toEnglish.coverage > 0) {
    trace.push(...toEnglish.trace);
    return {
      intent: 'translate',
      reply: `In English: ${sentence(toEnglish.output)}`,
      translation: toEnglish,
      trace,
    };
  }

  return { intent: 'help', reply: HELP(), trace: [{ step: 'understand', label: 'No pattern matched', detail: 'showed help' }] };
}

/** Health/catalogue facts for the API. */
export function catalogue() {
  const all = listLanguages();
  return {
    languages: all.length,
    names: Object.keys(NAMES.people).length + Object.keys(NAMES.places).length,
    core: all.filter((language) => language.status === 'core').length,
    partial: all.filter((language) => language.status === 'partial').length,
    template: all.filter((language) => language.status === 'template').length,
    words: all.reduce((sum, language) => sum + language.stats.lexicon, 0),
    phrases: all.reduce((sum, language) => sum + language.stats.phrases, 0),
  };
}

export { getPack, coverageOf };

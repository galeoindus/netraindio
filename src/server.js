/**
 * src/server.js — the HTTP surface, shared by the published site and the local server.
 *
 *   POST /api/translate      { text, from?, to }        the engine
 *   POST /api/ask            { text }                   plain-language request
 *   GET  /api/languages                                 every pack, with coverage
 *   GET  /api/language/:code                            pack summary and sample
 *   GET  /api/language/:code?full=1                     complete self-contained pack
 *   GET  /api/lookup?term=water&to=ta                    dictionary lookup
 *   GET  /api/concepts                                  the shared concept space
 *   GET  /api/health                                    counters and build facts
 */

import { translate, lookup } from './translate/engine.js';
import { understand, catalogue } from './translate/understand.js';
import { identify } from './nlp/identify.js';
import { detectScript, SCRIPT_NAMES } from './nlp/script.js';
import { getPack, listLanguages, summarise, PACKS } from './languages/registry.js';
import { NAMES } from './nlp/names.js';
import { GRAMMAR } from './languages/grammar.generated.js';
import { SECURITY_HEADERS } from './security.js';
import { runAgent, agentCapabilities } from './agent/workbench.js';

const MAX_TEXT = 2000;
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;

export function createApp() {
  return { rate: new Map(), started: new Date().toISOString() };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'cache-control': 'no-store',
    },
  });
}

function limited(app, key) {
  const now = Date.now();
  const entry = app.rate.get(key) ?? { count: 0, resetAt: now + WINDOW_MS };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + WINDOW_MS;
  }
  entry.count += 1;
  app.rate.set(key, entry);
  // Evict the oldest window rather than clearing every window, which would hand a
  // throttled client a clean slate as soon as a flood of keys arrives.
  if (app.rate.size > 2000) app.rate.delete(app.rate.keys().next().value);
  return entry.count > MAX_PER_WINDOW;
}

const MAX_BODY = 64 * 1024;

// A frozen sentinel, not a `{ tooLarge: true }` literal: a client that sends
// `{"tooLarge":true}` would otherwise be answered 413 for its own JSON.
const TOO_LARGE = Object.freeze({ tooLarge: true });

async function body(request) {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY) return TOO_LARGE;
  let raw;
  try {
    raw = await request.text();
  } catch {
    return null;
  }
  // A streamed body carries no content-length, so measure it as well.
  if (raw.length > MAX_BODY) return TOO_LARGE;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function handleApi(request, app) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return null;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...SECURITY_HEADERS,
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
      },
    });
  }

  // Only the platform-supplied header counts: x-forwarded-for is the client's to forge.
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  if (limited(app, ip)) return json({ error: 'Too many requests — wait a minute.' }, 429);

  try {
    if (url.pathname === '/api/health') {
      return json({
        ok: true,
        engine: 'netraindio/4.10.0',
        kind: 'first-party-translation-system',
        startedAt: app.started,
        catalogue: catalogue(),
        runtime: ['concept-space', 'phrase-match', 'name-transliteration', 'copula-and-case-markers', 'verb-final-reorder', 'coverage-report', 'command-router', 'tool-verification', 'browser-local-execution', 'offline-shell-cache', 'independent-language-assets'],
        agent: agentCapabilities(),
        packAssets: { path: '/packs/{code}.json', maxAssetBytes: 25 * 1024 * 1024, independentFiles: Object.keys(PACKS).length },
        pivot: 'concept ids (English is one pack, not a required hop)',
      });
    }

    if (url.pathname === '/api/names') {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
      const all = [
        ...Object.entries(NAMES.people).map(([name, row]) => ({ name, ...row })),
        ...Object.entries(NAMES.places).map(([name, row]) => ({ name, ...row })),
      ];
      const rows = q ? all.filter((row) => row.name.includes(q) || row.roman.includes(q)) : all;
      return json({
        count: rows.length,
        total: all.length,
        note: 'A name is carried by sound into the target script; a place with a native name lists it under forms.',
        names: rows.slice(0, 500),
      });
    }

    if (url.pathname === '/api/grammar') {
      return json({
        note: 'Copula and case markers per language. A language with no entry is translated word by word.',
        languages: GRAMMAR,
      });
    }

    if (url.pathname === '/api/languages') {
      return json({ languages: listLanguages() });
    }

    if (url.pathname === '/api/agent/capabilities') {
      return json(agentCapabilities());
    }

    if (url.pathname === '/api/agent') {
      if (request.method !== 'POST') return json({ error: 'Use POST with a local agent task.' }, 405);
      const payload = await body(request);
      if (payload === TOO_LARGE) return json({ error: `Body must be under ${MAX_BODY} bytes.` }, 413);
      if (!payload) return json({ error: 'Body must be JSON.' }, 400);
      const result = runAgent(payload);
      return json(result, result.ok ? 200 : 400);
    }

    if (url.pathname.startsWith('/api/language/')) {
      const code = decodeURIComponent(url.pathname.slice('/api/language/'.length)).slice(0, 8);
      const pack = getPack(code);
      if (!pack) return json({ error: `No pack for "${code}".` }, 404);
      if (url.searchParams.get('full') === '1') {
        return json({
          ...pack,
          downloadable: true,
          note: 'Complete pack for offline inspection/export. Runtime updates still require rebuilding and deploying the application.',
        });
      }
      return json({
        ...summarise(pack),
        numbers: pack.numbers,
        sample: Object.fromEntries(Object.entries(pack.lexicon).slice(0, 24)),
      });
    }

    if (url.pathname === '/api/concepts') {
      const english = PACKS.en;
      const concepts = Object.entries(english.lexicon).map(([id, word]) => ({
        id,
        english: word,
        pos: english.pos?.[id] ?? null,
        languages: Object.keys(PACKS).filter((code) => PACKS[code].lexicon[id]).length,
      }));
      return json({ concepts, total: concepts.length });
    }

    if (url.pathname === '/api/lookup') {
      const term = (url.searchParams.get('term') ?? '').slice(0, 120);
      const to = url.searchParams.get('to') ?? '';
      if (!term) return json({ error: 'term is required' }, 400);
      const result = lookup(term, to ? { to } : {});
      // A word no pack can express, or a language code that does not exist, is a 404
      // rather than a 200 with ok:false inside it.
      return json(result, result.ok ? 200 : 404);
    }

    if (url.pathname === '/api/detect') {
      const sample = (url.searchParams.get('text') ?? '').slice(0, MAX_TEXT);
      if (!sample) return json({ error: 'text is required' }, 400);
      const guess = identify(sample);
      const script = detectScript(sample);
      return json({ ...guess, scriptName: script.scriptName ?? SCRIPT_NAMES[script.script] ?? null, scriptShare: Number(script.share.toFixed(2)) });
    }

    if (url.pathname === '/api/translate') {
      if (request.method !== 'POST') return json({ error: 'Use POST with {"text":"...","to":"hi"}' }, 405);
      const payload = await body(request);
      if (payload === TOO_LARGE) return json({ error: `Body must be under ${MAX_BODY} bytes.` }, 413);
      if (!payload) return json({ error: 'Body must be JSON.' }, 400);
      const raw = String(payload.text ?? '');
      const text = raw.slice(0, MAX_TEXT);
      const to = String(payload.to ?? '').trim();
      if (!text.trim()) return json({ error: 'text is required' }, 400);
      if (!to) return json({ error: 'to is required — the target language code, e.g. "ta"' }, 400);
      const result = translate(text, { from: payload.from ? String(payload.from) : 'auto', to });
      if (result.notes && raw.length > MAX_TEXT) {
        result.notes.unshift(`Input was cut to ${MAX_TEXT} characters before translating — the rest was not read.`);
      }
      return json(result, result.ok ? 200 : 400);
    }

    if (url.pathname === '/api/ask') {
      if (request.method !== 'POST') return json({ error: 'Use POST with {"text":"..."}' }, 405);
      const payload = await body(request);
      if (payload === TOO_LARGE) return json({ error: `Body must be under ${MAX_BODY} bytes.` }, 413);
      if (!payload) return json({ error: 'Body must be JSON.' }, 400);
      const text = String(payload.text ?? '').slice(0, MAX_TEXT);
      if (!text.trim()) return json({ error: 'text is required' }, 400);
      const answer = understand(text);
      return json({ ...answer, question: text });
    }

    return json({ error: 'Not found' }, 404);
  } catch (error) {
    return json({ error: 'The engine crashed', detail: String(error?.message ?? error) }, 500);
  }
}

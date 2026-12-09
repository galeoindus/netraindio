/**
 * public/app.js — the interface.
 *
 * Everything it shows comes from the API: the packs list, the concept space, and the
 * per-request pipeline trace. No translation logic lives here, so the browser and the
 * terminal cannot disagree about what the engine did.
 */

const $ = (id) => document.getElementById(id);

/* ── the engine, in the tab ───────────────────────────────────
 * The modules the API runs are published under /engine/, so the page can run the
 * same translate() itself. When they load, no text is sent anywhere and the app
 * keeps working with no network at all. When they do not, every call falls back
 * to the API and behaves exactly as it did before.
 */
let engine = null;

async function loadEngine() {
  try {
    const [translateModule, registry, identify, script] = await Promise.all([
      import('/engine/translate/engine.js'),
      import('/engine/languages/registry.js'),
      import('/engine/nlp/identify.js'),
      import('/engine/nlp/script.js'),
    ]);
    engine = {
      translate: translateModule.translate,
      lookup: translateModule.lookup,
      listLanguages: registry.listLanguages,
      getPack: registry.getPack,
      PACKS: registry.PACKS,
      identify: identify.identify,
      detectScript: script.detectScript,
    };
    return true;
  } catch {
    engine = null;
    return false;
  }
}

/** The concept space, read from the English pack the same way /api/concepts does. */
function localConcepts() {
  const english = engine.PACKS.en;
  const packs = Object.keys(engine.PACKS);
  const concepts = Object.entries(english.lexicon).map(([id, word]) => ({
    id,
    english: word,
    pos: english.pos?.[id] ?? null,
    languages: packs.filter((code) => engine.PACKS[code].lexicon[id]).length,
  }));
  return { concepts, total: concepts.length };
}

/** The same counters /api/health reports, computed from the packs on the device. */
function localCatalogue() {
  const all = engine.listLanguages();
  return {
    languages: all.length,
    core: all.filter((language) => language.status === 'core').length,
    partial: all.filter((language) => language.status === 'partial').length,
    template: all.filter((language) => language.status === 'template').length,
    words: all.reduce((sum, language) => sum + language.stats.lexicon, 0),
  };
}

const state = {
  languages: [],
  source: 'auto',
  target: 'hi',
  lastResult: null,
  busy: false,
  translationRequest: 0,
  askRequest: 0,
  detectRequest: 0,
};

/* ── small helpers ─────────────────────────────────────────── */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function setStatus(text, kind = '') {
  $('status-text').textContent = text;
  $('status-dot').className = `dot ${kind ? `is-${kind}` : ''}`;
}

async function api(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({ error: 'Bad response' }));
  if (!response.ok && !data.error) data.error = `HTTP ${response.status}`;
  return data;
}

function langName(code) {
  if (code === 'auto') return 'Detect language';
  const found = state.languages.find((language) => language.code === code);
  return found ? `${found.name} · ${found.native}` : code;
}

/* ── language selects ──────────────────────────────────────── */

function fillSelects() {
  const sourceSelect = $('source-lang');
  const targetSelect = $('target-lang');
  sourceSelect.innerHTML = '';
  targetSelect.innerHTML = '';

  const auto = el('option', null, 'Detect language');
  auto.value = 'auto';
  sourceSelect.append(auto);

  for (const language of state.languages) {
    const sourceOption = el('option', null, `${language.name} · ${language.native}`);
    sourceOption.value = language.code;
    sourceSelect.append(sourceOption);

    const targetOption = el('option', null, `${language.name} · ${language.native}`);
    targetOption.value = language.code;
    targetSelect.append(targetOption);
  }

  sourceSelect.value = state.source;
  targetSelect.value = state.target;
}

/* ── packs list ────────────────────────────────────────────── */

const MAX_COVERAGE = 307;

function renderPacks(filter = '') {
  const list = $('pack-list');
  list.innerHTML = '';
  const needle = filter.trim().toLowerCase();
  const rows = state.languages.filter(
    (language) =>
      !needle ||
      language.name.toLowerCase().includes(needle) ||
      language.native.toLowerCase().includes(needle) ||
      language.code.includes(needle),
  );

  if (!rows.length) {
    list.append(el('li', 'ledger-empty', 'No language matches that filter.'));
    return;
  }

  for (const language of rows) {
    const item = el('li');
    item.dataset.code = language.code;
    item.dataset.status = language.status;
    if (language.code === state.target) item.classList.add('is-on');

    const row = el('div', 'pack-row');
    row.append(el('span', 'pack-name', language.name));
    row.append(el('span', 'pack-native', language.native));
    row.append(el('span', 'pack-code', language.code));
    item.append(row);

    const meta = el('div', 'pack-meta');
    const bar = el('span', 'pack-bar');
    const fill = el('i');
    fill.style.width = `${Math.min(100, (language.stats.lexicon / MAX_COVERAGE) * 100)}%`;
    bar.append(fill);
    meta.append(bar);
    meta.append(
      el(
        'span',
        null,
        `${language.stats.lexicon} concepts · ${language.stats.phrases} phrases · ${language.status}`,
      ),
    );
    const packLink = el('a', 'pack-download', 'JSON');
    packLink.href = `/api/language/${encodeURIComponent(language.code)}?full=1`;
    packLink.target = '_blank';
    packLink.rel = 'noopener';
    packLink.title = `Open the complete ${language.name} language pack`;
    packLink.addEventListener('click', (event) => event.stopPropagation());
    meta.append(packLink);
    item.append(meta);

    item.addEventListener('click', () => {
      state.target = language.code;
      $('target-lang').value = language.code;
      updateTargetNote();
      renderPacks($('pack-search').value);
      if ($('source').value.trim()) translate();
    });

    list.append(item);
  }
}

/* ── concepts list ─────────────────────────────────────────── */

async function loadConcepts() {
  const data = engine ? localConcepts() : await api('/api/concepts');
  const list = $('concept-list');
  list.innerHTML = '';
  if (!data.concepts) {
    list.append(el('li', 'ledger-empty', 'Could not load the concept space.'));
    return;
  }
  for (const concept of data.concepts) {
    const item = el('li');
    item.append(el('span', 'c-en', concept.english));
    item.append(el('span', 'c-pos', concept.pos ?? ''));
    item.append(el('span', 'c-count', `${concept.languages} langs`));
    item.title = `concept id: ${concept.id}`;
    list.append(item);
  }
}

/* ── translation ───────────────────────────────────────────── */

function updateTargetNote() {
  const pack = state.languages.find((language) => language.code === $('target-lang').value);
  state.target = $('target-lang').value;
  $('target-note').textContent = pack
    ? `${pack.script} · ${pack.wordOrder} · ${pack.stats.lexicon} concepts`
    : '';
}

function wordCount(text) {
  const matches = String(text).match(/[\p{L}\p{M}\p{N}]+/gu);
  return matches ? matches.length : 0;
}

function renderDetection(detection) {
  const notice = $('detect-notice');
  notice.innerHTML = '';
  if (!detection) {
    notice.hidden = true;
    notice.className = 'detect-notice';
    return;
  }

  const percent = Math.round((detection.confidence ?? 0) * 100);
  const heading = detection.needsConfirmation
    ? `Language check needed · ${percent}% confidence`
    : `Detected ${detection.name} · ${percent}% confidence`;
  notice.className = `detect-notice ${detection.needsConfirmation ? 'is-warning' : 'is-clear'}`;
  notice.append(el('strong', null, heading));

  let detail = `${detection.scriptName ?? 'Writing system'} · ${detection.method ?? 'local detection'}`;
  if (detection.needsConfirmation) {
    const alternatives = (detection.alternatives ?? []).slice(0, 3)
      .map((item) => item.name).filter((name) => name && name !== detection.name);
    detail = `The script can belong to more than one language. Best match: ${detection.name}. ${alternatives.length ? `Also possible: ${alternatives.join(', ')}. ` : ''}Choose the source language manually before relying on this translation.`;
  }
  notice.append(el('span', null, detail));
}

function renderOutput(result) {
  const output = $('output');
  output.innerHTML = '';

  if (!result || !result.ok) {
    output.append(el('p', 'placeholder', result?.error ?? 'Nothing to show.'));
    return;
  }

  const paragraph = el('p', 'out-text');
  paragraph.dir = result.target.direction === 'rtl' ? 'rtl' : 'ltr';

  const unknown = new Set((result.unknown ?? []).map((word) => word.surface));
  const parts = String(result.output).split(/(\s+)/);

  for (const part of parts) {
    if (!part.trim()) {
      paragraph.append(document.createTextNode(part));
      continue;
    }
    const bare = part.replace(/[.,!?;:।]+$/u, '');
    if (unknown.has(bare)) {
      const mark = el('span', 'out-word is-unknown', part);
      mark.title = 'Kept in the source language — this pack has no form for it.';
      paragraph.append(mark);
    } else {
      paragraph.append(document.createTextNode(part));
    }
  }

  output.append(paragraph);
}

function renderMeter(result) {
  const meter = $('meter');
  if (!result || !result.ok || !result.total) {
    meter.hidden = true;
    return;
  }
  meter.hidden = false;
  const percent = Math.round(result.coverage * 100);
  $('meter-fill').style.width = `${percent}%`;
  $('meter-text').textContent = `${result.translated}/${result.total} units · ${percent}%`;
  meter.className = `meter ${percent < 50 ? 'is-bad' : percent < 80 ? 'is-low' : ''}`;
}

function renderUnknowns(result) {
  const box = $('unknowns');
  box.innerHTML = '';
  if (!result || !result.ok || (!result.unknown?.length && !result.names?.length)) {
    box.hidden = true;
    return;
  }
  box.hidden = false;

  if (result.names?.length) {
    box.append(el('h3', null, 'Names — carried by sound, not translated'));
    const names = el('ul');
    for (const name of result.names.slice(0, 24)) {
      const item = el('li');
      item.append(el('code', null, name.surface));
      item.append(document.createTextNode(` → ${name.form}`));
      item.append(el('span', 'name-method', ` (${name.method === 'native' ? 'native form' : 'transliterated'})`));
      names.append(item);
    }
    box.append(names);
  }

  if (result.unknown?.length) {
    box.append(el('h3', null, `Not in the ${result.target.name} pack — kept as written`));
    const list = el('ul');
    for (const word of result.unknown.slice(0, 24)) {
      const item = el('li');
      item.append(el('code', null, word.surface));
      item.append(document.createTextNode(` — ${word.reason}`));
      list.append(item);
    }
    box.append(list);
  }
}

function renderLedger(result) {
  const ledger = $('ledger');
  ledger.innerHTML = '';
  const notes = $('notes');
  notes.innerHTML = '';

  if (!result) {
    ledger.append(el('li', 'ledger-empty', 'Translate something to see the six steps.'));
    return;
  }
  if (!result.ok) {
    ledger.append(el('li', 'ledger-empty', result.error ?? 'The engine stopped.'));
    return;
  }

  for (const step of result.trace ?? []) {
    const item = el('li', 'is-done');
    item.append(el('span', 'step-name', step.step));
    item.append(el('span', 'step-detail', step.detail));
    ledger.append(item);
  }

  for (const note of result.notes ?? []) notes.append(el('p', null, note));
}

async function translate() {
  const requestId = ++state.translationRequest;
  const text = $('source').value.trim();
  if (!text) {
    state.busy = false;
    $('translate-btn').disabled = false;
    $('output').innerHTML = '';
    $('output').append(el('p', 'placeholder', 'Type something to translate.'));
    renderMeter(null);
    renderUnknowns(null);
    renderLedger(null);
    renderDetection(null);
    state.lastResult = null;
    return;
  }

  state.busy = true;
  $('translate-btn').disabled = true;
  setStatus('translating', 'busy');

  try {
    const options = { from: $('source-lang').value, to: $('target-lang').value };
    const result = engine
      ? engine.translate(text, options)
      : await api('/api/translate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text, ...options }),
        });
    if (requestId !== state.translationRequest) return;

    state.lastResult = result;
    renderOutput(result);
    renderMeter(result);
    renderUnknowns(result);
    renderLedger(result);
    renderDetection(result.detection ?? null);
    $('target-count').textContent = result.ok ? `${wordCount(result.output)} words out` : '';

    if (result.ok) {
      setStatus(`${result.source.name} → ${result.target.name}`, 'live');
      if ($('source-lang').value === 'auto') {
        $('source-note').textContent = result.detection?.needsConfirmation
          ? `check ${result.source.name} · ${Math.round((result.detection.confidence ?? 0) * 100)}%`
          : `${result.source.name} · ${Math.round((result.detection?.confidence ?? 1) * 100)}%`;
      }
    } else {
      setStatus(result.error ?? 'failed', 'error');
    }
  } catch (error) {
    if (requestId !== state.translationRequest) return;
    setStatus('offline', 'error');
    renderOutput({ ok: false, error: `Request failed: ${error.message}` });
  } finally {
    if (requestId === state.translationRequest) {
      state.busy = false;
      $('translate-btn').disabled = false;
    }
  }
}

/* ── ask ───────────────────────────────────────────────────── */

async function ask() {
  const requestId = ++state.askRequest;
  const text = $('ask-input').value.trim();
  if (!text) return;
  const box = $('answer');
  box.hidden = false;
  box.innerHTML = '';
  box.append(el('p', 'placeholder', 'reading…'));
  setStatus('thinking', 'busy');

  try {
    const answer = await api('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (requestId !== state.askRequest) return;
    box.innerHTML = '';
    box.append(el('span', 'intent', answer.intent ?? 'answer'));
    box.append(document.createTextNode(answer.reply ?? answer.error ?? ''));

    if (answer.translation?.ok) {
      state.lastResult = answer.translation;
      renderOutput(answer.translation);
      renderMeter(answer.translation);
      renderUnknowns(answer.translation);
      renderLedger(answer.translation);
    }
    setStatus(answer.intent ?? 'answered', 'live');
  } catch (error) {
    if (requestId !== state.askRequest) return;
    box.innerHTML = '';
    box.append(document.createTextNode(`Request failed: ${error.message}`));
    setStatus('offline', 'error');
  }
}

/* ── wiring ────────────────────────────────────────────────── */

async function detectOnly() {
  const text = $('source').value.trim();
  if (!text) return;
  const requestId = ++state.detectRequest;
  const sample = text.slice(0, 2000);
  try {
    const guess = engine
      ? (() => {
          const found = engine.identify(sample);
          const script = engine.detectScript(sample);
          return { ...found, scriptName: script.scriptName ?? found.scriptName ?? null, scriptShare: Number(script.share.toFixed(2)) };
        })()
      : await api(`/api/detect?text=${encodeURIComponent(sample)}`);
    if (requestId !== state.detectRequest || !guess.code) return;
    $('source-note').textContent = `${guess.name} · ${Math.round(guess.confidence * 100)}%`;
    renderDetection(guess);
    setStatus(guess.needsConfirmation ? `check ${guess.name} · ${Math.round(guess.confidence * 100)}%` : `${guess.name} · ${Math.round(guess.confidence * 100)}% via ${guess.method}`, guess.needsConfirmation ? 'busy' : 'live');
  } catch (error) {
    if (requestId !== state.detectRequest) return;
    setStatus(`detect failed: ${error.message}`, 'error');
  }
}

function swap() {
  const sourceValue = $('source-lang').value;
  const targetValue = $('target-lang').value;
  if (sourceValue === 'auto') {
    const detected = state.lastResult?.source?.code;
    if (!detected) return detectOnly();
    $('source-lang').value = detected;
  } else {
    $('source-lang').value = targetValue;
  }
  // The old target becomes the new source; the detected language takes the other side.
  $('target-lang').value = sourceValue === 'auto' ? targetValue : sourceValue;
  updateTargetNote();

  const sourceText = $('source').value;
  const outputText = state.lastResult?.ok ? state.lastResult.output : '';
  if (outputText) $('source').value = outputText;
  else $('source').value = sourceText;
  $('source-count').textContent = `${wordCount($('source').value)} words`;
  renderPacks($('pack-search').value);
  if (outputText) translate();
}

function initTabs() {
  const tabs = [...document.querySelectorAll('.tab')];
  const activate = (tab) => {
    for (const other of tabs) {
      const active = other === tab;
      other.classList.toggle('is-on', active);
      other.setAttribute('aria-selected', String(active));
      other.tabIndex = active ? 0 : -1;
    }
    for (const body of document.querySelectorAll('.pane-body')) {
      const active = body.id === `tab-${tab.dataset.tab}`;
      body.classList.toggle('is-on', active);
      body.hidden = !active;
    }
  };
  for (const tab of tabs) {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const current = tabs.indexOf(tab);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      activate(tabs[next]);
      tabs[next].focus();
    });
  }
  for (const body of document.querySelectorAll('.pane-body')) body.hidden = !body.classList.contains('is-on');
}

function initTheme() {
  const modes = ['system', 'dark', 'light'];
  let mode = 'system';
  try {
    const saved = localStorage.getItem('netraindio-theme');
    if (modes.includes(saved)) mode = saved;
  } catch {
    // Private browsing or locked storage: keep system mode without breaking boot.
  }

  const apply = () => {
    document.documentElement.dataset.theme = mode;
    const label = `Theme: ${mode}`;
    $('theme-btn').setAttribute('aria-label', label);
    $('theme-btn').title = `${label} · click to change`;
    $('theme-btn').textContent = mode === 'system' ? '◐' : mode === 'dark' ? '☾' : '☀';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = mode === 'light' ? '#fbfaf8' : '#08080a';
  };

  apply();
  $('theme-btn').addEventListener('click', () => {
    mode = modes[(modes.indexOf(mode) + 1) % modes.length];
    try { localStorage.setItem('netraindio-theme', mode); } catch { /* optional preference */ }
    apply();
  });
}

async function boot() {
  initTheme();
  initTabs();

  // Load the engine first: with it, the catalogue and the concept space come from
  // the packs on the device and the app never needs the API to start.
  await loadEngine();

  const health = engine
    ? { catalogue: localCatalogue(), engine: 'netraindio/4.2', local: true }
    : await api('/api/health').catch(() => ({}));
  if (health.catalogue) {
    const { languages, core, words } = health.catalogue;
    $('foot-stats').textContent = `${languages} packs · ${core} with a core vocabulary · ${words} concept forms · engine ${health.engine}`;
    setStatus(`${languages} packs ready`, 'live');
  }

  const data = engine
    ? { languages: engine.listLanguages() }
    : await api('/api/languages').catch(() => ({ languages: [] }));
  state.languages = data.languages ?? [];
  if (!state.languages.length) {
    setStatus('no packs', 'error');
    return;
  }

  const english = state.languages.find((language) => language.code === 'en');
  const hindi = state.languages.find((language) => language.code === 'hi');
  state.source = 'auto';
  state.target = (hindi ?? english ?? state.languages[0]).code;

  fillSelects();
  updateTargetNote();
  renderPacks();
  loadConcepts();
  renderLedger(null);

  $('translate-btn').addEventListener('click', translate);
  $('swap-btn').addEventListener('click', swap);
  $('detect-btn').addEventListener('click', detectOnly);
  $('ask-btn').addEventListener('click', ask);

  $('clear-btn').addEventListener('click', () => {
    state.translationRequest += 1;
    state.busy = false;
    $('translate-btn').disabled = false;
    $('source').value = '';
    $('source-count').textContent = '0 words';
    $('source-note').textContent = 'auto-detect';
    state.lastResult = null;
    renderOutput(null);
    renderMeter(null);
    renderUnknowns(null);
    renderLedger(null);
    renderDetection(null);
    $('target-count').textContent = '';
    setStatus(`${state.languages.length} packs ready`, 'live');
    $('source').focus();
  });

  $('copy-btn').addEventListener('click', async () => {
    if (!state.lastResult?.ok) return;
    try {
      await navigator.clipboard.writeText(state.lastResult.output);
      $('copy-btn').textContent = 'copied';
      setTimeout(() => ($('copy-btn').textContent = 'copy'), 1400);
    } catch {
      $('copy-btn').textContent = 'failed';
    }
  });

  $('source').addEventListener('input', () => {
    $('source-count').textContent = `${wordCount($('source').value)} words`;
  });

  $('source').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey || !event.shiftKey)) {
      event.preventDefault();
      translate();
    }
  });

  $('ask-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      ask();
    }
  });

  $('source-lang').addEventListener('change', () => {
    state.source = $('source-lang').value;
    renderDetection(null);
    $('source-note').textContent = state.source === 'auto' ? 'auto-detect' : langName(state.source);
    if ($('source').value.trim()) translate();
  });

  $('target-lang').addEventListener('change', () => {
    updateTargetNote();
    renderPacks($('pack-search').value);
    if ($('source').value.trim()) translate();
  });

  $('pack-search').addEventListener('input', (event) => renderPacks(event.target.value));

  // The shell and the engine are cached, so a reload with no network still opens
  // the app and still translates. Failure is silent: the page works without it.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // A first example, so the page is never an empty box.
  $('source').value = 'good morning my friend';
  $('source-count').textContent = `${wordCount($('source').value)} words`;
  translate();
}

boot().catch((error) => setStatus(`boot failed: ${error.message}`, 'error'));

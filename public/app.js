/**
 * public/app.js — the interface.
 *
 * Translation, language identification and lookup run through the same first-party
 * engine modules in the browser. The static API remains available for other clients,
 * but the interactive site does not require a network round-trip to translate.
 */

import { translate as translateLocal } from './engine/translate/engine.js';
import { understand as understandLocal } from './engine/translate/understand.js';
import { identify as identifyLocal } from './engine/nlp/identify.js';
import { detectScript, SCRIPT_NAMES } from './engine/nlp/script.js';
import { listLanguages, PACKS, getPack } from './engine/languages/registry.js';

const $ = (id) => document.getElementById(id);

const state = {
  languages: [],
  source: 'auto',
  target: 'hi',
  lastResult: null,
  busy: false,
  translationRequest: 0,
  askRequest: 0,
  detectRequest: 0,
  detectTimer: null,
  packManifest: new Map(),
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
    meta.append(el('span', 'pack-stat', `${language.stats.lexicon} concepts · ${language.status}`));
    const packAsset = state.packManifest.get(language.code);
    const packMiB = packAsset ? `${packAsset.mib.toFixed(3)} MiB` : 'JSON';
    const packLink = el('a', 'pack-download', packMiB);
    packLink.href = `/packs/${encodeURIComponent(language.code)}.json`;
    packLink.download = `${language.code}.json`;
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

function loadConcepts() {
  const list = $('concept-list');
  list.innerHTML = '';
  const english = getPack('en');
  const packs = Object.values(PACKS);
  for (const [id, form] of Object.entries(english.lexicon)) {
    const item = el('li');
    item.append(el('span', 'c-en', form));
    item.append(el('span', 'c-pos', english.pos[id] ?? ''));
    const covered = packs.reduce((count, pack) => count + (pack.lexicon[id] ? 1 : 0), 0);
    item.append(el('span', 'c-count', `${covered} langs`));
    item.title = `concept id: ${id}`;
    list.append(item);
  }
}

/* ── translation ───────────────────────────────────────────── */

/**
 * What the source note says. In auto mode it reports the detection; with a chosen
 * source it reports the pack, the way the target pane already does, so the note
 * never repeats the language the select is showing.
 */
function updateSourceNote() {
  const code = $('source-lang').value;
  if (code === 'auto') {
    $('source-note').textContent = 'auto-detect';
    return;
  }
  const pack = state.languages.find((language) => language.code === code);
  $('source-note').textContent = pack
    ? `${pack.script} · ${pack.wordOrder} · ${pack.stats.lexicon}`
    : '';
}

function updateTargetNote() {
  const pack = state.languages.find((language) => language.code === $('target-lang').value);
  state.target = $('target-lang').value;
  // The select already names the language, so the note carries only what the select
  // cannot: the script, the word order and how far the pack reaches.
  $('target-note').textContent = pack
    ? `${pack.script} · ${pack.wordOrder} · ${pack.stats.lexicon}`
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

  // The pane already prints "English · 97%" beside the language, so a confident
  // auto-detection needs no banner. A banner is for the two cases that need an
  // answer: a detection the packs are unsure of, and a chosen source the text
  // disagrees with.
  const chosen = $('source-lang').value;
  const disagrees = chosen !== 'auto' && chosen !== detection.code;
  if (chosen === 'auto' && !detection.needsConfirmation) {
    notice.hidden = true;
    notice.className = 'detect-notice';
    return;
  }

  notice.hidden = false;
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
    detail = `The script can belong to more than one language. Best match: ${detection.name}. ${alternatives.length ? `Also possible: ${alternatives.join(', ')}. ` : ''}Pick one and the translation follows it.`;
  }
  notice.append(el('span', null, detail));

  // Detection is only useful if it can be acted on: one click sets the source pack.
  if (disagrees) {
    const adopt = el('button', 'detect-adopt', `Use ${detection.name}`);
    adopt.type = 'button';
    adopt.addEventListener('click', () => {
      $('source-lang').value = detection.code;
      state.source = detection.code;
      $('source-note').textContent = detection.name;
      translate();
    });
    notice.append(adopt);
  }
}

/**
 * The engine can find that the chosen source cannot read the text but another pack
 * can. That is one click, not a lecture: show the alternative and let the reader
 * take it.
 */
function renderSuggestion(result) {
  const notice = $('detect-notice');
  if (!result?.suggestion) return;
  const { code, name } = result.suggestion;
  notice.hidden = false;
  notice.className = 'detect-notice is-warning';
  notice.innerHTML = '';
  notice.append(el('strong', null, `This text does not look like ${result.source?.name ?? 'the chosen source'}`));
  notice.append(el('span', null, `${name} reads this text. Use it as the source?`));
  const adopt = el('button', 'detect-adopt', `Read as ${name}`);
  adopt.type = 'button';
  adopt.addEventListener('click', () => {
    $('source-lang').value = code;
    state.source = code;
    $('source-note').textContent = name;
    translate();
  });
  notice.append(adopt);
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
  // A screen reader has to switch voice for the translation, or it reads Tamil with
  // an English phoneme set and the result is unintelligible.
  paragraph.lang = result.target.code;
  paragraph.setAttribute('aria-label', `${result.target.name} translation`);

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
  if (result?.ok && result.sameLanguage) {
    meter.hidden = false;
    $('meter-fill').style.width = '100%';
    $('meter-text').textContent = 'same language · nothing to transfer';
    meter.className = 'meter';
    return;
  }
  if (!result || !result.ok || !result.total) {
    meter.hidden = true;
    return;
  }
  if (result.sameLanguage) {
    meter.hidden = false;
    $('meter-fill').style.width = '100%';
    $('meter-text').textContent = 'same language · nothing to transfer';
    meter.className = 'meter';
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

  // One pill per word, so the strip stays a footnote to the translation instead of a
  // second report underneath it.
  for (const name of (result.names ?? []).slice(0, 12)) {
    const tag = el('span', 'tag');
    tag.append(el('strong', null, name.surface));
    tag.append(document.createTextNode(` → ${name.form}`));
    tag.append(el('span', 'name-method', name.method === 'native' ? 'native' : 'sound'));
    tag.title = 'A name is carried by sound into the target script, never translated.';
    box.append(tag);
  }
  for (const word of (result.unknown ?? []).slice(0, 12)) {
    const tag = el('span', 'tag');
    tag.append(el('strong', null, word.surface));
    tag.append(el('span', 'name-method', 'kept'));
    tag.title = word.reason;
    box.append(tag);
  }
  if ((result.unknown?.length ?? 0) > 12) {
    box.append(el('span', 'name-method', `+${result.unknown.length - 12} more in the pack list`));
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

  for (const [index, step] of (result.trace ?? []).entries()) {
    const item = el('li', 'is-done');
    item.append(el('span', 'step-index', String(index + 1).padStart(2, '0')));
    item.append(el('span', 'step-name', step.label ?? step.step));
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
    const result = translateLocal(text, { from: $('source-lang').value, to: $('target-lang').value });
    if (requestId !== state.translationRequest) return;

    state.lastResult = result;
    renderOutput(result);
    renderMeter(result);
    renderUnknowns(result);
    renderLedger(result);
    renderDetection(result.detection ?? null);
    renderSuggestion(result);
    $('target-count').textContent = result.ok ? `${wordCount(result.output)} words out` : '';

    if (result.ok) {
      $('source').lang = result.source.code;
      setStatus(`${result.source.name} → ${result.target.name} · ${result.ms ?? 0} ms`, 'live');
      if ($('source-lang').value === 'auto') {
        $('source-note').textContent = result.detection?.needsConfirmation
          ? `check ${result.source.name} · ${Math.round((result.detection.confidence ?? 0) * 100)}%`
          : `${result.source.name} · ${Math.round((result.detection?.confidence ?? 1) * 100)}%`;
      } else {
        updateSourceNote();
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

function renderBatchTranslations(rows) {
  const grid = el('div', 'batch-results');
  grid.setAttribute('aria-label', `${rows.length} language translation results`);
  for (const row of rows) {
    const result = row.result;
    const card = el('article', 'batch-card');
    const head = el('div', 'batch-card-head');
    const name = el('strong', 'batch-language', row.name);
    const coverage = el('span', `batch-coverage ${row.coveragePercent < 50 ? 'is-low' : row.coveragePercent < 100 ? 'is-partial' : 'is-full'}`, `${row.coveragePercent}%`);
    head.append(name, coverage);
    card.append(head);

    const output = el('p', 'batch-output', result.ok ? result.output : (result.error ?? 'No result'));
    if (result.ok && result.target) {
      output.lang = result.target.code;
      output.dir = result.target.direction === 'rtl' ? 'rtl' : 'ltr';
    }
    card.append(output);

    const meta = el('p', 'batch-meta', result.ok
      ? `${result.translated}/${result.total} units matched${row.unknownCount ? ` · ${row.unknownCount} retained` : ''}`
      : 'Translation unavailable');
    card.append(meta);
    if (row.unknownCount) {
      const missed = row.unknownCount > 4
        ? `${result.unknown.slice(0, 4).map((item) => item.surface).join(', ')} +${row.unknownCount - 4}`
        : result.unknown.map((item) => item.surface).join(', ');
      card.append(el('p', 'batch-unknown', `Not in pack: ${missed}`));
    }
    grid.append(card);
  }
  return grid;
}

async function ask() {
  const requestId = ++state.askRequest;
  const text = $('ask-input').value.trim();
  if (!text) return;
  const box = $('answer');
  box.hidden = false;
  box.innerHTML = '';
  box.append(el('p', 'placeholder', 'reading…'));
  setStatus('reading the request', 'busy');

  try {
    const answer = understandLocal(text);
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
    if (answer.translations?.length) {
      box.append(renderBatchTranslations(answer.translations));
      setStatus(`${answer.translations.length} local translations`, 'live');
    } else {
      setStatus(answer.intent ?? 'answered', 'live');
    }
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
  try {
    const sample = text.slice(0, 2000);
    const guess = { ...identifyLocal(sample), ...detectScript(sample) };
    guess.scriptName = guess.scriptName ?? SCRIPT_NAMES[guess.script] ?? null;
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


async function loadPackManifest() {
  try {
    const manifest = await api('/packs/manifest.json');
    state.packManifest = new Map((manifest.packs ?? []).map((pack) => [pack.code, pack]));
  } catch {
    state.packManifest = new Map();
  }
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

function registerOfflineWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
    // Local translation remains available while online even if browser caching is disabled.
  });
}

async function boot() {
  initTheme();
  initTabs();
  registerOfflineWorker();
  await loadPackManifest();

  state.languages = listLanguages();
  if (!state.languages.length) {
    setStatus('no packs', 'error');
    return;
  }
  const core = state.languages.filter((language) => language.status === 'core').length;
  const words = state.languages.reduce((sum, language) => sum + language.stats.lexicon, 0);
  const stocked = state.languages.filter((language) => language.stats.lexicon > 0).length;
  $('foot-stats').textContent = `${state.languages.length} packs · ${stocked} with vocabulary · ${core} core · ${words.toLocaleString('en-IN')} concept forms · engine 4.10.0`;
  setStatus(`${state.languages.length} packs · local engine ready`, 'live');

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

  // The build this page was served from, so "nothing changed" can be checked by eye.
  const build = document.querySelector('meta[name="build"]')?.content ?? 'dev';
  $('build-stamp').textContent = build === '__BUILD__' ? 'dev build' : `build ${build}`;

  // An example is a one-tap way into the translator: it fills the source pane and
  // translates, so the first thing a visitor sees is a real result and its trace.
  // "Languages" in the header opens the packs tab rather than jumping past it.
  for (const link of document.querySelectorAll('[data-tab-link]')) {
    link.addEventListener('click', (event) => {
      const target = document.getElementById(`tab-button-${link.dataset.tabLink}`);
      if (!target) return;
      event.preventDefault();
      target.click();
      document.getElementById('how')?.scrollIntoView({ block: 'start' });
    });
  }

  for (const example of document.querySelectorAll('.example')) {
    example.addEventListener('click', () => {
      $('source').value = example.dataset.text ?? example.textContent ?? '';
      $('source-count').textContent = `${wordCount($('source').value)} words`;
      translate();
    });
  }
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
    if ($('source-lang').value === 'auto') {
      clearTimeout(state.detectTimer);
      state.detectTimer = setTimeout(detectOnly, 260);
    }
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
    // The select already names the language; repeating it beside itself is noise.
    updateSourceNote();
    if ($('source').value.trim()) translate();
  });

  $('target-lang').addEventListener('change', () => {
    updateTargetNote();
    renderPacks($('pack-search').value);
    if ($('source').value.trim()) translate();
  });

  $('pack-search').addEventListener('input', (event) => renderPacks(event.target.value));

  // A first example, so the page is never an empty box.
  $('source').value = 'good morning my friend';
  $('source-count').textContent = `${wordCount($('source').value)} words`;
  translate();
}

boot().catch((error) => setStatus(`boot failed: ${error.message}`, 'error'));

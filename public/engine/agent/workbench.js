/**
 * netraindio local agent workbench.
 *
 * This is a deterministic, inspectable task orchestrator, not a remote LLM. It plans
 * a request, calls the repository's own language tools, checks the result and returns
 * a trace. No network request, API key, model server or third-party runtime is used.
 */

import { translate, lookup } from '../translate/engine.js';
import { understand } from '../translate/understand.js';
import { identify } from '../nlp/identify.js';
import { getPack, listLanguages, summarise } from '../languages/registry.js';

const AGENT_BUILD = 'netraindio-local-agent/2.1';
const MAX_AGENT_TEXT = 2000;
const MAX_AGENT_TARGETS = 5;

function step(id, label, detail, status = 'done') {
  return { id, label, detail, status };
}

function errorResult(error, plan = []) {
  return { ok: false, agent: AGENT_BUILD, error, plan };
}

function normaliseTargets(value) {
  const values = Array.isArray(value) ? value : [value];
  return [...new Set(values.map((item) => String(item ?? '').trim().toLowerCase()).filter(Boolean))];
}

function qualityOf(result, targetPack) {
  const coverage = Number(result.coverage ?? 0);
  const unknownCount = Array.isArray(result.unknown) ? result.unknown.length : 0;
  const detectedNeedsConfirmation = Boolean(result.detection?.needsConfirmation);
  const isTemplate = targetPack.status === 'template';
  const warnings = [];
  if (isTemplate) warnings.push(`${targetPack.name} has no approved vocabulary yet; this result is not a meaningful translation.`);
  else if (coverage < 1) warnings.push(`${unknownCount} source item(s) were not translated by the current pack.`);
  if (detectedNeedsConfirmation) warnings.push('Source language detection is uncertain. Select the source language manually to improve reliability.');
  if (result.notes?.length) warnings.push(...result.notes);
  return {
    coverage,
    coveragePercent: Math.round(coverage * 100),
    unknownCount,
    isTemplate,
    sourceNeedsConfirmation: detectedNeedsConfirmation,
    passed: !isTemplate && coverage === 1 && !detectedNeedsConfirmation,
    warnings: [...new Set(warnings)],
  };
}

function runTranslation(request) {
  const text = String(request.text ?? '').slice(0, MAX_AGENT_TEXT);
  if (!text.trim()) return errorResult('Enter text before running the translation agent.', [step('validate', 'Validate request', 'No input text was supplied.', 'error')]);

  const targets = normaliseTargets(request.to);
  if (!targets.length) return errorResult('Choose at least one target language.', [step('validate', 'Validate request', 'No target language was supplied.', 'error')]);
  if (targets.length > MAX_AGENT_TARGETS) {
    return errorResult(`The local workbench accepts at most ${MAX_AGENT_TARGETS} target languages per run.`, [step('validate', 'Validate request', `${targets.length} targets were requested.`, 'error')]);
  }

  const from = String(request.from ?? 'auto').trim().toLowerCase() || 'auto';
  const plan = [step('validate', 'Validate request', `${text.length} characters · ${targets.length} target(s)`), step('detect', 'Identify source language', 'Running local script and vocabulary analysis.', 'running')];
  const detection = from === 'auto' ? identify(text) : null;
  const sourceCode = from === 'auto' ? detection.code : from;
  const sourcePack = getPack(sourceCode);
  if (!sourcePack) return errorResult(`Source language "${sourceCode}" is not installed.`, [...plan, step('resolve-source', 'Resolve source pack', 'No matching language pack was found.', 'error')]);
  plan[1] = step('detect', 'Identify source language', `${sourcePack.name} · ${from === 'auto' ? `${Math.round(detection.confidence * 100)}% confidence` : 'selected manually'}${detection?.needsConfirmation ? ' · confirmation recommended' : ''}`);

  const sourceWarnings = sourcePack.status === 'template' || Object.keys(sourcePack.lexicon ?? {}).length === 0
    ? [`${sourcePack.name} has no approved vocabulary; source text may remain unresolved.`] : [];
  if (sourceWarnings.length) plan.push(step('source-quality', 'Check source pack', sourceWarnings[0], 'warning'));

  const results = [];
  for (const code of targets) {
    const targetPack = getPack(code);
    if (!targetPack) {
      results.push({ code, ok: false, error: `Target language "${code}" is not installed.` });
      plan.push(step(`target-${code}`, `Resolve ${code}`, 'Target language pack was not found.', 'error'));
      continue;
    }
    plan.push(step(`load-${code}`, `Load ${targetPack.name} pack`, `${Object.keys(targetPack.lexicon ?? {}).length} concepts · ${Object.keys(targetPack.phrases ?? {}).length} phrases · ${targetPack.status}`));
    const result = translate(text, { from, to: code });
    const quality = qualityOf(result, targetPack);
    results.push({ code, name: targetPack.name, ok: result.ok, result, quality });
    plan.push(step(`translate-${code}`, `Translate to ${targetPack.name}`, result.ok ? `${result.translated}/${result.total} units matched · ${quality.coveragePercent}% coverage` : (result.error ?? 'Translation failed.'), result.ok ? 'done' : 'error'));
    plan.push(step(`verify-${code}`, `Verify ${targetPack.name} result`, quality.passed ? 'All content units covered; no uncertain source detection.' : `${quality.warnings.length} quality warning(s) · ${quality.unknownCount} unknown item(s)`, quality.passed ? 'done' : 'warning'));
  }

  const successes = results.filter((row) => row.ok).length;
  const fullyVerified = results.filter((row) => row.ok && row.quality?.passed).length;
  return {
    ok: successes === results.length && results.length > 0,
    agent: AGENT_BUILD,
    action: 'translate',
    source: summarise(sourcePack),
    detection,
    plan,
    summary: { requested: targets.length, completed: successes, fullyVerified, warnings: sourceWarnings.length + results.reduce((sum, row) => sum + (row.quality?.warnings.length ?? (row.ok ? 0 : 1)), 0) },
    results,
  };
}

/** Run one local, inspectable workbench task. */
export function runAgent(request = {}) {
  const action = String(request.action ?? 'command').trim().toLowerCase();

  if (action === 'translate') return runTranslation(request);

  if (action === 'detect') {
    const text = String(request.text ?? '').slice(0, MAX_AGENT_TEXT);
    if (!text.trim()) return errorResult('Enter text to identify.', [step('validate', 'Validate request', 'No input text was supplied.', 'error')]);
    const result = identify(text);
    return {
      ok: true,
      agent: AGENT_BUILD,
      action,
      result,
      plan: [step('validate', 'Validate request', `${text.length} characters`), step('detect', 'Identify language', `${result.name} · ${Math.round(result.confidence * 100)}% · ${result.method}${result.needsConfirmation ? ' · needs confirmation' : ''}`, result.needsConfirmation ? 'warning' : 'done')],
    };
  }

  if (action === 'lookup') {
    const term = String(request.term ?? request.text ?? '').trim().slice(0, 120);
    if (!term) return errorResult('Enter a word to look up.', [step('validate', 'Validate request', 'No lookup term was supplied.', 'error')]);
    const result = lookup(term, { to: request.to ? String(request.to) : undefined, from: request.from ? String(request.from) : 'en' });
    return { ok: Boolean(result.ok), agent: AGENT_BUILD, action, result, plan: [step('validate', 'Validate request', `Looking up “${term}”`), step('lookup', 'Search local dictionaries', result.ok ? `${result.rows.length} language form(s) found.` : (result.error ?? 'No match.'), result.ok ? 'done' : 'warning')] };
  }

  if (action === 'languages') {
    const languages = listLanguages();
    return { ok: true, agent: AGENT_BUILD, action, result: languages, plan: [step('catalogue', 'Inspect language catalogue', `${languages.length} local packs · ${languages.filter((item) => item.stats.lexicon > 0).length} with vocabulary`)] };
  }

  if (action === 'pack') {
    const code = String(request.code ?? request.to ?? '').trim().toLowerCase();
    const pack = getPack(code);
    if (!pack) return errorResult(`No language pack for "${code}".`, [step('resolve-pack', 'Resolve language pack', 'No matching pack was found.', 'error')]);
    return { ok: true, agent: AGENT_BUILD, action, result: pack, plan: [step('resolve-pack', 'Resolve language pack', `${pack.name} · ${pack.status}`), step('inspect-pack', 'Inspect pack', `${Object.keys(pack.lexicon).length} concepts · ${Object.keys(pack.phrases).length} phrases · ${Object.keys(pack.numbers).length} numbers`)] };
  }

  const command = String(request.command ?? request.text ?? '').trim().slice(0, MAX_AGENT_TEXT);
  if (!command) return errorResult('Enter a task, e.g. “translate good morning to Tamil”.', [step('validate', 'Validate command', 'No command was supplied.', 'error')]);
  const understood = understand(command);
  const translation = understood.translation ?? null;
  const translations = understood.translations ?? [];
  const plan = [step('interpret', 'Interpret request', `${understood.intent ?? 'unknown'} · first-party local reasoning rules`), ...(understood.trace ?? []).map((item, index) => step(`tool-${index + 1}`, item.label ?? item.step, item.detail ?? 'Executed local tool.'))];
  const targetPack = translation?.target?.code ? getPack(translation.target.code) : null;
  const quality = translation && targetPack ? qualityOf(translation, targetPack) : null;
  if (translation && quality) {
    plan.push(step('verify-result', 'Verify translation result', `${quality.coveragePercent}% content coverage · ${quality.unknownCount} unknown item(s) · ${quality.warnings.length} warning(s)`, quality.passed ? 'done' : 'warning'));
  }
  for (const row of translations) {
    const targetPack = getPack(row.code);
    const rowQuality = targetPack ? qualityOf(row.result, targetPack) : null;
    plan.push(step(`verify-${row.code}`, `Verify ${row.name}`, rowQuality
      ? `${rowQuality.coveragePercent}% coverage · ${rowQuality.unknownCount} retained item(s) · ${rowQuality.warnings.length} warning(s)`
      : 'No quality result was available.', rowQuality?.passed ? 'done' : 'warning'));
  }
  // A command the patterns did not understand is a failure, not a success with a
  // polite sentence: the caller has to be able to tell the two apart.
  const understoodIntent = ['translate', 'multi-translate', 'lookup', 'detect', 'languages', 'help', 'greeting'].includes(understood.intent);
  const ok = understoodIntent && Boolean(understood.reply);
  if (!ok) {
    plan.push(step('interpret-failed', 'Interpret request', 'No local tool matches this command. Try “translate good morning to Tamil”, “detect नमस्ते”, “what is the Tamil word for water” or “which languages do you have”.', 'error'));
  }
  return {
    ok,
    agent: AGENT_BUILD,
    action: 'command',
    intent: understood.intent ?? 'unknown',
    answer: ok
      ? (understood.reply ?? 'The local workbench could not interpret the request.')
      : 'I could not run that as a task. Try “translate good morning to Tamil”, “detect नमस्ते”, “what is the Tamil word for water”, or “which languages do you have”.',
    result: translation ?? understood.lookup ?? understood.data ?? (translations.length ? translations : null),
    translation,
    translations: translations.length ? translations : null,
    summary: understood.summary ?? null,
    quality,
    plan,
  };
}

export function agentCapabilities() {
  return {
    name: AGENT_BUILD,
    mode: 'deterministic-local-agentic-workbench',
    ownership: 'first-party-code-and-project-data',
    externalModel: false,
    remoteTranslationApi: false,
    vendorSdk: false,
    tools: ['interpret-command', 'plan-task', 'translate', 'multi-target-translate', 'translate-to-all-stocked-packs', 'detect', 'lookup', 'languages', 'pack-inspect', 'verify-coverage'],
    limits: { textCharacters: MAX_AGENT_TEXT, batchTargets: MAX_AGENT_TARGETS },
  };
}

#!/usr/bin/env node
/**
 * scripts/translate.mjs — the system from a terminal, no server needed.
 *
 *   node scripts/translate.mjs "good morning" --to ta
 *   node scripts/translate.mjs "पानी" --to en
 *   node scripts/translate.mjs --ask "what is the Tamil word for water"
 *   node scripts/translate.mjs --languages
 */

import { translate, lookup } from '../src/translate/engine.js';
import { understand, catalogue } from '../src/translate/understand.js';
import { listLanguages } from '../src/languages/registry.js';

const argv = process.argv.slice(2);
const flag = (name) => {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? null : argv[index + 1];
};
const has = (name) => argv.includes(`--${name}`);

if (has('languages')) {
  const { languages, ...totals } = { ...catalogue() };
  console.log(`${languages} packs · ${totals.words} concepts · ${totals.phrases} phrases\n`);
  for (const language of listLanguages()) {
    const stats = language.stats;
    console.log(`  ${language.code}  ${language.name.padEnd(12)} ${String(stats.lexicon).padStart(3)} concepts  ${String(stats.phrases).padStart(2)} phrases  ${language.status}`);
  }
  process.exit(0);
}

if (has('ask')) {
  const answer = understand(flag('ask') ?? '');
  console.log(answer.reply);
  if (answer.translation?.unknown?.length) {
    console.log(`\nkept in source: ${answer.translation.unknown.map((word) => word.surface).join(', ')}`);
  }
  process.exit(0);
}

const text = flag('text') ?? argv.find((arg) => !arg.startsWith('--') && arg !== flag('to') && arg !== flag('from'));
const to = flag('to');

if (!text) {
  console.log('usage: node scripts/translate.mjs "text" --to <code> [--from <code>]');
  process.exit(1);
}

if (!to) {
  const result = lookup(text, {});
  if (!result.ok) {
    console.log(`"${text}" is not in any pack.`);
    process.exit(1);
  }
  console.log(`"${text}" — concept: ${result.concept ?? 'phrase'}`);
  for (const row of result.rows) console.log(`  ${row.code}  ${row.name.padEnd(12)} ${row.form}`);
  process.exit(0);
}

const result = translate(text, { to, from: flag('from') ?? 'auto' });
if (!result.ok) {
  console.error(result.error);
  process.exit(1);
}

console.log(`${result.source.name} → ${result.target.name}`);
console.log(`  ${result.output}`);
console.log(`  coverage ${Math.round(result.coverage * 100)}% (${result.translated}/${result.total})`);
if (result.unknown.length) console.log(`  kept in source: ${result.unknown.map((word) => word.surface).join(', ')}`);
for (const step of result.trace) console.log(`  · ${step.label}: ${step.detail}`);

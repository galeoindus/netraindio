/**
 * scripts/audit-coverage.mjs — what each pack can actually say, in one table.
 *
 * A pack that is "core" should carry the whole concept space, a copula and its case
 * markers. This prints the gaps rather than trusting the status label, so a
 * contributor can see exactly what is missing before opening a pull request.
 *
 *   node scripts/audit-coverage.mjs           # the table
 *   node scripts/audit-coverage.mjs --strict  # exit 1 when a core pack has a gap
 */

import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LANG_DIR = resolve(ROOT, 'languages');

const index = JSON.parse(await readFile(resolve(LANG_DIR, '_index.json'), 'utf8'));
const table = JSON.parse(await readFile(resolve(LANG_DIR, '_concepts.json'), 'utf8'));
const world = JSON.parse(await readFile(resolve(LANG_DIR, '_world.json'), 'utf8'));

// Match build-languages.mjs: world-language seeds live in _world.json.
for (const concept of table.concepts) {
  for (const [code, block] of Object.entries(world.languages)) {
    const form = block.forms?.[concept.id];
    if (form && !concept.forms[code]) concept.forms[code] = form;
  }
}
for (const [code, row] of Object.entries(world.languages)) {
  for (const [digit, form] of Object.entries(row.numbers ?? {})) {
    if (!table.numbers[digit]) table.numbers[digit] = {};
    if (!table.numbers[digit][code]) table.numbers[digit][code] = form;
  }
  for (const [english, form] of Object.entries(row.phrases ?? {})) {
    const phrase = table.phrases.find((item) => item.en === english);
    if (phrase && !phrase.forms[code]) phrase.forms[code] = form;
  }
}
const grammar = JSON.parse(await readFile(resolve(LANG_DIR, '_grammar.json'), 'utf8'));
const names = JSON.parse(await readFile(resolve(LANG_DIR, '_names.json'), 'utf8'));

const strict = process.argv.includes('--strict');
const total = table.concepts.length;
const coreIds = table.concepts.filter((concept) => (concept.tier ?? 'core') === 'core').map((concept) => concept.id);

const rows = index.languages.map((language) => {
  const concepts = table.concepts.filter((concept) => concept.forms[language.code] || language.code === 'en').length;
  const core = coreIds.filter((id) => language.code === 'en' || table.concepts.find((concept) => concept.id === id)?.forms[language.code]).length;
  const phrases = table.phrases.filter((phrase) => phrase.forms[language.code] || language.code === 'en').length;
  const numbers = Object.values(table.numbers).filter((row) => row[language.code] || language.code === 'en').length;
  const rule = grammar.languages[language.code];
  return {
    code: language.code,
    name: language.name,
    status: language.status,
    script: language.script,
    concepts,
    core,
    phrases,
    numbers,
    copula: rule ? (rule.copula === '' ? 'none' : rule.copula) : '—',
    markers: rule?.post ? Object.keys(rule.post).length : 0,
    names: Object.values(names.places).filter((row) => row.forms?.[language.code]).length,
  };
});

const pad = (value, width) => String(value).padEnd(width);
const right = (value, width) => String(value).padStart(width);

console.log(`${pad('code', 5)}${pad('language', 14)}${pad('status', 9)}${pad('script', 7)}${right('core', 7)}${right('all', 9)}${right('phrases', 8)}${right('numbers', 8)}${right('markers', 8)}  copula`);
for (const row of rows) {
  console.log(
    `${pad(row.code, 5)}${pad(row.name, 14)}${pad(row.status, 9)}${pad(row.script, 7)}` +
    `${right(`${row.core}/${coreIds.length}`, 7)}${right(`${row.concepts}/${total}`, 9)}${right(row.phrases, 8)}${right(row.numbers, 8)}${right(row.markers, 8)}  ${row.copula}`,
  );
}

const gaps = rows.filter((row) => row.status === 'core' && (row.core < coreIds.length || !row.markers));
console.log(`\n${rows.length} packs · ${names.people ? Object.keys(names.people).length : 0} names · ${Object.keys(names.places).length} places · grammar for ${Object.keys(grammar.languages).length}`);
if (gaps.length) {
  console.log(`core packs with a gap: ${gaps.map((row) => `${row.code} (${row.core}/${coreIds.length} core)`).join(', ')}`);
  if (strict) process.exit(1);
} else {
  console.log('every core pack carries the core concept set and its case markers');
}

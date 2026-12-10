/**
 * scripts/add-word.mjs — put one word into a pack without breaking the data.
 *
 * The six template packs (Dogri, Sindhi, Kashmiri, Manipuri, Bodo, Santali) have no
 * vocabulary because nobody has contributed any, not because the engine cannot hold
 * it. This is the shortest honest path for a speaker:
 *
 *   npm run add-word -- --lang doi --concept water --form पानी
 *   npm run add-word -- --lang sd --concept water --form پاڻي
 *   npm run add-word -- --list doi          # what the pack is still missing
 *
 * It refuses a form that is not in the script the language declares, refuses a concept
 * the table does not have, and writes to the table the build actually reads: the shared
 * concept table for an Indian language, the world table for a language outside India.
 * Nothing is regenerated behind your back — it prints the command to run next.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RANGES } from '../src/nlp/script.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LANG = resolve(ROOT, 'languages');

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : null;
};

const index = JSON.parse(await readFile(resolve(LANG, '_index.json'), 'utf8'));
const concepts = JSON.parse(await readFile(resolve(LANG, '_concepts.json'), 'utf8'));

const listIndex = args.indexOf('--list');
const code = flag('lang') ?? (listIndex >= 0 ? args[listIndex + 1] : null);
if (!code) {
  console.error('usage: npm run add-word -- --lang <code> --concept <id> --form <word>');
  console.error('       npm run add-word -- --list <code>');
  process.exit(2);
}

const meta = index.languages.find((language) => language.code === code);
if (!meta) {
  console.error(`no language "${code}" in languages/_index.json`);
  process.exit(2);
}

/** Which table does the build read this language's vocabulary from? */
const world = JSON.parse(await readFile(resolve(LANG, '_world.json'), 'utf8'));
const inWorld = Object.hasOwn(world.languages, code);
const tablePath = inWorld ? resolve(LANG, '_world.json') : resolve(LANG, '_concepts.json');

/** Every concept id, and the form the pack already has for it. */
const rows = concepts.concepts.map((row) => ({
  id: row.id,
  en: row.en,
  pos: row.pos,
  form: inWorld ? world.languages[code].forms?.[row.id] : row.forms?.[code],
}));

if (listIndex >= 0) {
  const missing = rows.filter((row) => !row.form);
  console.log(`${meta.name} (${code}) · ${meta.script} · ${rows.length - missing.length}/${rows.length} concepts`);
  if (!missing.length) console.log('nothing missing — the whole table is filled.');
  else console.log(missing.map((row) => row.id).join(' '));
  process.exit(0);
}

const conceptId = flag('concept');
const form = (flag('form') ?? '').trim();
if (!conceptId || !form) {
  console.error('both --concept and --form are required');
  process.exit(2);
}

const row = rows.find((entry) => entry.id === conceptId);
if (!row) {
  const near = rows.filter((entry) => entry.id.startsWith(conceptId.slice(0, 3))).slice(0, 8).map((entry) => entry.id);
  console.error(`no concept "${conceptId}".${near.length ? ` Did you mean: ${near.join(', ')}?` : ''}`);
  process.exit(2);
}

// The same rule the validator applies: a form must sit in the script its language
// declares. Catching it here means a contribution never reaches a red CI run.
const ranges = RANGES[meta.script];
if (!ranges) {
  console.error(`unknown script "${meta.script}" for ${code}`);
  process.exit(2);
}
const outside = [...form].filter((char) => {
  const cp = char.codePointAt(0);
  if (/\s|[-'’.]/.test(char)) return false;
  if (meta.script === 'Latn' && /[A-Za-z\u00C0-\u024F]/.test(char)) return false;
  return !ranges.some(([start, end]) => cp >= start && cp <= end);
});
if (outside.length) {
  console.error(`"${form}" is not written in ${meta.script}: ${outside.join(' ')}`);
  process.exit(1);
}

if (row.form) {
  console.log(`note: ${code} already has "${row.form}" for ${conceptId}; replacing it.`);
}

if (inWorld) {
  world.languages[code].forms ??= {};
  world.languages[code].forms[conceptId] = form;
  await writeFile(tablePath, `${JSON.stringify(world, null, 1)}\n`, 'utf8');
} else {
  const target = concepts.concepts.find((entry) => entry.id === conceptId);
  target.forms ??= {};
  target.forms[code] = form;
  await writeFile(tablePath, `${JSON.stringify(concepts, null, 2)}\n`, 'utf8');
}

const filled = rows.filter((entry) => entry.form).length + (row.form ? 0 : 1);
console.log(`${meta.name} · ${conceptId} = ${form} → ${inWorld ? '_world.json' : '_concepts.json'}`);
console.log(`coverage: ${filled}/${rows.length} concepts`);
console.log('next: npm run languages && npm run validate && npm test');

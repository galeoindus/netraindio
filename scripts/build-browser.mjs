/** Build a browser-native engine from the repository's own ESM modules. */
import { mkdir, rm, copyFile } from 'node:fs/promises';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = resolve(ROOT, 'src');
const OUTPUT = resolve(ROOT, 'public/engine');
const MODULES = [
  'nlp/script.js', 'nlp/text.js', 'nlp/translit.js', 'nlp/english.js', 'nlp/derive.js', 'nlp/identify.js', 'nlp/names.js',
  'languages/packs.generated.js', 'languages/names.generated.js', 'languages/grammar.generated.js', 'languages/morphology.generated.js', 'languages/registry.js',
  'translate/grammar.js', 'translate/morphology.js', 'translate/engine.js', 'translate/understand.js', 'agent/workbench.js',
];

await rm(OUTPUT, { recursive: true, force: true });
for (const modulePath of MODULES) {
  const source = resolve(SOURCE, modulePath);
  const destination = resolve(OUTPUT, modulePath);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
}

console.log(`browser engine ready: ${MODULES.length} first-party modules → ${relative(ROOT, OUTPUT)}/`);

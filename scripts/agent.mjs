#!/usr/bin/env node
/** Run the same local agent workbench used by the website. */
import { runAgent, agentCapabilities } from '../src/agent/workbench.js';

const args = process.argv.slice(2);
const request = { action: 'command' };
const commandParts = [];
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--action' && args[i + 1]) request.action = args[++i];
  else if (arg === '--from' && args[i + 1]) request.from = args[++i];
  else if (arg === '--to' && args[i + 1]) request.to = args[++i];
  else if (arg === '--text' && args[i + 1]) request.text = args[++i];
  else if (arg === '--term' && args[i + 1]) request.term = args[++i];
  else if (arg === '--code' && args[i + 1]) request.code = args[++i];
  else if (arg === '--help' || arg === '-h') {
    console.log(`Netraindio local agent workbench\n\nUsage:\n  npm run agent -- "translate good morning to Tamil"\n  npm run agent -- --action translate --text "good morning" --from en --to ta\n  npm run agent -- --action detect --text "नमस्ते"\n  npm run agent -- --action lookup --term water --to ta\n  npm run agent -- --action pack --code hi\n  npm run agent -- --action languages\n`);
    process.exit(0);
  } else commandParts.push(arg);
}
if (!request.text && commandParts.length) request.command = commandParts.join(' ');
if (request.action === 'command' && !request.command && request.text) request.command = request.text;

if (!request.command && !request.text && !request.term && !request.code && request.action === 'command') {
  console.log(JSON.stringify(agentCapabilities(), null, 2));
  process.exit(0);
}

const result = runAgent(request);
console.log(`Netraindio local agent · ${result.agent ?? agentCapabilities().name}`);
for (const step of result.plan ?? []) {
  const mark = step.status === 'error' ? '✗' : step.status === 'warning' ? '!' : '✓';
  console.log(`${mark} ${step.label}: ${step.detail}`);
}
if (result.answer) console.log(`\n${result.answer}`);
if (result.translation?.output) console.log(`\n${result.translation.output}`);
if (result.results?.length) {
  for (const row of result.results) {
    console.log(`\n${row.name ?? row.code}: ${row.result?.output ?? row.error ?? 'no output'}`);
    if (row.quality?.warnings?.length) console.log(`  Warnings: ${row.quality.warnings.join(' ')}`);
  }
}
// A detection or catalogue run has no answer sentence: print the fact, not the JSON.
if (result.action === 'detect' && result.result) {
  const guess = result.result;
  console.log(`\n${guess.name} (${guess.native}) · ${Math.round(guess.confidence * 100)}% · ${guess.method}${guess.needsConfirmation ? ' · needs confirmation' : ''}`);
}
if (result.error) console.error(`\nError: ${result.error}`);
if (!result.answer && !result.translation?.output && !result.results?.length && result.result && result.action !== 'detect') {
  console.log(JSON.stringify(result.result, null, 2));
}
if (!result.ok) process.exitCode = 1;

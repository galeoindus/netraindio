import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, agentCapabilities } from '../src/agent/workbench.js';

test('agent capabilities declare first-party offline tools', () => {
  const capabilities = agentCapabilities();
  assert.equal(capabilities.externalModel, false);
  assert.equal(capabilities.remoteTranslationApi, false);
  assert.equal(capabilities.vendorSdk, false);
  assert.ok(capabilities.tools.includes('translate'));
  assert.ok(capabilities.tools.includes('verify-coverage'));
});

test('agent translates through the local engine and returns an execution plan', () => {
  const result = runAgent({ action: 'translate', text: 'water', from: 'en', to: 'ta' });
  assert.equal(result.ok, true);
  assert.equal(result.results[0].result.output, 'தண்ணீர்');
  assert.ok(result.plan.some((item) => item.id === 'verify-ta'));
});

test('agent warns when a template language has no vocabulary', () => {
  const result = runAgent({ action: 'translate', text: 'water', from: 'en', to: 'ks' });
  assert.equal(result.ok, true);
  assert.equal(result.results[0].quality.isTemplate, true);
  assert.equal(result.results[0].quality.passed, false);
  assert.ok(result.results[0].quality.warnings.length > 0);
});

test('agent runs natural-language commands using the project tools', () => {
  const result = runAgent({ action: 'command', command: 'say thank you in Tamil' });
  assert.equal(result.ok, true);
  assert.equal(result.intent, 'translate');
  assert.match(result.answer, /நன்றி/);
  assert.ok(Array.isArray(result.plan));
  assert.ok(result.plan.some((item) => item.id === 'verify-result'));
  assert.equal(result.quality.coveragePercent, 100);
});


test('agent plans and verifies every result in a multi-language request', () => {
  const result = runAgent({ action: 'command', command: 'translate water to Hindi and Tamil and Bengali' });
  assert.equal(result.ok, true);
  assert.equal(result.intent, 'multi-translate');
  assert.deepEqual(result.translations.map((row) => row.code), ['hi', 'ta', 'bn']);
  assert.ok(result.plan.some((item) => item.id === 'verify-hi'));
  assert.ok(result.plan.some((item) => item.id === 'verify-ta'));
  assert.ok(result.plan.some((item) => item.id === 'verify-bn'));
  assert.equal(result.summary.completed, 3);
});

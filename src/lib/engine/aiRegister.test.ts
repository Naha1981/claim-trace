import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AI_REGISTER, AI_CONTROLS, AI_TRAINING, openItems } from './aiRegister';

const inventory = JSON.parse(fs.readFileSync('docs/delivery/ai-call-inventory.json', 'utf8')) as { counts: Record<string, number> } & Record<string, unknown>;

test('every kind of AI call in the inventory is described in the governance register', () => {
  const covered = new Set(AI_REGISTER.flatMap((u) => u.kinds));
  for (const kind of Object.keys(inventory.counts)) assert.ok(covered.has(kind), `AI register does not describe inventory kind "${kind}"`);
  assert.ok(covered.has('rules_engine'), 'the rules engine is listed even though it is not a model');
  assert.ok(AI_REGISTER.every((u) => u.who_decides.length > 0 && u.checks.length > 0));
});

test('governance wording stays honest', () => {
  const all = JSON.stringify([AI_REGISTER, AI_CONTROLS, AI_TRAINING, openItems(inventory)]);
  assert.doesNotMatch(all, /tamper-proof|fraudster|guarantee|certified liveness detection|fully automated/i);
  assert.match(all, /tamper-evident/i);
  assert.ok(openItems(inventory).some((t) => /liveness/i.test(t)), 'liveness is listed as not scored');
  assert.ok(AI_REGISTER.find((u) => u.id === 'dev-qa')?.in_product === false);
});

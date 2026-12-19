import assert from 'node:assert/strict';
import { test } from 'node:test';
import { caseProgress } from './caseProgress';

const STEPS = [{ id: 'identity', label: 'Identity & death' }, { id: 'relationships', label: 'Relationships' }, { id: 'audit', label: 'Audit history' }];

test('a context tab is not a step and points to where the checks start', () => {
  const p = caseProgress(STEPS, 'overview', new Set());
  assert.equal(p.position, 0);
  assert.equal(p.opened, 0);
  assert.deepEqual(p.outstanding, ['Identity & death', 'Relationships', 'Audit history']);
  assert.match(p.line, /^Context, not a step\. The checks start at Identity & death\. 0 of 3 opened\./);
});

test('the open tab counts as opened and the rest are listed in order', () => {
  const p = caseProgress(STEPS, 'relationships', new Set(['overview']));
  assert.equal(p.position, 2);
  assert.equal(p.opened, 1);
  assert.deepEqual(p.outstanding, ['Identity & death', 'Audit history']);
  assert.match(p.line, /^Step 2 of 3: Relationships\. 1 of 3 opened\. Not opened yet: Identity & death, Audit history\.$/);
});

test('all opened never claims the checks passed', () => {
  const p = caseProgress(STEPS, 'audit', new Set(['identity', 'relationships']));
  assert.equal(p.outstanding.length, 0);
  assert.match(p.line, /Every step opened\. Opening a tab is not the same as clearing it\./);
});

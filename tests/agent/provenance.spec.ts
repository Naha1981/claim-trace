import test from 'node:test';
import assert from 'node:assert/strict';
import { replyProvenance } from '../../src/lib/agent/provenance';
import { roomHistory, type RoomMessage } from '../../src/lib/agent/groupRoom';

test('replies are labelled AI only when a model produced them', () => {
  assert.equal(replyProvenance({ provider: 'OpenRouter', model: 'meta/llama-3.3-70b' }).kind, 'ai');
  assert.match(replyProvenance({ provider: 'OpenRouter', model: 'meta/llama-3.3-70b' }).label, /^AI draft for human review · OpenRouter · meta\/llama-3.3-70b/);
  assert.equal(replyProvenance({ provider: 'Sample stub (test run, no live model)', model: 'deterministic-sample' }).kind, 'sample');
  assert.equal(replyProvenance({ source: 'sample' }).kind, 'sample');
  assert.equal(replyProvenance({}).kind, 'sample', 'unknown origin is never shown as AI');
  assert.equal(replyProvenance({ provider: 'Deterministic NahaShield Engine', model: 'claims-rules-v1' }).kind, 'rules');
  assert.equal(replyProvenance({ provider: 'ClaimTrace local rules', model: 'layout-rules-v1' }).label, 'Rules engine · layout-rules-v1 · no AI model');
});

test('group room sends recent history, colleagues included, sample replies excluded', () => {
  const at = '2026-12-08T00:00:00Z';
  const msgs: RoomMessage[] = [
    { author: 'manager', text: 'Q1', at, source: 'manager' },
    { author: 'agent', agentName: 'Fraud analyst', text: 'A1', at, source: 'api' },
    { author: 'agent', agentName: 'Claims assessor', text: 'canned', at, source: 'sample' },
    { author: 'manager', text: 'Q2', at, source: 'manager' },
  ];
  assert.deepEqual(roomHistory(msgs), [
    { role: 'user', text: 'Q1' },
    { role: 'assistant', text: '[Fraud analyst] A1' },
    { role: 'user', text: 'Q2' },
  ]);
  const many = Array.from({ length: 20 }, (_, i): RoomMessage => ({ author: 'manager', text: 'q' + i, at, source: 'manager' }));
  assert.equal(roomHistory(many).length, 6); assert.equal(roomHistory(many)[5].text, 'q19');
});

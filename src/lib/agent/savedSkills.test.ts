import test from 'node:test';
import assert from 'node:assert/strict';
import { intentKey, recordTask, saveSkill, loadSkills, findSkill, markRun, deleteSkill, skillSteps } from './savedSkills.ts';

function mem() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; }

test('same task matches despite case, punctuation, order and filler', () => {
  assert.equal(intentKey('What should a reviewer check on SYN-CASE-01?'), intentKey('what reviewer should check on syn-case-01'));
  assert.notEqual(intentKey('check the unsigned form'), intentKey('check the payment history'));
});

test('first ask is not a repeat, second identical ask is', () => {
  const s = mem();
  assert.equal(recordTask('Check unsigned form on SYN-CASE-01', ['A', 'B'], s), false);
  assert.equal(recordTask('check unsigned form on syn-case-01!', ['B', 'A'], s), true);
  assert.equal(recordTask('Check the payment history for SYN-CASE-02', ['A', 'B'], s), false);
});

test('save, list, find, count runs, delete; duplicates are not stacked', () => {
  const s = mem();
  const k = saveSkill('Unsigned form check', 'Check unsigned form on SYN-CASE-01', ['A', 'B'], s);
  assert.equal(loadSkills(s).length, 1);
  assert.equal(saveSkill('Other name', 'check unsigned form on syn-case-01', ['B', 'A'], s).id, k.id);
  assert.equal(loadSkills(s).length, 1);
  assert.equal(findSkill('Check unsigned form on SYN-CASE-01', ['A', 'B'], s)?.id, k.id);
  markRun(k.id, s); markRun(k.id, s);
  assert.equal(loadSkills(s)[0].runs, 2);
  assert.throws(() => saveSkill('  ', 'x y z', ['A'], s), /SKILL_NAME_REQUIRED/);
  assert.throws(() => saveSkill('n', 'x y z', [], s), /SKILL_NEEDS_AGENTS/);
  deleteSkill(k.id, s);
  assert.equal(loadSkills(s).length, 0);
});

test('steps list the exact question and every specialist', () => {
  const st = skillSteps({ agents: ['A', 'B'], question: 'Q one two' });
  assert.match(st[0], /Q one two/);
  assert.equal(st.length, 4);
});

test('corrupt storage does not throw', () => {
  const bad = { getItem: () => '{not json', setItem: () => { throw Error('full'); }, removeItem: () => {} };
  assert.deepEqual(loadSkills(bad), []);
  assert.equal(recordTask('check unsigned form', ['A'], bad), false);
});

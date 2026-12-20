// Phase 2 F-30: the welcome card follows the claims really in the workspace.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { firstRunSummary } from './FirstRunChecklist';

test('with claims loaded the card does not say "It is empty" and ticks the load step', () => {
  const s = firstRunSummary(14);
  assert.equal(s.loaded, true);
  assert.ok(!/empty/i.test(s.intro));
  assert.match(s.intro, /14 claims/);
  assert.match(s.loadLine, /14 claims in your workspace/);
  assert.equal(firstRunSummary(1).intro.includes('1 claim and'), true, 'singular');
});

test('a new, empty workspace still gets the two steps', () => {
  for (const n of [0, -1, Number.NaN]) {
    const s = firstRunSummary(n);
    assert.equal(s.loaded, false);
    assert.match(s.intro, /It is empty/);
  }
});

test('the home page no longer renders the welcome card, so the lights come first', () => {
  // His rule: the traffic lights the second he opens the app and nothing else.
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  assert.doesNotMatch(app, /<FirstRunChecklist/);
  assert.doesNotMatch(fs.readFileSync('src/components/app/StandaloneRoutes.tsx', 'utf8'), /<FirstRunChecklist/);
});

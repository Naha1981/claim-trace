import test from 'node:test';
import assert from 'node:assert/strict';
import { onboardingDoneKey, isOnboardingDone } from '../../components/FirstRunChecklist';

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => (m.has(k) ? m.get(k)! : null), setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}

test('onboarding dismissal is remembered per user, not globally', () => {
  const s = memStore();
  assert.equal(isOnboardingDone('user_a', s), false, 'new user sees the checklist');
  s.setItem(onboardingDoneKey('user_a'), '1');
  assert.equal(isOnboardingDone('user_a', s), true, 'dismissed for user_a');
  assert.equal(isOnboardingDone('user_b', s), false, 'another user still sees it');
});

test('onboarding keys are scoped and safe for any user id', () => {
  assert.equal(onboardingDoneKey('u123'), 'ct-onboarding-done:u123');
  assert.ok(!onboardingDoneKey('').includes('undefined'));
});

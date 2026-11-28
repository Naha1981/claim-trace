// Chat-driven browser task intent tests.
// Proves: fetch wording maps to the right scopes, portal-only asks default to
// the claims register, unrelated chat proposes nothing, order is stable.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { detectBrowserTask } from '../../src/lib/agent/taskIntent';

describe('browser task intent', () => {
  it('maps "fetch the claims register from the portal" to the claims scope', () => {
    const i = detectBrowserTask('Please fetch the claims register from the portal');
    assert.ok(i);
    assert.deepEqual(i.scopeIds, ['claims']);
    assert.equal(i.portalId, 'practice-valley-mutual');
  });

  it('captures both scopes in mention order without duplicates', () => {
    const i = detectBrowserTask('log in and pull the payments and the claims register too');
    assert.ok(i);
    assert.deepEqual(i.scopeIds, ['claims', 'payments']);
  });

  it('defaults a bare portal ask to the claims register', () => {
    const i = detectBrowserTask('go to the portal and check it');
    assert.ok(i);
    assert.deepEqual(i.scopeIds, ['claims']);
  });

  it('proposes nothing for ordinary chat', () => {
    assert.equal(detectBrowserTask('What should a human reviewer check on SYN-CASE-01?'), null);
    assert.equal(detectBrowserTask('Explain the SLA clock please'), null);
  });
});

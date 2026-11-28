// Open-ended web task plan tests.
// Proves: a chat ask with a URL becomes a pre-declared read-only step list;
// submit-type asks are flagged and stay read-only; non-web asks and unsafe
// hosts propose nothing.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { planWebTask } from '../../src/lib/agent/webTask';

describe('open-ended web task plan', () => {
  it('plans a read-only step list from a URL ask', () => {
    const p = planWebTask('Go to https://example.com/aarp and check what it says about waiting periods');
    assert.ok(p);
    assert.equal(p.url, 'https://example.com/aarp');
    assert.equal(p.readOnly, true);
    assert.deepEqual(p.steps.map((s) => s.action), ['open', 'read', 'extract']);
    assert.equal(p.blockedNote, undefined);
  });

  it('flags submit-type asks and keeps the plan read-only', () => {
    const p = planWebTask('Open https://example.com/form and fill in the claim form');
    assert.ok(p);
    assert.match(p.blockedNote || '', /read-only/);
    assert.ok(p.steps.every((s) => ['open', 'read', 'extract'].includes(s.action)));
  });

  it('upgrades http to https', () => {
    const p = planWebTask('Read http://example.com/page please');
    assert.equal(p?.url, 'https://example.com/page');
  });

  it('proposes nothing without a URL or without a web ask', () => {
    assert.equal(planWebTask('What is a waiting period?'), null);
    assert.equal(planWebTask('https://example.com'), null);
  });

  it('refuses localhost and raw IP hosts', () => {
    assert.equal(planWebTask('Open http://localhost:8080/admin and read it'), null);
    assert.equal(planWebTask('Open http://127.0.0.1/x and read it'), null);
  });
});

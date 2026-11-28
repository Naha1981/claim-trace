// General agent task planner tests.
// Proves: multi-intent asks decompose into ordered visible steps; fill steps
// carry their own approval; refused asks throw; plain questions plan nothing;
// limits always travel with the plan.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { planAgentTask, AGENT_LIMITS } from '../../src/lib/agent/agentTask';

describe('general agent task planner', () => {
  it('plans a portal fetch with declared steps and limits', () => {
    const p = planAgentTask('fetch the claims register from the portal');
    assert.ok(p);
    assert.equal(p.steps[0].kind, 'fetch');
    assert.deepEqual(p.limits, AGENT_LIMITS);
  });

  it('plans a read task from a URL ask', () => {
    const p = planAgentTask('Go to https://example.com/x and read what it says');
    assert.ok(p);
    assert.ok(p.steps.every((s) => s.kind === 'read'));
    assert.equal(p.steps.length, 3);
  });

  it('marks the fill step as needing its own approval', () => {
    const p = planAgentTask('fill the call-back form on the practice portal');
    assert.ok(p);
    const fill = p.steps.find((s) => s.kind === 'fill');
    assert.ok(fill);
    assert.equal(fill.needsOwnApproval, true);
    assert.match(fill.summary, /STOP before Submit/);
  });

  it('refuses payment/login/banking/card form asks', () => {
    assert.throws(() => planAgentTask('fill the payment form on the portal'), /FORM_FILL_REFUSED/);
  });

  it('plans nothing for plain questions', () => {
    assert.equal(planAgentTask('What is a waiting period in funeral insurance?'), null);
  });
});

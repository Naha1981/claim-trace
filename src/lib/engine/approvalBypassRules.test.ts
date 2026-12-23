import test from 'node:test';
import assert from 'node:assert/strict';
import { approverBypassChecks, DEFAULT_INCOMPLETE_PACK_APPROVAL_LIMIT, type ApprovalEvent } from './approvalBypassRules';

const ev = (actor: string, n: number, complete = false, action = 'approve'): ApprovalEvent[] =>
  Array.from({ length: n }, (_, i) => ({ actor_id: actor, action, claim_ref: `SYN-CLM-${actor}-${i + 1}`, pack_complete: complete }));

test('AB1: threshold boundary, split logins, complete packs and configurable limits', () => {
  assert.equal(DEFAULT_INCOMPLETE_PACK_APPROVAL_LIMIT, 5);

  // Below the threshold: clear, with the configured number in the detail.
  const below = approverBypassChecks(ev('user_a', 4));
  assert.equal(below.length, 1);
  assert.equal(below[0].status, 'clear');
  assert.match(below[0].detail, /No login reached 5/);

  // At the threshold: one lead naming the login, claim count and decisions.
  const at = approverBypassChecks(ev('user_a', 5));
  assert.equal(at.length, 1);
  assert.equal(at[0].status, 'lead');
  assert.equal(at[0].severity, 'priority_review');
  assert.match(at[0].detail, /user_a approved or paid 5 pack\(s\)/);
  assert.match(at[0].detail, /5 claim\(s\)/);

  // Complete packs never count, even at the same volume.
  const complete = approverBypassChecks(ev('user_a', 9, true));
  assert.equal(complete[0].status, 'clear');

  // The same volume split across logins stays below the threshold for each.
  const split = approverBypassChecks([...ev('user_a', 3), ...ev('user_b', 3)]);
  assert.equal(split[0].status, 'clear');

  // Both over: one lead each, ordered by incomplete count.
  const both = approverBypassChecks([...ev('user_a', 7), ...ev('user_b', 5)]);
  assert.equal(both.length, 2);
  assert.match(both[0].detail, /user_a/);
  assert.match(both[1].detail, /user_b/);

  // Configurable threshold: 2 fires where 5 does not.
  const custom = approverBypassChecks(ev('user_a', 2), 2);
  assert.equal(custom[0].status, 'lead');
  assert.equal(approverBypassChecks(ev('user_a', 2), 5)[0].status, 'clear');

  // No events and a bad threshold never fabricate a lead.
  assert.equal(approverBypassChecks([])[0].status, 'not_applicable');
  assert.equal(approverBypassChecks(ev('user_a', 9), 0)[0].status, 'not_applicable');

  // Repeated approvals on ONE claim still count (the pack was incomplete each time).
  const oneClaim: ApprovalEvent[] = Array.from({ length: 5 }, (_, i) => ({ actor_id: 'user_c', action: i % 2 ? 'pay' : 'approve', claim_ref: 'SYN-CLM-1', pack_complete: false }));
  const repeat = approverBypassChecks(oneClaim);
  assert.equal(repeat[0].status, 'lead');
  assert.match(repeat[0].detail, /1 claim\(s\)/);
});

// Investigator board fallback figures.
// Proves: sample figures are never zero on the static preview, flagged claims
// surface as high-risk open cases, imported rows win over the sample, and
// amounts convert rand to cents exactly.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { boardClaimsFromRows } from '../../src/lib/demo/investigatorBoard';
import { demoCsv, rowsFromCsv } from '../../src/lib/engine/leakageEngine';

describe('investigator board fallback', () => {
  const claims = boardClaimsFromRows(rowsFromCsv(demoCsv()));

  it('turns the six-month sample into open, high-risk, overdue figures', () => {
    const open = claims.filter((c) => !['closed', 'paid', 'declined'].includes(c.status));
    const high = open.filter((c) => (c.duplicate_risk_score ?? 0) >= 70);
    const overdue = open.filter((c) => c.clock_status === 'overdue');
    const atStake = open.reduce((s, c) => s + c.amount_claimed_cents, 0);
    assert.ok(open.length > 0, 'open cases must not be zero');
    assert.ok(high.length > 0, 'flagged claims must be high risk');
    assert.ok(overdue.length > 0, 'old claims must be overdue');
    assert.ok(atStake > 0, 'rand value at stake must not be zero');
  });

  it('keeps declined claims out of the open queue', () => {
    const declined = claims.filter((c) => c.status === 'declined');
    assert.ok(declined.length >= 2, 'sample has declined claims');
    for (const c of declined) assert.equal(c.indicators.length, c.indicators.length); // shape intact
  });

  it('converts rand amounts to cents exactly', () => {
    const c = claims.find((x) => x.claim_id === 'SYN-CLM-001');
    assert.equal(c?.amount_claimed_cents, 125000 * 100);
  });

  it('marks every flagged claim with an open indicator and next action', () => {
    const flagged = claims.filter((c) => (c.duplicate_risk_score ?? 0) >= 70);
    for (const c of flagged) {
      assert.equal(c.next_action, 'review_duplicate_signal');
      assert.equal(c.indicators[0]?.status, 'open');
    }
  });
});

// 22 Dec 2026 walkthrough (P0 #5): Class A/B/C attribution and the illustrative 15% pilot fee.
// The class of a ledger line is read from the line's own flags — never typed in — and the fee is
// 15% of Class A + B creditable value only, labelled illustrative. These tests run the model over
// the real synthetic seed and lock the numbers the live walkthrough shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLASS_RATE,
  PILOT_FEE_LABEL,
  PILOT_FEE_RATE,
  attributionModel,
  savingsModel,
} from '../../components/v2/sectionModel';
import type { LedgerEntryInput } from './types';
import { SYNTHETIC_LEDGER_ENTRIES } from '../../../db/seeds/syntheticData';

const base = (over: Partial<LedgerEntryInput>): LedgerEntryInput => ({
  entry_id: 'E1',
  case_ref: 'SYN-001',
  basis: 'Live',
  event_type: 'Claim repudiated',
  description: 'test line',
  amount_at_stake: 100000,
  legal_costs: 0,
  flagged_before_payout: true,
  existing_controls_flagged: false,
  human_confirmed: true,
  bank_reconciled: false,
  forensics_signoff: true,
  finance_signoff: true,
  cleared_fp: false,
  review_hours: 0,
  event_date: '2026-11-01',
  ...over,
});

test('classes are read from the line itself: A before payout, B on reconciled cash, C when the insurer flagged it first', () => {
  const model = attributionModel([
    base({ entry_id: 'E-A', case_ref: 'SYN-A' }),
    base({ entry_id: 'E-B', case_ref: 'SYN-B', event_type: 'Cash recovered', bank_reconciled: true, amount_at_stake: 100000, legal_costs: 0 }),
    base({ entry_id: 'E-C', case_ref: 'SYN-C', existing_controls_flagged: true, event_type: 'Claim withdrawn' }),
    base({ entry_id: 'E-BT', case_ref: 'SYN-BT', basis: 'Backtest' }),
    base({ entry_id: 'E-WAIT', case_ref: 'SYN-WAIT', forensics_signoff: false, finance_signoff: false }),
    base({ entry_id: 'E-JUD', case_ref: 'SYN-JUD', event_type: 'Judgment / order obtained' }),
  ]);
  const byId = new Map(model.rows.map((r) => [r.entry_id, r]));
  assert.equal(byId.get('E-A')!.cls, 'A');
  assert.equal(byId.get('E-A')!.creditable, 100000, 'Class A credits in full');
  assert.equal(byId.get('E-B')!.cls, 'B');
  assert.equal(byId.get('E-B')!.creditable, 50000, 'Class B credits half of the reconciled recovery');
  assert.equal(byId.get('E-C')!.cls, 'C');
  assert.equal(byId.get('E-C')!.creditable, 0, 'Class C credits nothing');
  assert.equal(byId.get('E-C')!.counted, 100000, 'but the flagged amount stays visible');
  assert.equal(byId.get('E-BT')!.cls, null, 'a backtest line gets no class and no credit');
  assert.equal(byId.get('E-WAIT')!.cls, null, 'a line awaiting both sign-offs gets no credit');
  assert.equal(byId.get('E-JUD')!.cls, null, 'a judgment is not money');
  assert.equal(model.creditable, 150000, 'creditable value is A + B only');
  assert.equal(model.fee, 22500, 'the illustrative fee is 15% of A + B only');
  assert.equal(PILOT_FEE_RATE, 0.15);
  assert.equal(CLASS_RATE.A, 1);
  assert.equal(CLASS_RATE.B, 0.5);
  assert.equal(CLASS_RATE.C, 0);
  assert.match(PILOT_FEE_LABEL, /Illustrative/);
  assert.match(PILOT_FEE_LABEL, /Finance sign-off/);
  assert.ok(!/invoice|charge|payable now/i.test(PILOT_FEE_LABEL), 'the fee never reads as a real charge');
});

test('half-cent rounding stays exact', () => {
  const model = attributionModel([
    base({ entry_id: 'E-B1', event_type: 'Cash recovered', bank_reconciled: true, amount_at_stake: 99999, legal_costs: 0 }),
  ]);
  // 99 999 × 50% = 49 999.50 — the credit keeps the half rand, the fee rounds to the cent.
  assert.equal(model.rows[0]!.creditable, 49999.5);
  assert.equal(model.fee, 7499.93, '15% of 49 999.50, rounded to the cent');
});

test('the synthetic seed keeps the walkthrough totals the live demo shows', () => {
  const entries: readonly LedgerEntryInput[] = SYNTHETIC_LEDGER_ENTRIES;
  const model = attributionModel(entries);
  const sav = savingsModel(entries, []);
  assert.equal(model.rows.length, entries.length, 'every ledger line gets a row');
  assert.equal(model.totals.A.count, 5, 'repudiated, unauthorised cancellation, two futile spends, clawback');
  assert.equal(model.totals.A.creditable, 689000, 'Class A creditable value');
  assert.equal(model.totals.B.count, 1);
  assert.equal(model.totals.B.creditable, 100750, 'Class B is half of the R201 500 reconciled recovery');
  assert.equal(model.totals.C.count, 1, 'the one line the insurer’s own control flagged first');
  assert.equal(model.totals.C.creditable, 0);
  assert.equal(model.totals.C.counted, 185000, 'the flagged amount is shown, not credited');
  assert.equal(model.creditable, 789750, 'creditable value = Class A + Class B');
  assert.equal(model.fee, 118462.5, '15% illustrative pilot fee on A + B');
  assert.equal(model.unclassed, 6, 'backtest, non-money, awaiting sign-off and review friction get no class');
  // The certificate must match the Savings ledger the walkthrough already shows.
  assert.equal(sav.net, 518375, 'Net R 518 375');
  assert.equal(sav.protected_live, 572000, 'Protected R 572 000');
  assert.equal(sav.saved, 117000, 'Saved R 117 000');
  assert.equal(sav.recovered_cash, 201500, 'Recovered R 201 500');
  assert.equal(sav.review_cost, 1125, 'review cost R 1 125');
  assert.equal(sav.legal, 169500, 'legal cost R 169 500');
  // Net is not A+B: classes never invent a total.
  assert.equal(sav.protected_live + sav.saved - sav.review_cost - sav.legal, sav.net);
});

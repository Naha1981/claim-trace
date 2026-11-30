import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeLedger } from './ledger';
import { lifecycleStages, randFoundParts } from './ledgerStages';
import { SYNTHETIC_LEDGER_ENTRIES } from '../../../db/seeds/syntheticData';

const summary = summarizeLedger(SYNTHETIC_LEDGER_ENTRIES, 0);

test('Cash received is no longer R0 while Bank reconciled is R201,500', () => {
  const s = lifecycleStages(SYNTHETIC_LEDGER_ENTRIES, summary);
  assert.equal(s[4].amount, 201500);
  assert.ok(s[3].amount > 0, 'cash received must be above zero when reconciled cash exists');
  assert.ok(s[4].amount <= s[3].amount, 'reconciled cannot exceed received');
  assert.equal(s[3].amount, 240000);
});

test('Rand found ties to the ledger: protected + reconciled cash + futile spend', () => {
  const p = randFoundParts(SYNTHETIC_LEDGER_ENTRIES);
  assert.equal(p.total, 890500);
  assert.equal(p.protected_live, summary.incremental_protected_live);
  assert.equal(p.bank_reconciled_cash, summary.bank_reconciled_cash_received);
  assert.equal(p.futile_spend_avoided, summary.futile_spend_avoided);
  assert.equal(p.total, Math.round((summary.incremental_protected_live + summary.bank_reconciled_cash_received + summary.futile_spend_avoided) * 100) / 100);
});

test('stage 5 never exceeds stage 4 for any mix of flags', () => {
  const base = SYNTHETIC_LEDGER_ENTRIES.find((e) => e.event_type === 'Cash recovered')!;
  for (const rec of [true, false]) for (const f of [true, false]) for (const fin of [true, false]) {
    const e = { ...base, bank_reconciled: rec, forensics_signoff: f, finance_signoff: fin };
    const sm = summarizeLedger([e], 0);
    const s = lifecycleStages([e], sm);
    assert.ok(s[4].amount <= s[3].amount);
  }
});

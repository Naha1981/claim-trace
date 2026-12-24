import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';
import { resetSavingsStore } from './savingsLedger';

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore();
  resetSavingsStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
const FIN = { 'x-nahashield-demo-role': 'finance' };
const FIN2 = { 'x-nahashield-demo-role': 'finance', 'x-nahashield-demo-user': 'usr_second_finance' };
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = FIN) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `sl-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('P1-7: class rules, finance confirm + receipt, reversal, double-count guard, statement freeze hash, tenant-safe', () => withServer(async () => {
  // Class A: 100% credit, 15% fee. R75,000 saved -> credited 7_500_000, fee 1_125_000.
  const a = await call('POST', '/v1/savings-ledger', { kind: 'saving', savings_class: 'A', gross_cents: 7_500_000, description: 'Case CLM-2026-00887 funeral claim amount saved' });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.credited_cents, 7_500_000);
  assert.equal(a.body.fee_cents, 1_125_000);
  assert.equal(a.body.status, 'proposed');
  // Class B: 50% credit, fee 15% of credited (7.5% of gross), note attached (D7).
  const b = await call('POST', '/v1/savings-ledger', { kind: 'saving', savings_class: 'B', gross_cents: 4_000_000, description: 'Class B sample saving' });
  assert.equal(b.body.credited_cents, 2_000_000);
  assert.equal(b.body.fee_cents, 300_000);
  assert.match(b.body.class_b_fee_note, /D7/);
  // Class C/D credit 0.
  const c = await call('POST', '/v1/savings-ledger', { kind: 'saving', savings_class: 'C', gross_cents: 1_000_000, description: 'Class C sample' });
  assert.equal(c.body.credited_cents, 0);
  assert.equal(c.body.fee_cents, 0);
  // Protected money: full credit, zero fee.
  const p = await call('POST', '/v1/savings-ledger', { kind: 'protected', gross_cents: 7_500_000, description: 'Case CLM-2026-00887 protected payout' });
  assert.equal(p.body.credited_cents, 7_500_000);
  assert.equal(p.body.fee_cents, 0);
  // Double-count guard: same saving again -> 409.
  const dup = await call('POST', '/v1/savings-ledger', { kind: 'saving', savings_class: 'A', gross_cents: 7_500_000, description: 'Case CLM-2026-00887 funeral claim amount saved' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'DUPLICATE_SAVING');
  // Phase 2 F-06: the proposer cannot confirm their own saving.
  const self = await call('POST', `/v1/savings-ledger/${a.body.entry_id}/confirm`);
  assert.equal(self.status, 409);
  assert.equal(self.body.error.code, 'SECOND_PERSON_REQUIRED');
  // Confirm requires finance (a second finance person); receipt carries a sha256.
  const conf = await call('POST', `/v1/savings-ledger/${a.body.entry_id}/confirm`, undefined, FIN2);
  assert.equal(conf.status, 200, JSON.stringify(conf.body));
  assert.equal(conf.body.status, 'confirmed');
  assert.match(conf.body.receipt.sha256, /^[0-9a-f]{64}$/);
  assert.ok(conf.body.confirmed_by);
  // Reverse keeps the record.
  const rev = await call('POST', `/v1/savings-ledger/${c.body.entry_id}/reverse`, { reason: 'Booked in error' });
  assert.equal(rev.body.status, 'reversed');
  // Statement + freeze.
  const st = await call('POST', '/v1/savings-ledger/statements/build', { month: new Date().toISOString().slice(0, 7) });
  assert.equal(st.status, 200, JSON.stringify(st.body));
  assert.equal(st.body.totals.entries, 1); // only confirmed class A
  assert.equal(st.body.totals.fee_cents, 1_125_000);
  assert.ok(st.body.executive_summary.headline && st.body.board_pack.class_breakdown.class_A);
  const frz = await call('POST', `/v1/savings-ledger/statements/${st.body.statement_id}/freeze`);
  assert.equal(frz.body.status, 'frozen');
  assert.match(frz.body.frozen_hash, /^[0-9a-f]{64}$/);
  // Tenant isolation.
  const other = { 'x-tenant-id': 'ten_other', 'x-nahashield-demo-role': 'finance' };
  assert.equal((await call('GET', '/v1/savings-ledger', undefined, other)).body.items.length, 0);
  assert.equal((await call('POST', `/v1/savings-ledger/${a.body.entry_id}/confirm`, {}, other)).status, 404);
}));

// Phase 2 F-07: rewording a saving does not make it a new one.
test('the same saving on the same claim cannot be booked twice by changing its description', () => withServer(async () => {
  const first = await call('POST', '/v1/savings-ledger', { claim_id: 'clm_syn_1', kind: 'saving', savings_class: 'A', gross_cents: 1_850_000, description: 'Waiting-period decline upheld' });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const reworded = await call('POST', '/v1/savings-ledger', { claim_id: 'clm_syn_1', kind: 'saving', savings_class: 'A', gross_cents: 1_850_000, description: 'Same claim, different words' });
  assert.equal(reworded.status, 409);
  assert.equal(reworded.body.error.code, 'DUPLICATE_SAVING');
  const ledger = await call('GET', '/v1/savings-ledger');
  assert.equal(ledger.body.items.length, 1, 'one saving, one entry');
  const otherClaim = await call('POST', '/v1/savings-ledger', { claim_id: 'clm_syn_2', kind: 'saving', savings_class: 'A', gross_cents: 1_850_000, description: 'Waiting-period decline upheld' });
  assert.equal(otherClaim.status, 201, 'a different claim is a different saving');
}));

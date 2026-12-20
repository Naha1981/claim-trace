import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { VerificationStore, verificationCostRoutes } from './verificationCosts';
import { bookPolicy } from '../src/lib/engine/verificationBook';
import { saIdChecksumValid } from '../src/lib/engine/docForensics';
import { syntheticValidSaId } from '../src/lib/engine/syntheticSaId';

const VALID_ID = syntheticValidSaId('600101500908'); // check digit computed; no valid ID stored
const tmpDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-verif-')), 'v.sqlite');

async function server(file = tmpDb(), now = () => new Date('2026-12-08T09:00:00Z'), env: NodeJS.ProcessEnv = {}) {
  const store = new VerificationStore(file);
  const app = express(); app.use(express.json({ limit: '4mb' }));
  app.use('/v', verificationCostRoutes({ store, workspace: () => 'ten_test', actor: (q) => ({ role: (q.header('x-role') || 'head_of_forensics') as never, userId: q.header('x-user') || 'usr_investigator' }), now, env }));
  const s = app.listen(0); await new Promise((r) => s.once('listening', r));
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}/v`;
  const call = async (method: string, url: string, body?: unknown, role = 'head_of_forensics') => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-role': role }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text(), headers: r.headers };
  };
  return { store, call, close: () => s.close(), file };
}

const claim = (over: Record<string, unknown> = {}) => ({ workflow: 'claim_check', id_number: VALID_ID, request_ref: 'CLM-2026-00887:death', reason_code: 'CLAIM_DEATH_CONFIRMATION', claim_ref: 'CLM-2026-00887', live_claim: true, ...over });

test('a lookup is keyed before submission, charged once, and a replay never reaches the provider again', async () => {
  const t = await server();
  try {
    assert.equal(saIdChecksumValid(VALID_ID), true);
    const first = await t.call('POST', '/lookups', claim());
    assert.equal(first.status, 200); assert.equal(first.body.status, 'completed'); assert.equal(first.body.fee_cents, 1000);
    assert.equal(first.body.decision.tier, 'realtime');
    const again = await t.call('POST', '/lookups', claim());
    assert.equal(again.body.replayed, true); assert.equal(again.body.fee_cents, 0);
    const led = await t.call('GET', '/ledger');
    assert.deepEqual(led.body.rows.map((r: { event: string }) => r.event).reverse(), ['recorded', 'charged', 'idempotent_replay']);
    assert.equal(led.body.chain.ok, true);
    assert(!JSON.stringify(led.body).includes(VALID_ID), 'the plain ID number is never returned');
    assert(!fs.readFileSync(t.file).includes(Buffer.from(VALID_ID)), 'the plain ID number is never written to the database');
  } finally { t.close(); }
});

test('purpose limitation, ID checksum and duplicate guard stop spend before a provider is called', async () => {
  const t = await server();
  try {
    assert.equal((await t.call('POST', '/lookups', claim({ reason_code: 'BOOK_SWEEP_ALIVE_STATUS' }))).body.code, 'PURPOSE_MISMATCH');
    const bad = await t.call('POST', '/lookups', claim({ id_number: '6001015009088', request_ref: 'r-bad' }));
    assert.equal(bad.body.status, 'blocked_invalid_id'); assert.equal(bad.body.fee_cents, 0);
    await t.call('POST', '/lookups', claim({ request_ref: 'r-1' }));
    const dup = await t.call('POST', '/lookups', claim({ request_ref: 'r-2' }));
    assert.equal(dup.body.status, 'blocked_duplicate');
    const o = (await t.call('GET', '/overview')).body;
    assert.equal(o.metrics.invalid_ids_stopped, 1); assert.equal(o.metrics.duplicates_avoided, 1);
    assert.equal(o.savings.by_lever.invalid_id, 1000); assert.equal(o.savings.by_lever.dedupe, 1000);
  } finally { t.close(); }
});

test('an uncertain timeout must be status-checked before retry; received means billed once', async () => {
  const t = await server();
  try {
    const u = await t.call('POST', '/lookups', claim({ request_ref: 'r-to', simulate: 'timeout_received', live_claim: false }));
    assert.equal(u.body.status, 'uncertain');
    const blind = await t.call('POST', `/lookups/${u.body.request_key}/retry`);
    assert.equal(blind.status, 409); assert.equal(blind.body.code, 'STATUS_CHECK_FIRST');
    const chk = await t.call('POST', `/lookups/${u.body.request_key}/status-check`);
    assert.equal(chk.body.status, 'completed'); assert.match(chk.body.message, /billed once/);
    const lost = await t.call('POST', '/lookups', claim({ id_number: bookPolicy(3).id_number, request_ref: 'r-lost', simulate: 'timeout_lost' }));
    const chk2 = await t.call('POST', `/lookups/${lost.body.request_key}/status-check`);
    assert.equal(chk2.body.status, 'not_received');
    const retry = await t.call('POST', `/lookups/${lost.body.request_key}/retry`);
    assert.equal(retry.body.status, 'completed');
    const charged = (await t.call('GET', '/ledger')).body.rows.filter((r: { event: string }) => r.event === 'charged');
    assert.equal(charged.length, 2, 'each request charged exactly once');
    assert.equal((await t.call('GET', '/overview')).body.metrics.duplicate_submissions_prevented, 1);
  } finally { t.close(); }
});

test('book sweep: death field only at batch price, re-running the month replays, hits go to review queues', async () => {
  const t = await server();
  try {
    const s = (await t.call('POST', '/sweeps', { portfolio: 'funeral', size: 600 })).body;
    assert.equal(s.candidates, 600); assert(s.charged > 590);
    assert.equal(s.cost_cents, s.charged * 100); assert.equal(s.baseline_cents, s.charged * 900);
    assert(s.hits > 0); assert.equal(s.queues.premium_after_death + s.queues.claims_review + s.queues.beneficiary_tracing, s.hits);
    const again = (await t.call('POST', '/sweeps', { portfolio: 'funeral', size: 600 })).body;
    assert.equal(again.charged, 0); assert.equal(again.replayed + again.invalid, 600, 'the same month is never billed twice');
    const q = (await t.call('GET', '/queue')).body.items;
    assert.equal(q.length, s.hits);
    assert.equal((await t.call('POST', `/queue/${q[0].item_id}/decision`, { decision: 'confirmed', note: 'ok' })).body.code, 'NOTE_REQUIRED');
    assert.equal((await t.call('POST', `/queue/${q[0].item_id}/decision`, { decision: 'confirmed', note: 'Death notice matched' }, 'finance_cfo')).status, 403);
    assert.equal((await t.call('POST', `/queue/${q[0].item_id}/decision`, { decision: 'confirmed', note: 'Death notice matched' })).body.status, 'confirmed');
    const o = (await t.call('GET', '/overview')).body;
    assert.equal(o.deceased.confirmed, 1); assert(o.coverage.swept > 0); assert.equal(o.metrics.batch_share_pct, 100);
    assert.equal(o.savings.by_lever.field_minimisation, s.charged * 800);
  } finally { t.close(); }
});

test('Finance reconciles a sample invoice: double billing is flagged, verified savings need paid matches', async () => {
  const t = await server();
  try {
    await t.call('POST', '/sweeps', { portfolio: 'funeral', size: 200 });
    await t.call('POST', '/lookups', claim({ request_ref: 'r-rt' }));
    const csv = (await t.call('GET', '/invoices/sample')).body as string;
    assert.match(csv, /^invoice_ref,provider_id,batch_ref,inputs_billed,amount_rands,payment_ref/);
    assert.equal((await t.call('POST', '/invoices', { csv })).status, 403, 'only Finance imports invoices');
    const rec = await t.call('POST', '/invoices', { csv }, 'finance_cfo');
    assert.equal(rec.status, 200);
    const statuses = rec.body.matches.map((m: { status: string }) => m.status);
    assert(statuses.includes('possible_double_billing')); assert(statuses.includes('matched'));
    assert.equal((await t.call('POST', '/invoices', { csv }, 'finance_cfo')).body.code, 'INVOICE_ALREADY_IMPORTED');
    const o = (await t.call('GET', '/overview')).body;
    assert(o.savings.verified_cents > 0 && o.savings.verified_cents <= o.savings.estimated_cents);
    assert(rec.body.matches.some((m: { paid: boolean }) => !m.paid), 'the flagged line is unpaid and excluded');
    assert.equal(o.invoices.flagged, 1);
  } finally { t.close(); }
});

test('rate card, shadow mode, result reuse and role gates', async () => {
  const t = await server();
  try {
    const rate = { provider_id: 'intermediary_a', tier: 'batch', per_request_cents: 0, per_field_cents: 60, effective_from: '2026-12-01', contract_ref: 'MSA-A-2026' };
    assert.equal((await t.call('POST', '/rate-card', rate)).status, 403);
    assert.equal((await t.call('POST', '/rate-card', { ...rate, contract_ref: '' }, 'finance_cfo')).body.code, 'CONTRACT_REF_REQUIRED');
    assert.equal((await t.call('POST', '/rate-card', rate, 'finance_cfo')).status, 200);
    const prev = (await t.call('POST', '/route-preview', { workflow: 'book_sweep' })).body;
    assert.equal(prev.provider_id, 'intermediary_a'); assert.equal(prev.cost_cents, 60);

    assert.equal((await t.call('POST', '/settings', { pilot_mode: 'shadow' })).status, 403);
    assert.equal((await t.call('POST', '/settings', { pilot_mode: 'shadow' }, 'compliance_dpo')).body.settings.pilot_mode, 'shadow');
    const sh = await t.call('POST', '/lookups', claim({ workflow: 'book_sweep', reason_code: 'BOOK_SWEEP_ALIVE_STATUS', request_ref: 'sh-1', live_claim: false }));
    assert.equal(sh.body.fee_cents, 900, 'shadow runs the old pattern');
    let o = (await t.call('GET', '/overview')).body;
    assert.equal(o.savings.estimated_cents, 0); assert.equal(o.savings.shadow_would_save_cents, 840);
    await t.call('POST', '/settings', { pilot_mode: 'active' }, 'finance_cfo');

    assert.equal((await t.call('POST', '/settings', { result_reuse: { enabled: true, attestation: 'short', contract_ref: 'X' } }, 'compliance_dpo')).body.code, 'ATTESTATION_REQUIRED');
    await t.call('POST', '/settings', { result_reuse: { enabled: true, attestation: 'Contract clause 7.2 and DHA rules permit 30-day reuse', contract_ref: 'MSA-A-2026' } }, 'compliance_dpo');
    const other = bookPolicy(11).id_number; assert(saIdChecksumValid(other));
    const full = await t.call('POST', '/lookups', claim({ id_number: other, request_ref: 'reuse-1', live_claim: true }));
    assert.equal(full.body.status, 'completed');
    // A different workflow whose fields are covered by the earlier result: reused, not charged.
    const reused = await t.call('POST', '/lookups', claim({ id_number: other, workflow: 'book_sweep', reason_code: 'BOOK_SWEEP_ALIVE_STATUS', request_ref: 'reuse-2', live_claim: false }));
    assert.equal(reused.body.status, 'reused'); assert.equal(reused.body.fee_cents, 0);
    assert.equal(reused.body.result.death_status, full.body.result.death_status);
    await t.call('POST', '/settings', { result_reuse: { enabled: false } }, 'compliance_dpo');
    const off = await t.call('POST', '/lookups', claim({ id_number: other, workflow: 'book_sweep', reason_code: 'BOOK_SWEEP_ALIVE_STATUS', request_ref: 'reuse-3', live_claim: false }));
    assert.equal(off.body.status, 'completed', 'reuse is off by default and once switched off');
    o = (await t.call('GET', '/overview')).body;
    assert.equal(o.chain.ok, true);
  } finally { t.close(); }
});

test('ledger rows cannot be edited or deleted, and the PDF statement downloads', async () => {
  const t = await server();
  try {
    await t.call('POST', '/lookups', claim());
    assert.throws(() => t.store.db.exec("UPDATE ledger SET event='charged'"), /LEDGER_APPEND_ONLY/);
    assert.throws(() => t.store.db.exec('DELETE FROM ledger'), /LEDGER_APPEND_ONLY/);
    const pdf = await t.call('GET', '/report.pdf');
    assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.match(String(pdf.body).slice(0, 5), /%PDF-/);
  } finally { t.close(); }
});

test('a restart keeps the ledger, requests and hashing key, so replays still replay', async () => {
  const file = tmpDb();
  let t = await server(file); await t.call('POST', '/lookups', claim()); t.close(); t.store.db.close();
  t = await server(file);
  try { assert.equal((await t.call('POST', '/lookups', claim())).body.replayed, true); }
  finally { t.close(); }
});


test('simulated verification-cost workflows are unavailable for insurer data',async()=>{const t=await server(tmpDb(),()=>new Date('2026-12-08T09:00:00Z'),{CLAIMTRACE_DATA_MODE:'insurer'});try{const r=await t.call('GET','/config');assert.equal(r.status,503);assert.equal(r.body.code,'NOT_CONNECTED');assert.equal(r.body.mode,'not_connected')}finally{t.close()}});

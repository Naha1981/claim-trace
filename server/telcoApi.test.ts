import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { telcoApiRoutes, resetTelcoStore } from './telcoApi';
import { simulatedTelcoAdapter, telecomCommand } from '../src/lib/engine/telecomRisk';

// P1-2 (Test 2): SIM/RICA checks generalised to any claim, simulated and
// labelled, data gaps honest, innocent explanations always present, no
// automatic adverse action, audited, tenant-scoped.

let base = '';
async function withServer(fn: () => Promise<void>, env: NodeJS.ProcessEnv = {}) {
  resetTelcoStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', telcoApiRoutes(env));
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}

let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'content-type': 'application/json', 'idempotency-key': `telco-${++k}`, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b, h);
const get = (p: string, h?: Record<string, string>) => call('GET', p, undefined, h);

test('engine generalised: adapter accepts any numeric suffix, command any claim ref', () => {
  assert.equal(simulatedTelcoAdapter('0042').external_verified, false);
  assert.equal(simulatedTelcoAdapter('0000').swap.mode, 'Unavailable');
  assert.equal(simulatedTelcoAdapter('0009').office_line, true);
  assert.throws(() => simulatedTelcoAdapter('+27821234567'));
  assert.equal(telecomCommand('head_of_forensics', 'Draft CLM-2026-00421').claim_id, 'CLM-2026-00421');
  assert.throws(() => telecomCommand('head_of_forensics', 'Check real claim'));
});

test('sim-swap check: simulated + labelled, windows reported, proposals not actions', () => withServer(async () => {
  const r = await post('/v1/telco/sim-swap-check', { claim_id: 'CLM-2026-0012' }); // 0012 % 7 != 0... deterministic fixture
  assert.equal(r.status, 200);
  assert.equal(r.body.adapter, 'simulated');
  assert.ok(r.body.banner.includes('SIMULATED'));
  assert.equal(r.body.automatic_adverse_action, false);
  if (r.body.status === 'data_gap') {
    assert.ok(r.body.reason);
  } else {
    assert.ok(typeof r.body.swap_recency_hours === 'number');
    assert.ok('within_72h_of_bank_change' in r.body.windows);
    assert.ok('sim_age_under_30d' in r.body.windows);
    assert.ok(r.body.risk.band);
    assert.ok(r.body.proposals_note.includes('nothing'));
  }
  assert.ok(r.body.innocent_explanations.length >= 2);
  assert.ok(!JSON.stringify({ ...r.body, banner: '' }).match(/fraudster|guilty|scammer/i));
}));

test('data-gap claim (suffix 0000) returns data_gap, never a clean pass', () => withServer(async () => {
  const r = await post('/v1/telco/sim-swap-check', { claim_id: 'CLM-2026-0000' });
  assert.equal(r.body.status, 'data_gap');
  assert.ok(r.body.reason.includes('unavailable'));
  const rica = await post('/v1/telco/rica-check', { claim_id: 'CLM-2026-0000' });
  assert.equal(rica.body.status, 'data_gap');
}));

test('rica, number-history, otp-hijack, callback-safety all answer with innocent explanations', () => withServer(async () => {
  const claim = 'CLM-2026-0015';
  const rica = await post('/v1/telco/rica-check', { claim_id: claim });
  assert.ok(['simulated', 'data_gap'].includes(rica.body.status));
  assert.ok(rica.body.innocent_explanations.length >= 2);
  const hist = await post('/v1/telco/number-history', { claim_id: claim });
  assert.ok('three_or_more_in_90d' in hist.body);
  const otp = await post('/v1/telco/otp-hijack-check', { claim_id: claim });
  assert.ok('pattern_present' in otp.body);
  assert.equal(otp.body.automatic_adverse_action, false);
  const cb = await post('/v1/telco/callback-safety', { claim_id: claim, callback_number: '0825551234' });
  assert.ok('callback_matches_registered_number' in cb.body);
  const noInput = await post('/v1/telco/callback-safety', { claim_id: claim });
  assert.equal(noInput.status, 400);
}));

test('every check writes an audit event and a stored report; tenant-scoped', () => withServer(async () => {
  await post('/v1/telco/sim-swap-check', { claim_id: 'CLM-2026-0021' });
  await post('/v1/telco/rica-check', { claim_id: 'CLM-2026-0021' });
  const list = await get('/v1/claims/CLM-2026-0021/telco-reports');
  assert.equal(list.body.items.length, 2);
  const audit = await get('/v1/telco/audit');
  assert.ok(audit.body.items.filter((a: { action: string }) => a.action.startsWith('telco.')).length >= 2);
  const other = await get('/v1/claims/CLM-2026-0021/telco-reports', { 'x-tenant-id': 'ten_other' });
  assert.equal(other.body.items.length, 0, 'cross-tenant readback is empty');
}));


test('SIM/RICA sample adapter refuses insurer mode and never returns a synthetic answer',()=>withServer(async()=>{const r=await post('/v1/telco/sim-swap-check',{claim_id:'CLM-2026-0012'});assert.equal(r.status,503);assert.equal(r.body.code,'NOT_CONNECTED');assert.equal(r.body.mode,'not_connected')},{CLAIMTRACE_DATA_MODE:'insurer'}));

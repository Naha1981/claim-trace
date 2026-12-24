// Intake storage through the real routes: per-row results, visible errors, the row limit,
// the typed-in claim, tenant from the signed-in user only, and no savings credit for uploads.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { MAX_STORED_ROWS, uploadStoreRoutes, type StoreLike } from './uploadStore';
import { isUploadPlaceholder } from './store';
import { lifecycleStages } from '../src/lib/engine/ledgerStages';
import { summarizeLedger } from '../src/lib/engine/ledger';
import { SYNTHETIC_LEDGER_ENTRIES } from '../db/seeds/syntheticData';
import type { ClaimPreviewRecord, LedgerEntryInput } from '../src/lib/engine/types';

/** One store per tenant, like the signed-in workspace isolation in server.ts. */
function stores() {
  const by = new Map<string, { claims: ClaimPreviewRecord[]; ledger: LedgerEntryInput[] }>();
  const of = (t: string) => { if (!by.has(t)) by.set(t, { claims: [], ledger: [] }); return by.get(t)!; };
  let current = '';
  const store: StoreLike = {
    getSnapshot: () => ({ claims_preview: of(current).claims, ledger_entries: of(current).ledger }),
    addUploadedClaims: async (p) => { of(current).claims.push(...p.claims); of(current).ledger.push(...p.ledger); },
  };
  return { of, store, use: (t: string) => { current = t; } };
}

async function app(loginOn = true) {
  const s = stores();
  const a = express();
  a.use(express.json({ limit: '8mb' }));
  // Stand-in for the sign-in middleware: the user (and tenant) is attached by the server, never read from the body.
  a.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (typeof role === 'string') {
      const tenant = String(req.headers['x-test-tenant']);
      (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: tenant, user_id: 'usr_' + tenant, email: `admin@${tenant}.test` } };
      s.use(tenant);
    }
    next();
  });
  a.use('/api/intake', uploadStoreRoutes(() => s.store, () => loginOn));
  const server = a.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/intake`;
  return { s, base, close: () => server.close() };
}
const H = (tenant = 'ten_a', role = 'insurer_admin') => ({ 'x-test-role': role, 'x-test-tenant': tenant });
const csv = (name: string, text: string, tenant = 'ten_a', role = 'insurer_admin') =>
  ({ method: 'POST', headers: { ...H(tenant, role), 'content-type': 'text/csv', 'x-file-name': encodeURIComponent(name) }, body: text });

test('a raw CSV upload stores the claim and returns one line per row with a plain reason', async () => {
  const t = await app();
  try {
    const r = await fetch(`${t.base}/store-file`, csv('qa.csv', 'claim_ref,policy_ref,amount_zar,claim_date\nQA-CLM-001,POL-1,"R45,000",2026-11-02\nQA-CLM-002,POL-2,abc,2026-11-03\n,POL-3,10,2026-11-04\n'));
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.equal(j.stored, 1);
    assert.deepEqual(j.rows.map((x: { row: number; status: string }) => [x.row, x.status]), [[2, 'saved'], [3, 'skipped'], [4, 'skipped']]);
    assert.match(j.rows[1].reason, /not a number/);
    assert.match(j.rows[2].reason, /No claim reference/);
    assert.ok(j.columns_mapped.some((c: { from: string; to: string }) => c.from === 'amount_zar' && c.to === 'amount_zar'), 'column mapping is returned');
    assert.equal(t.s.of('ten_a').claims[0].claim_amount, 45000);
  } finally { t.close(); }
});

test('step 3: a future date of death goes to the exceptions log; a past one is stored on the claim', async () => {
  const t = await app();
  try {
    const r = await fetch(`${t.base}/store-file`, csv('dod.csv', 'claim_ref,amount_zar,claim_date,date_of_death\nQA-DOD-OK,45000,2026-11-20,2026-11-01\nQA-DOD-FUTURE,45000,2026-11-20,2099-12-31\n'));
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.equal(j.stored, 1);
    const skipped = j.rows.find((x: { status: string }) => x.status === 'skipped');
    assert.equal(skipped.claim_ref, 'QA-DOD-FUTURE', 'the exceptions log names the claim');
    assert.match(skipped.reason, /Date of death 2099-12-31 is in the future/);
    assert.ok(j.columns_mapped.some((c: { to: string }) => c.to === 'date_of_death'), 'date of death mapped as its own column');
    assert.equal(t.s.of('ten_a').claims[0].routing_source?.date_of_death, '2026-11-01');
    assert.equal(t.s.of('ten_a').claims[0].routing_source?.claim_date, '2026-11-20');
  } finally { t.close(); }
});

test('uploaded claims never count in savings or value-protected figures', async () => {
  const t = await app();
  try {
    await fetch(`${t.base}/store-file`, csv('qa.csv', 'claim_ref,amount_zar\nQA-CLM-001,45000\nQA-CLM-005,90000\n'));
    const ledger = t.s.of('ten_a').ledger;
    assert.equal(ledger.length, 0);
    const base = SYNTHETIC_LEDGER_ENTRIES;
    const withUpload = [...ledger, ...base];
    assert.deepEqual(lifecycleStages(withUpload, summarizeLedger(withUpload, 0)), lifecycleStages(base, summarizeLedger(base, 0)), '"Potentially protected" must not grow when a claim is uploaded');
  } finally { t.close(); }
});

test('placeholder ledger rows written by older upload builds are hidden from every figure', () => {
  const old: LedgerEntryInput = { entry_id: 'UPL-QA-CLM-001', case_ref: 'QA-CLM-001', basis: 'Live', event_type: 'Claim repudiated', description: 'Uploaded sample claim.', amount_at_stake: 45000, legal_costs: 0, flagged_before_payout: true, existing_controls_flagged: false, human_confirmed: false, bank_reconciled: false, forensics_signoff: false, finance_signoff: false, cleared_fp: false, review_hours: 0, event_date: '2026-11-02' };
  assert.equal(isUploadPlaceholder(old), true);
  assert.equal(isUploadPlaceholder({ ...old, human_confirmed: true }), false, 'a row a person decided is kept');
  assert.equal(isUploadPlaceholder({ ...old, entry_id: 'LED-1' }), false);
  assert.ok(SYNTHETIC_LEDGER_ENTRIES.every((e) => !isUploadPlaceholder(e)), 'seeded rows are untouched');
});

test('bad files are visible errors with a plain message and nothing is added', async () => {
  const t = await app();
  try {
    const cases: Array<[RequestInit, number, RegExp]> = [
      [csv('empty.csv', ''), 400, /empty/],
      [csv('notes.txt', 'hello'), 415, /not a file type/],
      [csv('headers.csv', 'claim_ref,amount_zar\n'), 422, /no claim rows/],
      [csv('odd.csv', 'colour,size\nred,big\n'), 422, /No claim reference column/],
    ];
    for (const [init, status, msg] of cases) {
      const r = await fetch(`${t.base}/store-file`, init);
      const j = await r.json();
      assert.equal(r.status, status, JSON.stringify(j));
      assert.match(j.error, msg);
    }
    assert.equal(t.s.of('ten_a').claims.length, 0);
  } finally { t.close(); }
});

test(`more than ${MAX_STORED_ROWS} rows is refused with the count and how to fix it; 501 rows is fine`, async () => {
  const t = await app();
  try {
    const body = (n: number, p: string) => 'claim_ref,amount_zar\n' + Array.from({ length: n }, (_, i) => `${p}-${i + 1},1000`).join('\n') + '\n';
    const ok = await fetch(`${t.base}/store-file`, csv('501.csv', body(501, 'QA-501')));
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).stored, 501);
    const big = await fetch(`${t.base}/store-file`, csv('big.csv', body(MAX_STORED_ROWS + 1, 'QA-BIG')));
    const j = await big.json();
    assert.equal(big.status, 413);
    assert.match(j.error, /Split the file/);
    assert.equal(j.rows_found, MAX_STORED_ROWS + 1);
    assert.equal(t.s.of('ten_a').claims.length, 501);
  } finally { t.close(); }
});

test('add a claim by hand uses the same checks and storage, and refuses duplicates and bad amounts', async () => {
  const t = await app();
  try {
    const post = (body: unknown, tenant = 'ten_a', role = 'insurer_admin') => fetch(`${t.base}/add-claim`, { method: 'POST', headers: { ...H(tenant, role), 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const r = await post({ claim_ref: 'QA-CLM-010', amount_zar: 'R45,000', policy_ref: 'POL-10', claim_date: '2026-11-05' });
    assert.equal(r.status, 201);
    assert.equal(t.s.of('ten_a').claims[0].claim_amount, 45000);
    const dup = await post({ claim_ref: 'QA-CLM-010', amount_zar: '1' });
    assert.equal(dup.status, 409);
    assert.match((await dup.json()).error, /Already in your queue/);
    const bad = await post({ claim_ref: 'QA-CLM-011', amount_zar: 'lots' });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /not a number/);
    assert.equal((await post({ amount_zar: '1' })).status, 400);
    assert.equal((await post({ claim_ref: 'QA-CLM-012', amount_zar: '1' }, 'ten_a', 'executive')).status, 403);
  } finally { t.close(); }
});

test('the tenant comes from the signed-in user only: a body or header tenant is ignored', async () => {
  const t = await app();
  try {
    const r = await fetch(`${t.base}/add-claim`, { method: 'POST', headers: { ...H('ten_a'), 'content-type': 'application/json', 'x-tenant-id': 'ten_b' }, body: JSON.stringify({ claim_ref: 'QA-ISO-1', amount_zar: '100', tenant_id: 'ten_b' }) });
    assert.equal(r.status, 201);
    assert.equal(t.s.of('ten_a').claims.length, 1);
    assert.equal(t.s.of('ten_b').claims.length, 0);
    // The same claim number in another organisation is a separate claim.
    const b = await fetch(`${t.base}/add-claim`, { method: 'POST', headers: { ...H('ten_b'), 'content-type': 'application/json' }, body: JSON.stringify({ claim_ref: 'QA-ISO-1', amount_zar: '100' }) });
    assert.equal(b.status, 201);
  } finally { t.close(); }
});

test('signed out, or sign-in switched off, is refused with a plain reason', async () => {
  const t = await app();
  try {
    const r = await fetch(`${t.base}/store-file`, { method: 'POST', headers: { 'content-type': 'text/csv', 'x-file-name': 'a.csv' }, body: 'claim_ref\nX\n' });
    assert.equal(r.status, 401);
    assert.match((await r.json()).error, /Sign in/);
  } finally { t.close(); }
  const off = await app(false);
  try {
    const r = await fetch(`${off.base}/add-claim`, { method: 'POST', headers: { ...H(), 'content-type': 'application/json' }, body: JSON.stringify({ claim_ref: 'X1', amount_zar: '1' }) });
    assert.equal(r.status, 403);
    assert.match((await r.json()).error, /sign-in is off/);
  } finally { off.close(); }
});

// Pre-ship torture test (14 Dec 2026): a file named '../../../etc/passwd.csv' was stored and echoed
// with its folder parts. The name is only ever text, but it now keeps the file name alone.
test('a path-like file name is stored as the bare file name', async () => {
  const t = await app();
  try {
    for (const name of ['../../../etc/claims.csv', '..\\..\\windows\\claims.csv']) {
      const r = await fetch(`${t.base}/store-file`, csv(name, `claim_ref,amount_zar\nPATH-${name.length}-1,1000\n`));
      const j = await r.json();
      assert.equal(r.status, 200, JSON.stringify(j));
      assert.equal(j.file_name, 'claims.csv');
    }
  } finally { t.close(); }
});

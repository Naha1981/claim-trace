import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import ExcelJS from 'exceljs';
import { requireAuth, signToken } from './auth';
import type { SpecRole } from './rbacMatrix';
import { lookbackLabRoutes, tooBigMessage, REAL_DATA_BLOCKED } from './lookbackLab';
import { runLabJob } from './lookbackLabJob';
import { buildSizedBook, labCsv } from '../src/lib/engine/patternLab';

// Six-month check routes: real-data gate, sign-in and roles, upload -> column
// list -> scan on a worker thread, saved mappings, and the synthetic demos.

const env = { NAHASHIELD_AUTH_SECRET: 'lookback-test-secret-0123456789abcdef', CLAIMTRACE_DATA_MODE: 'synthetic', LOOKBACK_MAX_UPLOAD_MB: '2' } as NodeJS.ProcessEnv;
const tok = (tenant_id: string, role: string) => 'Bearer ' + signToken({ user_id: `usr_${role}_${tenant_id}`, email: `${role}@${tenant_id}.test`, role: role as SpecRole, tenant_id }, env.NAHASHIELD_AUTH_SECRET!);
const INV = tok('ten_la', 'investigator');
const INV_B = tok('ten_lb', 'investigator');
const EXEC = tok('ten_la', 'executive');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-lookback-'));
let base = '';
let insurerBase = '';
let unknownBase = '';
let server: ReturnType<express.Express['listen']>;

before(() => {
  const app = express();
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 10_000, standardHeaders: 'draft-8', legacyHeaders: false }), requireAuth(env));
  app.use('/api/lookback', lookbackLabRoutes({ loginOn: () => true, mappingFile: path.join(dir, 'maps.json'), env }));
  app.use('/api/insurer-host', lookbackLabRoutes({ loginOn: () => true, mappingFile: path.join(dir, 'maps2.json'), env: { ...env, CLAIMTRACE_DATA_MODE: 'insurer' } }));
  app.use('/api/unknown-host', lookbackLabRoutes({ loginOn: () => true, mappingFile: path.join(dir, 'maps3.json'), env: { ...env, CLAIMTRACE_DATA_MODE: 'live' } }));
  server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}/api/lookback`;
  insurerBase = `http://127.0.0.1:${port}/api/insurer-host`;
  unknownBase = `http://127.0.0.1:${port}/api/unknown-host`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = async (url: string, init: RequestInit = {}, auth = INV) => {
  const r = await fetch(url, { ...init, headers: { authorization: auth, ...(init.headers ?? {}) } });
  return { status: r.status, body: await r.json().catch(() => ({})) as Record<string, any> };
};
async function waitDone(id: string, auth = INV) {
  for (let i = 0; i < 600; i++) {
    const j = await call(`${base}/jobs/${id}`, {}, auth);
    if (j.body.state === 'done' || j.body.state === 'failed') return j.body;
    await new Promise((res) => setTimeout(res, 100));
  }
  throw new Error('job did not finish');
}

test('an unknown data mode refuses every look-back route, before sign-in is even checked', async () => {
  for (const [method, p] of [['POST', '/files'], ['POST', '/blind'], ['GET', '/mappings/liberty'], ['GET', '/sample-file?claims=5000']] as const) {
    const r = await call(unknownBase + p, { method });
    assert.equal(r.status, 503, p);
    assert.equal(r.body.code, 'REAL_DATA_BLOCKED');
    assert.equal(r.body.error, REAL_DATA_BLOCKED);
  }
});

test('an insurer-data host runs the look-back on its own files, and still needs sign-in and a reading role', async () => {
  assert.equal((await fetch(`${insurerBase}/blind`, { method: 'POST' })).status, 401);
  assert.equal((await call(`${insurerBase}/blind`, { method: 'POST' }, EXEC)).status, 403);
  const up = await call(`${insurerBase}/files`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'own-book.csv' }, body: labCsv(buildSizedBook({ claims: 3000 })) });
  assert.equal(up.status, 202, JSON.stringify(up.body));
});

test('sign-in and a reading role are required', async () => {
  assert.equal((await fetch(`${base}/blind`, { method: 'POST' })).status, 401);
  assert.equal((await call(`${base}/blind`, { method: 'POST' }, EXEC)).status, 403);
});

test('upload a CSV: column list with suggestions, then a scan with the confirmed mapping', async () => {
  const book = buildSizedBook({ claims: 3000 });
  const csv = labCsv(book).replace(/^claim_ref,policy_ref/, 'Claim No,PolNum');
  const up = await call(`${base}/files`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'synthetic.csv' }, body: csv });
  assert.equal(up.status, 202);
  const inspected = await waitDone(up.body.id);
  assert.equal(inspected.state, 'done', inspected.error);
  assert.equal(inspected.result.rows, 3000);
  const suggested = inspected.result.suggested as Array<{ column: string; header: string | null; how: string }>;
  assert.equal(suggested.find((m) => m.column === 'claim_ref')!.header, 'Claim No');
  assert.equal(suggested.find((m) => m.column === 'policy_ref')!.header, 'PolNum');
  // The person drops the bank account, phone and e-mail columns: rule d must skip, with the reason.
  const mapping = Object.fromEntries(suggested.filter((m) => m.header && !['bank_account', 'phone', 'email'].includes(m.column)).map((m) => [m.column, m.header]));
  const sc = await call(`${base}/jobs/${up.body.id}/scan`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mapping }) });
  assert.equal(sc.status, 202);
  const done = await waitDone(sc.body.id);
  assert.equal(done.state, 'done', done.error);
  assert.equal(done.result.summary.claims_scanned, 3000);
  const d = done.result.network.rules.find((x: { rule: string }) => x.rule === 'd');
  assert.equal(d.state, 'skipped');
  assert.match(done.result.skipped.find((x: { rule: string }) => x.rule === 'd').text, /^Rule d \(shared bank account, phone or e-mail\) skipped: no bank account, phone or e-mail column found\.$/);
  assert.ok(done.result.network.leads.length > 0);
  assert.equal(done.result.network.thresholds, 'illustrative');
  // Another account cannot read the job.
  assert.equal((await call(`${base}/jobs/${sc.body.id}`, {}, INV_B)).status, 404);
});

test('a scan with no claim number column is refused in plain English', async () => {
  const up = await call(`${base}/files`, { method: 'POST', headers: { 'x-file-name': 'a.csv' }, body: 'Claim No,Doctor\nC1,Dr A\n' });
  await waitDone(up.body.id);
  const sc = await call(`${base}/jobs/${up.body.id}/scan`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mapping: { doctor: 'Doctor' } }) });
  assert.equal(sc.status, 400);
  assert.match(sc.body.error, /claim number/);
});

test('too big, wrong type and broken files get plain messages, never a crash', async () => {
  const big = 'x'.repeat(2 * 1024 * 1024 + 10);
  const r = await call(`${base}/files`, { method: 'POST', headers: { 'x-file-name': 'big.csv' }, body: big });
  assert.equal(r.status, 413);
  assert.match(r.body.error, /Split it into two files by date/);
  assert.match(tooBigMessage(80 * 1048576, 50 * 1048576), /This file is 80 MB\. The most one upload can take is 50 MB/);
  assert.equal((await call(`${base}/files`, { method: 'POST', headers: { 'x-file-name': 'a.pdf' }, body: 'x' })).status, 400);
  const dup = await call(`${base}/files`, { method: 'POST', headers: { 'x-file-name': 'd.csv' }, body: 'Claim,Claim\n1,2\n' });
  const j = await waitDone(dup.body.id);
  assert.equal(j.state, 'failed');
  assert.match(j.error, /appears twice/);
});

test('an Excel workbook is read the same way as CSV', async () => {
  const book = buildSizedBook({ claims: 600 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Claims');
  ws.addRow(book.columns);
  for (const row of book.rows) ws.addRow(book.columns.map((c) => row[c]));
  const buf = Buffer.from(await wb.xlsx.writeBuffer() as ArrayBuffer);
  const up = await call(`${base}/files`, { method: 'POST', headers: { 'x-file-name': 'synthetic.xlsx' }, body: buf });
  const j = await waitDone(up.body.id);
  assert.equal(j.state, 'done', j.error);
  assert.equal(j.result.format, 'xlsx');
  assert.equal(j.result.rows, 600);
});

test('mappings are saved per insurer and per tenant, headings only', async () => {
  const put = await call(`${base}/mappings/liberty`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mapping: { claim_ref: 'Claim No', policy_ref: 'PolNum', not_a_field: 'x' } }) });
  assert.equal(put.status, 200);
  assert.deepEqual((await call(`${base}/mappings/liberty`)).body.mapping, { claim_ref: 'Claim No', policy_ref: 'PolNum' });
  assert.equal((await call(`${base}/mappings/uma`)).body.mapping, null);
  assert.equal((await call(`${base}/mappings/liberty`, {}, INV_B)).body.mapping, null);
  assert.equal((await call(`${base}/mappings/acme`)).status, 400);
});

test('blind test: every planted pattern found, no look-alike flagged; the planted list arrives only with the finished result', async () => {
  const start = await call(`${base}/blind`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seed: 77 }) });
  assert.equal(start.status, 202);
  assert.equal(start.body.result, undefined);
  const j = await waitDone(start.body.id);
  assert.equal(j.state, 'done', j.error);
  const s = j.result.scorecard;
  assert.equal(s.found, s.planted);
  assert.equal(s.lookalikes_flagged, 0);
  assert.equal(s.other_leads, 0);
  assert.equal(j.result.summary.claims_scanned, 20000);
});

test('plant your own pattern, and the story case', async () => {
  const p = await call(`${base}/plant`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seed: 5, pattern: 'shared_bank' }) });
  const pj = await waitDone(p.body.id);
  assert.equal(pj.result.found, true);
  assert.equal(pj.result.found_by, 'd');
  assert.ok(pj.result.leads.some((l: { hold: boolean }) => l.hold));
  assert.equal((await call(`${base}/plant`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pattern: 'nope' }) })).status, 400);
  const s = await call(`${base}/story`, { method: 'POST' });
  const sj = await waitDone(s.body.id);
  assert.equal(sj.result.rows.length, 4);
  assert.ok(sj.result.rows.every((r: { checks: Array<{ ok: boolean }> }) => r.checks.every((c) => c.ok)), 'each story claim passes its own checks');
  assert.equal(sj.result.leads.length, 1);
  assert.equal(sj.result.leads[0].rule, 'd');
});

test('runLabJob inline: scan progress reaches every rule', async () => {
  const phases: string[] = [];
  const book = buildSizedBook({ claims: 500 });
  const out = await runLabJob({ kind: 'scan', fileName: 's.csv', text: labCsv(book), mapping: Object.fromEntries(book.columns.filter((c) => c !== 'product').map((c) => [c, c])) }, (p) => phases.push(p));
  assert.ok(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'j', 'k', 'l'].every((r) => phases.includes(`Checking rule ${r}`)));
  assert.equal((out.result as { summary: { rules_run: number } }).summary.rules_run, 11);
});

test('Fairness book: always has a payment hold to explain and release, even when the seed planted none', async () => {
  const { buildBlindBook } = await import('../src/lib/engine/patternLab');
  let seed = 1;
  while (buildBlindBook({ seed, claims: 3000 }).planted.some((p) => p.kind === 'same_policy_twice' || p.kind === 'shared_bank')) seed++;
  const plain = (await runLabJob({ kind: 'blind', seed, claims: 3000, now: '2026-12-12T10:00:00Z' })).result as { network: { leads: Array<{ hold: boolean }> }; scorecard: { found: number; planted: number } };
  assert.equal(plain.network.leads.filter((l) => l.hold).length, 0, `seed ${seed} has no hold on its own`);
  const fair = (await runLabJob({ kind: 'blind', seed, claims: 3000, now: '2026-12-12T10:00:00Z', withHold: true })).result as typeof plain & { scorecard: { lookalikes_flagged: number } };
  assert.ok(fair.network.leads.some((l) => l.hold));
  assert.equal(fair.scorecard.found, fair.scorecard.planted);
  assert.equal(fair.scorecard.lookalikes_flagged, 0);
});

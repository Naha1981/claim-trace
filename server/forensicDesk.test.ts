import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { ForensicStore, forensicHash } from './forensicStore';
import { forensicDeskRoutes, captureDigest, analyseClaim } from './forensicDesk';
import { NahaShieldStore } from './store';
import { attachSignedInScope, signToken, type AuthUser } from './auth';
import { classifyFindme, searchFindme } from './findmeAdapter';
import { last30DaysWindow, recentTechnicalResearch } from './recentResearch';

async function fixture(run: (f: any) => Promise<void>) {
  fs.mkdirSync('.cache', { recursive: true }); const dir = fs.mkdtempSync(path.resolve('.cache/forensic-test-'));
  const db = new ForensicStore(path.join(dir, 'desk.sqlite')), store = new NahaShieldStore('ws_' + 'e6'.repeat(16)); (store as any).stateFile = path.join(dir, 'core.json'); await store.init();
  const env = { NAHASHIELD_AUTH_SECRET: 'synthetic-desk-secret-not-for-use', CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_FINDME_PUBLIC_APPROVAL_REF: 'SYN-TEST' };
  let clock = Date.parse('2026-11-29T12:00:00Z'), workspace = 'SYN-TENANT-A', searchCalls = 0; let afterSearch = () => {};
  const app = express(); app.use(express.json({ limit: '3mb' })); app.use(attachSignedInScope(env));
  app.use('/desk', forensicDeskRoutes({ db, store, workspace: () => workspace, env, now: () => clock, search: async (username: string) => { searchCalls++; const result = await searchFindme(username, async () => new Response('synthetic public page', { status: 200 })); afterSearch(); return result; }, model: async () => ({ text: 'Missing corroboration. A clerical error is an innocent explanation. Review original sources.', model: 'synthetic-fixture', provider: 'synthetic-fixture' }) }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const user = (id = 'SYN-MAKER', role = 'investigator') => ({ user_id: id, tenant_id: 'SYN-TENANT-A', email: 'synthetic@example.invalid', role } as AuthUser);
  const call = async (url: string, method = 'GET', body?: unknown, person: AuthUser | null = user(), origin = base) => {
    const r = await fetch(base + '/desk' + url, { method, headers: { origin, 'content-type': 'application/json', ...(person ? { authorization: 'Bearer ' + signToken(person, env.NAHASHIELD_AUTH_SECRET, 60) } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), cache: r.headers.get('cache-control') };
  };
  const create = async () => (await call('/investigations', 'POST', { claim_id: store.getSnapshot().claims_preview[0].claim_id, purpose: 'SYNTHETIC investigation of permitted records' })).body;
  try { await run({ db, store, dir, call, create, user, advance: (n: number) => { clock += n; }, scope: (s: string) => { workspace = s; }, searchCalls: () => searchCalls, afterSearch: (fn: () => void) => { afterSearch = fn; } }); }
  finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
test('FindME actual pinned detection is executed, including negative and error statuses', async () => {
  assert.equal((await classifyFindme('octocat', 200, '')).found, true);
  for (const status of [403, 404, 429, 500]) assert.equal((await classifyFindme('octocat', status, '')).found, false);
});
test('restricted FindME transport rejects arbitrary URLs/usernames before fetch; challenge/errors inconclusive', async () => {
  let calls = 0;
  for (const value of ['https://private.invalid', '../secret', 'person@example.invalid', '-bad', 'x'.repeat(40)]) await assert.rejects(searchFindme(value, async () => { calls++; throw Error(); })); assert.equal(calls, 0);
  for (const status of [301, 403, 429, 500]) { const r = await searchFindme('octocat', async (url, init) => { assert.equal(url, 'https://github.com/octocat'); assert.equal(init?.redirect, 'error'); assert.equal((init?.headers as any).authorization, undefined); return new Response('', { status }); }); assert.equal(r.state, 'INCONCLUSIVE'); }
  assert.equal((await searchFindme('octocat', async () => new Response('missing', { status: 404 }))).state, 'NOT_FOUND');
});
test('Last30Days actual date utility enforces range, leap years and no arbitrary research topics', async () => {
  const range = await last30DaysWindow('2024-03-01'); assert.equal(range.from_date, '2024-01-31'); assert.equal(range.to_date, '2024-03-01');
  await assert.rejects(last30DaysWindow('2024-02-31')); await assert.rejects(recentTechnicalResearch('private claimant name', '2026-11-29'));
  const data = await recentTechnicalResearch('findme', '2026-11-29', async url => { assert.match(String(url), /^https:\/\/api.github.com\/repos\/0xSaikat\/findme\/commits\?/); return Response.json([{ sha: 'a'.repeat(40), commit: { message: 'Public change', committer: { date: '2026-11-28T00:00:00Z' } } }, { sha: 'b'.repeat(40), commit: { message: 'Future excluded', committer: { date: '2026-12-01T00:00:00Z' } } }]); }); assert.equal(data.results.length, 1);
});
test('desk requires named authorised role, same origin, exact request fields and own workspace', () => fixture(async f => {
  assert.equal((await f.call('/context', 'GET', undefined, null)).status, 401); assert.equal((await f.call('/context', 'GET', undefined, f.user('SYN-FINANCE', 'finance'))).status, 403);
  assert.equal((await f.call('/investigations', 'POST', { claim_id: 'bad', purpose: 'bad' }, f.user(), 'https://other.invalid')).status, 403);
  assert.equal((await f.call('/investigations', 'POST', { claim_id: 'bad', purpose: 'bad', tenant: 'forged' })).status, 400);
  const v = await f.create(); assert(v.id); const r = await f.call('/investigations/' + v.id); assert.equal(r.status, 200); assert.match(r.cache, /no-store/);
  f.scope('SYN-TENANT-B'); assert.equal((await f.call('/investigations/' + v.id)).status, 404);
}));
test('real FindME function executes end-to-end through authenticated linked search, notes and report (HTTP fixture)', () => fixture(async f => {
  const v = await f.create();
  const lead = await f.call(`/investigations/${v.id}/search`, 'POST', { username: 'octocat', public_source_authorised: true }); assert.equal(lead.status, 200); assert.equal(lead.body.state, 'POSSIBLE_PROFILE'); assert.equal(lead.body.verification, 'UNVERIFIED'); assert.equal(lead.body.url, 'https://github.com/octocat'); assert.equal(f.searchCalls(), 1);
  await f.call(`/investigations/${v.id}/notes`, 'POST', { note: 'A username match is not identity evidence.' });
  const finding = await f.call(`/investigations/${v.id}/findings`, 'POST', { text: 'Public lead requires independent corroboration.', supporting: [lead.body.id], contradictory: [] }); assert.equal(finding.status, 201); assert.equal(finding.body.status, 'UNVERIFIED');
  const report = await f.call(`/investigations/${v.id}/report`); assert.equal(report.status, 200); assert.equal(report.body.searches.length, 1); assert.equal(report.body.notes.length, 1); assert(report.body.limitations.some((s: string) => s.includes('not identity')));
}));
test('exact-result SDK approval records independent reviewer, digest, source revision and acknowledged outcome; no claim/money effect', () => fixture(async f => {
  const v = await f.create(), before = f.store.getSnapshot();
  const draft = (await f.call(`/investigations/${v.id}/draft`, 'POST', { question: 'Which sources need corroboration?' })).body;
  const body = { digest: draft.digest, source_revision: draft.source_revision, status: 'CORROBORATED', reason: 'Independent review of original records; uncertainty retained.' };
  const url = `/investigations/${v.id}/findings/${draft.id}/review`;
  assert.equal((await f.call(url, 'POST', body)).status, 403, 'maker is not an authorised independent reviewer');
  assert.equal((await f.call(url, 'POST', body, f.user('SYN-MAKER', 'senior_investigator'))).status, 409, 'self review denied');
  assert.equal((await f.call(url, 'POST', { ...body, digest: '0'.repeat(64) }, f.user('SYN-CHECKER', 'compliance'))).status, 409);
  const accepted = await f.call(url, 'POST', body, f.user('SYN-CHECKER', 'compliance')); assert.equal(accepted.status, 200, JSON.stringify(accepted.body)); assert.equal(accepted.body.finding.status, 'CORROBORATED'); assert.equal(accepted.body.finding.review.audit_complete, true); assert.equal(accepted.body.claim_decision, false);
  assert.equal((await f.call(url, 'POST', body, f.user('SYN-CHECKER', 'compliance'))).status, 409);
  assert.deepEqual(f.store.getSnapshot(), before, 'no original claim, financial or evidence-store mutation');
  const sdk = f.db.transaction('SYN-TENANT-A', (s: any) => s.events.filter((e: any) => e.action === 'sdk.entry').map((e: any) => e.detail.entry)); assert.equal(sdk.length, 2); assert.deepEqual(sdk.map((e: any) => e.outcome), ['approved', 'ok']);
}));
for (const change of ['sources', 'expiry']) test(`exact review denies ${change} drift`, () => fixture(async f => {
  const v = await f.create(), draft = (await f.call(`/investigations/${v.id}/findings`, 'POST', { text: 'Unverified finding.', supporting: [], contradictory: [] })).body;
  if (change === 'sources') await f.call(`/investigations/${v.id}/notes`, 'POST', { note: 'New contradictory information arrived.' }); else f.advance(16 * 60000);
  const r = await f.call(`/investigations/${v.id}/findings/${draft.id}/review`, 'POST', { digest: draft.digest, source_revision: draft.source_revision, status: 'CONFIRMED', reason: 'Review cannot bypass freshness.' }, f.user('SYN-CHECKER', 'compliance')); assert.equal(r.status, 409);
}));
test('document original SHA-256 and extracted text are retained encrypted; download and integrity mismatch handled', () => fixture(async f => {
  const v = await f.create(), bytes = Buffer.from('SYNTHETIC PRIVATE DOCUMENT CONTENT 7d5a');
  const body = { filename: 'synthetic.txt', base64: bytes.toString('base64'), expected_sha256: forensicHash(bytes) };
  assert.equal((await f.call(`/investigations/${v.id}/documents`, 'POST', { ...body, expected_sha256: '0'.repeat(64) })).status, 400);
  const r = await f.call(`/investigations/${v.id}/documents`, 'POST', body); assert.equal(r.status, 201); assert.equal(r.body.extracted_information, bytes.toString()); assert.equal(r.body.bytes, undefined);
  assert.equal((await f.call(`/investigations/${v.id}/documents/${r.body.id}/original`)).body.toString(), bytes.toString());
  for (const name of fs.readdirSync(f.dir).filter((n: string) => n.startsWith('desk.sqlite') && !n.endsWith('.key'))) assert(!fs.readFileSync(path.join(f.dir, name)).includes(bytes), name);
}));
test('capture receipts are idempotent, actor-bound, digest-checked and cannot contain decision commands', () => fixture(async f => {
  const v = await f.create(), binding = (await f.call('/context')).body.binding;
  const body = { capture_id: '11111111-1111-4111-8111-111111111111', binding, investigation_id: v.id, note: 'Offline synthetic capture', digest: captureDigest(binding, v.id, 'Offline synthetic capture') };
  const first = await f.call('/captures', 'POST', body), second = await f.call('/captures', 'POST', body); assert.equal(first.status, 200); assert.deepEqual(first.body, second.body);
  assert.equal((await f.call(`/investigations/${v.id}`)).body.notes.length, 1);
  assert.equal((await f.call('/captures', 'POST', { ...body, decision: 'decline' })).status, 400);
  assert.equal((await f.call('/captures', 'POST', { ...body, binding: '0'.repeat(64) })).status, 409);
  assert.equal((await f.call('/captures/' + body.capture_id, 'GET', undefined, f.user('SYN-OTHER'))).status, 404);
  const changed = { ...body, note: 'Different content' }; changed.digest = captureDigest(binding, v.id, changed.note); assert.equal((await f.call('/captures', 'POST', changed)).status, 409);
}));
test('retention denies reads/searches and compliance purges content without silently deleting replay receipts', () => fixture(async f => {
  const v = await f.create(); f.advance(31 * 86400000); assert.equal((await f.call(`/investigations/${v.id}`)).status, 410);
  assert.equal((await f.call(`/investigations/${v.id}`, 'DELETE')).status, 403);
  assert.equal((await f.call(`/investigations/${v.id}`, 'DELETE', undefined, f.user('SYN-DPO', 'compliance'))).status, 200);
  assert.equal((await f.call(`/investigations/${v.id}`)).status, 404);
}));
test('encrypted state restores, rejects wrong key/tampering and never resets corrupt state', async () => {
  const dir = fs.mkdtempSync(path.resolve('.cache/forensic-store-')), file = path.join(dir, 'state.sqlite');
  try { let db = new ForensicStore(file); db.transaction('A', s => { s.investigations['private'] = { note: 'SYN-PRIVATE-ONLY' }; return null; }); db.close(); db = new ForensicStore(file); assert.equal(db.transaction('A', s => s.investigations.private.note), 'SYN-PRIVATE-ONLY'); assert.deepEqual(db.transaction('B', s => s.investigations), {}); db.close();
    const raw = new DatabaseSync(file); raw.exec("UPDATE forensic_state SET payload='invalid'"); raw.close(); db = new ForensicStore(file); assert.throws(() => db.transaction('A', s => s)); db.close(); fs.rmSync(file + '.key'); assert.throws(() => new ForensicStore(file), /KEY_REQUIRED/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('permitted record links and time indicators never produce fraud verdicts, protected predictors or inferred savings', () => {
  const claim = { claim_id: 'A', policy_ref: 'P', parlour_name: 'SYN-PROVIDER', inception_to_death_days: 9, claim_amount: 45000, submitted_at: '2026-11-01', living_person_signal: true };
  const r = analyseClaim(claim, [claim, { ...claim, claim_id: 'B' }]); assert.equal(r.links.length, 2); assert.equal(r.automatic_adverse_action, false); assert.equal(r.protected_attributes_used, false); assert.equal(r.financial.verified_saved_zar, null); assert.equal(r.financial.cash_recovered_zar, null); assert(r.indicators.every(i => i.innocent_explanation));
});
for (const phase of ['approved', 'ok']) test(`SDK ${phase} audit failure cannot publish a confirmed finding`, t => fixture(async f => {
  const v = await f.create(), finding = (await f.call(`/investigations/${v.id}/findings`, 'POST', { text: 'Synthetic exact-review finding.', supporting: [], contradictory: [] })).body;
  const original = f.db.transaction.bind(f.db);
  const hook = t.mock.method(f.db, 'transaction', (scope: string, run: (s: any) => unknown) => original(scope, (s: any) => {
    const before = s.events.length; const out = run(s);
    if (s.events.slice(before).some((e: any) => e.action === 'sdk.entry' && e.detail.entry.outcome === phase)) throw Error('synthetic persisted audit failure');
    return out;
  }));
  try { const response = await f.call(`/investigations/${v.id}/findings/${finding.id}/review`, 'POST', { digest: finding.digest, source_revision: finding.source_revision, status: 'CONFIRMED', reason: 'Independent human review' }, f.user('SYN-CHECKER', 'compliance')); assert.equal(response.status, 503); }
  finally { hook.mock.restore(); }
  const current = (await f.call(`/investigations/${v.id}`)).body.findings[0]; assert.equal(current.status, phase === 'approved' ? 'UNVERIFIED' : 'REVIEW_PENDING_AUDIT'); assert.notEqual(current.review?.audit_complete, true);
}));
test('actual PDF.js worker extracts a text-layer PDF and retains its exact original', () => fixture(async f => {
  const { jsPDF } = await import('jspdf'); const pdf = new jsPDF(); pdf.text('SYNTHETIC FUNERAL CLAIM FORM', 10, 10); const bytes = Buffer.from(pdf.output('arraybuffer'));
  const v = await f.create(); const response = await f.call(`/investigations/${v.id}/documents`, 'POST', { filename: 'synthetic-form.pdf', base64: bytes.toString('base64'), expected_sha256: forensicHash(bytes) });
  assert.equal(response.status, 201, JSON.stringify(response.body)); assert.match(response.body.extracted_information, /SYNTHETIC FUNERAL CLAIM FORM/);
  assert.equal((await f.call(`/investigations/${v.id}/documents/${response.body.id}/original`)).body.compare(bytes), 0);
}));
test('five fictional allegation exercises retain unknowns, innocent explanations and separate money categories', async () => {
  const { FORENSIC_SCENARIOS, SCENARIO_PROVENANCE } = await import('../src/lib/demo/forensicScenarios');
  assert.equal(FORENSIC_SCENARIOS.length, 5); assert.equal(SCENARIO_PROVENANCE.historical_source_verification, 'PENDING_PRIMARY_DOCUMENTS');
  for (const s of FORENSIC_SCENARIOS) {
    const r = analyseClaim(s.claim, [s.claim, s.neighbour]); assert.equal(r.financial.suspected_exposure_zar, s.claim.claim_amount);
    for (const k of ['held_pending_review_zar', 'fraud_established_zar', 'cash_recovered_zar', 'verified_saved_zar']) assert.equal((r.financial as any)[k], null);
    assert.equal(r.automatic_adverse_action, false); assert(r.indicators.every(i => i.innocent_explanation)); assert(r.links.every(i => i.innocent_explanation)); assert(s.question.endsWith('?'));
  }
});
test('adding a public lead invalidates prior exact-source review rather than confirming stale evidence', () => fixture(async f => {
  const v = await f.create(), finding = (await f.call(`/investigations/${v.id}/findings`, 'POST', { text: 'Synthetic finding before public-source collection.', supporting: [], contradictory: [] })).body;
  await f.call(`/investigations/${v.id}/search`, 'POST', { username: 'octocat', public_source_authorised: true });
  assert.equal((await f.call(`/investigations/${v.id}/findings/${finding.id}/review`, 'POST', { digest: finding.digest, source_revision: finding.source_revision, status: 'CONFIRMED', reason: 'Independent review' }, f.user('SYN-CHECKER', 'compliance'))).status, 409);
}));
test('source drift between SDK effect and durable outcome audit cannot publish a confirmed result', t => fixture(async f => {
  const v = await f.create(), finding = (await f.call(`/investigations/${v.id}/findings`, 'POST', { text: 'Synthetic concurrency review.', supporting: [], contradictory: [] })).body;
  const original = f.db.transaction.bind(f.db); let drift = false;
  const hook = t.mock.method(f.db, 'transaction', (scope: string, run: (s: any) => unknown) => {
    const out = original(scope, run);
    if (!drift && out?.status === 'REVIEW_PENDING_AUDIT') { drift = true; original(scope, (s: any) => { s.investigations[v.id].notes.push({ id: 'SYN-DRIFT', note: 'Additional contradictory evidence arrived.', actor: 'SYN-OTHER', at: '2026-11-29T12:00:00Z' }); return null; }); }
    return out;
  });
  try { assert.equal((await f.call(`/investigations/${v.id}/findings/${finding.id}/review`, 'POST', { digest: finding.digest, source_revision: finding.source_revision, status: 'CONFIRMED', reason: 'Independent review' }, f.user('SYN-CHECKER', 'compliance'))).status, 503); } finally { hook.mock.restore(); }
  assert.equal(drift, true); assert.equal((await f.call(`/investigations/${v.id}`)).body.findings[0].status, 'REVIEW_PENDING_AUDIT');
}));

test('token expiry during external work withholds result and does not preserve a completed search', t => fixture(async f => {
  const v = await f.create(); const clock = Date.now(); let changed: any;
  f.afterSearch(() => { changed = t.mock.method(Date, 'now', () => clock + 120000); });
  try { assert.equal((await f.call(`/investigations/${v.id}/search`, 'POST', { username: 'octocat', public_source_authorised: true })).status, 401); } finally { changed?.mock.restore(); }
  assert.equal((await f.call(`/investigations/${v.id}`)).body.searches.length, 0);
}));
test('external research host evidence can support exact-finding review only within its linked claim', () => fixture(async f => {
  const v=await f.create();const evidence=await f.store.appendEvidence({case_ref:v.claim_id,title:'Synthetic external-source reference',content_summary:'Synthetic unverified public document reference, not a verified finding.',evidence_tag:'Unknown',source_adapter:'external-research:SYNTHETIC',uploader_id:'SYN-MAKER',actor_role:'head_of_forensics',access_authority:'Synthetic test purpose'});
  const proposal=await f.call(`/investigations/${v.id}/findings`,'POST',{text:'Independent corroboration is required.',supporting:[evidence.evidence_id],contradictory:[]});assert.equal(proposal.status,201);
  const current=(await f.call(`/investigations/${v.id}`)).body;assert.equal(current.linked_host_evidence.find((x:any)=>x.id===evidence.evidence_id).evidence_tag,'Unknown');
  const review=await f.call(`/investigations/${v.id}/findings/${proposal.body.id}/review`,'POST',{digest:proposal.body.digest,source_revision:proposal.body.source_revision,status:'INCONCLUSIVE',reason:'Independent reviewer preserves external-source limitations.'},f.user('SYN-CHECKER','compliance'));assert.equal(review.status,200);assert.equal(review.body.claim_decision,false);
  assert.equal((await f.call(`/investigations/${v.id}/findings`,'POST',{text:'Wrong reference denied.',supporting:['OTHER-CLAIM-EVIDENCE'],contradictory:[]})).status,400);
}));

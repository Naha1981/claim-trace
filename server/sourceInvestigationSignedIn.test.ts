// Claim Sources tab (14 Dec): "Load sources and assemble view" refused every real signed-in case.
// Three causes, each covered here by a test that fails on the old code:
//  1. Only three account roles were recognised, so a signed-in senior investigator, legal officer,
//     claims manager or administrator got a 403.
//  2. Evidence added inside a signed-in workspace was stamped with the default organisation id,
//     so the view silently left it out ("0 evidence records" for a claim with evidence attached).
//  3. A claim uploaded without a policy number failed the source check with a generic 409.
// And when it genuinely cannot load, the refusal names the source that failed and why.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NAHASHIELD_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-sources-signed-'));
const { sourceInvestigationHandler } = await import('./sourceInvestigationHttp');
const { NahaShieldStore } = await import('./store');
const { sourceSnapshot } = await import('../tests/fixtures/claimInvestigation');
const { selectInvestigationSources } = await import('../src/lib/engine/sourceInvestigation');
const { verifyEvidenceChain } = await import('../src/lib/engine/vault');
const { DEFAULT_ORG_ID } = await import('../db/seeds/syntheticData');

const body = { question: '', request_id: 'read-1', surface_id: 'ct-investigation-r1' };
type Out = { status: number; body: { error?: string; sources?: { evidence: Array<{ evidence_id: string }>; claim: { policy_ref: string } } } };

async function call(snapshot: () => unknown, claimId: string, accountRole?: string): Promise<Out> {
  const handler = sourceInvestigationHandler({
    store: { assertAvailable() {}, getSnapshot: () => structuredClone(snapshot()) } as never,
    actor: () => ({ role: 'finance_cfo', userId: 'SYN-display', displayName: 'Synthetic display' }),
    workspace: () => 'ws_' + 'ab'.repeat(16), mode: () => 'rules_only', dataMode: () => 'synthetic',
    runModel: async () => { throw Error('Must not call'); },
  });
  const out: Out = { status: 200, body: {} };
  const res = { headersSent: false, destroyed: false, setHeader() {}, status(n: number) { out.status = n; return res; }, json(v: Out['body']) { out.body = v; return res; } };
  const req = { params: { claimId }, body, aborted: false, headers: {},
    ...(accountRole ? { authUser: { via: 'token', user: { role: accountRole, user_id: 'SYN-' + accountRole, tenant_id: 'SYN-tenant', email: accountRole + '@synthetic.invalid' } } } : {}) };
  await handler(req as never, res as never, () => { throw Error('Unexpected next'); });
  return out;
}

for (const role of ['investigator', 'senior_investigator', 'claims_manager', 'head_of_recoveries', 'legal', 'compliance', 'insurer_admin']) {
  test(`signed-in ${role} loads the sources of a claim in their own workspace`, async () => {
    const s = sourceSnapshot();
    const r = await call(() => s, s.claims_preview[0].claim_id, role);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.sources?.evidence.length, 2);
  });
}

for (const role of ['finance', 'executive', 'policyholder']) {
  test(`signed-in ${role} is refused with a sentence naming their role, not a generic refusal`, async () => {
    const s = sourceSnapshot();
    const r = await call(() => s, s.claims_preview[0].claim_id, role);
    assert.equal(r.status, 403);
    assert.deepEqual(Object.keys(r.body), ['error']);
    assert.match(String(r.body.error), new RegExp(`your account role is ${role}`));
  });
}

test('evidence added in a workspace by an older build (default organisation id) is still shown for that claim', async () => {
  const s = sourceSnapshot();
  s.org_id = 'ws_' + 'ab'.repeat(16);
  s.evidence_items[0].org_id = s.org_id; // stamped correctly
  s.evidence_items[1].org_id = DEFAULT_ORG_ID; // stamped by the old appendEvidence
  const r = await call(() => s, s.claims_preview[0].claim_id, 'investigator');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.sources?.evidence.map(e => e.evidence_id), ['SYN-E1', 'SYN-E2']);
});

test("another organisation's evidence is still never joined", async () => {
  const s = sourceSnapshot();
  s.org_id = 'ws_' + 'ab'.repeat(16);
  s.evidence_items.forEach((e: { org_id: string }) => { e.org_id = s.org_id; });
  s.evidence_items.push({ ...s.evidence_items[0], evidence_id: 'SYN-OTHER-ORG', org_id: 'ws_' + 'cd'.repeat(16) });
  const r = await call(() => s, s.claims_preview[0].claim_id, 'investigator');
  assert.equal(r.status, 200);
  assert.equal(r.body.sources?.evidence.some(e => e.evidence_id === 'SYN-OTHER-ORG'), false);
});

test('a claim uploaded without a policy number loads, with the policy shown as not recorded', async () => {
  const s = sourceSnapshot();
  s.claims_preview[0].policy_ref = '';
  const r = await call(() => s, s.claims_preview[0].claim_id, 'investigator');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.sources?.claim.policy_ref, '');
});

test('when a source genuinely fails, the refusal names that source and the reason', async () => {
  const s = sourceSnapshot();
  s.evidence_items[1].evidence_tag = 'Not a class';
  const r = await call(() => s, s.claims_preview[0].claim_id, 'investigator');
  assert.equal(r.status, 409);
  assert.deepEqual(Object.keys(r.body), ['error']);
  assert.match(String(r.body.error), /evidence SYN-E2/);
  assert.match(String(r.body.error), /evidence class is missing or unknown/);
  assert.doesNotMatch(String(r.body.error), /incomplete, conflicted or exceeds/);
});

test('a missing claim is named in the refusal', async () => {
  const s = sourceSnapshot();
  const r = await call(() => s, 'SYN-NOT-HERE', 'investigator');
  assert.equal(r.status, 404);
  assert.match(String(r.body.error), /Claim SYN-NOT-HERE is not in this workspace/);
});

test('store: evidence attached inside a signed-in workspace carries that workspace id and the chain stays valid', async () => {
  const ws = 'ws_' + 'e7'.repeat(16);
  const store = new NahaShieldStore(ws);
  await store.init();
  const claimId = store.getSnapshot().claims_preview[0].claim_id;
  const item = await store.appendEvidence({ case_ref: claimId, title: 'Synthetic death notice', content_summary: 'Synthetic text only', evidence_tag: 'Documented Allegation', source_adapter: 'unit test', uploader_id: 'SYN-uploader', actor_role: 'head_of_forensics', access_authority: 'Synthetic test mandate' });
  assert.equal(item.org_id, ws);
  const snap = store.getSnapshot();
  assert.equal(verifyEvidenceChain(snap.evidence_items).valid, true);
  const sources = selectInvestigationSources(snap, claimId);
  assert.ok(sources.evidence.some(e => e.evidence_id === item.evidence_id), 'the attached evidence appears in the Sources view');
  const audit = await store.logAudit({ actor_role: 'head_of_forensics', actor_id: 'SYN-a', action: 'SYN_PROBE', object_type: 'claim', object_id: claimId });
  assert.equal(audit.org_id, ws);
});

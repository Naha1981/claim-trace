// The claims-agents bridge over HTTP, with real per-organisation workspace stores.
// SYNTHETIC DATA, no real people. No outside network: the model is a stand-in function.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-ca-bridge-'));
const previous = process.env.NAHASHIELD_DATA_DIR;
process.env.NAHASHIELD_DATA_DIR = path.join(root, 'data');
after(() => { fs.rmSync(root, { recursive: true, force: true }); if (previous === undefined) delete process.env.NAHASHIELD_DATA_DIR; else process.env.NAHASHIELD_DATA_DIR = previous; });

const { NahaShieldStore } = await import('./store');
const { workspaceIsolation } = await import('./workspaceIsolation');
const { rehydrateIdentity, resetIdentityStore } = await import('./identity');
const { claimsAgentsBridgeRoutes, readPlaybookReply } = await import('./claimsAgentsBridge');
const { ASSERTION_HEADER, mintAssertion } = await import('./claimsAgentsAssertion');
const { parseBackendAnswer, resetBridgeOutcomes } = await import('./claimsAgentsBackend');
const { agentsApiRoutes, resetAgentsStore } = await import('./agentsApi');
const { currentIntelligenceScope } = await import('./localIntelligence');

const KEY = 'Synthetic-bridge-signing-key-0123456789abcdef';
const A = { tenant_id: 'ten_syn_a', user_id: 'usr_syn_a', role: 'insurer_admin' };
const B = { tenant_id: 'ten_syn_b', user_id: 'usr_syn_b', role: 'insurer_admin' };
const CLAIM_A = { claim_id: 'SYN-CLM-A01', policy_ref: 'SYN-POL-A01', deceased_alias: 'Synthetic Person A', submitted_at: '2026-12-01', death_to_reg_days: 2, inception_to_death_days: 40, bi1663_box24_word_of_mouth: true, living_person_signal: false, dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'Synthetic Parlour', voluntary_parlour_elected: false, avs_r_status: 'UNVERIFIED' as const, agent_churn_flag: false, claim_amount: 15000, has_dispute_notice: false, dispute_opened_at: null, dispute_reason: null, status: 'open' };
const GOOD_REPLY = '```json\n{"findings":[{"summary":"Confirmed: the record shows a BI-1663 word-of-mouth entry and an unverified bank account check.","evidence_class":"Recorded Field"}],"next_human_step":"A person asks for the AVS-R result before payout.","innocent_explanations":["Rural registrations often rely on word-of-mouth."]}\n```';

const idFile = path.join(root, 'identity.json');
fs.writeFileSync(idFile, JSON.stringify({ version: 1, seq: 0, tenants: [{ tenant_id: A.tenant_id, name: 'Synthetic Insurer A', created_at: '2026-12-01T00:00:00Z' }, { tenant_id: B.tenant_id, name: 'Synthetic Insurer B', created_at: '2026-12-01T00:00:00Z' }], users: [], sessions: [], audit: [] }));
rehydrateIdentity(idFile);
after(() => resetIdentityStore());

const original = new NahaShieldStore('ws_' + 'c7'.repeat(16)); await original.init();
const iso = workspaceIsolation(original);
await iso.runAsTenant(A.tenant_id, ({ store }) => store.addUploadedClaims({ claims: [CLAIM_A], ledger: [], actor_role: 'insurer_admin', actor_id: A.user_id, file_name: 'synthetic.csv' }));

let modelImpl: (prompt: string) => Promise<{ text: string; provider: string; model: string }> = async () => ({ text: GOOD_REPLY, provider: 'Stand-in', model: 'stand-in-model' });
const prompts: string[] = []; const scopes: unknown[] = [];
const env = { CLAIMTRACE_CLAIMS_AGENTS_KEY: KEY } as NodeJS.ProcessEnv;
const app = express(); app.use(express.json());
app.use('/api/claims-agents-bridge', claimsAgentsBridgeRoutes({ env, runAsTenant: iso.runAsTenant, deadlineMs: 2500, model: async (p) => { prompts.push(p); const s = currentIntelligenceScope(); scopes.push({ workspace: s?.workspace, signedIn: s?.signedIn }); return modelImpl(p); } }));
const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
after(() => new Promise<void>((r) => server.close(() => r())));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/claims-agents-bridge`;
const call = (body: object, assertion?: string) => fetch(`${base}/answer`, { method: 'POST', headers: { 'content-type': 'application/json', ...(assertion ? { [ASSERTION_HEADER]: assertion } : {}) }, body: JSON.stringify(body) });
const ask = (over: object = {}) => ({ contract: 'ct-claims-agents-1', agent_id: 'document_evidence_analyst', case_ref: CLAIM_A.claim_id, message: 'What is missing on this synthetic claim?', rules_findings: [{ summary: 'Rule finding.', evidence_class: 'Recorded Field' }], ...over });
const auditOf = (tenant: string) => iso.runAsTenant(tenant, async ({ store }) => store.getSnapshot().audit_log.filter((r) => r.action === 'CLAIMS_AGENTS_BRIDGE_CALL'));

test('no assertion, a wrongly signed one or an expired one: 401 in plain words, and nothing is read', async () => {
  const before = prompts.length;
  const missing = await call(ask());
  assert.equal(missing.status, 401);
  assert.deepEqual(await missing.json(), { error: 'Not signed in: the request carried no signed ClaimTrace assertion.', code: 'ASSERTION_MISSING' });
  const forged = await call(ask(), mintAssertion('Synthetic-another-key-0123456789abcdefgh', A));
  assert.equal(forged.status, 401); assert.equal((await forged.json() as any).code, 'ASSERTION_INVALID');
  const expired = await call(ask(), mintAssertion(KEY, A, Date.now() - 5 * 60_000));
  assert.equal(expired.status, 401); assert.match((await expired.json() as any).error, /Sign-in expired/);
  const status = await fetch(`${base}/status`);
  assert.equal(status.status, 401);
  assert.equal(prompts.length, before, 'the model was never asked');
});

test('signed in: the playbook answers from the organisation\'s own claim, names itself, passes the validator, and leaves one audit row without prompt text', async () => {
  const r = await call(ask(), mintAssertion(KEY, A));
  const body = await r.json() as any;
  assert.equal(r.status, 200, JSON.stringify(body));
  assert.ok(parseBackendAnswer(body));
  assert.deepEqual(body.playbook, { key: 'document-evidence-analyst', name: 'Document Evidence Analyst', package: 'naha-claims-integrity', release: '1.0.0' });
  assert.equal(body.label, 'AI draft for human review');
  const prompt = prompts.at(-1)!;
  assert.ok(prompt.includes('SYN-CLM-A01') && prompt.includes('BI-1663 box 24 word-of-mouth: yes'), 'the claim came from the store');
  assert.equal(prompt.includes('Synthetic Person A') || prompt.includes('Synthetic Parlour'), false, 'claim names are scrubbed before the prompt reaches a model');
  assert.ok(prompt.includes('Document Evidence Analyst'));
  assert.deepEqual(scopes.at(-1), { workspace: iso.workspaceIdFor(A.tenant_id), signedIn: true }, 'the model ran in organisation A\'s workspace scope');
  const rows = await auditOf(A.tenant_id);
  const row = rows.at(-1)!;
  assert.equal(row.actor_role, 'insurer_admin');
  assert.deepEqual({ who: row.actor_id, claim: row.object_id, playbook: row.details.playbook, outcome: row.details.outcome }, { who: A.user_id, claim: 'SYN-CLM-A01', playbook: 'document-evidence-analyst', outcome: 'ok' });
  assert.equal(JSON.stringify(row).includes('What is missing'), false, 'no prompt text in the audit row');
  assert.equal(JSON.stringify(row).includes(KEY), false, 'no key in the audit row');
});

test('another organisation asking about that claim gets nothing: not visible, model never asked, even with a tenant id in the body', async () => {
  const before = prompts.length;
  for (const over of [{}, { tenant_id: A.tenant_id }]) {
    const r = await call(ask(over), mintAssertion(KEY, B));
    const body = await r.json() as any;
    assert.equal(r.status, 404);
    assert.equal(body.code, 'CASE_NOT_VISIBLE');
    assert.match(body.error, /not visible to your organisation/);
    assert.equal(JSON.stringify(body).includes('Synthetic Person A') || JSON.stringify(body).includes('SYN-POL-A01'), false, 'nothing of the claim is returned');
  }
  assert.equal(prompts.length, before);
  assert.equal((await auditOf(B.tenant_id)).at(-1)?.details.code, 'CASE_NOT_VISIBLE', 'the refused look is audited in B\'s own store');
  const unknown = await call(ask(), mintAssertion(KEY, { tenant_id: 'ten_syn_nobody', user_id: 'usr_x', role: 'insurer_admin' }));
  assert.equal(unknown.status, 403); assert.equal((await unknown.json() as any).code, 'TENANT_UNKNOWN');
});

test('refusal and failure are reported with a code: no playbook, model off, unreadable answer, and the 25-second deadline', async () => {
  const a = mintAssertion(KEY, A);
  const none = await call(ask({ agent_id: 'ombud_complaints' }), a);
  assert.equal(none.status, 404); assert.equal((await none.json() as any).code, 'NO_PLAYBOOK_FOR_AGENT');
  const bad = await call(ask({ contract: 'something-else' }), a);
  assert.equal(bad.status, 400);
  modelImpl = async () => { throw Error('MODEL_DISABLED_RULES_ONLY'); };
  const off = await call(ask(), a);
  assert.equal(off.status, 503); assert.equal((await off.json() as any).code, 'MODEL_DISABLED_RULES_ONLY');
  modelImpl = async () => ({ text: 'I think it is fine.', provider: 'Stand-in', model: 'm' });
  const garbled = await call(ask(), a);
  assert.equal(garbled.status, 502); assert.equal((await garbled.json() as any).code, 'PLAYBOOK_ANSWER_INVALID');
  modelImpl = () => new Promise(() => {});
  const started = Date.now();
  const slow = await call(ask(), a);
  assert.equal(slow.status, 504); assert.equal((await slow.json() as any).code, 'BRIDGE_DEADLINE');
  assert.ok(Date.now() - started < 2500, 'the bridge answered before its deadline');
  modelImpl = async () => ({ text: GOOD_REPLY, provider: 'Stand-in', model: 'stand-in-model' });
});

test('the model reply is fitted to the contract without inventing anything', () => {
  const r = readPlaybookReply('{"findings":[{"summary":"' + 'x'.repeat(700) + '","evidence_class":"Recorded Field"}],"next_human_step":"Ask for the bank letter.","innocent_explanations":["a","b","c","d","e","f"]}');
  assert.ok(r);
  assert.equal(r!.findings[0].summary.length, 600);
  assert.equal(r!.next_human_step, 'A person checks this: Ask for the bank letter.');
  assert.equal(r!.innocent_explanations.length, 5);
  assert.equal(readPlaybookReply('{"findings":[],"next_human_step":"A person"}'), null);
  assert.equal(readPlaybookReply('no json here'), null);
  assert.match(readPlaybookReply('{"findings":[{"summary":"Approve in OpenMausBot\'s flow. The fraudster lied.","evidence_class":"Inference"}],"next_human_step":"A person reviews."}')!.findings[0].summary, /^Approve in ClaimTrace flow\. The person of interest lied\.$/);
});

test('end to end: agent chat asks the bridge, reports claims_agents_service, and the status shows 11 playbooks and no key; with the bridge down the rules answer and say why', async () => {
  resetAgentsStore(); resetBridgeOutcomes();
  const chatEnv = { CLAIMTRACE_CLAIMS_AGENTS_URL: `${base}/answer`, CLAIMTRACE_CLAIMS_AGENTS_KEY: KEY } as NodeJS.ProcessEnv;
  const api = express(); api.use(express.json()); api.use('/api/v1', agentsApiRoutes({ env: chatEnv }));
  const srv = api.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/v1`;
  const as = { 'x-tenant-id': A.tenant_id, 'x-nahashield-demo-user': A.user_id, 'x-nahashield-demo-role': 'head_of_forensics' };
  try {
    const r = await fetch(`${url}/agents/document_evidence_analyst/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'e2e-1', ...as }, body: JSON.stringify({ case_ref: CLAIM_A.claim_id, message: 'What is missing?' }) });
    const body = await r.json() as any;
    assert.equal(body.written_by, 'claims_agents_service', JSON.stringify(body));
    assert.equal(body.playbook.name, 'Document Evidence Analyst');
    assert.ok(parseBackendAnswer(body));
    assert.equal(body.approval_card.send_disabled, true);
    const status = await (await fetch(`${url}/agents/backend/status`, { headers: as })).json() as any;
    assert.equal(status.configured, true);
    assert.equal(status.playbook_count, 11);
    assert.equal(status.bridge_host, new URL(base).host);
    assert.deepEqual({ outcome: status.last_call.outcome, code: status.last_call.code }, { outcome: 'ok', code: 'OK' });
    assert.equal(status.mapping.length, 11);
    assert.equal(JSON.stringify(status).includes(KEY), false, 'no key in the status');
    const other = await fetch(`${url}/agents/document_evidence_analyst/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'e2e-2', 'x-tenant-id': B.tenant_id, 'x-nahashield-demo-user': B.user_id, 'x-nahashield-demo-role': 'head_of_forensics' }, body: JSON.stringify({ case_ref: CLAIM_A.claim_id, message: 'What is missing?' }) });
    const otherBody = await other.json() as any;
    assert.equal(otherBody.written_by, 'built_in_rules');
    assert.match(otherBody.answered_by, /can't see claim SYN-CLM-A01 in your organisation/);
    assert.equal(JSON.stringify(otherBody).includes('Synthetic Person A'), false);
    const downEnv = { ...chatEnv, CLAIMTRACE_CLAIMS_AGENTS_URL: 'http://127.0.0.1:9/api/claims-agents-bridge/answer' };
    const down = express(); down.use(express.json()); down.use('/api/v1', agentsApiRoutes({ env: downEnv }));
    const dsrv = down.listen(0, '127.0.0.1'); await new Promise((r) => dsrv.once('listening', r));
    try {
      const d = await (await fetch(`http://127.0.0.1:${(dsrv.address() as AddressInfo).port}/api/v1/agents/document_evidence_analyst/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'e2e-3', ...as }, body: JSON.stringify({ case_ref: CLAIM_A.claim_id, message: 'What is missing?' }) })).json() as any;
      assert.equal(d.written_by, 'built_in_rules');
      assert.equal(d.answered_by, 'ClaimTrace built-in rules answered, because the claims-agents bridge could not be reached.');
      assert.ok(d.findings.length > 0, 'the rules\' answer is shown, not hidden');
    } finally { dsrv.close(); }
  } finally { srv.close(); }
});


test('real insurer mode blocks the claims-agents bridge before authentication or model execution',async()=>{const app=express();app.use(express.json());app.use('/api/claims-agents-bridge',claimsAgentsBridgeRoutes({env:{CLAIMTRACE_DATA_MODE:'insurer',CLAIMTRACE_CLAIMS_AGENTS_KEY:KEY} as NodeJS.ProcessEnv,runAsTenant:iso.runAsTenant,model:async()=>{throw new Error('must not run')}}));const srv=app.listen(0,'127.0.0.1');await new Promise(r=>srv.once('listening',r));try{const url='http://127.0.0.1:'+(srv.address() as AddressInfo).port+'/api/claims-agents-bridge/status';const res=await fetch(url);assert.equal(res.status,503);assert.equal((await res.json()).code,'NOT_CONNECTED')}finally{srv.close()}});

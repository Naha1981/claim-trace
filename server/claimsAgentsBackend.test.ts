// ClaimTrace's side of the claims-agents bridge. SYNTHETIC DATA, no real people.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { askClaimsAgentsBackend, claimsAgentsBackendConfig, claimsAgentsBackendUrl, lastBridgeOutcome, parseBackendAnswer, resetBridgeOutcomes, type BackendFetch } from './claimsAgentsBackend';
import { ASSERTION_HEADER, verifyAssertion } from './claimsAgentsAssertion';
import { agentsApiRoutes, resetAgentsStore } from './agentsApi';
import { resetWorkspaceStore } from './workspaceApi';

const KEY = 'Synthetic-bridge-signing-key-0123456789abcdef';
const ENV = { CLAIMTRACE_CLAIMS_AGENTS_URL: 'https://agents.example.invalid/api/claims-agents-bridge/answer', CLAIMTRACE_CLAIMS_AGENTS_KEY: KEY };
const WHO = { tenant_id: 'ten_syn_a', user_id: 'usr_syn_a', role: 'insurer_admin' };
const PLAYBOOK = { key: 'consent-insurable-interest-analyst', name: 'Consent & Insurable-Interest Analyst', package: 'naha-claims-integrity', release: '1.0.0' };
const good = { findings: [{ summary: 'Two documents missing.', evidence_class: 'Verified Fact' }], next_human_step: 'A person requests the documents.', innocent_explanations: ['Families send documents in stages.'], playbook: PLAYBOOK };
const PAYLOAD = { agent_id: 'intake_fnol_triage', case_ref: null, message: 'm', rules_findings: [] };
type Seen = { body?: any; headers: Record<string, string> };
const replying = (body: unknown, status = 200): { fetch: BackendFetch; seen: Seen[] } => {
  const seen: Seen[] = [];
  return { seen, fetch: async (_u, init) => { seen.push({ body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers }); return { ok: status < 400, status, json: async () => body }; } };
};

test('only https or a same-machine address counts as a bridge address', () => {
  assert.equal(claimsAgentsBackendUrl({}), null);
  assert.equal(claimsAgentsBackendUrl({ CLAIMTRACE_CLAIMS_AGENTS_URL: 'http://agents.example.invalid/' }), null);
  assert.ok(claimsAgentsBackendUrl({ CLAIMTRACE_CLAIMS_AGENTS_URL: 'https://agents.example.invalid/v1' }));
  assert.ok(claimsAgentsBackendUrl({ CLAIMTRACE_CLAIMS_AGENTS_URL: 'http://127.0.0.1:8787/' }));
});

test('the bridge is switched on only when both settings are set, and the key must be at least 32 characters', () => {
  assert.equal(claimsAgentsBackendConfig({ CLAIMTRACE_CLAIMS_AGENTS_URL: ENV.CLAIMTRACE_CLAIMS_AGENTS_URL }).configured, false);
  assert.match(String(claimsAgentsBackendConfig({ CLAIMTRACE_CLAIMS_AGENTS_URL: ENV.CLAIMTRACE_CLAIMS_AGENTS_URL }).reason), /CLAIMTRACE_CLAIMS_AGENTS_KEY/);
  assert.equal(claimsAgentsBackendConfig({ ...ENV, CLAIMTRACE_CLAIMS_AGENTS_KEY: 'short-key' }).configured, false);
  assert.equal(claimsAgentsBackendConfig({ CLAIMTRACE_CLAIMS_AGENTS_KEY: KEY }).configured, false);
  assert.deepEqual(claimsAgentsBackendConfig(ENV), { configured: true, url: ENV.CLAIMTRACE_CLAIMS_AGENTS_URL, host: 'agents.example.invalid', reason: null });
});

test('the answer is checked strictly: a next step that is not for a person, or a missing evidence class, falls back to the rules', () => {
  assert.ok(parseBackendAnswer(good));
  assert.equal(parseBackendAnswer({ ...good, next_human_step: 'Payment released.' }), null);
  assert.equal(parseBackendAnswer({ ...good, findings: [{ summary: 'x' }] }), null);
  assert.equal(parseBackendAnswer({ ...good, findings: [{ summary: 'x'.repeat(601), evidence_class: 'Inference' }] }), null);
  assert.equal(parseBackendAnswer('nonsense'), null);
});

test('not configured, failing, off-contract or not naming its playbook: the built-in rules answer and say why in plain words', async () => {
  resetBridgeOutcomes();
  const off = await askClaimsAgentsBackend({}, WHO, PAYLOAD);
  assert.equal(off.used, 'built_in_rules');
  assert.match(off.used === 'built_in_rules' ? off.reason : '', /switched off/);
  const down = await askClaimsAgentsBackend(ENV, WHO, PAYLOAD, replying({ error: 'x', code: 'MODEL_DISABLED_RULES_ONLY' }, 503).fetch);
  assert.equal(down.used, 'built_in_rules');
  assert.match(down.used === 'built_in_rules' ? down.reason : '', /no AI model is switched on/);
  assert.equal((await askClaimsAgentsBackend(ENV, WHO, PAYLOAD, replying({ findings: 'x' }).fetch)).used, 'built_in_rules');
  const unnamed = await askClaimsAgentsBackend(ENV, WHO, PAYLOAD, replying({ ...good, playbook: undefined }).fetch);
  assert.equal(unnamed.used === 'built_in_rules' && unnamed.code, 'CONTRACT_MISMATCH');
  const thrower: BackendFetch = async () => { throw new Error('down'); };
  const unreachable = await askClaimsAgentsBackend(ENV, WHO, PAYLOAD, thrower);
  assert.equal(unreachable.used === 'built_in_rules' && unreachable.reason, 'the claims-agents bridge could not be reached');
  assert.deepEqual({ ...lastBridgeOutcome(WHO.tenant_id), at: 'x' }, { outcome: 'failed', code: 'UNREACHABLE', http_status: null, at: 'x', playbook: null });
  const hidden = await askClaimsAgentsBackend(ENV, WHO, { ...PAYLOAD, case_ref: 'SYN-CLM-404' }, replying({ code: 'CASE_NOT_VISIBLE' }, 404).fetch);
  assert.equal(hidden.used === 'built_in_rules' && hidden.reason, "the claims-agents bridge can't see claim SYN-CLM-404 in your organisation");
});

test('every call carries a signed assertion for the signed-in person; the key itself never leaves', async () => {
  const svc = replying(good);
  const r = await askClaimsAgentsBackend(ENV, WHO, PAYLOAD, svc.fetch);
  assert.equal(r.used, 'claims_agents_service');
  const sent = svc.seen[0];
  assert.equal(sent.headers.authorization, undefined);
  assert.equal(JSON.stringify(sent).includes(KEY), false, 'the signing key is not in any header or the body');
  const check = verifyAssertion(ENV, sent.headers[ASSERTION_HEADER]);
  assert.ok(check.ok);
  assert.deepEqual(check.ok && { t: check.claims.tenant_id, u: check.claims.user_id, r: check.claims.role, aud: check.claims.aud }, { t: 'ten_syn_a', u: 'usr_syn_a', r: 'insurer_admin', aud: 'claims-agents-bridge' });
  assert.equal(sent.body.contract, 'ct-claims-agents-1');
  assert.equal('tenant_id' in sent.body, false, 'no organisation id in the body');
  assert.deepEqual(r.used === 'claims_agents_service' && r.playbook, PLAYBOOK);
  assert.equal(lastBridgeOutcome(WHO.tenant_id)?.outcome, 'ok');
});

test('wired into agent chat: the playbook writes the answer, it is named, the message is redacted and the approval card cannot be removed', async () => {
  resetWorkspaceStore(); resetAgentsStore();
  const svc = replying({ ...good, approval_card: { send_disabled: false } });
  const app = express(); app.use(express.json());
  app.use('/v1', agentsApiRoutes({ env: ENV, backendFetch: svc.fetch }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    const r = await fetch(`${base}/v1/agents/intake_fnol_triage/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'ca-1' }, body: JSON.stringify({ message: 'Check ID 8001015009084 please' }) });
    const body = await r.json() as any;
    assert.equal(r.status, 200, JSON.stringify(body));
    assert.equal(body.written_by, 'claims_agents_service');
    assert.equal(body.playbook.key, 'consent-insurable-interest-analyst');
    assert.match(body.answered_by, /Consent & Insurable-Interest Analyst.*claims_agents_service/);
    assert.equal(body.label, 'AI draft for human review');
    assert.ok(parseBackendAnswer(body), 'the answer ClaimTrace shows passes the validator');
    assert.equal(body.findings[0].summary, 'Two documents missing.');
    assert.equal(body.approval_card.send_disabled, true);
    assert.equal(body.approval_card.status, 'awaiting_human_approval');
    assert.equal(JSON.stringify(svc.seen[0].body).includes('8001015009084'), false, 'the ID number is redacted before it leaves');
    assert.equal(svc.seen[0].body.agent_id, 'intake_fnol_triage');
    const audit = await (await fetch(`${base}/v1/agents/intake_fnol_triage/audit`, { headers: { 'x-nahashield-demo-role': 'compliance_dpo' } })).json() as any;
    const row = audit.items.find((e: any) => e.action === 'agent.claims_agents_bridge');
    assert.ok(row, 'one audit row for the bridge call');
    assert.deepEqual({ playbook: row.details.playbook, outcome: row.details.outcome, actor: row.actor_id }, { playbook: 'consent-insurable-interest-analyst', outcome: 'ok', actor: 'usr_demo' });
    assert.equal(JSON.stringify(row).includes('8001015009084') || JSON.stringify(row).includes(KEY), false, 'no message text and no key in the audit row');
  } finally { srv.close(); }
});

test('an agent with no playbook never calls the bridge and says so', async () => {
  resetWorkspaceStore(); resetAgentsStore();
  const svc = replying(good);
  const app = express(); app.use(express.json());
  app.use('/v1', agentsApiRoutes({ env: ENV, backendFetch: svc.fetch }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1/agents/ombud_complaints/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'ca-2' }, body: JSON.stringify({ message: 'Any complaints?' }) });
    const body = await r.json() as any;
    assert.equal(body.written_by, 'built_in_rules');
    assert.match(body.answered_by, /built-in rules answered, because no claims-agents playbook covers this agent/);
    assert.equal(svc.seen.length, 0);
  } finally { srv.close(); }
});

test('AI on (own key): agent chat adds a labelled AI draft on top of the rules; findings and approval card unchanged; failure leaves the rules', async () => {
  resetWorkspaceStore(); resetAgentsStore();
  const prompts: string[] = [];
  const run = async (modelReply: (p: string) => Promise<{ text: string; provider: string; model: string }>) => {
    const app = express(); app.use(express.json());
    app.use('/v1', agentsApiRoutes({ env: { CLAIMTRACE_MODEL_MODE: 'cloud_api' }, modelReply }));
    const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
    try {
      const r = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1/agents/intake_fnol_triage/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `ai-${prompts.length}` }, body: JSON.stringify({ message: 'Check ID 8001015009084 please' }) });
      return await r.json() as any;
    } finally { srv.close(); }
  };
  const withAi = await run(async (p) => { prompts.push(p); return { text: 'Confirmed: documents are missing.', provider: 'Your AI provider (ai.example.invalid) · draft', model: 'm' }; });
  assert.equal(withAi.ai_draft.text, 'Confirmed: documents are missing.');
  assert.match(withAi.ai_draft.label, /A person checks it; it decides nothing/);
  assert.equal(withAi.written_by, 'built_in_rules');
  assert.equal(withAi.approval_card.send_disabled, true);
  assert.ok(withAi.findings.length >= 0 && Array.isArray(withAi.findings));
  assert.equal(prompts[0].includes('8001015009084'), false, 'the ID number is redacted before the AI sees it');
  const failed = await run(async () => { throw new Error('CLOUD_MODEL_HTTP_401'); });
  assert.equal(failed.ai_draft, undefined);
  assert.match(failed.ai_note, /CLOUD_MODEL_HTTP_401/);
  assert.equal(failed.approval_card.send_disabled, true);
});

test('the insurer administrator can ask an agent (and the room); a beneficiary still cannot', async () => {
  resetAgentsStore(); resetBridgeOutcomes();
  const app = express(); app.use(express.json()); app.use('/api/v1', agentsApiRoutes({ env: {} as NodeJS.ProcessEnv }));
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/v1`;
  const ask = (role: string, route: string) => fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `adm-${role}-${route}`, 'x-tenant-id': 'ten_syn_a', 'x-nahashield-demo-user': 'usr_syn_a', 'x-nahashield-demo-role': role }, body: JSON.stringify({ message: 'What is missing?' }) });
  try {
    const chat = await ask('insurer_admin', '/agents/document_evidence_analyst/chat');
    assert.equal(chat.status, 200);
    assert.equal((await chat.json() as any).approval_card.send_disabled, true);
    assert.equal((await ask('insurer_admin', '/group-chat')).status, 200);
    assert.equal((await ask('beneficiary', '/agents/document_evidence_analyst/chat')).status, 403);
  } finally { srv.close(); }
});

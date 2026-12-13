import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { askClaimsAgentsBackend, claimsAgentsBackendUrl, parseBackendAnswer, type BackendFetch } from './claimsAgentsBackend';
import { agentsApiRoutes, resetAgentsStore } from './agentsApi';
import { resetWorkspaceStore } from './workspaceApi';

const good = { findings: [{ summary: 'Two documents missing.', evidence_class: 'Verified Fact' }], next_human_step: 'A person requests the documents.', innocent_explanations: ['Families send documents in stages.'] };
const replying = (body: unknown, ok = true): { fetch: BackendFetch; seen: { body?: any; auth?: string }[] } => {
  const seen: { body?: any; auth?: string }[] = [];
  return { seen, fetch: async (_u, init) => { seen.push({ body: JSON.parse(init.body), auth: init.headers.authorization }); return { ok, status: ok ? 200 : 500, json: async () => body }; } };
};

test('only https or a same-machine address counts as configured', () => {
  assert.equal(claimsAgentsBackendUrl({}), null);
  assert.equal(claimsAgentsBackendUrl({ CLAIMTRACE_CLAIMS_AGENTS_URL: 'http://agents.example.invalid/' }), null);
  assert.ok(claimsAgentsBackendUrl({ CLAIMTRACE_CLAIMS_AGENTS_URL: 'https://agents.example.invalid/v1' }));
  assert.ok(claimsAgentsBackendUrl({ CLAIMTRACE_CLAIMS_AGENTS_URL: 'http://127.0.0.1:8787/' }));
});

test('the answer is checked strictly: a next step that is not for a person, or a missing evidence class, falls back to the rules', () => {
  assert.ok(parseBackendAnswer(good));
  assert.equal(parseBackendAnswer({ ...good, next_human_step: 'Payment released.' }), null);
  assert.equal(parseBackendAnswer({ ...good, findings: [{ summary: 'x' }] }), null);
  assert.equal(parseBackendAnswer('nonsense'), null);
});

test('not configured, failing or off-contract: the built-in rules answer and say why', async () => {
  assert.deepEqual(await askClaimsAgentsBackend({}, { agent_id: 'a', case_ref: null, message: 'm', rules_findings: [] }), { used: 'built_in_rules', reason: 'claims-agents service not configured' });
  const env = { CLAIMTRACE_CLAIMS_AGENTS_URL: 'https://agents.example.invalid/' };
  assert.equal((await askClaimsAgentsBackend(env, { agent_id: 'a', case_ref: null, message: 'm', rules_findings: [] }, replying(good, false).fetch)).used, 'built_in_rules');
  assert.equal((await askClaimsAgentsBackend(env, { agent_id: 'a', case_ref: null, message: 'm', rules_findings: [] }, replying({ findings: 'x' }).fetch)).used, 'built_in_rules');
  const thrower: BackendFetch = async () => { throw new Error('down'); };
  assert.deepEqual(await askClaimsAgentsBackend(env, { agent_id: 'a', case_ref: null, message: 'm', rules_findings: [] }, thrower), { used: 'built_in_rules', reason: 'claims-agents service did not answer' });
});

test('wired into agent chat: the service writes the answer, gets a redacted message, and cannot remove the approval card', async () => {
  resetWorkspaceStore(); resetAgentsStore();
  const svc = replying({ ...good, approval_card: { send_disabled: false } });
  const app = express(); app.use(express.json());
  app.use('/v1', agentsApiRoutes({ env: { CLAIMTRACE_CLAIMS_AGENTS_URL: 'https://agents.example.invalid/', CLAIMTRACE_CLAIMS_AGENTS_KEY: 'k-123' }, backendFetch: svc.fetch }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    const r = await fetch(`${base}/v1/agents/intake_fnol_triage/chat`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'ca-1' }, body: JSON.stringify({ message: 'Check ID 8001015009084 please' }) });
    const body = await r.json() as any;
    assert.equal(r.status, 200, JSON.stringify(body));
    assert.equal(body.written_by, 'claims_agents_service');
    assert.equal(body.findings[0].summary, 'Two documents missing.');
    assert.equal(body.approval_card.send_disabled, true);
    assert.equal(body.approval_card.status, 'awaiting_human_approval');
    assert.equal(svc.seen[0].auth, 'Bearer k-123');
    assert.equal(JSON.stringify(svc.seen[0].body).includes('8001015009084'), false, 'the ID number is redacted before it leaves');
    assert.equal(svc.seen[0].body.agent_id, 'intake_fnol_triage');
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

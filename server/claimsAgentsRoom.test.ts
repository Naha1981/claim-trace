// The existing chat room asks the claims-agents bridge first for the 11 playbook specialists.
// SYNTHETIC DATA, no real people. No outside network: the bridge answers through a stand-in fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { insuranceTeamRoutes } from './insuranceTeam';
import { roomBridgeReply } from './agentsApi';
import { parseBackendAnswer, type BackendFetch } from './claimsAgentsBackend';
import { replyProvenance } from '../src/lib/agent/provenance';

const KEY = 'Synthetic-bridge-signing-key-0123456789abcdef';
const ENV = { CLAIMTRACE_CLAIMS_AGENTS_URL: 'http://127.0.0.1:9/api/claims-agents-bridge/answer', CLAIMTRACE_CLAIMS_AGENTS_KEY: KEY } as NodeJS.ProcessEnv;
const DOC_TEAM_ID = '1616c155-c61f-4deb-8aa1-c59da05042f0';
const ASSISTANT_TEAM_ID = '0cda9aa4-727c-4862-a9ec-9f3c5f0e827b';
const answer = { findings: [{ summary: 'Confirmed: the death certificate copy is missing.', evidence_class: 'Recorded Field' }], next_human_step: 'A person requests the certificate.', innocent_explanations: ['Families often send documents in stages.'], playbook: { key: 'document-evidence-analyst', name: 'Document Evidence Analyst', package: 'naha-claims-integrity', release: '1.0.0' }, model: 'Stand-in · m' };

async function room(bridgeFetch: BackendFetch, env = ENV) {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { (req as any).authUser = { user: { user_id: 'usr_syn_a', tenant_id: 'ten_syn_a', role: 'insurer_admin', email: 'a@synthetic.invalid' }, via: 'token' }; next(); });
  let modelCalls = 0;
  app.use('/team', insuranceTeamRoutes(async () => { modelCalls++; return { text: 'Model draft.', provider: 'Your AI provider · draft', model: 'm' }; }, undefined, undefined,
    (req, teamId, caseRef, text) => roomBridgeReply({ env, req, teamId, caseRef, text, backendFetch: bridgeFetch })));
  const s = app.listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r));
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  const post = (agent_id: string, route = '/team/chat') => fetch(base + route, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ agent_id, text: 'SYN-CASE fictional question: what is missing?', synthetic_only: true }) });
  return { post, close: () => s.close(), modelCalls: () => modelCalls };
}

test('a playbook specialist in the room is answered by the bridge, names the playbook, keeps the approval card and is labelled an AI draft', async () => {
  const seen: string[] = [];
  const r = await room(async (url) => { seen.push(url); return { ok: true, status: 200, json: async () => answer }; });
  try {
    const res = await r.post(DOC_TEAM_ID);
    const body = await res.json() as any;
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.written_by, 'claims_agents_service');
    assert.equal(body.playbook, 'document-evidence-analyst');
    assert.match(body.text, /^The claims-agents playbook "Document Evidence Analyst" answered \(claims_agents_service\)/);
    assert.match(body.text, /Approval card: waiting for a person/);
    assert.equal(body.approval_card.send_disabled, true);
    assert.equal(replyProvenance(body).label, 'AI draft for human review · claims-agents playbook: Document Evidence Analyst · Stand-in · m');
    assert.equal(r.modelCalls(), 0, 'one answer: the playbook, not a second model draft');
    assert.equal(seen.length, 1);
  } finally { r.close(); }
});

test('the bridge fails: the room shows the built-in rules answer, says why, and is labelled as rules, not as AI or sample', async () => {
  const r = await room(async () => ({ ok: false, status: 503, json: async () => ({ code: 'MODEL_DISABLED_RULES_ONLY' }) }));
  try {
    const res = await r.post(DOC_TEAM_ID);
    const body = await res.json() as any;
    assert.equal(body.written_by, 'built_in_rules');
    assert.match(body.text, /^ClaimTrace built-in rules answered, because no AI model is switched on/);
    assert.match(body.text, /Findings:\n1\. \[Unknown\] No claim was picked, so the built-in rules checked nothing\./);
    assert.equal(replyProvenance(body).kind, 'rules');
    assert.equal(r.modelCalls(), 0);
  } finally { r.close(); }
});

test('the stream route sends the bridge answer as one piece, then done with the same fields', async () => {
  const r = await room(async () => ({ ok: true, status: 200, json: async () => answer }));
  try {
    const raw = await (await r.post(DOC_TEAM_ID, '/team/chat/stream')).text();
    const names = [...raw.matchAll(/^event: (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(names, ['start', 'delta', 'done']);
    const done = JSON.parse(/event: done\ndata: (.+)/.exec(raw)![1]);
    assert.equal(done.written_by, 'claims_agents_service');
    assert.equal(done.playbook, 'document-evidence-analyst');
  } finally { r.close(); }
});

test('bridge switched off, or a specialist without a playbook: the room works exactly as before', async () => {
  const never: BackendFetch = async () => { throw Error('must not be called'); };
  const off = await room(never, {} as NodeJS.ProcessEnv);
  try {
    const body = await (await off.post(DOC_TEAM_ID)).json() as any;
    assert.equal(body.text, 'Model draft.');
    assert.equal(body.written_by, undefined);
    assert.equal(off.modelCalls(), 1);
  } finally { off.close(); }
  const on = await room(never);
  try {
    const body = await (await on.post(ASSISTANT_TEAM_ID)).json() as any;
    assert.equal(body.text, 'Model draft.');
  } finally { on.close(); }
  assert.equal(parseBackendAnswer(answer) !== null, true);
});

test('another organisation\'s claim in the room: refused before anything is read, in plain words, and the bridge is never asked', async () => {
  const app = express(); app.use(express.json());
  let bridgeCalls = 0, modelCalls = 0;
  const own = new Map([['SYN-CLM-B01', { claim_id: 'SYN-CLM-B01' }]]);
  app.use('/team', insuranceTeamRoutes(async () => { modelCalls++; return { text: 'x', provider: 'p', model: 'm' }; }, ((ref: string) => own.get(ref)) as never, undefined, async () => { bridgeCalls++; return null; }));
  const s = app.listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r));
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  try {
    const r = await fetch(base + '/team/chat', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ agent_id: DOC_TEAM_ID, text: 'SYN-CASE fictional question', synthetic_only: true, case_ref: 'SYN-CLM-A01' }) });
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "ClaimTrace can't see claim SYN-CLM-A01 in your organisation, so nothing about it was read. Pick one of your organisation's claims in the case picker.", code: 'CASE_NOT_VISIBLE' });
    assert.deepEqual({ bridgeCalls, modelCalls }, { bridgeCalls: 0, modelCalls: 0 });
  } finally { s.close(); }
});

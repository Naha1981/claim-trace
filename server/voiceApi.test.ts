import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';
import { resetVoiceStore } from './voiceStore';

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore();
  resetVoiceStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `vo-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('P1-8: redact-before-preview, 12 commands, confirm flow, reply draft, no raw audio, tenant-safe', () => withServer(async () => {
  // Transcribe: PII redacted, no audio stored.
  const t = await call('POST', '/v1/voice/transcribe', { transcript_text: 'check claim status for ID 8001015009088 on 0821234567', engine: 'vosk-browser' });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.ok(!t.body.redacted_transcript.includes('8001015009088'));
  assert.equal(t.body.raw_audio_stored, false);
  assert.equal(t.body.mode, 'live-local');
  // Commands list: exactly 12.
  const cmds = await call('GET', '/v1/voice/commands');
  assert.equal(cmds.body.count, 12);
  assert.ok(cmds.body.never_by_voice.includes('approve'));
  // Unsafe command resolves to nothing.
  const bad = await call('POST', '/v1/voice/command', { command_text: 'approve the claim', confirmed: true });
  assert.equal(bad.body.resolved, false);
  // Navigation command: preview then confirm.
  const prev = await call('POST', '/v1/voice/command', { command_text: 'open claims' });
  assert.equal(prev.body.confirmed, false);
  assert.equal(prev.body.href, '/claims');
  const conf = await call('POST', '/v1/voice/command', { command_text: 'open claims', confirmed: true });
  assert.equal(conf.body.executed, true);
  assert.equal(conf.body.automatic_adverse_action, false);
  // Claim-ref command against a real claim.
  const mk = await call('POST', '/v1/claims', { policy_id: 'pol_vo', claim_type: 'funeral', deceased_person_id: 'psn_dvo', claimant_person_id: 'psn_cvo', date_of_death: '2026-11-20', amount_claimed_cents: 100000, channel: 'branch', consent_id: 'cns_vo' });
  const id = mk.body.claim_id;
  const st = await call('POST', '/v1/voice/command', { command_text: `check claim status ${id}`, confirmed: true });
  assert.equal(st.status, 200, JSON.stringify(st.body));
  assert.equal(st.body.claim_ref, id);
  // Unknown claim ref -> 404.
  assert.equal((await call('POST', '/v1/voice/command', { command_text: 'check claim status CLM-2026-99999', confirmed: true })).status, 404);
  // Voice-memo reply: draft only, redacted, audited.
  const rep = await call('POST', '/v1/voice/reply', { claim_id: id, transcript_text: 'Client asked us to call back on 0821234567' }, { 'x-nahashield-demo-role': 'agent' });
  assert.equal(rep.status, 201, JSON.stringify(rep.body));
  assert.equal(rep.body.status, 'draft');
  assert.equal(rep.body.send_disabled, true);
  assert.ok(!rep.body.redacted_transcript.includes('0821234567'));
  const audit = await call('GET', `/v1/claims/${id}/audit`);
  const actions = audit.body.items.map((e: { action: string }) => e.action);
  assert.ok(actions.includes('voice.reply_drafted') && actions.includes('voice.command_confirmed'));
  // Cross-tenant: the claim ref is invisible.
  const other = { 'x-tenant-id': 'ten_other' };
  assert.equal((await call('POST', '/v1/voice/command', { command_text: `check claim status ${id}`, confirmed: true }, other)).status, 404);
}));

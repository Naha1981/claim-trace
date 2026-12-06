import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Own the whole middleware/key/workspace fixture root even outside the baseline runner.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-review-failure-http-'));
process.env.NAHASHIELD_DATA_DIR = path.join(root, 'data');
after(() => { fs.rmSync(root, { recursive: true, force: true }); });
const { NahaShieldStore } = await import('./store');
const { workspaceIsolation } = await import('./workspaceIsolation');

test('review-outcome failure cannot pass original-store health; another selected workspace stays available', async t => {
  // The object supplied as middleware original is a synthetic local workspace,
  // avoiding any configured original-plane DB even in a direct test invocation.
  const original = new NahaShieldStore('ws_' + 'd7'.repeat(16)); await original.init();
  const state = original.getSnapshot(); const p = state.agent_proposals.find(x => x.status === 'pending')!;
  assert(p, 'nonempty synthetic pending proposal fixture');
  const fault = t.mock.method(original, 'logAudit', async () => { throw Error('PRIVATE_SYNTHETIC_REVIEW_FAILURE'); });
  try { await assert.rejects(original.reviewClaimAgentProposal({ claim_id: p.claim_id, proposal_id: p.proposal_id, decision: 'reject', reviewer_note: 'Synthetic explicit rejection', actor_role: 'head_of_forensics', actor_id: 'synthetic', actor_name: 'Synthetic Reviewer' }), /PRIVATE_SYNTHETIC_REVIEW_FAILURE/); }
  finally { fault.mock.restore(); }
  const isolated = workspaceIsolation(original); const app = express(); let healthHandlerCalls = 0;
  app.use('/api', isolated.middleware);
  app.get('/api/health', (_req, res) => { healthHandlerCalls++; res.json({ ok: true }); });
  app.get('/api/probe', (_req, res) => res.json({ org: isolated.store.getSnapshot().org_id }));
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const health = await fetch(url + '/api/health'); assert.equal(health.status, 503);
    assert.deepEqual(await health.json(), { error: 'Workspace unavailable. No shared fallback was used.' });
    assert.equal(healthHandlerCalls, 0);
    const other = await fetch(url + '/api/probe'); assert.equal(other.status, 200);
    assert.notEqual((await other.json()).org, state.org_id);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

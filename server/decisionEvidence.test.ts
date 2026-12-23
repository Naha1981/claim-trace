// Step 2 (F4) — no clearing without at least one cited piece of evidence, enforced on the
// decision API itself (POST /api/decisions, target_type claim_review): missing evidence is
// refused, evidence from another claim is refused, this claim's own evidence is accepted
// and kept with the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';
import { claimDocuments } from '../src/lib/engine/routing/claimDocuments';

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

test('F4: the decision API refuses a clearing claim decision without cited evidence from that claim', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-step2-decisions-'));
  fs.mkdirSync(path.join(root, 'data'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: {
      ...baselineEnvironment(root),
      PORT: String(port),
      NAHASHIELD_LOGIN: 'on',
      NAHASHIELD_SCHEDULER: 'off',
      NAHASHIELD_AUTH_SECRET: 'step2-decisions-secret-'.repeat(2),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = ''; child.stdout.on('data', (b) => { output += b; }); child.stderr.on('data', (b) => { output += b; });
  try {
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (child.exitCode !== null) assert.fail('server exited early:\n' + output.slice(-2000));
      if (output.includes('Running on http')) break;
      if (Date.now() > deadline) assert.fail('server did not start in 90s:\n' + output.slice(-2000));
      await new Promise((r) => setTimeout(r, 200));
    }
    const call = async (m: string, p: string, body?: unknown, h: Record<string, string> = {}) => {
      const r = await fetch(base + p, { method: m, headers: { origin: base, 'content-type': 'application/json', ...h }, body: body === undefined ? undefined : JSON.stringify(body) });
      let j: any = null; try { j = await r.json(); } catch { /* not json */ }
      return { status: r.status, body: j };
    };
    const login = await call('POST', '/api/auth/login', { email: 'claims.manager@sample.claimtrace.test', password: 'Sample#2026' });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const auth = { authorization: `Bearer ${login.body.access_token}` };
    const clear = (evidence_refs?: string[]) => call('POST', '/api/decisions', {
      target_type: 'claim_review',
      target_ref: 'SYN-CLM-002',
      selected_action: 'cleared_innocent',
      objective_reasons: ['Cited evidence checked'],
      counsel_note: 'Clearing this sample claim with the cited evidence on file.',
      ...(evidence_refs ? { evidence_refs } : {}),
    }, auth);

    // No evidence at all → refused, and the message says what is missing.
    const none = await clear();
    assert.equal(none.status, 400, JSON.stringify(none.body));
    assert.match(String(none.body.error), /cited piece of evidence/);

    // Evidence that belongs to another claim → refused.
    const foreign = await clear(['claim-documents:SYN-TL-04#documents/SYN-DOC-TL04-01']);
    assert.equal(foreign.status, 400, JSON.stringify(foreign.body));
    assert.match(String(foreign.body.error), /not on this claim/);

    // This claim's own attached document → accepted and kept with the record.
    const own = claimDocuments('SYN-CLM-002')[0]!.evidence_ref;
    const ok = await clear([own]);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.ok(ok.body.decision?.decision_id?.startsWith('DEC-'), 'a receipt comes back');
    assert.deepEqual(ok.body.decision?.evidence_refs, [own], 'the citation is kept with the decision record');

    // A decision that does not clear still needs no evidence.
    const keep = await call('POST', '/api/decisions', {
      target_type: 'claim_review',
      target_ref: 'SYN-CLM-001',
      selected_action: 'keep_investigating',
      objective_reasons: ['Still checking the records'],
      counsel_note: 'Keeping this claim open while the records are checked.',
    }, auth);
    assert.equal(keep.status, 201, JSON.stringify(keep.body));
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

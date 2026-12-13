// CI gate: ClaimTrace Assistant boundaries. Any failure here fails the build.
//  1. A full ask, propose and approve round trip, run under the outbound guard, connects to
//     nothing except the test's own local copies (no telemetry, no icons, no model, no internet).
//  2. Assistant code names no outside web address except the six approved lookup sites.
//  3. No analytics or telemetry package is a dependency.
//  4. The product shows no MausBot name or mascot; the Apache and third-party notices are kept.
// SYNTHETIC DATA, no real people.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { installEgressGuard } from '../../server/assistant/egressGuard';
import { isApprovedLookupHost } from '../../server/assistant/allowlist';
import { createAssistantService } from '../../server/assistant/service';
import { standInBackend } from '../../server/assistant/backend';
import { assistantGateway } from '../../server/assistant/gateway';

const root = process.cwd();
const tmp = (n: string) => fs.mkdtempSync(path.join(os.tmpdir(), `ct-gate-${n}-`));
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

test('Assistant round trip contacts nothing outside (fails the build on any outside call)', async () => {
  const guard = installEgressGuard({ allowLoopback: true });
  const servers: http.Server[] = [];
  const listen = (app: express.Express) => new Promise<string>((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(s.address() as { port: number }).port}`));
    servers.push(s);
  });
  try {
    const secret = 's'.repeat(40);
    const svc = await listen(createAssistantService({ tenant: 'ten_demo', secret, dataDir: tmp('svc'), backend: standInBackend(), log: () => {} }));
    const app = express();
    app.use((req, _res, next) => { (req as unknown as { authUser: unknown }).authUser = { user: { user_id: 'usr_gate', role: 'claims_manager', tenant_id: 'ten_demo' }, via: 'token' }; req.headers['x-tenant-id'] = 'ten_demo'; next(); });
    app.use('/api/assistant', assistantGateway({
      env: { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: svc, CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: secret },
      loginOn: () => true, dataDir: tmp('ledger'),
      caseContext: (_r, id) => ({ claim: { claim_id: id, policy_ref: 'SYN-POL-001', claim_type: 'death', status: 'open', claim_amount: 1000, submitted_at: '2026-12-01T08:00:00Z', has_dispute_notice: false }, related_evidence: [], related_policies: [], related_recovery_cases: [], adapters: [], synthetic_only: true }),
      actor: () => ({ role: 'head_of_forensics', userId: 'usr_gate', displayName: 'Gate' }),
    }));
    const gw = await listen(app);
    const ask = await fetch(`${gw}/api/assistant/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ case_id: 'SYN-CLM-001', question: 'Which indicators, and what should a person check next?' }) });
    assert.equal(ask.status, 200, await ask.clone().text());
    const body = await ask.json() as { proposals: Array<{ proposal_id: string }> };
    for (const p of body.proposals) await fetch(`${gw}/api/assistant/proposals/${p.proposal_id}/decision`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'decline' }) });
    await fetch(`${gw}/api/assistant/audit?format=csv`);
    const ports = new Set(servers.map((s) => (s.address() as { port: number }).port));
    const outside = guard.attempts.filter((a) => !(['127.0.0.1', 'localhost'].includes(a.host) && ports.has(a.port)));
    assert.deepEqual(outside, [], `outside connections attempted: ${JSON.stringify(outside)}`);
    assert.ok(guard.attempts.length >= 2, 'the round trip really went through the network layer');
  } finally {
    guard.uninstall();
    await Promise.all(servers.map((s) => new Promise((r) => { s.closeAllConnections(); s.close(r); })));
  }
});

const ASSISTANT_FILES = () => [
  ...fs.readdirSync(path.join(root, 'server/assistant')).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => `server/assistant/${f}`),
  'src/components/agentOps/AssistantPanel.tsx',
];

test('Assistant code names no outside address except the six approved lookup sites (no icons, no trackers)', () => {
  for (const f of ASSISTANT_FILES()) {
    const src = read(f);
    for (const m of src.matchAll(/(?:https?:)?\/\/([a-z0-9.-]+\.[a-z]{2,})(?=[/:"'`\s)])/gi)) {
      assert.ok(isApprovedLookupHost(m[1].toLowerCase()), `${f} names an outside host: ${m[1]}`);
    }
    assert.doesNotMatch(src, /posthog|sentry|mixpanel|segment\.io|amplitude|datadog|google-analytics|gtag\(|favicons/i, `${f} references a tracker or icon service`);
  }
});

test('no analytics or telemetry package is a dependency', () => {
  const pkg = JSON.parse(read('package.json')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const bad = names.filter((n) => /posthog|^@sentry\/|mixpanel|^@segment\/|amplitude|^dd-trace$|datadog|^newrelic$|logrocket|fullstory|hotjar/i.test(n));
  assert.deepEqual(bad, []);
});

test('the product shows no MausBot name or mascot, and the notices are kept', () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (!['node_modules', 'dist'].includes(e.name)) walk(p); continue; }
      if (/maus/i.test(e.name)) { offenders.push(`${p} (file name)`); continue; }
      if (!/\.(tsx?|json|css|html|svg)$/.test(e.name) || /\.(test|spec)\.tsx?$/.test(e.name)) continue;
      read(p).split('\n').forEach((line, i) => {
        const code = line.trim();
        // Attribution comments in adapted files are allowed (Apache 2.0 section 4); visible text is not.
        if (/^(\/\/|\*|\/\*)/.test(code)) return;
        if (/mausbot/i.test(code)) offenders.push(`${p}:${i + 1}`);
      });
    }
  };
  for (const d of ['src', 'server', 'public']) if (fs.existsSync(path.join(root, d))) walk(d);
  assert.deepEqual(offenders, [], 'MausBot name or mascot found in the product');
  const tp = read('THIRD_PARTY.md');
  assert.match(tp, /Apache License, Version 2\.0/);
  assert.match(tp, /Copyright 2026 Milind Soni and OpenMausBot contributors/);
  assert.match(tp, /ClaimTrace Assistant/);
  assert.match(read('external-research/notices/openmausbot-LICENSE'), /Apache License\s+Version 2\.0/);
  assert.equal(fs.existsSync(path.join(root, 'enterprise')), false, 'the non-Apache enterprise folder is never in this repository');
});

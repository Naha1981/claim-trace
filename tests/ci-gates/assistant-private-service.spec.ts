// The ClaimTrace Assistant's private-service setup, proven for free on every CI run (owner decision,
// 13 Dec: no paid staging service before revenue; render.staging.yaml stays ready and unmerged).
//
// Two REAL Assistant copies run as separate processes, started exactly as render.staging.yaml
// starts them (the same start file and the same environment variable names), one per fictional
// insurer, each with its own folder and secret. ClaimTrace's gateway reaches each copy over the
// network with that insurer's secret. Checks: the right insurer reaches the right copy and nobody
// else's; wrong secrets and swapped insurers are refused; each copy's folder holds only its own
// insurer's data; one copy going down does not affect the other; no chat text in either log.
// SYNTHETIC DATA, no real people. Loopback only; nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { assistantGateway } from '../../server/assistant/gateway';
import type { CaseContext } from '../../server/assistant/backend';
import type { RoleId } from '../../src/lib/engine/types';
import { NahaShieldStore } from '../../server/store';

const blueprint = fs.readFileSync('render.staging.yaml', 'utf8');
const START = /^    startCommand: npx tsx (server\/assistant\/serviceMain\.ts)$/m.exec(blueprint)?.[1];
const MARKER = 'PrivatePathMarker-4471';

const freePort = () => new Promise<number>((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); });

interface Copy { tenant: string; secret: string; dir: string; url: string; proc: ChildProcess; out: () => string }
async function startCopy(tenant: string, secret: string): Promise<Copy> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ct-private-${tenant}-`));
  const port = await freePort();
  // The same variables render.staging.yaml gives the private service.
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? os.tmpdir(), NODE_ENV: 'production', ASSISTANT_TENANT: tenant, ASSISTANT_SERVICE_SECRET: secret, ASSISTANT_DATA_DIR: dir, PORT: String(port) };
  const proc = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', START!], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  proc.stdout!.on('data', (d) => { out += String(d); });
  proc.stderr!.on('data', (d) => { out += String(d); });
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`copy for ${tenant} did not start: ${out}`)), 45_000);
    const check = () => { if (/\[assistant-service\] ready/.test(out)) { clearTimeout(t); resolve(); } else if (proc.exitCode !== null) { clearTimeout(t); reject(new Error(out)); } else setTimeout(check, 100); };
    check();
  });
  return { tenant, secret, dir, url: `http://127.0.0.1:${port}`, proc, out: () => out };
}

test('the Assistant runs as one private copy per insurer, exactly as staging would, at no cost', { timeout: 120_000 }, async () => {
  assert.ok(START, 'render.staging.yaml still starts the Assistant copy with serviceMain.ts');
  assert.match(blueprint, /^      - key: ASSISTANT_TENANT$/m);
  assert.match(blueprint, /^      - key: ASSISTANT_SERVICE_SECRET$/m);
  assert.match(blueprint, /^      - key: ASSISTANT_DATA_DIR$/m);

  const store = new NahaShieldStore('ws_' + 'e5'.repeat(16));
  (store as unknown as { stateFile: string }).stateFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-private-store-')), 'state.json');
  await store.init();
  const caseId = store.getSnapshot().claims_preview[0].claim_id;

  const [a, b] = await Promise.all([startCopy('ten_alpha', 'alpha-'.repeat(6)), startCopy('ten_beta', 'beta--'.repeat(6))]);
  const app = express();
  app.use((req, _res, next) => {
    const [tenant, role, id] = String(req.headers['x-test-user'] ?? '').split('|');
    if (id) { (req as unknown as { authUser: unknown }).authUser = { user: { user_id: id, role, tenant_id: tenant }, via: 'token' }; req.headers['x-tenant-id'] = tenant; }
    next();
  });
  const ledger = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-private-ledger-'));
  app.use('/api/assistant', assistantGateway({
    env: { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_ASSISTANT_URL_TEN_ALPHA: a.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_ALPHA: a.secret, CLAIMTRACE_ASSISTANT_URL_TEN_BETA: b.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_BETA: b.secret },
    loginOn: () => true, dataDir: ledger,
    caseContext: (_r, id) => store.getClaimAgentContext(id) as unknown as CaseContext,
    actor: (req) => { const [, role, id] = String(req.headers['x-test-user']).split('|'); return { role: role as RoleId, userId: id, displayName: id }; },
  }));
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const gw = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  const call = async (method: string, p: string, user: string, body?: unknown) => {
    const r = await fetch(`${gw}/api/assistant${p}`, { method, headers: { 'content-type': 'application/json', 'x-test-user': user }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => ({})) as any };
  };
  const ALPHA = 'ten_alpha|head_of_forensics|usr_alpha';
  const ALPHA_PEER = 'ten_alpha|compliance_dpo|usr_alpha_dpo';
  const BETA = 'ten_beta|head_of_forensics|usr_beta';
  try {
    // Each insurer is answered by its own copy, over the network.
    for (const user of [ALPHA, BETA]) {
      const x = await call('POST', '/ask', user, { case_id: caseId, task: 'check_claim', question: `${MARKER} what should a person check?` });
      assert.equal(x.status, 200, JSON.stringify(x.json));
      assert.equal(x.json.answers[0].bot.id, 'claimtrace-assistant');
    }
    // A bot built at insurer Alpha lives on Alpha's copy only.
    const made = await call('POST', '/bots/action', ALPHA, { action: 'create', spec: { name: `${MARKER} bot`, job: 'Looks at parlour and payout patterns for a person.', based_on: 'network-payout', preset: 'read_only', tasks: ['check_claim'] } });
    assert.equal(made.status, 200, JSON.stringify(made.json));
    await call('POST', '/bots/action', ALPHA, { action: 'submit', bot_id: made.json.bot_id });
    assert.equal((await call('POST', '/bots/action', ALPHA_PEER, { action: 'publish', bot_id: made.json.bot_id })).status, 200);
    assert.ok(fs.readFileSync(path.join(a.dir, 'bots.json'), 'utf8').includes(made.json.bot_id));
    assert.equal(fs.existsSync(path.join(b.dir, 'bots.json')), false, "nothing of Alpha's on Beta's disk");
    assert.equal((await call('GET', '/bots', BETA)).json.bots.some((x: { id: string }) => x.id === made.json.bot_id), false);
    // Each folder is stamped with its own insurer.
    assert.equal(JSON.parse(fs.readFileSync(path.join(a.dir, 'tenant.json'), 'utf8')).tenant, 'ten_alpha');
    assert.equal(JSON.parse(fs.readFileSync(path.join(b.dir, 'tenant.json'), 'utf8')).tenant, 'ten_beta');
    // Straight at a copy: the wrong secret, or the right secret for the wrong insurer, is refused.
    const direct = (url: string, secret: string, tenant: string) => fetch(`${url}/v1/bots`, { headers: { authorization: `Bearer ${secret}`, 'x-ct-tenant': tenant } }).then((r) => r.status);
    assert.equal(await direct(a.url, b.secret, 'ten_alpha'), 401);
    assert.equal(await direct(a.url, a.secret, 'ten_beta'), 403);
    assert.equal(await direct(a.url, a.secret, 'ten_alpha'), 200);
    // Alpha's copy goes down: Alpha gets a plain refusal, Beta carries on.
    a.proc.kill('SIGTERM');
    await new Promise((r) => a.proc.once('exit', r));
    const down = await call('POST', '/ask', ALPHA, { case_id: caseId, task: 'check_claim' });
    assert.equal(down.status, 502); assert.equal(down.json.code, 'SERVICE_UNAVAILABLE');
    assert.equal((await call('POST', '/ask', BETA, { case_id: caseId, task: 'check_claim' })).status, 200);
    // Neither copy's log (what Render shows) holds chat text or bot names; each says outbound is allowlist-only.
    for (const c of [a, b]) {
      assert.doesNotMatch(c.out(), new RegExp(MARKER));
      assert.match(c.out(), /outbound=allowlist-only/);
      assert.match(c.out(), new RegExp(`tenant=${c.tenant}`));
    }
  } finally {
    for (const c of [a, b]) if (c.proc.exitCode === null) c.proc.kill('SIGTERM');
    await new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); });
  }
});

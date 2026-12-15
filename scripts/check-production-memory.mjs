// CI check (docs/MEMORY.md): start ClaimTrace exactly as Render does (`npm start`, sample data, sign-in on),
// sign in, load the main pages and API calls, then measure the memory of the whole process tree (npm and
// the server). Fails if it is over the budget, so a change that brings back the dev toolchain or a large
// start-up load is caught before it reaches a 512 MB plan. Needs `npm run build` first. Linux only (ps, /proc).
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BUDGET_MB = Number(process.env.MEMORY_BUDGET_MB) || 300;
const PORT = Number(process.env.MEMORY_CHECK_PORT) || 3188;
const B = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(path.join(os.tmpdir(), 'ct-mem-'));
const child = spawn('npm', ['start'], {
  env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), NAHASHIELD_DATA_DIR: dir, NAHASHIELD_LOGIN: 'on', NAHASHIELD_SCHEDULER: 'off',
    CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_MODEL_MODE: 'rules_only', NAHASHIELD_AUTH_SECRET: 'synthetic-memory-check-secret-0123456789' },
  stdio: ['ignore', 'pipe', 'pipe'], detached: true,
});
let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });

function treeRssMb(root) {
  const rows = execSync('ps -eo pid=,ppid=').toString().trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const all = [root]; for (let i = 0; i < all.length; i++) for (const [pid, ppid] of rows) if (ppid === all[i]) all.push(pid);
  let kb = 0; for (const p of all) { try { kb += Number(readFileSync(`/proc/${p}/status`, 'utf8').match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0); } catch { /* exited */ } }
  return Math.round(kb / 1024);
}
const stop = () => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } rmSync(dir, { recursive: true, force: true }); };
const fail = (msg) => { console.error(`memory check FAILED: ${msg}\n--- server log ---\n${log.slice(-3000)}`); stop(); process.exit(1); };

const t0 = Date.now();
for (;;) {
  if (Date.now() - t0 > 60_000) fail('the server did not answer /api/health within 60 s');
  try { if ((await fetch(`${B}/api/health`)).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 500));
}
const rows = [['after start-up', treeRssMb(child.pid)]];
const login = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ email: 'insurer.admin@sample.claimtrace.test', password: 'Sample#2026' }) });
const token = login.ok ? (await login.json()).access_token : '';
if (!token) fail(`sample sign-in answered ${login.status}`);
const auth = { authorization: `Bearer ${token}`, origin: B };
for (const [label, urls] of [['dashboard', ['/', '/api/state', '/api/health']], ['claims list and one case', ['/claims', '/api/v1/claims', '/api/state']], ['AI agents', ['/ai-agents', '/api/ai/status']]]) {
  for (let round = 0; round < 5; round++) for (const u of urls) { const r = await fetch(B + u, { headers: auth }); await r.arrayBuffer(); if (r.status >= 500) fail(`${u} answered ${r.status}`); }
  rows.push([label, treeRssMb(child.pid)]);
}
for (const [label, mb] of rows) console.log(`${label.padEnd(26)} ${String(mb).padStart(4)} MB (npm and server together)`);
const peak = Math.max(...rows.map((r) => r[1]));
stop();
if (peak > BUDGET_MB) fail(`${peak} MB is over the ${BUDGET_MB} MB budget for start-up and normal use`);
console.log(`memory check passed: peak ${peak} MB, budget ${BUDGET_MB} MB`);
process.exit(0);

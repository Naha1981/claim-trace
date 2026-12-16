// Performance baseline at 1 then 2 virtual users (the brief's ceiling). Not a stress test.
// Each VU loops over a fixed list of read calls a claims handler makes, for DURATION seconds per stage.
import fs from 'node:fs';
import path from 'node:path';
import { call, loadState, HERE } from './lib.mjs';

const S = loadState();
const A = S.tenants.alpha;
const DURATION = Number(process.env.P2_PERF_SECONDS ?? 60);
const THINK_MS = Number(process.env.P2_THINK_MS ?? 1000); // pause after each loop, like a person reading the page
const claimId = Object.values(A.ids.v1)[0];
const ref = A.ids.queue_refs[0];
const ENDPOINTS = [
  ['GET /api/state', '/api/state'],
  ['GET /api/v1/claims', '/api/v1/claims'],
  ['GET /api/v1/claims/:id', `/api/v1/claims/${claimId}`],
  ['GET /api/v1/claims/:id/audit', `/api/v1/claims/${claimId}/audit`],
  ['GET /api/v1/claim-routing/overview', '/api/v1/claim-routing/overview'],
  ['GET /api/network/leads', '/api/network/leads'],
  ['GET /api/parties/claims/:ref', `/api/parties/claims/${ref}`],
  ['GET /api/claims/:ref/agent-context', `/api/claims/${ref}/agent-context`],
];
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };

async function stage(vus) {
  const lat = Object.fromEntries(ENDPOINTS.map(([n]) => [n, []]));
  const errs = Object.fromEntries(ENDPOINTS.map(([n]) => [n, {}]));
  const end = Date.now() + DURATION * 1000;
  let total = 0;
  await Promise.all(Array.from({ length: vus }, async (_, v) => {
    const token = (v === 0 ? A.users.claims_handler : A.users.investigator).token;
    while (Date.now() < end) {
      for (const [n, p] of ENDPOINTS) {
        const r = await call('GET', p, { token, retries: 0 });
        total++;
        lat[n].push(r.ms);
        if (r.status >= 400 || r.status === 0) errs[n][r.status] = (errs[n][r.status] ?? 0) + 1;
      }
      if (THINK_MS) await new Promise((ok) => setTimeout(ok, THINK_MS));
    }
  }));
  const rows = ENDPOINTS.map(([n]) => ({ endpoint: n, n: lat[n].length, p50: pct(lat[n], 50), p95: pct(lat[n], 95), max: Math.max(...lat[n]), errors: errs[n] }));
  return { vus, seconds: DURATION, think_ms: THINK_MS, requests: total, rps: +(total / DURATION).toFixed(1), rows };
}

const login = [];
for (let i = 0; i < 5; i++) { const t0 = Date.now(); const r = await call('GET', '/api/health', { retries: 0 }); login.push({ status: r.status, ms: Date.now() - t0 }); }
const res = { at: new Date().toISOString(), base: 'local disposable server', health: login, stages: [] };
for (const v of [1, 2]) { const s = await stage(v); res.stages.push(s); console.log(`\n${v} VU, ${s.seconds}s: ${s.requests} requests, ${s.rps}/s`); for (const r of s.rows) console.log(`  ${r.endpoint.padEnd(38)} n=${String(r.n).padStart(4)} p50=${r.p50}ms p95=${r.p95}ms max=${r.max}ms errors=${JSON.stringify(r.errors)}`); }
fs.writeFileSync(path.join(HERE, 'evidence', THINK_MS ? 'perf.json' : 'perf-nothink.json'), JSON.stringify(res, null, 1));

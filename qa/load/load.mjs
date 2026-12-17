// Load test for an insurer server: N virtual users with think time, a realistic mix of screens and
// some writes, against a pilot-sized book. Counts every non-2xx (429s included: nothing is retried
// or hidden). Local disposable servers only (the base must be 127.0.0.1 or localhost).
//
//   P2_BASE=http://127.0.0.1:3400 P2_STATE=/tmp/stage-state.json node qa/load/load.mjs book 5000
//   P2_BASE=http://127.0.0.1:3400 P2_STATE=/tmp/stage-state.json VUS=10  DURATION=60 node qa/load/load.mjs run
//   P2_BASE=http://127.0.0.1:3400 P2_STATE=/tmp/stage-state.json VUS=100 DURATION=60 node qa/load/load.mjs run
import { randomUUID } from 'node:crypto';
import { BASE, loadState, PASSWORD } from '../phase2/lib.mjs';

const S = loadState();
const mode = process.argv[2];

async function req(method, p, token, body) {
  const t0 = performance.now();
  const headers = { origin: BASE, authorization: `Bearer ${token}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  // ACCEPT_ENCODING=identity measures the server without compressed replies (the browser always asks for them).
  if (process.env.ACCEPT_ENCODING) headers['accept-encoding'] = process.env.ACCEPT_ENCODING;
  if (method !== 'GET') headers['idempotency-key'] = randomUUID();
  try {
    const r = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const buf = await r.arrayBuffer();
    return { status: r.status, ms: performance.now() - t0, bytes: buf.byteLength, text: r.status >= 400 ? Buffer.from(buf).toString('utf8').slice(0, 160) : '' };
  } catch (e) { return { status: 0, ms: performance.now() - t0, bytes: 0, text: String(e).slice(0, 160) }; }
}
async function login(key, u) {
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify({ email: u.email, password: PASSWORD(key, u.role) }) });
  return (await r.json()).access_token;
}

if (mode === 'book') {
  // A pilot-sized claims book for organisation alpha, through the real upload (as its admin).
  const n = Number(process.argv[3] ?? 5000);
  const admin = await login('alpha', S.tenants.alpha.users.tenant_admin);
  const head = ['Claim No', 'Policy Number', 'Deceased Name', 'Claimant Name', 'Amount', 'Date of Death', 'Policy Start Date', 'Report Date', 'Status', 'Cellphone', 'Bank Account', 'Address', 'Funeral Parlour', 'Product', 'Sum Assured'];
  const rows = [];
  for (let i = 1; i <= n; i++) {
    const d = (k) => String(1 + ((i * k) % 28)).padStart(2, '0');
    rows.push([`CLM-LOAD-${String(i).padStart(6, '0')}`, `POL-LOAD-${String(i % 4000).padStart(6, '0')}`, `Synthetic Deceased ${i}`, `Synthetic Claimant ${i % 3000}`, 5000 + (i % 40) * 1000, `2026-${String(1 + (i % 11)).padStart(2, '0')}-${d(7)}`, `20${String(15 + (i % 10)).padStart(2, '0')}-${String(1 + (i % 12)).padStart(2, '0')}-${d(3)}`, `2026-${String(1 + (i % 11)).padStart(2, '0')}-${d(5)}`, ['Received', 'Assessing', 'Paid'][i % 3], `fp-phone-${i % 2500}`, `fp-bank-${i % 2800}`, `fp-addr-${i % 2000}`, `Synthetic Parlour ${i % 60}`, 'Funeral', 10000 + (i % 20) * 5000].join(','));
  }
  // One upload takes up to 2,000 rows (the app's limit), so the book goes in as several files.
  let ok = true;
  for (let i = 0; i < rows.length; i += 2000) {
    const part = rows.slice(i, i + 2000);
    const csv = [head.join(','), ...part].join('\n') + '\n';
    const r = await req('POST', '/api/intake/store-file', admin, { file_name: `load-book-${i + 1}-${i + part.length}.csv`, content_base64: Buffer.from(csv).toString('base64') });
    console.log(JSON.stringify({ rows: part.length, csv_bytes: csv.length, status: r.status, ms: Math.round(r.ms), detail: r.text }));
    ok &&= r.status === 200;
  }
  process.exit(ok ? 0 : 1);
}

if (mode === 'run') {
  const VUS = Number(process.env.VUS ?? 10), DURATION = Number(process.env.DURATION ?? 60), THINK = Number(process.env.THINK_MS ?? 1000);
  // Sign in all 20 seeded users; virtual users share them round-robin (like several tabs or colleagues).
  const people = [];
  for (const [key, T] of Object.entries(S.tenants)) for (const u of Object.values(T.users)) people.push({ key, role: u.role, token: await login(key, u), claims: Object.values(T.ids?.v1 ?? {}).filter(Boolean) });
  const canIncidents = new Set(['insurer_admin', 'compliance']);
  const writers = new Set(['claims_manager', 'assessor', 'investigator', 'senior_investigator', 'insurer_admin']);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const results = {}; // action -> { n, errors: {status: count}, ms: [] }
  // 403 = the role is not allowed this action (a correct refusal, e.g. read-only adding a note): counted
  // apart. Every other non-2xx, 429 included, is an error.
  const rec = (action, r) => { const x = (results[action] ??= { n: 0, errors: {}, refused_by_role: 0, ms: [], bytes: 0 }); x.n++; x.ms.push(r.ms); x.bytes += r.bytes; if (r.status === 403) x.refused_by_role++; else if (r.status < 200 || r.status >= 300) { x.errors[r.status] = (x.errors[r.status] ?? 0) + 1; x.sample ??= r.text; } };
  const actions = [
    [30, 'queue (/api/state)', (p) => req('GET', '/api/state', p.token)],
    [20, 'claims list', (p) => req('GET', '/api/v1/claims?limit=50', p.token)],
    [20, 'claim detail', (p) => req('GET', `/api/v1/claims/${pick(p.claims)}`, p.token)],
    [10, 'claim audit', (p) => req('GET', `/api/v1/claims/${pick(p.claims)}/audit`, p.token)],
    [8, 'network leads', (p) => req('GET', '/api/network/leads', p.token)],
    [4, 'incidents', (p) => (canIncidents.has(p.role) ? req('GET', '/api/ops/incidents', p.token) : req('GET', '/api/health', p.token))],
    [8, 'add note (write)', (p) => (writers.has(p.role) ? req('POST', `/api/v1/claims/${pick(p.claims)}/notes`, p.token, { note_type: 'general', content: 'Load test note (synthetic).' }) : req('GET', `/api/v1/claims/${pick(p.claims)}`, p.token))],
  ];
  const total = actions.reduce((n, a) => n + a[0], 0);
  const choose = () => { let x = Math.random() * total; for (const a of actions) { x -= a[0]; if (x < 0) return a; } return actions[0]; };
  const end = Date.now() + DURATION * 1000;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: VUS }, async (_, i) => {
    const p = people[i % people.length];
    await new Promise((r) => setTimeout(r, Math.random() * THINK)); // stagger the start
    while (Date.now() < end) {
      const [, name, fn] = choose();
      rec(name, await fn(p));
      await new Promise((r) => setTimeout(r, THINK * (0.5 + Math.random())));
    }
  }));
  const secs = (Date.now() - t0) / 1000;
  const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))]) : null; };
  const all = Object.values(results).flatMap((x) => x.ms);
  const errors = Object.values(results).reduce((n, x) => n + Object.values(x.errors).reduce((a, b) => a + b, 0), 0);
  const out = {
    vus: VUS, duration_s: Math.round(secs), think_ms: THINK, requests: all.length, rps: +(all.length / secs).toFixed(1),
    errors, error_rate: +(errors / Math.max(1, all.length)).toFixed(4),
    p50_ms: pct(all, 0.5), p95_ms: pct(all, 0.95), p99_ms: pct(all, 0.99), max_ms: pct(all, 1),
    per_action: Object.fromEntries(Object.entries(results).map(([k, x]) => [k, { n: x.n, p50_ms: pct(x.ms, 0.5), p95_ms: pct(x.ms, 0.95), max_ms: pct(x.ms, 1), avg_kb: Math.round(x.bytes / x.n / 1024), errors: x.errors, refused_by_role: x.refused_by_role, ...(x.sample ? { error_sample: x.sample } : {}) }])),
  };
  console.log(JSON.stringify(out, null, 1));
}

// Scripted claims-file import benchmark: uploads N rows through the product's own
// intake route (/api/intake/store-file) in 2,000-row files, records per-file latency
// (p50/p95/max), throughput and the server process RSS for comparison with the
// Render 512 MB plan limit. Synthetic data, disposable local server only.
//
//   P2_BASE=http://127.0.0.1:3320 P2_STATE=/tmp/p2-state.json \
//   SERVER_PID=$(pgrep -f app.built.mjs) node qa/load/import-bench.mjs 2000 10000 20000
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { BASE, loadState, PASSWORD } from '../phase2/lib.mjs';

const S = loadState();
const sizes = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n) && n > 0);
if (!sizes.length) { console.error('usage: node qa/load/import-bench.mjs <rows> [<rows> ...]'); process.exit(2); }
const SERVER_PID = Number(process.env.SERVER_PID ?? 0);

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null);

function rssKb(pid) {
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const m = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
    return m ? Number(m[1]) : null;
  } catch { return null; }
}

async function req(method, p, token, body) {
  const t0 = performance.now();
  const headers = { origin: BASE, authorization: `Bearer ${token}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET') headers['idempotency-key'] = randomUUID();
  try {
    const r = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const buf = await r.arrayBuffer();
    return { status: r.status, ms: performance.now() - t0, bytes: buf.byteLength, text: r.status >= 400 ? Buffer.from(buf).toString('utf8').slice(0, 200) : '' };
  } catch (e) { return { status: 0, ms: performance.now() - t0, bytes: 0, text: String(e).slice(0, 200) }; }
}

async function login() {
  const admin = S.tenants.alpha.users.tenant_admin;
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { origin: BASE, 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify({ email: admin.email, password: PASSWORD('alpha', admin.role) }) });
  const j = await r.json();
  if (!j.access_token) throw new Error(`login failed: ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  return j.access_token;
}

const token = await login();
const head = ['Claim No', 'Policy Number', 'Deceased Name', 'Claimant Name', 'Amount', 'Date of Death', 'Policy Start Date', 'Report Date', 'Status', 'Cellphone', 'Bank Account', 'Address', 'Funeral Parlour', 'Product', 'Sum Assured'];

function makeRows(n, offset) {
  const rows = [];
  for (let i = offset + 1; i <= offset + n; i++) {
    const d = (k) => String(1 + ((i * k) % 28)).padStart(2, '0');
    rows.push([`CLM-IB-${String(i).padStart(7, '0')}`, `POL-IB-${String(i % 4000).padStart(6, '0')}`, `Synthetic Deceased ${i}`, `Synthetic Claimant ${i % 3000}`, 5000 + (i % 40) * 1000, `2026-${String(1 + (i % 11)).padStart(2, '0')}-${d(7)}`, `20${String(15 + (i % 10)).padStart(2, '0')}-${String(1 + (i % 12)).padStart(2, '0')}-${d(3)}`, `2026-${String(1 + (i % 11)).padStart(2, '0')}-${d(5)}`, ['Received', 'Assessing', 'Paid'][i % 3], `ib-phone-${i % 2500}`, `ib-bank-${i % 2800}`, `ib-addr-${i % 2000}`, `Synthetic Parlour ${i % 60}`, 'Funeral', 10000 + (i % 20) * 5000].join(','));
  }
  return rows;
}

const results = [];
for (const size of sizes) {
  const files = [];
  const rssBefore = SERVER_PID ? rssKb(SERVER_PID) : null;
  let peakRss = rssBefore;
  let offset = 0;
  const t0 = performance.now();
  while (offset < size) {
    const part = Math.min(2000, size - offset);
    const csv = [head.join(','), ...makeRows(part, offset)].join('\n') + '\n';
    const r = await req('POST', '/api/intake/store-file', token, { file_name: `import-bench-${size}-${offset + 1}-${offset + part}.csv`, content_base64: Buffer.from(csv).toString('base64') });
    files.push({ rows: part, status: r.status, ms: Math.round(r.ms), csv_bytes: csv.length, ...(r.text ? { detail: r.text } : {}) });
    if (SERVER_PID) { const rss = rssKb(SERVER_PID); if (rss && (!peakRss || rss > peakRss)) peakRss = rss; }
    if (r.status !== 200) break;
    offset += part;
  }
  const wallMs = performance.now() - t0;
  const ms = files.map((f) => f.ms).sort((a, b) => a - b);
  const ok = files.every((f) => f.status === 200) && offset === size;
  results.push({
    rows_requested: size,
    rows_uploaded: offset,
    ok,
    files: files.length,
    file_latency_ms: { p50: pct(ms, 0.5), p95: pct(ms, 0.95), max: pct(ms, 1), per_file: files.map((f) => f.ms) },
    wall_ms: Math.round(wallMs),
    rows_per_second: Math.round(offset / (wallMs / 1000)),
    server_rss_kb: { before: rssBefore, peak: peakRss, after: SERVER_PID ? rssKb(SERVER_PID) : null },
    render_plan_limit_mb: 512,
    ...(files.some((f) => f.detail) ? { errors: files.filter((f) => f.detail) } : {}),
  });
  console.log(JSON.stringify(results[results.length - 1]));
}

const report = {
  schema_version: 1,
  kind: 'claims_file_import_benchmark',
  recorded_at: new Date().toISOString(),
  base: BASE,
  store: 'synthetic JSON store (no PostgreSQL in this sandbox; Render runs PostgreSQL separately from app RSS)',
  server: { pid: SERVER_PID || null, rss_source: SERVER_PID ? '/proc/<pid>/status VmRSS' : null },
  render_plan_limit_mb: 512,
  results,
  notes: 'Each file is the product intake route with the 2,000-row per-file app limit; latency is per file upload+ingest.',
};
const out = `qa/load/results/${new Date().toISOString().slice(0, 10)}_import-benchmark_${sizes.join('-')}.json`;
fs.writeFileSync(out, JSON.stringify(report, null, 1) + '\n');
console.log(`WROTE ${out}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);

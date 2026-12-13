// Insurer pack: capacity runs for the six-month check, through a running server,
// the same way the browser does it (upload -> column matching -> scan).
// SYNTHETIC DATA, no real people. Fresh files from the app's pattern-lab generator
// (fixed seed per size), CSV and Excel, each size and format run several times.
// Records time, the server's peak memory (resident set size, sampled every 100 ms
// from /proc) and whether it finished. Writes docs/insurer-pack/runs/capacity.json.
//
//   tsx scripts/insurer-pack/capacity-run.mts <baseUrl> <serverPid> [sizes] [formats] [repeats]
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { buildSizedBook, labCsv, scoreBook } from '../../src/lib/engine/patternLab';
import { lookbackLimitBytes } from '../../server/lookbackLab';
import { MAX_LOOKBACK_ROWS } from '../../server/lookbackLabJob';

const BASE = process.argv[2] ?? 'http://127.0.0.1:3200';
const PID = Number(process.argv[3]);
const SIZES = (process.argv[4] ?? '1000,5000,20000,50000,100000').split(',').map(Number);
const FORMATS = (process.argv[5] ?? 'csv,xlsx').split(',');
const REPEATS = Number(process.argv[6] ?? 3);
const TMP = '.pack-tmp/capacity-files';
const OUT = process.env.CAP_OUT ?? 'docs/insurer-pack/runs/capacity.json';
const SCENARIO = process.env.CAP_SCENARIO ?? 'back-to-back on one server, worker memory 512 MB';
fs.mkdirSync(TMP, { recursive: true });

const rssMb = () => {
  try {
    const m = fs.readFileSync(`/proc/${PID}/status`, 'utf8').match(/VmRSS:\s+(\d+)/);
    return m ? Number(m[1]) / 1024 : NaN;
  } catch { return NaN; }
};

const roles = await (await fetch(`${BASE}/api/auth/sample-roles`)).json() as { password: string; roles: Array<{ email: string; role: string }> };
const who = roles.roles.find((r) => r.role === 'investigator')!;
const login = await (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: who.email, password: roles.password }) })).json() as { access_token: string };
const auth = { authorization: `Bearer ${login.access_token}`, origin: BASE };

async function poll(id: string, deadline: number): Promise<Record<string, any>> {
  for (;;) {
    const j = await (await fetch(`${BASE}/api/lookback/jobs/${id}`, { headers: auth })).json() as Record<string, any>;
    if (j.state === 'done' || j.state === 'failed') return j;
    if (Date.now() > deadline) return { state: 'failed', error: 'timed out after 10 minutes' };
    await new Promise((r) => setTimeout(r, 150));
  }
}

async function fileFor(size: number, format: string) {
  const book = buildSizedBook({ claims: size, seed: 20_261_214 + size });
  const file = path.join(TMP, `synthetic-${size}.${format}`);
  if (format === 'csv') fs.writeFileSync(file, labCsv(book));
  else {
    const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: file, useSharedStrings: false });
    const ws = wb.addWorksheet('Claims (synthetic)');
    ws.addRow(book.columns).commit();
    for (const r of book.rows) ws.addRow(book.columns.map((c) => String(r[c] ?? ''))).commit();
    await wb.commit();
  }
  return { book, file };
}

type Run = { scenario: string; size: number; format: string; repeat: number; mb: number; rows: number; upload_read_s: number | null; scan_s: number | null; total_s: number | null; peak_rss_mb: number; start_rss_mb: number; completed: boolean; error: string | null; leads: number | null; planted_found: string | null; lookalikes_flagged: string | null; slowest_health_ms: number };
const runs: Run[] = fs.existsSync(OUT) ? (JSON.parse(fs.readFileSync(OUT, 'utf8')).runs ?? []) : [];
const save = () => fs.writeFileSync(OUT, JSON.stringify({
  label: 'SYNTHETIC DATA, no real people. Measured on a local copy, not the live demo site.',
  measured_at: new Date().toISOString(), server: BASE,
  setup: 'Production build of ClaimTrace (NODE_ENV=production, synthetic data mode, sign-in on, rules only, scheduler off), pinned to one processor core (taskset -c 0), look-back worker memory capped at 512 MB (LOOKBACK_WORKER_MB=512, what a 512 MB host would get).',
  machine: { cores_used: 1, total_memory_mb: Math.round(Number(fs.readFileSync('/proc/meminfo', 'utf8').match(/MemTotal:\s+(\d+)/)![1]) / 1024) },
  limits: { upload_limit_bytes: lookbackLimitBytes({}), max_rows_per_file: MAX_LOOKBACK_ROWS },
  runs,
}, null, 1));

for (const size of SIZES) {
  for (const format of FORMATS) {
    if (runs.filter((r) => r.scenario === SCENARIO && r.size === size && r.format === format).length >= REPEATS) continue;
    const { book, file } = await fileFor(size, format);
    const body = fs.readFileSync(file);
    for (let repeat = 1; repeat <= REPEATS; repeat++) {
      if (runs.some((r) => r.scenario === SCENARIO && r.size === size && r.format === format && r.repeat === repeat)) continue;
      await new Promise((r) => setTimeout(r, 1500));
      const start = rssMb();
      let peak = start;
      const sampler = setInterval(() => { const v = rssMb(); if (v > peak) peak = v; }, 100);
      const health: number[] = [];
      const healthTimer = setInterval(async () => { const h0 = Date.now(); try { await fetch(`${BASE}/api/health`); health.push(Date.now() - h0); } catch { health.push(-1); } }, 1000);
      const base: Run = { scenario: SCENARIO, size, format, repeat, mb: +(body.length / 1048576).toFixed(2), rows: book.rows.length, upload_read_s: null, scan_s: null, total_s: null, peak_rss_mb: 0, start_rss_mb: +start.toFixed(0), completed: false, error: null, leads: null, planted_found: null, lookalikes_flagged: null, slowest_health_ms: 0 };
      try {
        const t0 = Date.now();
        const up = await fetch(`${BASE}/api/lookback/files`, { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream', 'x-file-name': path.basename(file) }, body: new Uint8Array(body) });
        const upBody = await up.json() as Record<string, any>;
        if (up.status !== 202) throw new Error(`refused ${up.status}: ${upBody.error}`);
        const inspected = await poll(upBody.id, Date.now() + 600_000);
        const t1 = Date.now();
        base.upload_read_s = +((t1 - t0) / 1000).toFixed(2);
        if (inspected.state !== 'done') throw new Error(`reading failed: ${inspected.error}`);
        const mapping = Object.fromEntries((inspected.result.suggested as Array<{ column: string; header: string | null }>).filter((m) => m.header).map((m) => [m.column, m.header]));
        const sc = await fetch(`${BASE}/api/lookback/jobs/${upBody.id}/scan`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ mapping }) });
        const scBody = await sc.json() as Record<string, any>;
        if (sc.status >= 300) throw new Error(`scan refused ${sc.status}: ${scBody.error}`);
        const done = await poll(scBody.id, Date.now() + 600_000);
        const t2 = Date.now();
        if (done.state !== 'done') throw new Error(`scan failed: ${done.error}`);
        base.scan_s = +((t2 - t1) / 1000).toFixed(2);
        base.total_s = +((t2 - t0) / 1000).toFixed(2);
        const score = scoreBook(done.result.network, book);
        base.leads = done.result.summary.leads;
        base.planted_found = `${score.found}/${score.planted}`;
        base.lookalikes_flagged = `${score.lookalikes_flagged}/${score.lookalikes}`;
        base.completed = true;
      } catch (e) {
        base.error = e instanceof Error ? e.message : String(e);
      } finally {
        clearInterval(sampler); clearInterval(healthTimer);
        base.peak_rss_mb = +peak.toFixed(0);
        base.slowest_health_ms = health.length ? Math.max(...health) : 0;
      }
      runs.push(base);
      save();
      console.log(JSON.stringify(base));
    }
    fs.rmSync(file, { force: true });
  }
}
save();
console.log('DONE', runs.length);

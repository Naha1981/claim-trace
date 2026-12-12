// Six-month look-back at real size, through a running server, the same way the
// browser does it: upload -> column list -> scan with the suggested mapping.
// SYNTHETIC DATA, no real people. Prints one line per file and checks the
// server keeps answering /api/health while each file is read.
//
//   tsx scripts/lookback-scale-test.mts [baseUrl] [sizes] [formats]
//   e.g. tsx scripts/lookback-scale-test.mts http://127.0.0.1:3000 5000,20000,50000,100000 csv,xlsx
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { buildSizedBook, labCsv, scoreBook } from '../src/lib/engine/patternLab';

const BASE = process.argv[2] ?? 'http://127.0.0.1:3000';
const SIZES = (process.argv[3] ?? '5000,20000,50000,100000').split(',').map(Number);
const FORMATS = (process.argv[4] ?? 'csv,xlsx').split(',');

const roles = await (await fetch(`${BASE}/api/auth/sample-roles`)).json() as { password: string | null; roles: Array<{ email: string; role: string }> };
const who = roles.roles.find((r) => r.role === 'investigator');
if (!who || !roles.password) throw new Error('Sample roles are off on this server.');
const login = await (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: who.email, password: roles.password }) })).json() as { access_token: string };
const auth = { authorization: `Bearer ${login.access_token}`, origin: BASE };

async function poll(id: string, healthMs: number[]): Promise<Record<string, any>> {
  const phases = new Set<string>();
  for (;;) {
    const h0 = Date.now();
    const h = await fetch(`${BASE}/api/health`);
    healthMs.push(Date.now() - h0);
    if (!h.ok) throw new Error('health check failed');
    const j = await (await fetch(`${BASE}/api/lookback/jobs/${id}`, { headers: auth })).json() as Record<string, any>;
    phases.add(`${j.phase}`);
    if (j.state === 'done' || j.state === 'failed') return { ...j, phases: [...phases] };
    await new Promise((r) => setTimeout(r, 250));
  }
}

console.log('size\tformat\tMB\tupload+read s\tscan s\ttotal s\tresult\tleads\theld\tplanted found\tlook-alikes flagged\tslowest health ms');
for (const size of SIZES) {
  const book = buildSizedBook({ claims: size });
  for (const format of FORMATS) {
    let body: Buffer;
    if (format === 'csv') body = Buffer.from(labCsv(book));
    else {
      // Streamed to a temporary file: building a 100,000-row workbook in memory needs over 2 GB.
      const file = path.join(os.tmpdir(), `lookback-scale-${process.pid}-${size}.xlsx`);
      const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: file, useSharedStrings: false });
      const ws = wb.addWorksheet('Claims (synthetic)');
      ws.addRow(book.columns).commit();
      for (const r of book.rows) ws.addRow(book.columns.map((c) => String(r[c] ?? ''))).commit();
      await wb.commit();
      body = fs.readFileSync(file);
      fs.rmSync(file, { force: true });
    }
    const health: number[] = [];
    const t0 = Date.now();
    const up = await fetch(`${BASE}/api/lookback/files`, { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream', 'x-file-name': `synthetic-${size}.${format}` }, body: new Uint8Array(body) });
    const upBody = await up.json() as Record<string, any>;
    if (up.status !== 202) { console.log(`${size}\t${format}\t${(body.length / 1048576).toFixed(1)}\t-\t-\t-\tREFUSED ${up.status}: ${upBody.error}`); continue; }
    const inspected = await poll(upBody.id, health);
    const t1 = Date.now();
    if (inspected.state !== 'done') { console.log(`${size}\t${format}\t${(body.length / 1048576).toFixed(1)}\t${((t1 - t0) / 1000).toFixed(1)}\t-\t-\tFAILED: ${inspected.error}`); continue; }
    const mapping = Object.fromEntries((inspected.result.suggested as Array<{ column: string; header: string | null }>).filter((m) => m.header).map((m) => [m.column, m.header]));
    const sc = await fetch(`${BASE}/api/lookback/jobs/${upBody.id}/scan`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ mapping }) });
    const scBody = await sc.json() as Record<string, any>;
    const done = await poll(scBody.id, health);
    const t2 = Date.now();
    if (done.state !== 'done') { console.log(`${size}\t${format}\t${(body.length / 1048576).toFixed(1)}\t${((t1 - t0) / 1000).toFixed(1)}\t-\t-\tFAILED: ${done.error}`); continue; }
    const score = scoreBook(done.result.network, book);
    console.log([size, format, (body.length / 1048576).toFixed(1), ((t1 - t0) / 1000).toFixed(1), ((t2 - t1) / 1000).toFixed(1), ((t2 - t0) / 1000).toFixed(1), 'finished',
      done.result.summary.leads, done.result.summary.payment_holds, `${score.found}/${score.planted}`, `${score.lookalikes_flagged}/${score.lookalikes}`, Math.max(...health)].join('\t'));
  }
}

// SEC-IL-01 redo: Beta sends a document whose extension is a unique marker; the intake log records the extension
// as the event source. Then Alpha's read-only user reads the intake log.
import fs from 'node:fs'; import path from 'node:path';
import { call, loadState, HERE } from './lib.mjs';
const S = loadState(); const A = S.tenants.alpha, B = S.tenants.beta;
const ext = `pbeta${Date.now().toString(36)}`;
const up = await call('POST', '/api/intake/file', { token: B.users.tenant_admin.token, body: { file_name: `report.${ext}`, content_base64: Buffer.from('not a real document').toString('base64') } });
const logA = await call('GET', '/api/intake/log', { token: A.users.read_only.token });
const hit = (logA.json?.events ?? []).filter((e) => String(e.source).toLowerCase() === ext);
const verdict = hit.length ? 'FAIL' : 'PASS';
const outv = { id: 'SEC-IL-01', title: "Alpha read-only reads the intake log after Beta sends a file", actor: 'Alpha executive (read_only)', expected: 'Alpha sees only Alpha intake events', observed: `Beta upload ${up.status}; Alpha log ${logA.status}, ${(logA.json?.events ?? []).length} events, Beta marker events seen: ${hit.length}`, sample: hit[0] ?? null, verdict };
console.log(verdict, outv.observed, JSON.stringify(outv.sample));
fs.writeFileSync(path.join(HERE, 'evidence', 'intake-log-leak.json'), JSON.stringify(outv, null, 1));

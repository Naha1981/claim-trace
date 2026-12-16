// SEC-TENANT list sweep: every user of ATTACKER calls every GET route that takes no ID and the reply is
// searched for the VICTIM's names, tenant id, emails, claim refs and object ids.
// Usage: node qa/phase2/listsweep.mjs alpha beta
import fs from 'node:fs';
import path from 'node:path';
import { call, loadState, HERE } from './lib.mjs';
import { inventory } from './routes.mjs';

const [ATT = 'alpha', VIC = 'beta'] = process.argv.slice(2);
const S = loadState();
const A = S.tenants[ATT], V = S.tenants[VIC];
const OUT = path.join(HERE, 'evidence', `listsweep-${ATT}-to-${VIC}`);
fs.mkdirSync(OUT, { recursive: true });

const vUsers = ((await call('GET', '/api/v1/auth/users', { token: V.users.tenant_admin.token })).json?.users || []).map((u) => u.user_id);
// Evidence ids (EVD-0001...) are per-tenant counters and equal in both tenants, so they are not markers.
const markers = [V.display_name, V.tenant_id, `.${VIC}.`, `TENANT-MARKER-${VIC.toUpperCase()}`, VIC === 'beta' ? 'Fictional Member B' : 'Fictional Member A', VIC === 'beta' ? 'Fictional Claimant B' : 'Fictional Claimant A', ...V.ids.queue_refs, ...Object.values(V.ids.v1), V.ids.recovery, V.ids.investigation, V.ids.address_check, V.ids.incident, V.ids.popia_request, V.ids.kpi_note, V.ids.historical_job, V.ids.bug_report, ...vUsers].filter(Boolean);

const routes = inventory().filter((r) => r.method === 'GET' && !r.path.includes(':') && !/stream|events$|\/sse/.test(r.path));
const rows = [];
for (const r of routes) {
  for (const role of Object.keys(A.users)) {
    const res = await call('GET', r.path, { token: A.users[role].token });
    const hits = markers.filter((m) => res.text.includes(m));
    const verdict = hits.length ? `FAIL: victim data (${[...new Set(hits)].slice(0, 6).join(', ')})` : res.status >= 500 ? 'FAIL: server error' : 'PASS';
    rows.push({ ...r, role, status: res.status, verdict, sample: hits.length ? res.text.slice(Math.max(0, res.text.indexOf(hits[0]) - 200), res.text.indexOf(hits[0]) + 200) : res.text.slice(0, 160) });
  }
}
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ attacker: ATT, victim: VIC, routes: routes.length, rows }, null, 1));
const fails = rows.filter((x) => x.verdict.startsWith('FAIL'));
console.log(`${ATT} -> ${VIC}: ${rows.length} calls over ${routes.length} list routes; ${fails.length} FAIL`);
const by = {};
for (const f of fails) (by[`${f.method} ${f.path} (${f.file}:${f.line})`] ||= []).push(`${f.role}:${f.status} ${f.verdict}`);
for (const [k, v] of Object.entries(by)) console.log(`  ${k}\n    ${v.slice(0, 2).join('\n    ')}${v.length > 2 ? ` (+${v.length - 2} roles)` : ''}`);

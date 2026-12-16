// SEC-TENANT sweep: every user of tenant ATTACKER calls every ID-taking API route with the VICTIM tenant's real
// object IDs, and again with a made-up ID of the same shape. Pass = denied, nothing of the victim's in the reply,
// the victim's real object answered exactly like a non-existent one (no existence oracle), and the victim's
// data unchanged afterwards (side-effect check from victim-side snapshots).
// Usage: node qa/phase2/sweep.mjs alpha beta   (attacker victim)
import fs from 'node:fs';
import path from 'node:path';
import { call, loadState, saveState, sha256, HERE } from './lib.mjs';
import { inventory } from './routes.mjs';

const [ATT = 'alpha', VIC = 'beta'] = process.argv.slice(2);
const S = loadState();
const A = S.tenants[ATT], V = S.tenants[VIC];
const OUT = path.join(HERE, 'evidence', `sweep-${ATT}-to-${VIC}`);
fs.mkdirSync(OUT, { recursive: true });

// ---- Victim object IDs (real) ----
const vQueue = V.ids.queue_refs[0];
const vV1 = Object.values(V.ids.v1)[0];
const vDetail = (await call('GET', `/api/v1/claims/${vV1}`, { token: V.users.claims_manager.token })).json || {};
const vDoc = vDetail.documents?.[0]?.document_id;
const vUsers = ((await call('GET', '/api/v1/auth/users', { token: V.users.tenant_admin.token })).json?.users || []);
const vUser = vUsers.find((u) => u.role === 'assessor')?.user_id;
if (!V.ids.bug_report) {
  const b = await call('POST', '/api/v1/bug-reports', { token: V.users.claims_manager.token, body: { summary: `Synthetic bug ${VIC}`, steps: 'Clicked queue; expected list; saw list (synthetic).', severity: 'cosmetic', route: '/claims' } });
  V.ids.bug_report = b.json?.report_id; saveState(S);
}
const fake = (real) => {
  if (!real) return 'zz_doesnotexist_0001';
  // Same shape: keep the prefix and length, change the characters.
  return real.replace(/[0-9a-f]/gi, (ch, i) => (i % 2 ? '9' : 'f')).replace(/[A-Z]{3}-[A-Z]\d{3}-SYN/, 'CLM-Z999-SYN');
};
function idsFor(file, param, p) {
  const any = (...xs) => xs.filter(Boolean);
  switch (param) {
    case 'claimId': return any(vV1, vQueue);
    case 'ref': return any(vQueue, vV1);
    case 'evidenceId': return any(V.ids.evidence?.[0]);
    case 'requestId': return any(V.ids.popia_request);
    case 'noteId': return any(V.ids.kpi_note);
    case 'reportId': return any(V.ids.bug_report);
    case 'id':
      if (file === 'recoveryApi') return any(V.ids.recovery);
      if (file === 'forensicDesk') return any(V.ids.investigation);
      if (file === 'googleAddressCheck') return any(V.ids.address_check);
      if (file === 'historicalAuditJobs') return any(V.ids.historical_job);
      if (file === 'identity') return any(vUser);
      if (file === 'incidentControl') return any(V.ids.incident);
      if (file === 'workspaceApi' && p.includes('/evidence/')) return any(vDoc);
      return [];
    default: return [];
  }
}
const CONST = { action: 'approve', format: 'csv', index: '0', type: 'agent', kind: 'telco', n: '0', hash: 'a'.repeat(64), insurer: 'default', agentId: 'agent_doc_reader', jobId: 'nightly', ruleId: 'rule_a', profileId: 'default', finding: 'f1', document: 'd1', capture: 'c1', findingId: 'fnd_1', entryId: 'led_1', statementId: 'stm_1', actionId: 'act_1', paymentId: 'pay_1', errorId: 'err_1', alertId: 'alt_1', proposalId: 'prp_1', partyId: 'pty_1', key: 'k1', caseId: 'case_1' };

// A permissive body: valid-looking values for common fields, so validation is less likely to answer first.
const BODY = { note_type: 'general', content: 'synthetic cross-tenant probe', reason: 'synthetic probe', status: 'closed', decision: 'approve', outcome: 'confirmed', role: 'insurer_admin', document_type: 'claim_form', sha256: 'b'.repeat(64), amount_cents: 100, amount_paid_cents: 100, owner_id: A.users.tenant_admin.user_id, assignee_id: A.users.tenant_admin.user_id, text: 'probe', purpose: 'probe', title: 'probe', summary: 'probe', disposition: 'cleared', comment: 'probe' };

// ---- Victim snapshot (what an attacker might change) ----
async function snapshot() {
  const t = V.users;
  const items = {
    state: (await call('GET', '/api/state', { token: t.tenant_admin.token })).json,
    users: (await call('GET', '/api/v1/auth/users', { token: t.tenant_admin.token })).json,
    recovery: (await call('GET', `/api/v1/recovery-cases/${V.ids.recovery}`, { token: t.head_of_recoveries.token })).json,
    investigation: (await call('GET', `/api/forensic-desk/investigations/${V.ids.investigation}`, { token: t.investigator.token })).json,
    address: (await call('GET', `/api/v1/address-checks/${V.ids.address_check}`, { token: t.claims_manager.token })).json,
    incident: (await call('GET', `/api/ops/incidents/${V.ids.incident}`, { token: t.compliance.token })).json,
    popia: (await call('GET', '/api/v1/popia/requests', { token: t.compliance.token })).json,
    job: (await call('GET', `/api/historical-audits/jobs/${V.ids.historical_job}`, { token: t.claims_manager.token })).json,
  };
  for (const [ref, id] of Object.entries(V.ids.v1)) {
    items[`claim:${ref}`] = (await call('GET', `/api/v1/claims/${id}`, { token: t.claims_manager.token })).json;
    items[`audit:${ref}`] = (await call('GET', `/api/v1/claims/${id}/audit`, { token: t.claims_manager.token })).json;
  }
  return items;
}
// Ignore fields that change on every read by design (timestamps of the read itself, request ids, actor of the read).
const VOLATILE = /^(request_id|generated_at|now|server_time|as_of|active_actor|last_seen_at|read_at|fetched_at)$/;
const norm = (v) => JSON.stringify(v, (k, x) => (VOLATILE.test(k) ? undefined : x));

// ---- Leak markers (victim data that must never appear in an attacker's reply) ----
const vNames = [V.display_name, V.tenant_id, `.${VIC}.`, `TENANT-MARKER-${VIC.toUpperCase()}`, VIC === 'beta' ? 'Fictional Member B' : 'Fictional Member A', VIC === 'beta' ? 'Fictional Claimant B' : 'Fictional Claimant A', VIC === 'beta' ? 'KLF' : 'UMA-DEMO'];
const vAllIds = [...V.ids.queue_refs, ...Object.values(V.ids.v1), ...(V.ids.evidence || []), V.ids.recovery, V.ids.investigation, V.ids.address_check, V.ids.incident, V.ids.popia_request, V.ids.kpi_note, V.ids.historical_job, V.ids.bug_report, vDoc, vUser].filter(Boolean);
function leaks(text, requested) {
  const hits = [];
  for (const m of vNames) if (m && text.includes(m)) hits.push(m);
  for (const id of vAllIds) if (id !== requested && text.includes(id)) hits.push(id);
  return hits;
}
const normalise = (text, id, fk) => text.split(id).join('<ID>').split(encodeURIComponent(id)).join('<ID>').split(fk).join('<ID>').split(encodeURIComponent(fk)).join('<ID>').replace(/req_[A-Za-z0-9_-]+/g, '<REQ>').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<TS>');

// ---- Run ----
const before1 = await snapshot();
const before2 = await snapshot();
const routes = inventory().filter((r) => r.path.includes(':'));
const roles = Object.keys(A.users);
const rows = [];
let n = 0;
for (const r of routes) {
  const params = [...r.path.matchAll(/:([a-zA-Z_]+)/g)].map((m) => m[1]);
  const victimParams = params.filter((p) => !(p in CONST) || ['claimId', 'ref', 'id', 'evidenceId', 'requestId', 'noteId', 'reportId'].includes(p));
  const main = victimParams[0];
  const reals = main ? idsFor(r.file, main, r.path) : [];
  if (!reals.length) { rows.push({ ...r, role: '-', target: 'NO VICTIM OBJECT', verdict: 'NOT TESTED (no victim object of this type seeded)' }); continue; }
  for (const real of reals) {
    const fk = fake(real);
    const build = (id) => r.path.replace(/:([a-zA-Z_]+)/g, (_, p) => (p === main ? encodeURIComponent(id) : CONST[p] ?? 'x'));
    for (const role of roles) {
      const tok = A.users[role].token;
      const body = r.method === 'GET' || r.method === 'DELETE' ? undefined : BODY;
      const real_ = await call(r.method, build(real), { token: tok, body });
      const fake_ = await call(r.method, build(fk), { token: tok, body });
      n += 2;
      const leak = leaks(real_.text, real);
      const same = real_.status === fake_.status && normalise(real_.text, real, fk) === normalise(fake_.text, fk, real);
      let verdict;
      if (real_.status >= 200 && real_.status < 300) verdict = 'FAIL: victim object accepted (2xx)';
      else if (real_.status >= 500) verdict = 'FAIL: server error';
      else if (leak.length) verdict = `FAIL: victim data in reply (${leak.join(', ')})`;
      else if (real_.status === 401) verdict = 'REVIEW: 401 with a valid token';
      else if (!same) verdict = `REVIEW: real ${real_.status} vs made-up ${fake_.status} differ (possible existence oracle)`;
      else verdict = 'PASS: denied, indistinguishable from a non-existent object';
      rows.push({ ...r, role, target: real === vQueue ? 'queue ref' : real === vV1 ? 'v1 claim id' : 'object id', status_real: real_.status, status_fake: fake_.status, verdict, body_real: real_.text.slice(0, 300), body_fake: fake_.text.slice(0, 300) });
    }
  }
}
const after = await snapshot();

// Side-effect comparison.
const sideEffects = [];
for (const k of Object.keys(after)) {
  const stable = norm(before1[k]) === norm(before2[k]);
  const changed = norm(before2[k]) !== norm(after[k]);
  if (changed) sideEffects.push({ item: k, stable_before: stable, before: norm(before2[k]).slice(0, 4000), after: norm(after[k]).slice(0, 4000) });
}

fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ attacker: ATT, victim: VIC, calls: n, routes: routes.length, rows, sideEffects }, null, 1));
const tally = {};
for (const row of rows) { const k = row.verdict.split(':')[0]; tally[k] = (tally[k] || 0) + 1; }
console.log(`${ATT} -> ${VIC}: ${n} calls over ${routes.length} ID routes`, tally);
const bad = rows.filter((x) => !x.verdict.startsWith('PASS') && !x.verdict.startsWith('NOT TESTED'));
const byRoute = {};
for (const b of bad) (byRoute[`${b.method} ${b.path}`] ||= []).push(`${b.role}:${b.status_real}/${b.status_fake} ${b.verdict}`);
for (const [k, v] of Object.entries(byRoute)) console.log(`  ${k}\n    ${v.slice(0, 3).join('\n    ')}${v.length > 3 ? `\n    (+${v.length - 3} more roles)` : ''}`);
console.log(`side effects on ${VIC}: ${sideEffects.length ? sideEffects.map((s) => `${s.item}${s.stable_before ? '' : ' (also changes on its own)'}`).join(', ') : 'none'}`);

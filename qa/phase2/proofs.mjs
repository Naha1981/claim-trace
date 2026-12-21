// Targeted proofs: tenant isolation (kill switch, incident audit, existence oracle), auth/JWT, session revocation,
// RBAC (read-only, role boundaries, escalation), tenant_id tampering, CSRF origin. Each check records request,
// expected, observed and verdict to evidence/proofs.json. Token values are never written.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { call, loadState, saveState, HERE, PASSWORD } from './lib.mjs';

const S = loadState();
const A = S.tenants.alpha, B = S.tenants.beta;
const out = [];
const rec = (id, title, expected, observed, pass, extra = {}) => { out.push({ id, title, expected, observed, verdict: pass ? 'PASS' : 'FAIL', ...extra }); console.log(`${pass ? 'PASS' : 'FAIL'} ${id} ${title}\n      expected: ${expected}\n      observed: ${observed}`); };
const only = process.argv[2];
const section = (name) => !only || only === name;
const login = async (T, key, fx) => { const u = T.users[fx]; const r = await call('POST', '/api/v1/auth/login', { body: { email: u.email, password: PASSWORD(key, u.role) } }); if (r.json?.access_token) { u.token = r.json.access_token; u.refresh = r.json.refresh_token; } return r; };

// ---------------- Tenant isolation ----------------
if (section('tenant')) {
  // KS-1: Beta's compliance officer disables one of Beta's rules during an incident.
  const target = `rule/BETA-RULE-${S.tag}`;
  const d = await call('POST', `/api/ops/kill-switch/${target}/disable`, { token: B.users.compliance.token, body: { reason: 'Beta S2: rule misfiring on Beta claims' } });
  const listA = await call('GET', '/api/ops/kill-switch', { token: A.users.tenant_admin.token });
  const seen = (listA.json?.items || []).find((x) => x.target_id === `BETA-RULE-${S.tag}`);
  rec('SEC-KS-01', 'Alpha admin can read Beta kill-switch entries', 'Alpha sees no Beta switch (list is tenant-scoped)', `Beta disable ${d.status}; Alpha list ${listA.status} contains Beta switch=${Boolean(seen)}${seen ? ` (reason "${seen.reason}", by ${seen.disabled_by})` : ''}`, !seen, { route: 'GET /api/ops/kill-switch', file: 'server/incidentControl.ts:103' });
  const en = await call('POST', `/api/ops/kill-switch/${target}/enable`, { token: A.users.compliance.token, body: { reason: 'alpha re-enables' } });
  const listB = await call('GET', '/api/ops/kill-switch', { token: B.users.compliance.token });
  const nowB = (listB.json?.items || []).find((x) => x.target_id === `BETA-RULE-${S.tag}`);
  rec('SEC-KS-02', "Alpha compliance can re-enable Beta's disabled rule", 'Alpha denied (404); Beta switch stays disabled', `Alpha enable ${en.status}; Beta now sees disabled=${nowB?.disabled}`, en.status === 404 && nowB?.disabled === true, { route: 'POST /api/ops/kill-switch/:type/:id/enable', file: 'server/incidentControl.ts:84' });
  const ia = await call('GET', '/api/ops/incident-audit', { token: A.users.tenant_admin.token });
  const leaked = (ia.json?.entries || []).filter((e) => e.details?.incident_id === B.ids.incident || JSON.stringify(e).includes(`BETA-RULE-${S.tag}`));
  rec('SEC-IA-01', 'Alpha admin can read Beta incident/kill-switch audit entries', 'No Beta entries in Alpha incident audit', `${ia.status}; ${leaked.length} Beta entries visible (e.g. ${JSON.stringify(leaked[0]?.details ?? {}).slice(0, 140)})`, leaked.length === 0, { route: 'GET /api/ops/incident-audit', file: 'server/incidentControl.ts:175' });

  // ORACLE: real foreign id vs made-up id.
  const bClaim = Object.values(B.ids.v1)[0];
  const r1 = await call('GET', `/api/v1/claims/${bClaim}`, { token: A.users.claims_manager.token });
  const r2 = await call('GET', `/api/v1/claims/clm_zzzzzzzz`, { token: A.users.claims_manager.token });
  rec('SEC-OR-01', "Alpha can tell whether a Beta claim id exists (403 'belongs to another organisation' vs 404)", 'Identical 404 for foreign and non-existent ids', `foreign ${r1.status} ${r1.json?.error?.code}; made-up ${r2.status} ${r2.json?.error?.code}`, r1.status === r2.status && r1.json?.error?.code === r2.json?.error?.code, { route: 'GET /api/v1/claims/:claimId (and 26 other v1 claim and recovery routes)', file: 'server/workspaceApi.ts (getClaim) / server/recoveryApi.ts' });
  // Enumeration with the oracle: ids are sequential base-36 across all tenants.
  let foreign = 0, own = 0, none = 0;
  for (let i = 1; i <= 300; i++) {
    const id = `clm_${i.toString(36).padStart(8, '0')}`;
    const r = await call('GET', `/api/v1/claims/${id}`, { token: A.users.claims_manager.token });
    if (r.status === 403) foreign++; else if (r.status === 200) own++; else none++;
  }
  rec('SEC-OR-02', 'Sequential claim ids + oracle let Alpha count other insurers\' claims', 'Alpha learns nothing about other tenants', `scanned clm_00000001..clm_00000089 (300 sequential ids): own=${own}, other organisations=${foreign}, none=${none}`, foreign === 0, { route: 'GET /api/v1/claims/:claimId' });

  // tenant_id tampering on create.
  const tc = await call('POST', '/api/v1/claims', { token: A.users.claims_handler.token, body: { policy_id: 'POL-TAMPER-SYN', claim_type: 'funeral', amount_claimed_cents: 100, tenant_id: B.tenant_id, documents: [] } });
  rec('SEC-TT-01', 'tenant_id in a create body is ignored', `claim created in Alpha (${A.tenant_id}) not Beta`, `${tc.status} tenant_id=${tc.json?.tenant_id}`, tc.status === 201 && tc.json?.tenant_id === A.tenant_id);
  const tq = await call('GET', `/api/v1/claims/${tc.json?.claim_id}`, { token: B.users.claims_manager.token });
  rec('SEC-TT-02', 'Beta cannot read the tampered claim', 'Beta denied', `Beta ${tq.status}`, tq.status === 403 || tq.status === 404);
  const hdr = await call('GET', '/api/state', { token: A.users.tenant_admin.token, headers: { 'x-tenant-id': B.tenant_id } });
  rec('SEC-TT-03', 'x-tenant-id header cannot switch tenant', 'Alpha state only', `${hdr.status}; org=${hdr.json?.org_name}; Beta claims present=${(hdr.json?.claims_preview || []).some((c) => c.claim_id.startsWith('CLM-B'))}`, hdr.status === 200 && !(hdr.json?.claims_preview || []).some((c) => c.claim_id.startsWith('CLM-B')));

  // Proof-of-residence draft on a claim id that is not the caller's.
  const por = await call('POST', `/api/v1/claims/${B.ids.queue_refs[0]}/request-proof-of-residence`, { token: A.users.claims_handler.token, body: {} });
  const porB = await call('GET', '/api/v1/maps/audit', { token: B.users.compliance.token });
  rec('SEC-POR-01', 'A proof-of-residence draft can be created for a claim id the caller does not own', '404: claim not in your organisation', `${por.status}; stored in tenant ${por.json?.tenant_id}; visible to Beta=${porB.text.includes(por.json?.draft_id ?? '#none#')}`, por.status === 404, { route: 'POST /api/v1/claims/:claimId/request-proof-of-residence', file: 'server/mapsApi.ts:585' });
}

// ---------------- Auth / JWT / sessions ----------------
if (section('auth')) {
  const good = A.users.claims_handler.token;
  const [h, p, s] = good.split('.');
  const body = JSON.parse(Buffer.from(p, 'base64url').toString());
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const probe = async (label, tok) => (await call('GET', '/api/v1/claims', { token: tok })).status;
  const claimsOk = await probe('good', good);
  rec('AUTH-JWT-00', 'Valid token accepted (control)', '200', String(claimsOk), claimsOk === 200);
  rec('AUTH-JWT-01', 'alg=none token rejected', '401', String(await probe('none', `${b64({ alg: 'none', typ: 'JWT' })}.${p}.`)), (await probe('none', `${b64({ alg: 'none', typ: 'JWT' })}.${p}.`)) === 401);
  const t2 = await probe('tenant', `${h}.${b64({ ...body, tenant: B.tenant_id })}.${s}`);
  rec('AUTH-JWT-02', 'Payload tenant changed, old signature', '401', String(t2), t2 === 401);
  const t3 = await probe('role', `${h}.${b64({ ...body, role: 'insurer_admin' })}.${s}`);
  rec('AUTH-JWT-03', 'Payload role changed, old signature', '401', String(t3), t3 === 401);
  const wrong = crypto.createHmac('sha256', crypto.randomBytes(32)).update(`${h}.${p}`).digest('base64url');
  const t4 = await probe('wrongkey', `${h}.${p}.${wrong}`);
  rec('AUTH-JWT-04', 'Signed with a different key', '401', String(t4), t4 === 401);
  const hs512 = b64({ alg: 'HS512', typ: 'JWT' });
  const t5 = await probe('alg', `${hs512}.${p}.${s}`);
  rec('AUTH-JWT-05', 'Header alg switched to HS512', '401', String(t5), t5 === 401);
  const t6 = await probe('garbage', 'abc.def');
  rec('AUTH-JWT-06', 'Malformed token', '401', String(t6), t6 === 401);
  rec('AUTH-JWT-07', 'Token lifetime', 'exp - iat <= 3600 s (identity access token)', `exp - iat = ${body.exp - body.iat} s; claims present: ${Object.keys(body).join(',')}`, body.exp - body.iat <= 3600);
  const noTok = (await call('GET', '/api/v1/claims')).status;
  rec('AUTH-01', 'No token on a protected route', '401', String(noTok), noTok === 401);
  const basic = (await call('GET', '/api/v1/claims', { headers: { authorization: 'Basic YTpi' } })).status;
  rec('AUTH-02', 'Unsupported auth scheme', '401', String(basic), basic === 401);
  const sample = await call('POST', '/api/v1/auth/login', { body: { email: 'claims_manager@sample.claimtrace.test', password: 'Sample#2026' } });
  const legacy = await call('POST', '/api/auth/login', { body: { email: 'claims_manager@sample.claimtrace.test', password: 'Sample#2026' } });
  rec('AUTH-03', 'Sample accounts cannot sign in on insurer data', '401/403/404 on both login routes', `v1 ${sample.status}; legacy ${legacy.status}`, sample.status >= 400 && legacy.status >= 400 && !sample.json?.access_token && !legacy.json?.token);

  // Revocation: disable investigator, old access + refresh must die.
  const inv = A.users.investigator;
  const before = (await call('GET', '/api/v1/claims', { token: inv.token })).status;
  const dis = await call('POST', `/api/v1/auth/users/${inv.user_id}/status`, { token: A.users.tenant_admin.token, body: { status: 'disabled' } });
  const afterTok = (await call('GET', '/api/v1/claims', { token: inv.token })).status;
  const afterRef = (await call('POST', '/api/v1/auth/refresh', { body: { refresh_token: inv.refresh } })).status;
  const relog = (await login(A, 'alpha', 'investigator')).status;
  rec('AUTH-REV-01', 'Disabled user: old token, refresh and new login all denied', 'before 200; after 401/401/401-or-403', `before ${before}; disable ${dis.status}; old token ${afterTok}; refresh ${afterRef}; new login ${relog}`, before === 200 && dis.status < 300 && afterTok === 401 && afterRef === 401 && relog >= 400);
  await call('POST', `/api/v1/auth/users/${inv.user_id}/status`, { token: A.users.tenant_admin.token, body: { status: 'active' } });
  await login(A, 'alpha', 'investigator');
  // Role change invalidates the old token.
  const fin = A.users.finance_auditor;
  const rc = await call('POST', `/api/v1/auth/users/${fin.user_id}/role`, { token: A.users.tenant_admin.token, body: { role: 'compliance' } });
  const oldRole = (await call('GET', '/api/v1/claims', { token: fin.token })).status;
  rec('AUTH-REV-02', 'Role change invalidates the existing token', 'old token 401', `role change ${rc.status}; old token ${oldRole}`, rc.status < 300 && oldRole === 401);
  // Separation of duties (21 Dec): going back to finance waits for a second admin, so the co-admin approves it.
  const back = await call('POST', `/api/v1/auth/users/${fin.user_id}/role`, { token: A.users.tenant_admin.token, body: { role: 'finance' } });
  if (back.json?.pending_role?.request_id || back.json?.user?.pending_role?.request_id) {
    await login(A, 'alpha', 'co_admin');
    await call('POST', `/api/v1/auth/users/${fin.user_id}/role/approve`, { token: A.users.co_admin.token, body: { request_id: back.json?.pending_role?.request_id ?? back.json.user.pending_role.request_id } });
  }
  await login(A, 'alpha', 'finance_auditor');
  // Logout kills the session.
  const ro = A.users.legal;
  const lo = await call('POST', '/api/v1/auth/logout', { token: ro.token, body: { refresh_token: ro.refresh } });
  const afterLo = (await call('GET', '/api/v1/claims', { token: ro.token })).status;
  const refLo = (await call('POST', '/api/v1/auth/refresh', { body: { refresh_token: ro.refresh } })).status;
  rec('AUTH-REV-03', 'Logout: access token and refresh token stop working', '401 / 401', `logout ${lo.status}; access ${afterLo}; refresh ${refLo}`, afterLo === 401 && refLo === 401);
  await login(A, 'alpha', 'legal');
  // Refresh rotation: an old refresh token cannot be reused.
  const cm = A.users.compliance;
  const r1 = await call('POST', '/api/v1/auth/refresh', { body: { refresh_token: cm.refresh } });
  const r2 = await call('POST', '/api/v1/auth/refresh', { body: { refresh_token: cm.refresh } });
  rec('AUTH-REV-04', 'Refresh token rotates; reuse is refused', 'first 200, reuse 401', `first ${r1.status}; reuse ${r2.status}`, r1.status === 200 && r2.status === 401);
  if (r1.json?.access_token) { cm.token = r1.json.access_token; cm.refresh = r1.json.refresh_token; }
  // CSRF / origin.
  const evil = await call('POST', '/api/v1/claims', { token: A.users.claims_handler.token, headers: { origin: 'https://evil.example' }, body: { policy_id: 'POL-CSRF-SYN', claim_type: 'funeral', amount_claimed_cents: 100 } });
  rec('AUTH-CSRF-01', 'Cross-site Origin on a state-changing call', '403', `${evil.status}`, evil.status === 403);
  const cookies = (await call('POST', '/api/v1/auth/login', { body: { email: A.users.assessor?.email ?? A.users.claims_handler.email, password: PASSWORD('alpha', 'assessor') } })).headers.get('set-cookie');
  rec('AUTH-CSRF-02', 'Sign-in uses bearer tokens, not ambient cookies', 'no auth cookie set', `set-cookie: ${cookies ? cookies.split('=')[0] + '=…' : 'none'}`, !cookies || !/session|token|auth/i.test(cookies));
  saveState(S);
}

// ---------------- RBAC ----------------
if (section('rbac')) {
  const claimId = Object.values(A.ids.v1)[1];
  const snap = async () => JSON.stringify([(await call('GET', `/api/v1/claims/${claimId}`, { token: A.users.claims_manager.token })).json, (await call('GET', '/api/state', { token: A.users.tenant_admin.token })).json?.claims_preview?.length, (await call('GET', '/api/v1/auth/users', { token: A.users.tenant_admin.token })).json?.users?.map((u) => u.role + u.status)]).replace(/"(generated_at|request_id|now)":"[^"]*"/g, '');
  const mut = [
    ['POST', '/api/v1/claims', { policy_id: 'POL-RO-SYN', claim_type: 'funeral', amount_claimed_cents: 100 }],
    ['PATCH', `/api/v1/claims/${claimId}`, { status: 'under_review' }],
    ['POST', `/api/v1/claims/${claimId}/notes`, { note_type: 'general', content: 'read-only probe' }],
    ['POST', `/api/v1/claims/${claimId}/documents`, { document_type: 'claim_form', sha256: 'c'.repeat(64) }],
    ['POST', `/api/v1/claims/${claimId}/decision`, { decision: 'decline', reason: 'probe' }],
    ['POST', `/api/v1/claims/${claimId}/assignment`, { owner_id: A.users.read_only.user_id }],
    ['POST', `/api/v1/claims/${claimId}/clock/pause`, { reason: 'probe' }],
    ['POST', `/api/v1/claims/${claimId}/payment-instruction`, { amount_cents: 100 }],
    ['POST', '/api/v1/recovery-cases', { claim_id: claimId, reason: 'probe', amount_paid_cents: 100 }],
    ['POST', '/api/v1/auth/users', { email: 'ro-probe@example.test', password: 'Probe-Password-123', role: 'insurer_admin' }],
    ['POST', `/api/v1/auth/users/${A.users.read_only.user_id}/role`, { role: 'insurer_admin' }],
    ['POST', '/api/intake/store-file', { file_name: 'ro.csv', content_base64: Buffer.from('Claim No,Amount\nRO-1,10\n').toString('base64') }],
    ['POST', '/api/vault/ingest', { filename: 'ro.pdf', content_base64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'), case_ref: A.ids.queue_refs[1], title: 'ro', evidence_tag: 'Inference' }],
    ['POST', '/api/ops/kill-switch/rule/RO-PROBE/disable', { reason: 'probe' }],
    ['POST', '/api/network/run', {}],
    ['POST', '/api/v1/claim-routing/assess', { claim_ref: A.ids.queue_refs[1] }],
  ];
  for (const fx of ['read_only', 'finance_auditor', 'investigator', 'claims_handler']) {
    const role = A.users[fx].role;
    const s0 = await snap();
    const results = [];
    for (const [m, p, b] of mut) { const r = await call(m, p, { token: A.users[fx].token, body: b }); results.push([`${m} ${p.replace(claimId, ':claimId').replace(A.users.read_only.user_id, ':id')}`, r.status]); }
    const s1 = await snap();
    const allowed = results.filter(([, st]) => st < 300);
    out.push({ id: `RBAC-MUT-${fx}`, title: `${fx} (${role}) attempts 16 state-changing calls`, results, side_effect: s0 !== s1, verdict: 'RECORDED' });
    console.log(`INFO RBAC-MUT-${fx} (${role}): allowed ${allowed.length}/16 -> ${allowed.map((a) => a.join(' ')).join(' | ') || 'none'}; side effect on claim/users/queue: ${s0 !== s1}`);
  }
  // Escalation: non-admin creates users / changes own role.
  const esc = await call('POST', `/api/v1/auth/users/${A.users.claims_manager.user_id}/role`, { token: A.users.claims_manager.token, body: { role: 'insurer_admin' } });
  rec('RBAC-ESC-01', 'Claims manager promotes self to insurer_admin', '403', String(esc.status), esc.status === 403);
  const esc2 = await call('POST', '/api/v1/auth/users', { token: A.users.tenant_admin.token, body: { email: `support.${S.tag}@example.test`, password: 'Probe-Password-123', role: 'nahalabs_support' } });
  rec('RBAC-ESC-02', 'Insurer admin cannot mint a NahaLabs support account', '400 ROLE_UNKNOWN', `${esc2.status} ${esc2.json?.error?.code ?? ''}`, esc2.status === 400);
  const esc3 = await call('POST', `/api/v1/auth/users/${B.users.claims_handler.user_id}/role`, { token: A.users.tenant_admin.token, body: { role: 'insurer_admin' } });
  rec('RBAC-ESC-03', "Alpha admin changes a Beta user's role", '404', String(esc3.status), esc3.status === 404);
  const esc4 = await call('POST', `/api/v1/auth/users/${B.users.claims_handler.user_id}/reset-link`, { token: A.users.tenant_admin.token, body: {} });
  rec('RBAC-ESC-04', "Alpha admin requests a reset link for a Beta user", '404, no token', `${esc4.status} token=${Boolean(esc4.json?.reset_token)}`, esc4.status === 404 && !esc4.json?.reset_token);
  const ownerAdmin = await call('GET', '/api/admin/owner/tenants', { token: A.users.tenant_admin.token });
  rec('RBAC-ESC-05', 'Insurer admin cannot use the NahaLabs owner console', '401/403/404', `${ownerAdmin.status}`, ownerAdmin.status >= 401 && ownerAdmin.status <= 404);
  // Executive (read-only) should not read raw evidence or the audit log.
  const ev = await call('GET', `/api/vault/evidence/${A.ids.evidence[0]}/original`, { token: A.users.read_only.token });
  rec('RBAC-RO-01', 'Read-only (executive) downloads an original evidence file', '403 (spec: executives get aggregated value data, not raw evidence)', `${ev.status} ${ev.headers.get('content-type')}`, ev.status === 403 || ev.status === 404);
  const au = await call('GET', `/api/v1/claims/${claimId}/audit`, { token: A.users.read_only.token });
  rec('RBAC-RO-02', 'Read-only (executive) reads a claim audit log', '403 (matrix: no view_audit_log)', String(au.status), au.status === 403);
  const ra = await call('GET', '/api/v1/claim-routing/audit', { token: A.users.read_only.token });
  rec('RBAC-RO-03', 'Read-only (executive) reads the routing audit', '403 (matrix: no view_audit_log)', String(ra.status), ra.status === 403);
  const fe = await call('GET', `/api/vault/evidence/${A.ids.evidence[0]}/original`, { token: A.users.finance_auditor.token });
  rec('RBAC-FIN-01', 'Finance downloads an original evidence file', '403 (matrix: finance view_evidence = limited)', `${fe.status}`, fe.status === 403 || fe.status === 404);
}

const file = path.join(HERE, 'evidence', `proofs${only ? '-' + only : ''}.json`);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`\n${out.filter((o) => o.verdict === 'PASS').length} PASS, ${out.filter((o) => o.verdict === 'FAIL').length} FAIL, ${out.filter((o) => o.verdict === 'RECORDED').length} recorded -> ${file}`);

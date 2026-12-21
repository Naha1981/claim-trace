// Seeds Tenant Alpha and Tenant Beta from data/claimtrace_synthetic_fixtures.json through the product's
// own supported routes (sign-up, user admin, claims-file upload, v1 claim registration, document
// registration, vault ingest and the other create routes). No database writes behind the API.
import { FIX, call, saveState, sha256, ROLE_MAP, EXTRA_ROLES, PASSWORD } from './lib.mjs';

const log = [];
const note = (ok, what, detail = '') => { log.push({ ok, what, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}${detail ? ' :: ' + detail : ''}`); };
const tag = process.env.P2_TAG || String(Date.now()).slice(-6);
const state = { tag, tenants: {}, created_at: new Date().toISOString() };

for (const t of FIX.tenants) {
  const key = t.tenant_id === 'TENANT_ALPHA' ? 'alpha' : 'beta';
  const T = { fixture_tenant: t.tenant_id, display_name: t.display_name, users: {}, ids: {} };
  state.tenants[key] = T;
  const fixtureUsers = FIX.users.filter((u) => u.tenant_id === t.tenant_id);
  const adminFx = fixtureUsers.find((u) => u.role_key === 'tenant_admin');
  const email = (role) => `${role}.${key}.${tag}@example.test`;

  // 1. Tenant + admin through sign-up.
  const su = await call('POST', '/api/v1/auth/signup', { body: { email: email('tenant_admin'), password: PASSWORD(key, 'insurer_admin'), tenant_name: t.display_name, display_name: adminFx.display_name, ...(process.env.P2_SETUP_CODE ? { setup_code: process.env.P2_SETUP_CODE } : {}) } });
  note(su.status === 201, `${key}: sign-up tenant + admin`, `${su.status} role=${su.json?.user?.role}`);
  T.tenant_id = su.json?.user?.tenant_id;
  T.users.tenant_admin = { role: 'insurer_admin', email: email('tenant_admin'), user_id: su.json?.user?.user_id, token: su.json?.access_token, refresh: su.json?.refresh_token };
  const admin = T.users.tenant_admin.token;
  // Separation of duties: payment roles need a SECOND admin's approval, so seed a co-admin first.
  const co = await call('POST', '/api/v1/auth/users', { token: admin, body: { email: email('co_admin'), password: PASSWORD(key, 'insurer_admin'), role: 'insurer_admin' } });
  note(co.status === 201, `${key}: create co-admin (second approver)`, String(co.status));
  const coLi = await call('POST', '/api/v1/auth/login', { body: { email: email('co_admin'), password: PASSWORD(key, 'insurer_admin') } });
  const coAdmin = coLi.json?.access_token;
  T.users.co_admin = { role: 'insurer_admin', email: email('co_admin'), user_id: co.json?.user?.user_id, token: coAdmin, refresh: coLi.json?.refresh_token };

  // 2. One user per fixture role (mapped), plus extra product roles for capability coverage.
  const wanted = [...fixtureUsers.filter((u) => u.role_key !== 'tenant_admin').map((u) => [u.role_key, ROLE_MAP[u.role_key]]), ...EXTRA_ROLES.map((r) => [r, r])];
  for (const [fxRole, role] of wanted) {
    const mk = await call('POST', '/api/v1/auth/users', { token: admin, body: { email: email(fxRole), password: PASSWORD(key, role), role } });
    note(mk.status === 201, `${key}: create ${fxRole} as ${role}`, String(mk.status));
    if (mk.json?.awaiting_second_admin) {
      const ap = await call('POST', `/api/v1/auth/users/${mk.json.user.user_id}/role/approve`, { token: coAdmin, body: { request_id: mk.json.user.pending_role.request_id } });
      note(ap.status === 200, `${key}: co-admin approves ${role}`, String(ap.status));
    }
    const li = await call('POST', '/api/v1/auth/login', { body: { email: email(fxRole), password: PASSWORD(key, role) } });
    note(li.status === 200, `${key}: ${fxRole} signs in`, String(li.status));
    T.users[fxRole] = { role, email: email(fxRole), user_id: mk.json?.user?.user_id, token: li.json?.access_token, refresh: li.json?.refresh_token };
  }

  // 3. The 10 fixture claims into the queue, through the real claims-file upload (as the admin).
  const claims = FIX.claims.filter((c) => c.tenant_id === t.tenant_id);
  const head = ['Claim No', 'Policy Number', 'Deceased Name', 'Claimant Name', 'Amount', 'Date of Death', 'Policy Start Date', 'Report Date', 'Status', 'Cellphone', 'Bank Account', 'Address', 'Funeral Parlour', 'Product', 'Reinstatement Date', 'Sum Assured'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = claims.map((c) => [c.claim_id, c.policy.policy_id, c.parties.deceased_display_name, c.parties.claimant_display_name, c.financials.claimed_benefit_zar, c.event.event_date, c.policy.policy_start_date, c.event.claim_received_date, c.claim_status, c.parties.phone_fingerprint, c.parties.bank_account_fingerprint, c.parties.address_fingerprint, c.provider.provider_display_name, c.product_line, c.policy.reinstatement_date, c.policy.sum_assured_zar].map(q).join(','));
  const csv = [head.join(','), ...rows].join('\n') + '\n';
  const up = await call('POST', '/api/intake/store-file', { token: admin, body: { file_name: `${t.tenant_id.toLowerCase()}-fixtures.csv`, content_base64: Buffer.from(csv).toString('base64') } });
  note(up.status === 200 && up.json?.stored === claims.length, `${key}: upload ${claims.length} fixture claims to the queue`, `${up.status} stored=${up.json?.stored} skipped=${up.json?.skipped?.length}`);
  T.ids.queue_refs = claims.map((c) => c.claim_id);

  // 4. The same claims through the v1 claims API (as the claims handler), with document metadata.
  T.ids.v1 = {};
  const handler = T.users.claims_handler.token;
  for (const c of claims) {
    const ev = FIX.evidence.filter((e) => e.claim_id === c.claim_id && ['verified', 'supplied_unverified', 'pending', 'conflicting', 'duplicate_candidate'].includes(e.evidence_status));
    const documents = ev.map((e) => ({ document_type: e.evidence_type, storage_reference: e.source_reference, sha256: sha256(`synthetic-bytes:${e.evidence_id}`) }));
    const r = await call('POST', '/api/v1/claims', { token: handler, body: { policy_id: c.policy.policy_id, claim_type: c.claim_type.toLowerCase(), amount_claimed_cents: c.financials.claimed_benefit_zar * 100, deceased_person_id: c.parties.deceased_party_id, claimant_person_id: c.parties.claimant_party_id, date_of_death: c.event.event_date, channel: 'synthetic_seed', documents } });
    if (r.status !== 201) note(false, `${key}: v1 claim ${c.claim_id}`, `${r.status} ${r.text.slice(0, 160)}`);
    T.ids.v1[c.claim_id] = r.json?.claim_id;
  }
  note(Object.values(T.ids.v1).filter(Boolean).length === claims.length, `${key}: v1 claims registered`, `${Object.values(T.ids.v1).filter(Boolean).length}/${claims.length}`);
  const firstV1 = Object.values(T.ids.v1).find(Boolean);

  // 5. A note on a v1 claim (claims handler).
  const n = await call('POST', `/api/v1/claims/${firstV1}/notes`, { token: T.users.claims_manager.token, body: { note_type: 'general', content: `Synthetic note for ${key}` } });
  note(n.status < 300, `${key}: note on v1 claim`, `${n.status} ${n.text.slice(0, 120)}`);

  // 6. Two originals into the vault for the first claim, so evidence download can be tested. Added by
  //    the investigator: since F-11 an insurer admin may view evidence but not add it.
  T.ids.evidence = [];
  for (const e of FIX.evidence.filter((x) => x.claim_id === claims[0].claim_id).slice(0, 2)) {
    const doc = Buffer.from(`%PDF-1.4\n% ${e.evidence_id} synthetic document for ${e.claim_id}. No real person. TENANT-MARKER-${key.toUpperCase()}\n%%EOF\n`);
    const ing = await call('POST', '/api/vault/ingest', { token: T.users.investigator?.token ?? admin, body: { filename: `${e.evidence_id}.pdf`, content_base64: doc.toString('base64'), case_ref: e.claim_id, title: `${e.evidence_type} (synthetic)`, evidence_tag: 'Inference' } });
    note(ing.status === 201, `${key}: vault original ${e.evidence_id}`, `${ing.status} ${ing.status === 201 ? '' : ing.text.slice(0, 120)}`);
    if (ing.json?.item?.evidence_id) T.ids.evidence.push(ing.json.item.evidence_id);
  }

  // 7. Other object types, best effort (the sweep reports any route left without a real object).
  const tryCreate = async (label, method, p, token, body, pick) => {
    const r = await call(method, p, { token, body });
    const id = r.status < 300 ? pick(r.json) : undefined;
    note(Boolean(id), `${key}: ${label}`, `${r.status} ${id ? id : r.text.slice(0, 140)}`);
    return id;
  };
  T.ids.kpi_note = await tryCreate('KPI note', 'POST', '/api/kpi/notes', T.users.claims_manager.token, { content: `Synthetic KPI note ${key}`, kpi: 'claims', text: `Synthetic KPI note ${key}` }, (j) => j?.note?.note_id);
  T.ids.recovery = await tryCreate('recovery case', 'POST', '/api/v1/recovery-cases', T.users.head_of_recoveries.token, { claim_id: firstV1, reason: 'synthetic overpayment', amount_paid_cents: 100000 }, (j) => j?.recovery_case_id ?? j?.id ?? j?.case?.id ?? j?.case_id);
  T.ids.investigation = await tryCreate('forensic investigation', 'POST', '/api/forensic-desk/investigations', T.users.investigator.token, { claim_id: claims[0].claim_id, purpose: `Synthetic investigation ${key}` }, (j) => j?.id);
  T.ids.address_check = await tryCreate('address check', 'POST', '/api/v1/address-checks', T.users.claims_manager.token, { address: `1 Synthetic Street, Testville ${key}`, claim_ref: claims[0].claim_id }, (j) => j?.check_id);
  T.ids.incident = await tryCreate('incident', 'POST', '/api/ops/incidents', T.users.compliance.token, { title: `Synthetic incident ${key}`, severity: 'S4', trigger: 'synthetic seed', description: 'synthetic' }, (j) => j?.incident?.incident_id ?? j?.incident_id);
  T.ids.popia_request = await tryCreate('POPIA request', 'POST', '/api/v1/popia/requests', T.users.compliance.token, { type: 'access', request_type: 'access', subject_ref: claims[0].claim_id, channel: 'email' }, (j) => j?.request?.request_id ?? j?.request_id ?? j?.id ?? j?.request?.id);
  // Agent-ops tasks need a runnable agent; none is runnable in rules_only mode, so tasks are not seeded (recorded in the sweep).
  T.ids.bug_report = await tryCreate('bug report', 'POST', '/api/v1/bug-reports', T.users.claims_manager.token, { summary: `Synthetic bug ${key}`, steps: 'Clicked queue; expected list; saw list (synthetic).', description: 'synthetic', severity: 'cosmetic', route: '/claims' }, (j) => j?.report?.report_id ?? j?.report_id ?? j?.id);
  T.ids.historical_job = await tryCreate('historical audit job', 'POST', '/api/historical-audits/jobs', T.users.claims_manager.token, { file_name: `${key}.csv`, format: 'csv', source_bytes: Buffer.byteLength(csv), synthetic_only: true }, (j) => j?.id);
}

state.log = log;
saveState(state);
const fails = log.filter((l) => !l.ok);
console.log(`\nSeed done: ${log.length - fails.length} ok, ${fails.length} not ok. State in ${process.env.P2_STATE || '/tmp/p2-state.json'} (tokens; never commit).`);

// Data fingerprint of a running ClaimTrace server, for the staging rehearsal: run it before and
// after a redeploy, rollback or restore and compare. Signs in as each seeded organisation's users
// (state file from qa/phase2/seed.mjs) and records counts plus a hash of what each screen's API
// returns. Tokens are never written out.
//
//   P2_BASE=http://127.0.0.1:3400 P2_STATE=/tmp/stage-state.json node qa/staging-rehearsal/fingerprint.mjs > before.json
import { createHash } from 'node:crypto';
import { call, loadState, PASSWORD } from '../phase2/lib.mjs';

const h = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const S = loadState();
const out = { base: process.env.P2_BASE, tenants: {} };

for (const [key, T] of Object.entries(S.tenants)) {
  const users = Object.values(T.users);
  const tok = {};
  let logins = 0;
  for (const u of users) {
    const r = await call('POST', '/api/v1/auth/login', { body: { email: u.email, password: PASSWORD(key, u.role) } });
    if (r.json?.access_token) { tok[u.role] = r.json.access_token; logins++; }
  }
  const admin = tok.insurer_admin, inv = tok.investigator ?? admin;
  const f = { logins: `${logins}/${users.length}` };
  if (!admin) { out.tenants[key] = f; continue; }

  const claims = (await call('GET', '/api/v1/claims?limit=10000', { token: admin })).json;
  const list = (claims?.data ?? claims?.claims ?? claims?.items ?? []).map((c) => [c.claim_id, c.status, c.amount_claimed_cents, c.owner_id ?? null]).sort();
  f.v1_claims = { n: list.length, hash: h(list) };

  const st = (await call('GET', '/api/state', { token: admin })).json ?? {};
  const prev = (st.claims_preview ?? []).map((c) => [c.claim_id, c.amount ?? c.amount_zar ?? null]).sort();
  f.claim_queue = { n: prev.length, hash: h(prev) };
  f.ledger_entries = (st.ledger_entries ?? []).length;

  const leads = (await call('GET', '/api/network/leads', { token: inv }));
  const ll = (leads.json?.leads ?? leads.json?.items ?? []).map((l) => [l.lead_id ?? l.id, l.rule, l.status]).sort();
  f.network = { status: leads.status, n: ll.length, hash: h(ll) };

  const us = (await call('GET', '/api/v1/auth/users', { token: admin })).json;
  const ul = (us?.users ?? us?.items ?? us ?? []).map?.((u) => [u.email, u.role, u.status]).sort() ?? [];
  f.users = { n: ul.length, hash: h(ul) };

  const detail = [];
  for (const [id] of list.slice(0, 3)) {
    const d = (await call('GET', `/api/v1/claims/${id}`, { token: admin })).json ?? {};
    const a = (await call('GET', `/api/v1/claims/${id}/audit`, { token: admin })).json;
    const strip = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'request_id' ? undefined : v)));
    detail.push({ id, detail: h(strip(d)), audit_n: (a?.data ?? a?.entries ?? a?.items ?? []).length });
  }
  f.claim_detail = detail;
  out.tenants[key] = f;
}
console.log(JSON.stringify(out, null, 1));

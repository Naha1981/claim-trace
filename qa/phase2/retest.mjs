// Phase 2 retest of the P1 findings F-01..F-07 against a FIXED build, replaying the original repro steps.
// Disposable local server only (lib.mjs refuses anything else). Synthetic data only. Token values are never written.
// Writes evidence/retest.json and qa/phase2/retest.json (the status file defects.mjs reads).
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { call, loadState, HERE, PASSWORD } from './lib.mjs';

const S = loadState();
const A = S.tenants.alpha, B = S.tenants.beta;
const out = [];
const rec = (finding, title, expected, observed, pass) => {
  out.push({ finding, title, expected, observed, verdict: pass ? 'PASS' : 'FAIL', at: new Date().toISOString() });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${finding} ${title}\n      expected: ${expected}\n      observed: ${observed}`);
};
const ruleOf = (run, id) => (run.json?.rules ?? []).find((r) => r.rule === id);

// ---- F-01 / F-02 / F-03: kill switch and incident audit are tenant-scoped.
const target = `rule/BETA-RETEST-${S.tag}`;
const d = await call('POST', `/api/ops/kill-switch/${target}/disable`, { token: B.users.compliance.token, body: { reason: 'Beta retest: rule misfiring on Beta claims' } });
const listA = await call('GET', '/api/ops/kill-switch', { token: A.users.tenant_admin.token });
const seenA = (listA.json?.items ?? []).some((x) => x.target_id === `BETA-RETEST-${S.tag}`);
rec('F-01', "Alpha cannot see Beta's kill-switch entries", 'Beta disable 200/201; Alpha list has no Beta switch', `Beta disable ${d.status}; Alpha list ${listA.status}, Beta switch visible=${seenA}`, d.status < 300 && listA.status === 200 && !seenA);

const en = await call('POST', `/api/ops/kill-switch/${target}/enable`, { token: A.users.compliance.token, body: { reason: 'alpha tries to re-enable' } });
const listB = await call('GET', '/api/ops/kill-switch', { token: B.users.compliance.token });
const nowB = (listB.json?.items ?? []).find((x) => x.target_id === `BETA-RETEST-${S.tag}`);
rec('F-02', "Alpha cannot re-enable Beta's switch", 'Alpha refused; Beta switch stays disabled', `Alpha enable ${en.status} ${en.json?.error?.code ?? ''}; Beta still disabled=${nowB?.disabled}`, en.status >= 400 && nowB?.disabled === true);

const ia = await call('GET', '/api/ops/incident-audit', { token: A.users.tenant_admin.token });
const leaked = (ia.json?.entries ?? []).filter((e) => e.details?.incident_id === B.ids.incident || JSON.stringify(e).includes(`BETA-RETEST-${S.tag}`));
rec('F-03', "Alpha's incident audit holds no Beta entries", '0 Beta entries', `${ia.status}; ${leaked.length} Beta entries of ${(ia.json?.entries ?? []).length}`, ia.status === 200 && leaked.length === 0);

// ---- F-04: a disabled collision rule actually stops running, in that tenant only.
const kd = await call('POST', '/api/ops/kill-switch/rule/collision-d/disable', { token: A.users.compliance.token, body: { reason: 'retest F-04: switch rule d off in Alpha' } });
const runA = await call('POST', '/api/network/run', { token: A.users.tenant_admin.token, body: {} });
const runB = await call('POST', '/api/network/run', { token: B.users.tenant_admin.token, body: {} });
const dA = ruleOf(runA, 'd'), dB = ruleOf(runB, 'd');
rec('F-04', 'A switched-off collision rule does not run (and only in that insurer)', 'Alpha rule d off with kill-switch reason; Beta rule d still on', `switch ${kd.status}; Alpha run ${runA.status} rule d state=${dA?.state} reason="${String(dA?.reason ?? '').slice(0, 60)}"; Beta run ${runB.status} rule d state=${dB?.state} reason="${String(dB?.reason ?? '').slice(0, 60)}"`,
  // The run reply reports `state` (on/off/skipped), not `enabled`. Beta may be `skipped` for lack of data; it must never be off by the switch.
  kd.status < 300 && dA?.state === 'off' && /kill switch/i.test(String(dA.reason ?? '')) && dB && dB.state !== 'off' && !/kill switch/i.test(String(dB.reason ?? '')));
await call('POST', '/api/ops/kill-switch/rule/collision-d/enable', { token: A.users.compliance.token, body: { reason: 'retest F-04 done' } });

// ---- F-05: the same Idempotency-Key in two insurers never replays one insurer's reply to the other.
const key = `retest-${randomUUID()}`;
const a1 = await call('POST', '/api/v1/claims', { token: A.users.claims_handler.token, headers: { 'idempotency-key': key }, body: { policy_id: 'POL-RETEST-ALPHA-SYN', claim_type: 'funeral', amount_claimed_cents: 111 } });
const b1 = await call('POST', '/api/v1/claims', { token: B.users.claims_handler.token, headers: { 'idempotency-key': key }, body: { policy_id: 'POL-RETEST-BETA-SYN', claim_type: 'funeral', amount_claimed_cents: 222 } });
rec('F-05', 'Same Idempotency-Key in two insurers', "Beta gets its own new claim in Beta, never Alpha's", `Alpha ${a1.status} ${a1.json?.claim_id} (${a1.json?.tenant_id}); Beta ${b1.status} ${b1.json?.claim_id} (${b1.json?.tenant_id})`,
  a1.status === 201 && b1.status === 201 && b1.json?.claim_id !== a1.json?.claim_id && b1.json?.tenant_id === B.tenant_id);
const a2 = await call('POST', '/api/v1/claims', { token: A.users.claims_handler.token, headers: { 'idempotency-key': key }, body: { policy_id: 'POL-RETEST-ALPHA-SYN', claim_type: 'funeral', amount_claimed_cents: 999 } });
rec('F-05b', 'Same key, same user, different body', 'refused (409/422), not replayed', `${a2.status} ${a2.json?.error?.code ?? a2.json?.claim_id}`, a2.status === 409 || a2.status === 422);

// ---- F-06: the proposer cannot confirm their own saving; a second finance person can.
const claimForSaving = a1.json?.claim_id;
const p1 = await call('POST', '/api/v1/savings-ledger', { token: A.users.finance_auditor.token, body: { claim_id: claimForSaving, kind: 'saving', savings_class: 'A', gross_cents: 1850000, description: 'Synthetic retest: waiting-period claim not paid' } });
const self = await call('POST', `/api/v1/savings-ledger/${p1.json?.entry_id}/confirm`, { token: A.users.finance_auditor.token, body: {} });
const email2 = `finance_second.alpha.${S.tag}@example.test`;
const mk2 = await call('POST', '/api/v1/auth/users', { token: A.users.tenant_admin.token, body: { email: email2, password: PASSWORD('alpha', 'finance'), role: 'finance' } });
// Separation of duties (21 Dec): a new finance account waits for a second admin, so the co-admin approves it.
if (mk2.json?.awaiting_second_admin) {
  const co = await call('POST', '/api/v1/auth/login', { body: { email: A.users.co_admin.email, password: PASSWORD('alpha', 'insurer_admin') } });
  await call('POST', `/api/v1/auth/users/${mk2.json.user.user_id}/role/approve`, { token: co.json?.access_token, body: { request_id: mk2.json.user.pending_role.request_id } });
}
const li2 = await call('POST', '/api/v1/auth/login', { body: { email: email2, password: PASSWORD('alpha', 'finance') } });
const other = li2.json?.access_token ? await call('POST', `/api/v1/savings-ledger/${p1.json?.entry_id}/confirm`, { token: li2.json.access_token, body: {} }) : { status: 0, json: null };
rec('F-06', 'Maker-checker on savings confirmation', 'proposer refused (409 SECOND_PERSON_REQUIRED); second finance user confirms (200)', `propose ${p1.status}; self-confirm ${self.status} ${self.json?.error?.code ?? self.json?.status}; second person ${other.status} ${other.json?.status ?? other.json?.error?.code} (by ${other.json?.confirmed_by === li2.json?.user?.user_id ? 'second user' : other.json?.confirmed_by})`,
  p1.status === 201 && self.status === 409 && self.json?.error?.code === 'SECOND_PERSON_REQUIRED' && other.status === 200 && other.json?.status === 'confirmed');

// ---- F-07: rewording the same saving does not book it twice.
const p2 = await call('POST', '/api/v1/savings-ledger', { token: A.users.finance_auditor.token, body: { claim_id: claimForSaving, kind: 'saving', savings_class: 'A', gross_cents: 1850000, description: 'Same saving again' } });
const ledger = (await call('GET', '/api/v1/savings-ledger', { token: A.users.finance_auditor.token })).json;
const onClaim = (ledger?.items ?? []).filter((e) => e.claim_id === claimForSaving && e.status !== 'reversed');
rec('F-07', 'Same saving, different words, same claim', '409 DUPLICATE_SAVING; one entry on the claim', `${p2.status} ${p2.json?.error?.code ?? p2.json?.entry_id}; entries on claim=${onClaim.length}, fee booked R${onClaim.reduce((s, e) => s + (e.fee_cents || 0), 0) / 100}`,
  p2.status === 409 && p2.json?.error?.code === 'DUPLICATE_SAVING' && onClaim.length === 1);

fs.writeFileSync(path.join(HERE, 'evidence', 'retest.json'), JSON.stringify(out, null, 1));
const status = {};
for (const r of out) { const f = r.finding.replace(/b$/, ''); status[f] = status[f] === 'FAIL' ? 'FAIL' : r.verdict; }
const tests = { 'F-01': 'incidentControl.test.ts (tenant-scoped list)', 'F-02': 'incidentControl.test.ts (cross-tenant enable refused)', 'F-03': 'incidentControl.test.ts (tenant-scoped audit)', 'F-04': 'incidentControl.test.ts + collisionRules.test.ts (switched-off rule does not run)', 'F-05': 'idempotencyScope.test.ts', 'F-06': 'savingsLedger.test.ts (SECOND_PERSON_REQUIRED)', 'F-07': 'savingsLedger.test.ts (reworded duplicate)' };
fs.writeFileSync(path.join(HERE, 'retest.json'), JSON.stringify(Object.fromEntries(Object.entries(status).map(([k, v]) => [k, { status: v === 'PASS' ? 'FIXED' : 'OPEN', retest: `${v === 'PASS' ? 'PASS' : 'FAIL'} on fixed build ${new Date().toISOString().slice(0, 10)}, fresh DB; live: qa/phase2/evidence/retest.json; regression: server/${tests[k]} (fails on the old code)` }])), null, 1));
console.log(`\n${out.filter((r) => r.verdict === 'PASS').length}/${out.length} retest checks pass`);

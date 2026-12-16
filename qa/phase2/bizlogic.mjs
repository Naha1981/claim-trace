// Business-logic and evidence-correctness checks (Phase 2 step 6) on Tenant Alpha.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { call, loadState, HERE, FIX } from './lib.mjs';

const S = loadState();
const A = S.tenants.alpha;
const out = [];
const rec = (id, title, expected, observed, verdict, extra = {}) => { out.push({ id, title, expected, observed, verdict, ...extra }); console.log(`${verdict} ${id} ${title}\n      expected: ${expected}\n      observed: ${observed}`); };
const U = A.users;
const v1 = (ref) => A.ids.v1[ref];
const scen = Object.fromEntries(FIX.claims.filter((c) => c.tenant_id === 'TENANT_ALPHA').map((c) => [c.scenario_key, c.claim_id]));

// BL-01 duplicate upload of the same claims file.
const head = 'Claim No,Policy Number,Deceased Name,Amount\n';
const csv = head + A.ids.queue_refs.map((r) => `${r},P-${r},Fictional,100`).join('\n') + '\n';
const up = await call('POST', '/api/intake/store-file', { token: U.tenant_admin.token, body: { file_name: 'again.csv', content_base64: Buffer.from(csv).toString('base64') } });
rec('BL-01', 'Uploading the same 10 claims again adds nothing', 'stored 0, skipped 10 (already in queue)', `${up.status} stored=${up.json?.stored} skipped=${up.json?.skipped?.length} reason="${up.json?.skipped?.[0]?.reason}"`, up.json?.stored === 0 && up.json?.skipped?.length === 10 ? 'PASS' : 'FAIL');

// BL-02 idempotency key replay creates one claim.
const key = randomUUID();
const body = { policy_id: 'POL-IDEM-SYN', claim_type: 'funeral', amount_claimed_cents: 12345 };
const i1 = await call('POST', '/api/v1/claims', { token: U.claims_handler.token, body, headers: { 'idempotency-key': key } });
const i2 = await call('POST', '/api/v1/claims', { token: U.claims_handler.token, body, headers: { 'idempotency-key': key } });
const list = (await call('GET', '/api/v1/claims?limit=200', { token: U.claims_manager.token })).json;
const items = list?.items ?? list?.claims ?? list?.data ?? [];
const idem = items.filter((c) => c.policy_id === 'POL-IDEM-SYN').length;
rec('BL-02', 'Same Idempotency-Key twice creates one claim', 'second reply = first claim; one stored', `first ${i1.status} ${i1.json?.claim_id}; replay ${i2.status} ${i2.json?.claim_id ?? i2.json?.error?.code}; stored with that policy: ${idem}`, i1.json?.claim_id && (i2.json?.claim_id === i1.json?.claim_id || i2.status === 409) && idem <= 1 ? 'PASS' : 'FAIL');
const i3 = await call('POST', '/api/v1/claims', { token: U.claims_handler.token, body: { ...body, amount_claimed_cents: 99999 }, headers: { 'idempotency-key': key } });
rec('BL-03', 'Same Idempotency-Key with a different body is refused', '409/422', `${i3.status} ${i3.json?.error?.code ?? i3.json?.claim_id}`, i3.status === 409 || i3.status === 422 ? 'PASS' : 'FAIL');

// BL-04 documents check vs required documents (scenario: missing_supporting_documents).
const missRef = scen.missing_supporting_documents;
const mc = (await call('GET', `/api/v1/claims/${v1(missRef)}`, { token: U.claims_manager.token })).json;
const have = new Set((mc?.documents ?? []).map((d) => d.document_type));
const missing = (mc?.required_documents ?? []).filter((t) => !have.has(t));
const ck = await call('POST', `/api/v1/claims/${v1(missRef)}/checks`, { token: U.claims_manager.token, body: { checks: ['documents', 'identity', 'death', 'beneficiary', 'fraud'] } });
const docs = (ck.json?.results ?? ck.json?.checks ?? []).find((x) => x.check_type === 'documents');
rec('BL-04', `'documents' check on a claim with required documents missing (${missRef})`, "not 'passed' while a required document is missing", `required missing: [${missing.join(', ')}]; documents check = ${docs?.status}/${docs?.result}`, missing.length && docs?.status === 'passed' ? 'FAIL' : 'PASS', { route: 'POST /api/v1/claims/:claimId/checks', file: 'server/workspaceApi.ts:964' });
const sims = (ck.json?.results ?? ck.json?.checks ?? []).filter((x) => ['identity', 'death', 'beneficiary', 'fraud'].includes(x.check_type));
rec('BL-05', 'Identity/death/beneficiary/fraud stand-ins never report passed', "status 'simulated' or 'data_gap', result 'not_run'", sims.map((x) => `${x.check_type}=${x.status}/${x.result}`).join(', '), sims.length === 4 && sims.every((x) => x.status !== 'passed' && x.result === 'not_run') ? 'PASS' : 'FAIL');

// BL-06 no fabricated scores.
const scores = Object.values(A.ids.v1).length ? (await Promise.all(Object.values(A.ids.v1).slice(0, 10).map((id) => call('GET', `/api/v1/claims/${id}`, { token: U.claims_manager.token })))).map((r) => r.json) : [];
const fabricated = scores.filter((c) => c && (c.fraud_risk_score !== null || c.evidence_strength_score !== null));
rec('BL-06', 'No fraud or evidence-strength score is shown unless an engine computed it', 'fraud_risk_score and evidence_strength_score null on all 10 claims (no live engine)', `${scores.length - fabricated.length}/${scores.length} null; non-null: ${fabricated.map((c) => `${c.claim_id}:${c.fraud_risk_score}/${c.evidence_strength_score}`).join(' ') || 'none'}`, fabricated.length === 0 ? 'PASS' : 'FAIL');

// BL-07 read-only (executive) runs checks: does it change the claim?
const target = v1(scen.possible_duplicate_claim) ?? Object.values(A.ids.v1)[3];
const b4 = (await call('GET', `/api/v1/claims/${target}`, { token: U.claims_manager.token })).json;
const ro = await call('POST', `/api/v1/claims/${target}/checks`, { token: U.read_only.token, body: { checks: ['duplicate'] } });
const af = (await call('GET', `/api/v1/claims/${target}`, { token: U.claims_manager.token })).json;
rec('BL-07', 'Read-only (executive) runs a duplicate check that writes to the claim', '403 (executive is read-only; matrix gives raise_indicator to claims staff only)', `${ro.status}; duplicate_risk_score ${b4?.duplicate_risk_score} -> ${af?.duplicate_risk_score}; indicators ${b4?.indicators?.length} -> ${af?.indicators?.length}`, ro.status === 403 ? 'PASS' : 'FAIL', { route: 'POST /api/v1/claims/:claimId/checks', file: 'server/workspaceApi.ts:942' });

// BL-08 duplicate claim detection (fixture: possible_duplicate_claim).
const dup = await call('POST', `/api/v1/claims/${target}/checks`, { token: U.claims_manager.token, body: { checks: ['duplicate'] } });
const d = (dup.json?.results ?? dup.json?.checks ?? [])[0];
rec('BL-08', `Duplicate check on fixture '${scen.possible_duplicate_claim}' (possible_duplicate_claim)`, 'flagged for review, or explained as not detectable from the mapped fields', `${dup.status} ${d?.status}/${d?.result}`, 'RECORDED');

// BL-09..12 savings ledger: separation, duplicates, maker-checker.
const claimForSaving = v1(scen.waiting_period_indicator) ?? Object.values(A.ids.v1)[1];
const p1 = await call('POST', '/api/v1/savings-ledger', { token: U.finance_auditor.token, body: { claim_id: claimForSaving, kind: 'saving', savings_class: 'A', gross_cents: 1850000, description: 'Synthetic: waiting-period claim not paid' } });
rec('BL-09', 'Finance proposes a saving', '201, status proposed (not yet counted)', `${p1.status} status=${p1.json?.status} credited=${p1.json?.credited_cents} fee=${p1.json?.fee_cents} ${p1.json?.error?.message ?? ''}`, p1.status === 201 ? 'RECORDED' : 'FAIL');
const p2 = await call('POST', '/api/v1/savings-ledger', { token: U.finance_auditor.token, body: { claim_id: claimForSaving, kind: 'saving', savings_class: 'A', gross_cents: 1850000, description: 'Same saving again' } });
rec('BL-10', 'The same saving on the same claim cannot be booked twice', '409 DUPLICATE_SAVING', `${p2.status} ${p2.json?.error?.code ?? ''}`, p2.status === 409 ? 'PASS' : 'FAIL');
const ledger0 = (await call('GET', '/api/v1/savings-ledger', { token: U.finance_auditor.token })).json;
const cf = p1.json?.entry_id ? await call('POST', `/api/v1/savings-ledger/${p1.json.entry_id}/confirm`, { token: U.finance_auditor.token, body: {} }) : { status: 0, json: null };
rec('BL-11', 'The person who proposed a saving confirms it themselves (maker-checker)', 'refused: a second person confirms', `${cf.status} status=${cf.json?.status ?? cf.json?.error?.code} ${cf.json?.error?.message ?? ''}`, cf.status >= 400 ? 'PASS' : 'FAIL', { route: 'POST /api/v1/savings-ledger/:entryId/confirm', file: 'server/savingsLedger.ts' });
const cf2 = p1.json?.entry_id ? await call('POST', `/api/v1/savings-ledger/${p1.json.entry_id}/confirm`, { token: U.finance_auditor.token, body: {} }) : { status: 0 };
rec('BL-12', 'Confirming the same saving twice does not double it', 'second confirm refused or no change', `${cf2.status} ${cf2.json?.error?.code ?? cf2.json?.status ?? ''}`, cf2.status >= 400 || cf2.json?.status === cf.json?.status ? 'PASS' : 'FAIL');
const ledger = (await call('GET', '/api/v1/savings-ledger', { token: U.finance_auditor.token })).json;
const ent = (ledger?.items ?? []).filter((e) => e.claim_id === claimForSaving);
rec('BL-13', 'Ledger keeps one entry per saving with its status', 'exactly 1 entry for the claim', `${ent.length} entries; statuses ${ent.map((e) => e.status).join(',')}; before confirm: ${(ledger0?.items ?? []).filter((e) => e.claim_id === claimForSaving).map((e) => e.status).join(',')}`, ent.length === 1 ? 'PASS' : 'FAIL');
const st = (await call('GET', '/api/state', { token: U.tenant_admin.token })).json;
rec('BL-14', 'Uploads alone put nothing into the value ledger', '0 ledger rows from 20 uploaded claims', `ledger_entries=${(st?.ledger_entries ?? []).length}`, (st?.ledger_entries ?? []).length === 0 ? 'PASS' : 'FAIL');

// BL-15 traffic-light routing on the uploaded fixture claims.
const as = await call('POST', '/api/v1/claim-routing/assess', { token: U.claims_manager.token, body: {} });
const q = await call('GET', '/api/v1/claim-routing/queue', { token: U.claims_manager.token });
const lights = {};
for (const ref of A.ids.queue_refs) {
  const c = await call('GET', `/api/v1/claim-routing/claims/${ref}`, { token: U.claims_manager.token });
  const a = c.json?.assessment ?? c.json;
  lights[ref] = { light: a?.light, completeness: a?.completeness, reasons: (a?.reasons ?? a?.indicators ?? []).length, route: a?.recommended_route };
}
const scenOf = Object.fromEntries(Object.entries(scen).map(([k, v]) => [v, k]));
const greenWithGaps = Object.entries(lights).filter(([, l]) => l.light === 'green' && l.completeness && l.completeness !== 'complete');
rec('BL-15', 'Traffic light for each fixture claim (claims-file fields only)', 'no GREEN where the inputs are incomplete; every non-green has reasons', `assess ${as.status} added=${as.json?.added}; ` + Object.entries(lights).map(([r, l]) => `${scenOf[r]}=${l.light}/${l.completeness}/${l.reasons}r`).join('; '), greenWithGaps.length ? 'FAIL' : 'RECORDED');
const as2 = await call('POST', '/api/v1/claim-routing/assess', { token: U.claims_manager.token, body: {} });
rec('BL-16', 'Re-running the assessment is idempotent', 'added 0, idempotent true', `${as2.status} added=${as2.json?.added} idempotent=${as2.json?.idempotent}`, as2.json?.added === 0 ? 'PASS' : 'FAIL');

const file = path.join(HERE, 'evidence', 'bizlogic.json');
fs.writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`\n${out.filter((o) => o.verdict === 'PASS').length} PASS, ${out.filter((o) => o.verdict === 'FAIL').length} FAIL, ${out.filter((o) => o.verdict === 'RECORDED').length} recorded -> ${file}`);

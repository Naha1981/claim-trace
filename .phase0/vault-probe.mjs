// Phase 0 temporary probe (synthetic data only, local server http://127.0.0.1:3200). Not part of the repo.
const B = 'http://127.0.0.1:3200';
let k = 0;
const H = (t, key) => ({ 'content-type': 'application/json', origin: B, 'idempotency-key': key ?? `p0-${Date.now()}-${++k}`, ...(t ? { authorization: 'Bearer ' + t } : {}) });
const login = async (email, password) => (await (await fetch(B + '/api/v1/auth/login', { method: 'POST', headers: H(), body: JSON.stringify({ email, password }) })).json()).access_token;
const post = async (t, path, body, key) => { const r = await fetch(B + path, { method: 'POST', headers: H(t, key), body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const get = async (t, path) => { const r = await fetch(B + path, { headers: H(t) }); return { status: r.status, text: await r.text() }; };
const doc = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64');
const out = {};
const hA = await login('handler.a1@walk.test', 'Walkthrough#2026h');
const aA = await login('admin.a1@walk.test', 'Walkthrough#2026a');
const hF = await login('handler.fresh@walk.test', 'Walkthrough#2026h');
const ingest = (t, extra, key) => post(t, '/api/vault/ingest', { filename: 'synthetic-death-notice.pdf', content_base64: doc('Synthetic death notice. No real person.'), title: 'Synthetic death notice', evidence_tag: 'Documented Allegation', ...extra }, key);
const evidence = async (t) => JSON.parse((await get(t, '/api/state')).text).evidence_items ?? [];
const claims = async (t) => (JSON.parse((await get(t, '/api/state')).text).claims_preview ?? []).map((c) => c.claim_id);
out.tenant_claims = await claims(hA);
// A: normal association
const a = await ingest(hA, { case_ref: 'SYN-2001' });
out.A = { status: a.status, case_ref: a.body.item?.case_ref, evidence_id: a.body.item?.evidence_id, chain_ok: a.body.verification?.valid };
// C1: claim id swapped to another real claim of the same tenant
const c1 = await ingest(hA, { case_ref: 'SYN-2002' });
out.C_swap_same_tenant = { status: c1.status, case_ref: c1.body.item?.case_ref };
// C2: claim id that does not exist in this tenant
const c2 = await ingest(hA, { case_ref: 'NO-SUCH-CLAIM-999' });
out.C_unknown_claim = { status: c2.status, case_ref: c2.body.item?.case_ref };
// C3: case_ref omitted, document text names another reference
const c3 = await post(hA, '/api/vault/ingest', { filename: 'letter.pdf', content_base64: doc('Synthetic letter about claim CLM-OTHER-77 and policy POL-SYN-9. No real person.'), title: 'Letter', evidence_tag: 'Inference' });
out.C_omitted_ref_doc_names_other = { status: c3.status, case_ref: c3.body.item?.case_ref };
// C4: case_ref omitted, no reference in document
const c4 = await post(hA, '/api/vault/ingest', { filename: 'blank.pdf', content_base64: doc('Synthetic page with no reference.'), title: 'Blank', evidence_tag: 'Inference' });
out.C_omitted_ref_no_ref = { status: c4.status, case_ref: c4.body.item?.case_ref };
// C5: metadata-only append with a claim id from another organisation's naming
const c5 = await post(hA, '/api/vault/evidence', { case_ref: 'FOREIGN-TENANT-CLM-1', title: 'Metadata only', content_summary: 'Synthetic', evidence_tag: 'Inference' });
out.C_metadata_append_unknown = { status: c5.status, case_ref: c5.body.item?.case_ref };
// E: same idempotency key twice, then same payload with new keys
const key = `p0-dup-${Date.now()}`;
const e1 = await ingest(hA, { case_ref: 'SYN-2003' }, key);
const e2 = await ingest(hA, { case_ref: 'SYN-2003' }, key);
const e3 = await ingest(hA, { case_ref: 'SYN-2003' });
const conc = await Promise.all([1, 2, 3].map((i) => ingest(hA, { case_ref: i % 2 ? 'SYN-2004' : 'SYN-2005' })));
out.E = { same_key: [e1.status, e1.body.item?.evidence_id, e2.status, e2.body.item?.evidence_id], new_key_same_payload: [e3.status, e3.body.item?.evidence_id], concurrent: conc.map((c) => [c.status, c.body.item?.evidence_id, c.body.item?.case_ref]) };
// F: after sealing
const ev = await evidence(hA);
out.F_rows_for_probe = ev.filter((e) => /SYN-200[1-5]|NO-SUCH|CLM-OTHER|SYN-RC-004|FOREIGN/.test(e.case_ref)).map((e) => `${e.evidence_id}:${e.case_ref}`);
const verify = await post(hA, '/api/vault/verify', {});
out.F_chain = { status: verify.status, valid: verify.body.verification?.valid, checked: verify.body.verification?.checked_count };
const dlOwn = await get(aA, `/api/vault/evidence/${out.A.evidence_id}/original`);
const dlForeign = await get(hF, `/api/vault/evidence/${out.A.evidence_id}/original`);
const stateForeign = await evidence(hF);
out.F_retrieval = { own_admin: dlOwn.status, other_org_handler: dlForeign.status, other_org_sees_ids: stateForeign.filter((e) => e.evidence_id === out.A.evidence_id && e.case_ref === 'SYN-2001').length };
const fx = await ingest(hF, { case_ref: 'SYN-2001' });
out.F_other_org_same_ref = { status: fx.status, case_ref: fx.body.item?.case_ref, own_tenant_has_SYN_2001: (await claims(hF)).includes('SYN-2001') };
console.log(JSON.stringify(out, null, 1));

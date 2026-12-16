// SEC-VAULT-01 retest: vault ids are per-tenant sequences (EVD-0001 exists in both tenants), so the first sweep's 200s
// were Alpha reading its own EVD-0001. Here Beta ingests extra originals until it holds an id Alpha does not have, then
// Alpha's investigator asks for exactly that id.
import fs from 'node:fs'; import path from 'node:path';
import { call, loadState, HERE } from './lib.mjs';
const S = loadState(); const A = S.tenants.alpha, B = S.tenants.beta;
const ids = async (T) => { const st = (await call('GET', '/api/state', { token: T.users.tenant_admin.token })).json; return new Set((st?.evidence_items ?? []).map((e) => e.evidence_id ?? e.id)); };
const aIds = await ids(A);
let betaOnly = null, ing;
for (let i = 0; i < 6 && !betaOnly; i++) {
  const doc = Buffer.from(`%PDF-1.4\n% vault retest ${i}. No real person. TENANT-MARKER-BETA-ONLY\n%%EOF\n`);
  ing = await call('POST', '/api/vault/ingest', { token: B.users.tenant_admin.token, body: { filename: `beta-only-${i}.pdf`, content_base64: doc.toString('base64'), case_ref: 'CLM-B002-SYN', title: 'beta-only (synthetic)', evidence_tag: 'Inference' } });
  const b = await ids(B);
  betaOnly = [...b].find((x) => !aIds.has(x)) ?? null;
}
const own = await call('GET', `/api/vault/evidence/${betaOnly}/original`, { token: B.users.investigator.token, raw: true });
const cross = await call('GET', `/api/vault/evidence/${betaOnly}/original`, { token: A.users.investigator.token, raw: true });
const fake = await call('GET', '/api/vault/evidence/EVD-9999/original', { token: A.users.investigator.token, raw: true });
const leak = cross.text.includes('BETA');
const verdict = own.status === 200 && cross.status === 404 && !leak && cross.text === fake.text ? 'PASS' : 'FAIL';
const o = { id: 'SEC-VAULT-01', title: 'Alpha investigator downloads a vault original that exists only in Beta', betaOnly, expected: 'Beta 200; Alpha 404 identical to a made-up id; no Beta bytes', observed: `ingest ${ing?.status}; Beta own ${own.status}; Alpha ${cross.status}; made-up ${fake.status}; same body as made-up: ${cross.text === fake.text}; Beta marker in Alpha reply: ${leak}`, verdict };
console.log(verdict, o.betaOnly, o.observed);
fs.writeFileSync(path.join(HERE, 'evidence', 'vault2.json'), JSON.stringify(o, null, 1));

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore();
  const a = express();
  a.use(express.json({ limit: '5mb' }));
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `df-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b, h);
async function mkClaim(tag: string, dod = '2026-11-20') {
  const r = await post('/v1/claims', { policy_id: `pol_${tag}`, claim_type: 'funeral', deceased_person_id: `psn_d${tag}`, claimant_person_id: `psn_c${tag}`, date_of_death: dod, amount_claimed_cents: 2500000, channel: 'agent_app', agent_id: 'agt_df', consent_id: 'cns_df' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.claim_id as string;
}
const W = 36, H = 24;
function pixels(seed: number): number[] {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % 256; };
  const out: number[] = [];
  for (let i = 0; i < W * H; i++) { const g = rnd(); out.push(g, g, g, 255); }
  return out;
}

test('P1-5 endpoint: pdf scan, generated dHash cross-claim match, neutral findings, audited, tenant-safe', () => withServer(async () => {
  const c1 = await mkClaim('a');
  const c2 = await mkClaim('b');
  // Claim 1: upload an image -> generates and registers a dHash.
  const r1 = await post(`/v1/claims/${c1}/document-findings`, { image_rgba: { width: W, height: H, pixels: pixels(7), document_label: 'Death notice' } });
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.match(r1.body.perceptual_hash, /^[0-9a-f]{16}$/);
  assert.equal(r1.body.findings.length, 0);
  assert.equal(r1.body.automatic_adverse_action, false);
  // Claim 2: same image -> cross-claim perceptual match; plus a doctored PDF, date conflict, bad serial, bad balance.
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Producer (Sample Tool) /CreationDate (D:20261105090000) /ModDate (D:20261101090000) >>\nendobj\ntrailer <<>>\n%%EOF\n3 0 obj <<>> endobj\n%%EOF', 'latin1').toString('base64');
  const r2 = await post(`/v1/claims/${c2}/document-findings`, {
    image_rgba: { width: W, height: H, pixels: pixels(7), document_label: 'Death notice' },
    pdf_base64: pdf,
    doc_dates: { document_label: 'BI-1663', document_date_of_death: '2026-11-22' },
    serial: { document_label: 'Death certificate', sa_id_number: '8001015009088' },
    bank_statement: { document_label: 'Bank statement', opening_balance_cents: 100000, closing_balance_cents: 999999, transactions: [{ amount_cents: 40000 }] },
  });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  const kinds = r2.body.findings.map((f: { kind: string }) => f.kind);
  for (const knd of ['perceptual_hash_match', 'pdf_incremental_updates', 'pdf_date_mismatch', 'date_conflict', 'invalid_id_checksum', 'balance_math_mismatch']) {
    assert.ok(kinds.includes(knd), `missing ${knd} in ${JSON.stringify(kinds)}`);
  }
  for (const f of r2.body.findings) {
    assert.match(f.summary, /inconsistency to review/);
    assert.doesNotMatch(f.summary, /forg|fraud|fake|criminal/i);
    assert.ok(f.evidence_class && f.innocent_explanations.length >= 1 && f.next_human_step.startsWith('A person'));
  }
  // Signature reuse across doctor identities.
  const registered = await post(`/v1/claims/${c1}/document-findings`, { signature_facts: [
    { claim_id: c1, doctor_id: 'dr_a', signature_hash: 'sha256:' + 'a'.repeat(64) },
  ] });
  assert.equal(registered.status, 200);
  const r3 = await post(`/v1/claims/${c2}/document-findings`, { signature_facts: [
    { claim_id: c2, doctor_id: 'dr_b', signature_hash: 'sha256:' + 'a'.repeat(64) },
  ] });
  assert.equal(r3.status, 200);
  assert.ok(r3.body.findings.some((f: { kind: string }) => f.kind === 'signature_reuse'));
  // Audit + persistence on claim.
  const audit = await call('GET', `/v1/claims/${c2}/audit`);
  assert.ok(audit.body.items.some((e: { action: string }) => e.action === 'claim.document_findings_run'));
  const claim = (await call('GET', `/v1/claims/${c2}`)).body;
  assert.ok(claim.document_findings.length >= 6);
  // Cross-tenant denied.
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await post(`/v1/claims/${c2}/document-findings`, {}, { 'x-tenant-id': 'ten_other' })).status, 404);
}));

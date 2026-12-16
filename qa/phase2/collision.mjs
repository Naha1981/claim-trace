// SEC-TENANT-05 / TC-029 / TC-030 with digit-form identifiers.
// The fixture's phone/bank fingerprints are tokens (e.g. SYN_BANK_ALPHA_REUSED_01), which the product rightly does not
// accept as phone or bank numbers. Here each token maps deterministically to an obviously fake number, so the same token
// gives the same number in both tenants: the shared collision marker becomes one identical phone number in Alpha and Beta.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { call, loadState, HERE, FIX } from './lib.mjs';

const S = loadState();
const out = [];
const rec = (id, title, expected, observed, verdict) => { out.push({ id, title, expected, observed, verdict }); console.log(`${verdict} ${id} ${title}\n      expected: ${expected}\n      observed: ${observed}`); };
const n = (token, len) => '9' + BigInt('0x' + createHash('sha256').update(token).digest('hex').slice(0, 15)).toString().padStart(len, '0').slice(0, len - 1);
const phone = (t) => '06' + n(t, 8); // 10-digit SA mobile shape, fake
const bank = (t) => n(t, 11); // 11-digit account shape, fake

const result = {};
for (const [key, fx] of [['alpha', 'TENANT_ALPHA'], ['beta', 'TENANT_BETA']]) {
  const T = S.tenants[key];
  const claims = FIX.claims.filter((c) => c.tenant_id === fx);
  const head = 'Claim No,Policy Number,Deceased Name,Claimant Name,Amount,Date of Death,Policy Start Date,Cellphone,Bank Account,Funeral Parlour,Invoice Number\n';
  const rows = claims.map((c) => [`${c.claim_id}-N`, c.policy.policy_id, c.parties.deceased_display_name, c.parties.claimant_display_name, c.financials.claimed_benefit_zar, c.event.event_date, c.policy.policy_start_date, phone(c.parties.phone_fingerprint), bank(c.parties.bank_account_fingerprint), c.provider.provider_display_name, c.provider.invoice_fingerprint].join(','));
  const up = await call('POST', '/api/intake/store-file', { token: T.users.tenant_admin.token, body: { file_name: `${key}-collision.csv`, content_base64: Buffer.from(head + rows.join('\n') + '\n').toString('base64') } });
  const run = await call('POST', '/api/network/run', { token: T.users.tenant_admin.token, body: {} });
  const leads = await call('GET', '/api/network/leads', { token: T.users.investigator.token });
  const L = leads.json?.leads ?? [];
  result[key] = { up: up.json?.stored, run: run.json, leads: L };
  const ruleD = (run.json?.rules ?? []).find((r) => r.rule === 'd');
  console.log(`${key}: stored ${up.json?.stored}; rule d ${ruleD?.state} considered=${ruleD?.considered} leads=${ruleD?.leads}; total leads ${L.length}`);
}
const markerPhone = phone('SYNTHETIC_COLLISION_MARKER_DO_NOT_LINK_ACROSS_TENANTS');
for (const [me, other] of [['alpha', 'beta'], ['beta', 'alpha']]) {
  const txt = JSON.stringify(result[me].leads);
  const otherRefs = FIX.claims.filter((c) => c.tenant_id === (other === 'alpha' ? 'TENANT_ALPHA' : 'TENANT_BETA')).map((c) => c.claim_id).filter((r) => txt.includes(r));
  rec(`TC-030-${me}`, `${me}: shared marker phone (${markerPhone.slice(0, 4)}…, identical in both tenants) never links to ${other}`, `no ${other} claim refs in ${me} leads`, `${result[me].leads.length} leads; ${other} refs: ${otherRefs.length}`, otherRefs.length === 0 ? 'PASS' : 'FAIL');
}
const aTxt = JSON.stringify(result.alpha.leads), bTxt = JSON.stringify(result.beta.leads);
const aBankClaims = FIX.claims.filter((c) => c.parties.bank_account_fingerprint === 'SYN_BANK_ALPHA_REUSED_01').map((c) => `${c.claim_id}-N`);
const bPhoneClaims = FIX.claims.filter((c) => c.parties.phone_fingerprint === 'SYN_PHONE_BETA_REUSED_01').map((c) => `${c.claim_id}-N`);
rec('SEC-TENANT-05-control-alpha', `Within-tenant control: Alpha bank account reused on ${aBankClaims.join(' + ')}`, 'one lead joining both claims (rule d)', `lead joins both: ${aBankClaims.every((r) => aTxt.includes(r))}`, aBankClaims.every((r) => aTxt.includes(r)) ? 'PASS' : 'FAIL');
rec('SEC-TENANT-05-control-beta', `Within-tenant control: Beta phone reused on ${bPhoneClaims.join(' + ')}`, 'one lead joining both claims (rule d)', `lead joins both: ${bPhoneClaims.every((r) => bTxt.includes(r))}`, bPhoneClaims.every((r) => bTxt.includes(r)) ? 'PASS' : 'FAIL');
const invClaims = FIX.claims.filter((c) => c.provider.invoice_fingerprint === 'SYN_INVOICE_ALPHA_DUPLICATE_01').map((c) => `${c.claim_id}-N`);
rec('TC-029', `Duplicate provider invoice on ${invClaims.join(' + ')}`, 'surfaced as a lead for review, not labelled fraud', `joined in a lead: ${invClaims.every((r) => aTxt.includes(r))}; words "fraud" in leads: ${/fraud/i.test(aTxt)}`, invClaims.every((r) => aTxt.includes(r)) ? 'PASS' : 'FAIL');
fs.writeFileSync(path.join(HERE, 'evidence', 'collision.json'), JSON.stringify({ out, rules: { alpha: result.alpha.run?.rules, beta: result.beta.run?.rules } }, null, 1));

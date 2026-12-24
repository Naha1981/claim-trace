import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestMapping, mappingOf, rulePlan, mappingProblems, applySavedMapping, nameSimilarity, cleanMapping, RULE_NEEDS } from './columnMapping';
import { RULE_IDS } from './collisionRules';

const header = (ms: ReturnType<typeof suggestMapping>, col: string) => ms.find((m) => m.column === col)!;

test('policy number synonyms are recognised: "policy no", "policy_number", "PolNum"', () => {
  for (const h of ['policy no', 'policy_number', 'PolNum', 'Policy Nr', 'POL_NO']) {
    const m = header(suggestMapping(['Claim No', h, 'Doctor']), 'policy_ref');
    assert.equal(m.header, h, h);
    assert.notEqual(m.how, 'similar', `${h} is a known synonym, not a guess`);
  }
});

test('typical insurer headings map without help', () => {
  const ms = suggestMapping(['Claim Number', 'Policy Number', 'Deceased ID No', 'Deceased Name', 'Claimant Name', 'Relationship to Deceased', 'Bank Account Number', 'Cell No', 'Physical Address', 'Undertaker', 'Certifying Doctor', 'Broker Code', 'Province', 'DHA Office', 'Date of Death', 'Inception Date', 'Registration Date', 'Amount Paid', 'Status']);
  // Step 3: "Date of Death" is its own field now; it is no longer read as the claim date.
  const want: Record<string, string> = { claim_ref: 'Claim Number', policy_ref: 'Policy Number', insured_id: 'Deceased ID No', insured_name: 'Deceased Name', claimant_name: 'Claimant Name', claimant_relationship: 'Relationship to Deceased', bank_account: 'Bank Account Number', phone: 'Cell No', address: 'Physical Address', funeral_parlour: 'Undertaker', doctor: 'Certifying Doctor', agent: 'Broker Code', province: 'Province', dha_office: 'DHA Office', date_of_death: 'Date of Death', policy_inception_date: 'Inception Date', death_registered_date: 'Registration Date', amount_zar: 'Amount Paid', status: 'Status' };
  for (const [c, h] of Object.entries(want)) assert.equal(header(ms, c).header, h, c);
});

test('a near-miss heading is matched by similarity and marked for checking', () => {
  const m = header(suggestMapping(['Claim No', 'Funeral Parlor Nme']), 'funeral_parlour');
  assert.equal(m.header, 'Funeral Parlor Nme');
  assert.equal(m.how, 'similar');
  assert.ok(nameSimilarity('Funeral Parlor Nme', 'funeralparlourname') > 0.75);
});

test('unrelated headings are not forced onto a field', () => {
  const ms = suggestMapping(['Claim No', 'Colour', 'Notes', 'Zzz']);
  assert.equal(ms.filter((m) => m.header).length, 1);
});

test('each heading feeds at most one field', () => {
  const ms = suggestMapping(['Claim No', 'Policy', 'Policy Holder ID', 'ID Number']);
  const used = ms.filter((m) => m.header).map((m) => m.header);
  assert.equal(new Set(used).size, used.length);
});

test('rule plan: missing columns skip a rule with a plain reason, never a guess', () => {
  const plan = rulePlan(mappingOf(suggestMapping(['Claim No', 'Doctor', 'Date of Death', 'Inception Date', 'Address'])));
  const d = plan.find((p) => p.rule === 'd')!;
  assert.equal(d.runs, false);
  assert.equal(d.text, 'Rule d (shared bank account, phone or e-mail) skipped: no bank account, phone or e-mail column found.');
  assert.equal(plan.find((p) => p.rule === 'b')!.runs, true);
  assert.equal(plan.find((p) => p.rule === 'e')!.runs, true);
  assert.match(plan.find((p) => p.rule === 'j')!.text, /no Home Affairs office, no death registration date column found/);
  assert.match(rulePlan({}).find((p) => p.rule === 'a')!.text, /no claim number column chosen/);
  assert.deepEqual(Object.keys(RULE_NEEDS).sort(), [...RULE_IDS].sort());
});

test('mapping problems: claim number required, one column per field', () => {
  assert.match(mappingProblems(['A'], {}).join(' '), /claim number/);
  assert.match(mappingProblems(['A', 'B'], { claim_ref: 'A', doctor: 'A' }).join(' '), /Use each column once/);
  assert.match(mappingProblems(['A'], { claim_ref: 'Z' }).join(' '), /not in this file/);
  assert.deepEqual(mappingProblems(['A', 'B'], { claim_ref: 'A', doctor: 'B' }), []);
});

test('a saved mapping wins over suggestions, and headings missing from the new file are dropped', () => {
  const headers = ['Ref', 'Dr', 'Acc'];
  const ms = applySavedMapping(headers, { claim_ref: 'Ref', doctor: 'Dr', bank_account: 'Account Number' });
  assert.equal(header(ms, 'claim_ref').header, 'Ref');
  assert.equal(header(ms, 'claim_ref').how, 'person');
  assert.equal(header(ms, 'bank_account').header, null);
  assert.deepEqual(cleanMapping({ claim_ref: 'Ref', evil: 'x', doctor: 5 }), { claim_ref: 'Ref' });
});

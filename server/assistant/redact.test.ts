// Safeguard 2 (redaction before the model): person-bearing fields are
// withheld structurally whatever they are called; claim structure the
// model legitimately needs (ids, amounts, dates, statuses) survives;
// the caller's context object is never mutated.
import test from 'node:test';
import assert from 'node:assert/strict';
import { redactCaseContext } from './redact';

const ctx = {
  claim: {
    claim_id: 'INS-CLM-9001',
    policy_ref: 'POL-777',
    claimant_name: 'Sipho Dlamini',
    deceased_alias: 'Thandiwe Mokoena',
    beneficiary_name: 'Lindiwe Dlamini',
    claimant_id_number: '8001015009088', // deliberately checksum-invalid: the repo scanner forbids checksum-valid ID fixtures
    claimant_phone: '+27825550123',
    claimant_email: 'sipho@example.co.za',
    residential_address: '12 Palm Street, Durban',
    bank_account_number: '12345678901',
    status: 'Assessed',
    claim_amount: 450000,
    submitted_at: '2026-11-23T09:15:00Z',
    avs_r_status: 'VERIFIED',
  },
  related_evidence: [
    {
      evidence_id: 'EVD-0001',
      title: 'Death notice for Thandiwe Mokoena',
      content_summary: 'Beneficiary Lindiwe Dlamini confirmed by phone +27825550123',
      evidence_tag: 'Verified Fact',
    },
  ],
  related_policies: [{ policy_id: 'POL-777', policyholder_name: 'Sipho Dlamini', premium: 850 }],
};

test('redactCaseContext withholds person-bearing fields by category and keeps structure', () => {
  const { context, redaction } = redactCaseContext(ctx);
  const text = JSON.stringify(context);
  const claim = (context as typeof ctx).claim;

  // Withheld:
  assert.equal(claim.claimant_name, '[withheld]');
  assert.equal(claim.deceased_alias, '[withheld]');
  assert.equal(claim.claimant_id_number, '[withheld]');
  assert.equal(claim.claimant_phone, '[withheld]');
  assert.equal(claim.claimant_email, '[withheld]');
  assert.equal(claim.residential_address, '[withheld]');
  assert.equal(claim.bank_account_number, '[withheld]');
  assert.equal((context as typeof ctx).related_policies[0].policyholder_name, '[withheld]');

  // Kept for the model:
  assert.equal(claim.claim_id, 'INS-CLM-9001');
  assert.equal(claim.policy_ref, 'POL-777');
  assert.equal(claim.status, 'Assessed');
  assert.equal(claim.claim_amount, 450000);
  assert.equal(claim.submitted_at, '2026-11-23T09:15:00Z');
  assert.equal(claim.avs_r_status, 'VERIFIED');
  assert.equal((context as typeof ctx).related_policies[0].premium, 850);

  // Audit summary: counts per category, names collected for free-text masking.
  assert.ok(redaction.fields_withheld >= 8, `fields_withheld=${redaction.fields_withheld}`);
  assert.ok(redaction.by_category.names >= 3);
  assert.equal(redaction.by_category.identifiers, 1);
  assert.equal(redaction.by_category.bank_details, 1);
  assert.equal(redaction.by_category.addresses, 1);
  assert.ok(redaction.by_category.contact_details >= 2);
  assert.ok(redaction.names.includes('Thandiwe Mokoena'));
  assert.ok(redaction.names.includes('Sipho Dlamini'));

  // The collected names let the text redactor mask free-text occurrences.
  assert.ok(text.includes('Thandiwe Mokoena'), 'free text still carries the name until the text pass (by design)');
});

test('redactCaseContext never mutates the caller object', () => {
  const before = JSON.stringify(ctx);
  redactCaseContext(ctx);
  assert.equal(JSON.stringify(ctx), before);
});

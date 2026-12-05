import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const load = () => JSON.parse(fs.readFileSync('docs/delivery/privacy-controls.json', 'utf8'));

test('P6 register cannot confer legal, live-data or deployment authority', () => {
  const r = load();
  assert.equal(r.prompt, 6);
  assert.equal(r.schema_version, 1);
  assert.equal(r.status, 'draft-for-compliance-and-insurer-review');
  for (const key of ['legal_opinion', 'compliance_certified', 'live_data_authorised', 'runtime_configuration']) assert.equal(r[key], false, key);
  assert.deepEqual(r.insurer_reviews.map((i: any) => i.id), ['UMA', 'Liberty']);
  for (const i of r.insurer_reviews) {
    assert.equal(i.approved_by, null);
    assert.equal(i.processing_authority, null);
    assert.equal(i.status, 'NOT_ACCEPTED');
    assert.equal(i.environment, null);
  }
});

test('P6 covers every required control family with source-grounded gaps and testable requirements', () => {
  const r = load();
  const families = ['purpose_limitation', 'minimisation', 'lawful_basis_consent', 'responsible_party_operator', 'notices', 'access', 'special_information', 'security', 'operator_agreements', 'retention_deletion', 'subject_rights', 'breach_response', 'prior_authorisation', 'automated_decisions', 'transfers_residency', 'insurance_conduct_records', 'audit_approvals'];
  for (const family of families) assert(r.controls.some((c: any) => c.family === family), family);
  const ids = new Set(r.controls.map((c: any) => c.id));
  assert.equal(ids.size, r.controls.length);
  for (const c of r.controls) {
    assert.equal(c.accepted, false);
    assert(c.gap.length > 30 && c.requirement.length > 30);
    assert(c.owner_function && c.acceptance_tests.length >= 2);
    for (const source of [...c.source_paths, ...c.existing_tests]) assert(fs.existsSync(source), source);
    for (const id of c.legal_source_requests) assert(r.legal_source_requests.some((s: any) => s.id === id), id);
  }
});

test('P6 every purpose includes the complete per-insurer processing inventory without invented legal or region approvals', () => {
  const r = load();
  const ids = new Set(r.purposes.map((p: any) => p.id));
  assert.equal(ids.size, r.purposes.length);
  for (const p of r.purposes) {
    for (const key of ['purpose', 'data_categories', 'data_subjects', 'sources', 'intended_recipients', 'proposed_access_roles', 'candidate_processors']) assert(p[key]?.length, `${p.id}: ${key}`);
    assert(p.control_ids.length >= 2);
    for (const id of p.control_ids) assert(r.controls.some((c: any) => c.id === id), id);
    for (const insurer of ['UMA', 'Liberty']) {
      const a = p.insurer_assessments[insurer];
      assert.equal(a.lawful_basis.status, 'TBD_INSURER_CONFIRMATION');
      assert.equal(a.lawful_basis.approved_value, null);
      for (const key of ['retention_schedule', 'hosting_region', 'transfer_locations', 'processor_agreements', 'approved_recipients', 'approved_access_roles']) assert.equal(a[key], null, `${p.id}/${insurer}/${key}`);
      assert(a.human_owner.function);
      assert.equal(a.human_owner.named_person, null);
      assert.equal(a.accepted, false);
    }
    p.insurer_assessments.UMA.hosting_region = 'SYNTHETIC-MUTATION';
    assert.equal(p.insurer_assessments.Liberty.hosting_region, null);
  }
});

test('P6 legal sources are explicit owner requests, not fabricated verified citations', () => {
  const r = load();
  assert(r.legal_source_requests.length >= 5);
  for (const s of r.legal_source_requests) {
    assert.equal(s.status, 'AWAITING_AUTHORITATIVE_SOURCE_AND_REVIEW');
    assert.equal(s.authoritative_url, null);
    assert.equal(s.verified_excerpt, null);
    assert.equal(s.approved_interpretation, null);
    assert(s.requested_document && s.required_owner_action);
  }
  for (const q of r.open_questions) {
    assert.equal(q.status, 'OPEN');
    assert.equal(q.answer, null);
    assert(q.owner_function && q.required_evidence);
  }
});

test('P6 linking and significant decisions remain held for Information Officer/legal review', () => {
  const r = load();
  for (const id of ['P6-C13', 'P6-C14']) {
    const c = r.controls.find((c: any) => c.id === id);
    assert.equal(c.legal_information_officer_assessment_required, true);
    assert.equal(c.accepted, false);
  }
  assert.equal(r.cross_insurer_linking_enabled, false);
  assert.equal(r.model_may_trigger_adverse_action, false);
  assert(r.controls.find((c: any) => c.id === 'P6-C14').acceptance_tests.some((t: string) => /representations|correction/.test(t)));
  for (const id of ['P6-G01', 'P6-G02', 'P6-G03', 'P6-G04', 'P6-G05', 'P6-G06']) assert(r.engineering_gaps.some((g: any) => g.id === id && g.status === 'OPEN'), id);
});

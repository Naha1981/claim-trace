import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const load = () => JSON.parse(fs.readFileSync('docs/delivery/insurer-requirements.json', 'utf8'));

test('P5 contract is a review document, not runtime configuration or insurer release authority', () => {
  const r = load();
  assert.equal(r.schema_version, 1);
  assert.equal(r.prompt, 5);
  assert.equal(r.status, 'draft-for-owner-and-insurer-review');
  assert.equal(r.runtime_configuration, false);
  assert.equal(r.release_authorised, false);
  assert.equal(r.cross_insurer_data_sharing, false);
  for (const path of ['docs/delivery/PRODUCT_REQUIREMENTS.md', 'docs/delivery/DOMAIN_GLOSSARY.md']) assert(fs.existsSync(path), path);
});

test('P5 UMA and Liberty remain separate, wholly unapproved mappings with independent acceptance', () => {
  const r = load();
  assert.deepEqual(r.insurers.map((p: any) => p.id), ['UMA', 'Liberty']);
  for (const p of r.insurers) {
    assert.equal(p.mapping_workbook.status, 'TBD');
    assert.equal(p.mapping_workbook.reference, null);
    assert.equal(p.mapping_workbook.approved_by, null);
    assert.equal(p.field_map, null);
    assert.equal(p.release_authorised, false);
    assert(p.source_fields.length >= 15);
    for (const f of p.source_fields) {
      assert.equal(f.status, 'TBD');
      assert.equal(f.source_column, null);
      assert.equal(f.approved_transform, null);
    }
    for (const [name, setting] of Object.entries(p.settings) as [string, any][]) {
      assert.equal(setting.status, 'TBD', name);
      assert.equal(setting.agreed_value, null, name);
      assert.equal(setting.approved_by, null, name);
    }
    for (const value of Object.values(p.data_plane)) assert.equal(value, null);
    assert(p.acceptance_ids.includes('AC-ISO-01'));
    assert(p.acceptance_ids.includes('AC-FIN-01'));
    assert(p.acceptance_ids.includes('AC-RELEASE-01'));
  }
  const one = r.insurers[0];
  one.source_fields[0].source_column = 'SYNTHETIC-MUTATION';
  assert.equal(r.insurers[1].source_fields[0].source_column, null);
});

test('P5 all ten financial concepts, source paths and acceptance IDs are explicit', () => {
  const r = load();
  assert.deepEqual(r.financial_definitions.map((d: any) => d.id).sort(), [
    'suspected_anomaly', 'confirmed_error', 'potentially_recoverable', 'legally_approved', 'demanded',
    'amount_received', 'bank_reconciled', 'prevented_payment', 'net_realised_benefit', 'double_count_control',
  ].sort());
  const ids = new Set(r.acceptance_criteria.map((a: any) => a.id));
  assert.equal(ids.size, r.acceptance_criteria.length);
  for (const d of r.financial_definitions) {
    assert(d.formula.length > 20 && d.evidence_required.length > 0);
    for (const path of d.source_paths) assert(fs.existsSync(path), path);
  }
  for (const p of r.insurers) for (const id of p.acceptance_ids) assert(ids.has(id), id);
  for (const gap of r.open_decisions) assert(gap.id && gap.owner_function && gap.required_evidence);
});

test('P5 requirements preserve unresolved rates, transaction deduplication and state-machine gaps', () => {
  const r = load();
  for (const id of ['P5-G01', 'P5-G02', 'P5-G03', 'P5-G04', 'P5-G05', 'P5-G06']) assert(r.open_decisions.some((g: any) => g.id === id), id);
  for (const p of r.insurers) {
    assert.equal(p.settings.fee_and_cost_rules.agreed_value, null);
    assert.equal(p.settings.policy_rules.agreed_value, null);
    assert.equal(p.settings.authorised_reviewers.agreed_value, null);
    assert.equal(p.settings.source_time_zone.agreed_value, null);
    assert.equal(p.settings.currency.agreed_value, null);
  }
});

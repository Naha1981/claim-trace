import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (name: string) => JSON.parse(fs.readFileSync(`docs/research/${name}.json`, 'utf8'));
const sources = () => read('sa-insurance-sources');
const plan = () => read('sa-insurance-data-readiness');

// Static research integrity only: not source/law accuracy, processing authority,
// actual insurer isolation, deployment readiness or live integration acceptance.
test('SA research is not executable configuration, authority or design approval', () => {
  const s = sources(); const p = plan();
  assert.equal(s.status, 'PUBLIC_SOURCE_RESEARCH_NOT_APPROVAL');
  assert.equal(p.status, 'DRAFT_RESEARCH_PLANNING_ONLY');
  for (const item of [s, p]) for (const key of ['runtime_configuration', 'live_data_authorised', 'architecture_approved', 'data_design_approved']) assert.equal(item[key], false, key);
  for (const key of ['cross_insurer_linking_enabled', 'shared_training_enabled', 'import_enabled', 'regulator_submission_made']) assert.equal(p[key], false, key);
  assert.equal(s.legal_opinion, false); assert.equal(p.full_product_required, true); assert.equal(p.maps_last, true);
});

test('public source register pins provenance, coverage limits and no invented approval', () => {
  const s = sources(); assert.equal(s.sources.length, 15);
  assert.equal(new Set(s.sources.map((r: any) => r.id)).size, s.sources.length);
  for (const r of s.sources) {
    assert.match(r.id, /^R\d{2}$/); assert.equal(new URL(r.url).protocol, 'https:');
    for (const field of ['publisher', 'title', 'kind', 'locator', 'coverage_and_limits']) assert.equal(typeof r[field], 'string', `${r.id}:${field}`);
    assert(r.coverage_and_limits.length > 50, r.id); assert.equal(r.reviewer_approval, null); assert.equal(r.processing_authority, false);
    if (r.short_excerpt !== null) assert(r.short_excerpt.length < 400, r.id);
  }
  assert(s.sources.find((r: any) => r.id === 'R04').coverage_and_limits.includes('30PDFpages'));
  assert(s.sources.find((r: any) => r.id === 'R10').kind.includes('HISTORICAL'));
  assert.equal(s.sources.find((r: any) => r.id === 'R13').kind, 'SECONDARY_DISCOVERY_ONLY');
});

test('candidate data families are attributed proposals, not real records or confirmed partner schema', () => {
  const p = plan(); const ids = new Set(sources().sources.map((r: any) => r.id));
  assert.equal(p.data_families.length, 10); assert.equal(new Set(p.data_families.map((d: any) => d.id)).size, 10);
  for (const d of p.data_families) {
    assert.equal(d.live_use_authorised, false); assert(d.candidate_fields.length > 3);
    assert.equal(new Set(d.candidate_fields).size, d.candidate_fields.length);
    for (const field of d.candidate_fields) assert.match(field, /^[a-z][a-z0-9_]+$/);
    assert(d.source_ids.length); for (const id of d.source_ids) assert(ids.has(id), `${d.id}:${id}`);
    assert(d.evidence_level && d.proposed_use && d.authority_boundary);
    assert.equal(d.rows, undefined); assert.equal(d.sample_claims, undefined);
  }
  assert(p.field_name_policy.includes('not verified insurer source columns'));
});

test('all twelve readiness gates stay separately unaccepted for both insurer scopes', () => {
  const p = plan(); const sourceIds = new Set(sources().sources.map((r: any) => r.id));
  assert.equal(p.readiness_gates.length, 12); assert.equal(new Set(p.readiness_gates.map((g: any) => g.id)).size, 12);
  for (const g of p.readiness_gates) {
    assert.equal(g.status, 'NOT_ACCEPTED'); assert.equal(g.accepted_by, null); assert.equal(g.evidence_receipt, null);
    assert(g.review_function.length > 5 && g.evidence_required.length > 50);
    for (const id of g.source_ids) assert(sourceIds.has(id), `${g.id}:${id}`);
  }
  assert.deepEqual(p.insurer_reviews.map((i: any) => i.label), ['UMA', 'Liberty']);
  for (const insurer of p.insurer_reviews) {
    assert.equal(insurer.legal_entity, null); assert.equal(insurer.environment, null); assert.equal(insurer.processing_authority, null); assert.equal(insurer.review_status, 'NOT_ACCEPTED');
    assert.deepEqual(Object.keys(insurer.gate_status).sort(), p.readiness_gates.map((g: any) => g.id).sort());
    assert(Object.values(insurer.gate_status).every(v => v === 'NOT_ACCEPTED'));
  }
});

test('historical and prospective six-month protocols do not invent windows, cash or access', () => {
  const p = plan(); const h = p.historical_evaluation; const l = p.live_pilot;
  assert.equal(h.months, 6); assert.equal(l.months, 6); assert.equal(h.approved, false); assert.equal(l.approved, false);
  for (const key of ['window_start', 'window_end', 'paid_cohort_definition', 'cutoff']) assert.equal(h[key], null);
  assert.equal(l.start_date, null); assert(h.notes.some((n: string) => n.includes('hindsight'))); assert(l.metrics.some((n: string) => n.includes('falsepositive')));
  assert(l.metrics.some((n: string) => n.includes('bankreconciled'))); assert(p.external_source_policy.startsWith('Disabled by default.'));
});

test('earlier legal requests remain open despite partial authoritative-source discovery', () => {
  const supplement = sources(); const original = JSON.parse(fs.readFileSync('docs/delivery/privacy-controls.json', 'utf8'));
  assert.deepEqual(supplement.legal_request_crosswalk.map((r: any) => r.request_id).sort(), original.legal_source_requests.map((r: any) => r.id).sort());
  for (const r of supplement.legal_request_crosswalk) { assert(r.status.includes('OPEN')); assert(r.remaining.length > 30); }
  for (const r of original.legal_source_requests) { assert.equal(r.approved_interpretation, null); assert.equal(r.status, 'AWAITING_AUTHORITATIVE_SOURCE_AND_REVIEW'); }
  assert.equal(original.live_data_authorised, false); assert.equal(original.cross_insurer_linking_enabled, false);
  assert(supplement.gaps.some((g: string) => g.includes('healthregulations')));
});

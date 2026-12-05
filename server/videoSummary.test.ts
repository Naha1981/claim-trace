import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVideoSummarySpec, claimLeadLines } from '../src/lib/engine/videoSummarySpec';
import type { ClaimPreviewRecord, EvidenceItemRecord } from '../src/lib/engine/types';

function claim(overrides: Partial<ClaimPreviewRecord> = {}): ClaimPreviewRecord {
  return {
    claim_id: 'SYN-CLM-001',
    policy_ref: 'POL-001',
    deceased_alias: 'Sample Person',
    submitted_at: '2026-11-20T08:00:00.000Z',
    death_to_reg_days: 12,
    inception_to_death_days: 40,
    bi1663_box24_word_of_mouth: false,
    living_person_signal: true,
    dha_office_outlier: false,
    certifier_cluster_id: null,
    parlour_name: 'Sample Parlour',
    voluntary_parlour_elected: false,
    avs_r_status: 'MISMATCH',
    agent_churn_flag: true,
    claim_amount: 150000,
    has_dispute_notice: false,
    dispute_opened_at: null,
    dispute_reason: null,
    status: 'Under review',
    ...overrides,
  };
}

function photo(evidence_id: string, title: string, score: number | null): EvidenceItemRecord {
  return {
    evidence_id,
    org_id: 'org_sa_partner_01',
    case_ref: 'SYN-CLM-001',
    title,
    content_summary: 'summary',
    evidence_tag: 'Verified Fact',
    source_adapter: 'Secure Document Drop (photo)',
    sha256_content: 'x'.repeat(64),
    prev_chain_hash: '',
    chain_hash: 'y'.repeat(64),
    uploader_id: 'tester',
    access_authority: 'Internal SIU Mandate',
    custody_log: [],
    created_at: '2026-11-21T08:00:00.000Z',
    original_stored: true,
    attachment_meta: {
      mime_type: 'image/jpeg',
      media_check:
        score === null
          ? undefined
          : { status: 'checked', kind: 'image', score, threshold: 0.5, verdict_lead: score >= 0.5 ? 'possible_synthetic_lead' : 'no_strong_signal', model: 'test', note: '' },
    } as EvidenceItemRecord['attachment_meta'],
  };
}

test('video summary spec leads with title, facts and timeline in order', () => {
  const spec = buildVideoSummarySpec(claim(), []);
  assert.equal(spec.claim_id, 'SYN-CLM-001');
  assert.deepEqual(
    spec.slides.map((s) => s.kind),
    ['title', 'facts', 'timeline', 'leads', 'closing'],
  );
  assert.ok(spec.slides[0].lines.join(' ').includes('SYN-CLM-001'));
  assert.ok(spec.slides[1].lines.join(' ').includes('R 150'));
  assert.ok(spec.total_seconds <= 31, `expected ~30s, got ${spec.total_seconds}`);
});

test('claim rules become lead lines and never verdicts', () => {
  const lines = claimLeadLines(claim());
  assert.ok(lines.includes('AVS-R bank verification mismatch'));
  assert.ok(lines.includes('Living-person signal'));
  assert.ok(lines.every((l) => !/fraud|guilty|criminal/i.test(l)));
  const spec = buildVideoSummarySpec(claim({ living_person_signal: false, agent_churn_flag: false, avs_r_status: 'MATCHED' }), []);
  assert.ok(!spec.slides.some((s) => s.kind === 'leads'), 'no claim leads and no media leads means no leads slide');
});

test('photos become slides with captions and signal scores, capped at six', () => {
  const photos = Array.from({ length: 8 }, (_, i) => photo(`EVD-${i}`, `Photo ${i}`, i === 0 ? 0.99 : 0.1));
  const spec = buildVideoSummarySpec(claim(), photos);
  const photoSlides = spec.slides.filter((s) => s.kind === 'photo');
  assert.equal(photoSlides.length, 6);
  assert.ok(photoSlides[0].lines[0].includes('signal score 0.990'));
  assert.ok(photoSlides.every((s) => s.photoEvidenceId));
  const leadsSlide = spec.slides.find((s) => s.kind === 'leads');
  assert.ok(leadsSlide?.lines.some((l) => l.includes('Synthetic-media signal on 1 evidence item(s)')));
});

test('a claim with no photos still yields a complete captioned video', () => {
  const spec = buildVideoSummarySpec(claim(), []);
  assert.ok(spec.slides.length >= 4);
  const closing = spec.slides[spec.slides.length - 1];
  assert.equal(closing.kind, 'closing');
  assert.ok(closing.lines.join(' ').includes('A person decides.'));
});

test('spec is deterministic for the same inputs', () => {
  const a = JSON.stringify(buildVideoSummarySpec(claim(), [photo('EVD-1', 'One', 0.2)]));
  const b = JSON.stringify(buildVideoSummarySpec(claim(), [photo('EVD-1', 'One', 0.2)]));
  assert.equal(a, b);
});

// Adjuster video summary (approved 5 Dec 2026, "Add video summary"): a ~30
// second auto-made video per claim - photos, key facts and leads in order,
// with captions. Every line is a lead for a human investigator, never a
// finding. Pure spec builder: rendering lives in server/videoSummary.ts.

import type { ClaimPreviewRecord, EvidenceItemRecord } from './types';

export type VideoSummarySlideKind = 'title' | 'facts' | 'timeline' | 'leads' | 'photo' | 'closing';

export interface VideoSummarySlide {
  kind: VideoSummarySlideKind;
  heading: string;
  lines: string[];
  /** Evidence id when this slide shows a sealed photo. */
  photoEvidenceId?: string;
  seconds: number;
}

export interface VideoSummarySpec {
  version: 1;
  claim_id: string;
  slides: VideoSummarySlide[];
  total_seconds: number;
}

export const VIDEO_SUMMARY_LEAD_NOTE = 'Leads for a human investigator, not findings. A person decides.';
const MAX_PHOTOS = 6;
const TITLE_SECONDS = 2.5;
const FACTS_SECONDS = 3.5;
const TIMELINE_SECONDS = 3.5;
const LEADS_SECONDS = 4;
const PHOTO_SECONDS = 2.5;
const CLOSING_SECONDS = 2.5;

function formatZarLocal(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toLocaleString('en-ZA');
  return rounded < 0 ? `-R ${abs}` : `R ${abs}`;
}

export function claimLeadLines(claim: ClaimPreviewRecord): string[] {
  const lines: string[] = [];
  if (claim.avs_r_status === 'MISMATCH') lines.push('AVS-R bank verification mismatch');
  if (claim.agent_churn_flag) lines.push('Agent movement pattern');
  if (claim.living_person_signal) lines.push('Living-person signal');
  if (claim.dha_office_outlier) lines.push('DHA office outlier');
  if (claim.bi1663_box24_word_of_mouth) lines.push('BI-1663 box 24 word-of-mouth');
  return lines;
}

function isPhoto(item: EvidenceItemRecord): boolean {
  return Boolean(item.original_stored && item.attachment_meta?.mime_type?.startsWith('image/'));
}

export function buildVideoSummarySpec(
  claim: ClaimPreviewRecord,
  evidence: EvidenceItemRecord[],
): VideoSummarySpec {
  const caseEvidence = evidence.filter((e) => e.case_ref === claim.claim_id);
  const photos = caseEvidence.filter(isPhoto).slice(0, MAX_PHOTOS);
  const mediaLeadCount = caseEvidence.filter(
    (e) => e.attachment_meta?.media_check?.status === 'checked' && e.attachment_meta.media_check.verdict_lead === 'possible_synthetic_lead',
  ).length;

  const slides: VideoSummarySlide[] = [];
  slides.push({
    kind: 'title',
    heading: 'Claim video summary',
    lines: [claim.claim_id, `Policy ${claim.policy_ref}`, 'Auto-made for investigator review'],
    seconds: TITLE_SECONDS,
  });
  slides.push({
    kind: 'facts',
    heading: 'Key facts',
    lines: [
      `Amount ${formatZarLocal(claim.claim_amount)}`,
      `Status ${claim.status}`,
      `Submitted ${claim.submitted_at.slice(0, 10)}`,
      `AVS-R ${claim.avs_r_status}`,
    ],
    seconds: FACTS_SECONDS,
  });
  slides.push({
    kind: 'timeline',
    heading: 'Timeline signals',
    lines: [
      `Death to registration: ${claim.death_to_reg_days} day(s)`,
      `Inception to death: ${claim.inception_to_death_days} day(s)`,
      `Parlour: ${claim.parlour_name}`,
    ],
    seconds: TIMELINE_SECONDS,
  });
  const leadLines = claimLeadLines(claim);
  if (mediaLeadCount > 0) leadLines.push(`Synthetic-media signal on ${mediaLeadCount} evidence item(s)`);
  if (leadLines.length > 0) {
    slides.push({ kind: 'leads', heading: 'Leads for review', lines: leadLines.slice(0, 6), seconds: LEADS_SECONDS });
  }
  for (const photo of photos) {
    const check = photo.attachment_meta?.media_check;
    const caption =
      check?.status === 'checked' && check.score !== null && check.score !== undefined
        ? `${photo.title} · signal score ${check.score.toFixed(3)}`
        : photo.title;
    slides.push({ kind: 'photo', heading: 'Sealed evidence', lines: [caption], photoEvidenceId: photo.evidence_id, seconds: PHOTO_SECONDS });
  }
  slides.push({
    kind: 'closing',
    heading: 'Leads for human review',
    lines: ['Auto-made from sealed evidence and claim facts.', 'Nothing here is a finding. A person decides.'],
    seconds: CLOSING_SECONDS,
  });

  const total = slides.reduce((sum, s) => sum + s.seconds, 0);
  return { version: 1, claim_id: claim.claim_id, slides, total_seconds: total };
}

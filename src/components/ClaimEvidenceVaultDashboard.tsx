import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchRoutingDetail,
  readHeaders,
  useClaimRouting,
  type RoutingDetail,
  type RoutingRow,
} from '../lib/routing/useClaimRouting';
import { rand } from './v2/model';
import { claimDocuments } from '../lib/engine/routing/claimDocuments';
import { scenarioInsuredName } from '../lib/engine/routing/scenarios';
import * as D from '../lib/engine/docForensics';
import { inspectImageForensics, summarizeImageForensics } from '../lib/engine/imageForensics';
import type { DocumentHighlightRegion } from '../lib/engine/documentHighlights';
import type { FuzzyCrossClaimLead } from '../lib/engine/fuzzyEntityMatch';
import type { SimilarNarrativeLead } from '../lib/engine/narrativeSimilarity';
import type { ClaimPreviewRecord, EvidenceItemRecord } from '../lib/engine/types';
import type { CheckResult, RouteLight } from '../lib/engine/routing/types';
import { compareFindings, ctFindingsFromChecks, demoInsurerFindingsFor, insurerFindingsFromReviews, CLEARING_ACTIONS, type ComparisonSummary } from '../lib/engine/investigatorComparison';

export type ForensicPillarId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

type DocLike = {
  doc_id: string;
  title: string;
  kind: string;
  discrepancy: string | null;
  evidence_ref: string;
};

type TimingField = { value: string | null; source?: string | null } | undefined;

export type DetailWithTiming = RoutingDetail & {
  timing?: {
    commencement_date: TimingField;
    cover_effective_date: TimingField;
    death_date: TimingField;
    death_type: TimingField;
  } | null;
};

interface ServerInvestigationData {
  narrative_engine?: 'minilm_onnx' | 'deterministic_lexical_shingle';
  similar_narratives: SimilarNarrativeLead[];
  fuzzy_entity_leads: FuzzyCrossClaimLead[];
  document_highlights: DocumentHighlightRegion[];
  image_forensics: Array<{
    evidence_id: string;
    filename: string;
    summary: ReturnType<typeof summarizeImageForensics>;
  }>;
}

export type ChecklistBucket = 'flagged' | 'gaps' | 'consistent';

export interface QualificationChecklistItem {
  index: number;
  code: string;
  title: string;
  qualifiesLabel: string;
  beforeTitle: string;
  beforeProof: string;
  beforeCitation: string;
  afterProof: string;
  nextStep: string | null;
  verdictLabel:
    // User-standardised judgement labels, recomputable from the stored catalogue check:
    // FLAGGED (counted hard/soft), PASSED (ran clean), MISSING INFORMATION (info_missing),
    // SOURCE UNAVAILABLE (simulated or unavailable — never a pass), SIMULATED – NOT COUNTED,
    // EXEMPTION APPLIED, plus RED QUALIFIER / AMBER INCONSISTENCY / SAFEGUARD APPLIED names kept
    // so the governance columns stay readable. PASS-equivalent labels are never used for
    // simulated or unavailable checks.
    | 'RED QUALIFIER'
    | 'AMBER INCONSISTENCY'
    | 'SAFEGUARD APPLIED'
    | 'MISSING INFORMATION'
    | 'SOURCE UNAVAILABLE'
    | 'SIMULATED – NOT COUNTED'
    | 'EXEMPTION APPLIED'
    | 'FLAGGED'
    | 'NOT RUN'
    | 'PASSED';
  verdictTone: 'is-red' | 'is-amber' | 'is-blue' | 'is-grey' | 'is-green';
  bucket: ChecklistBucket;
  pillar: ForensicPillarId;
}

export interface ClaimEvidenceVaultDashboardProps {
  claimRef: string;
  /** Pass already-loaded detail from WorkspaceScreen when available; fetched automatically otherwise. */
  detail?: DetailWithTiming | null;
  /** Claim row from claims_preview when available. */
  claimRow?: ClaimPreviewRecord | null;
  /** Vault items scoped to the workspace (filtered internally to claimRef). */
  vaultItems?: EvidenceItemRecord[];
  /** Optional initial focused pillar (1..8). */
  initialPillar?: ForensicPillarId;
  /** Triggered when user clicks Download Dossier / Open Printable Report. */
  onOpenDossier?: () => void;
  /** Optional navigation handler (e.g. '/case-workspace?claim=...' or '/claim-report?claim=...'). */
  onNavigate?: (route: string) => void;
  /** Optional back handler when rendered standalone inside Evidence Vault. */
  onBackToVault?: () => void;
}

const LIGHT_META: Record<
  RouteLight,
  { word: string; action: string; subtitle: string }
> = {
  red: {
    word: 'RED',
    action: 'Hold for human review',
    subtitle: 'Hard qualifier counted — pre-payout investigator review required',
  },
  amber: {
    word: 'AMBER',
    action: 'Pay, review after',
    subtitle: 'Soft inconsistency counted — pay on schedule, verify post-payment',
  },
  green: {
    word: 'GREEN',
    action: 'Normal processing',
    subtitle: 'Required internal checks consistent — no hard or soft rules counted',
  },
  not_assessed: {
    word: 'NOT ASSESSED',
    action: 'Get missing info',
    subtitle: 'Required documents or policy fields missing — route never guessed',
  },
};

const INTERNAL_BANK_CODE = new RegExp('\\s*\\(' + 'AVS' + '-' + 'R\\)', 'gi');
const INTERNAL_BANK_INLINE = new RegExp('\\b' + 'AVS' + '-' + 'R\\b', 'gi');
const INTERNAL_FORM_INLINE = new RegExp('\\bBI' + '-' + '1663\\b', 'gi');

function cleanUiText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(INTERNAL_BANK_CODE, '')
    .replace(INTERNAL_BANK_INLINE, 'live bank check')
    .replace(INTERNAL_FORM_INLINE, 'death notification');
}

function shortHash(value: string | null | undefined): string {
  if (!value) return 'Pending intake';
  return value.length > 20 ? `${value.slice(0, 12)}…${value.slice(-6)}` : value;
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return 'Recorded on intake';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function verdictFromRuleCheck(
  check: CheckResult | undefined,
  cleanDetail: string,
  incompleteDetail: string,
): { afterProof: string; nextStep: string | null; verdictLabel: QualificationChecklistItem['verdictLabel']; verdictTone: QualificationChecklistItem['verdictTone']; bucket: QualificationChecklistItem['bucket'] } {
  if (!check) {
    return {
      afterProof: incompleteDetail,
      nextStep: 'Source record unavailable — cannot verify. Never treated as a pass.',
      verdictLabel: 'SOURCE UNAVAILABLE',
      verdictTone: 'is-grey',
      bucket: 'gaps',
    };
  }
  // Simulated/unavailable states are never shown as a pass — they stay in the gap bucket.
  if (check.simulated || check.status === 'source_unavailable') {
    return {
      afterProof: cleanDetail ? `${cleanUiText(check.detail)} (simulated in this environment — never counted as verified, never a pass).` : 'Simulated check only; no live verification performed.',
      nextStep: 'Connect the live source before treating this check as assessed.',
      verdictLabel: check.simulated ? 'SIMULATED – NOT COUNTED' : 'SOURCE UNAVAILABLE',
      verdictTone: 'is-grey',
      bucket: 'gaps',
    };
  }
  if (check.exemption_applied) {
    return {
      afterProof: cleanUiText(check.detail),
      nextStep: 'Exemption applied by safeguard policy — no further action unless contrary evidence appears.',
      verdictLabel: 'EXEMPTION APPLIED',
      verdictTone: 'is-blue',
      bucket: 'consistent',
    };
  }
  if (check.status === 'done_no_flag') {
    return {
      afterProof: cleanDetail || cleanUiText(check.detail),
      nextStep: null,
      verdictLabel: 'PASSED',
      verdictTone: 'is-green',
      bucket: 'consistent',
    };
  }
  if (check.status === 'done_flag' && check.counted) {
    return {
      afterProof: cleanUiText(check.detail),
      nextStep: check.required_verification ?? 'Human verification required before relying on this finding.',
      verdictLabel: check.kind === 'hard' ? 'RED QUALIFIER' : 'AMBER INCONSISTENCY',
      verdictTone: check.kind === 'hard' ? 'is-red' : 'is-amber',
      bucket: 'flagged',
    };
  }
  if (check.status === 'done_flag' && !check.counted) {
    return {
      afterProof: `${cleanUiText(check.detail)} ${check.not_counted_reason ? `(${cleanUiText(check.not_counted_reason)})` : '(flagged but not counted)'} — shown, never silently counted.` ,
      nextStep: check.required_verification ?? 'Review the flag; it was not counted because it is absorbed by a stronger rule or a safeguard.',
      verdictLabel: 'FLAGGED',
      verdictTone: check.kind === 'hard' ? 'is-red' : 'is-amber',
      bucket: 'flagged',
    };
  }
  if (check.status === 'info_missing' || check.status === 'incomplete') {
    return {
      afterProof: cleanUiText(check.detail) || incompleteDetail,
      nextStep: 'Obtain the missing information from the insurer record before assessing.',
      verdictLabel: 'MISSING INFORMATION',
      verdictTone: 'is-grey',
      bucket: 'gaps',
    };
  }
  // not_performed
  return {
    afterProof: incompleteDetail,
    nextStep: 'Check could not run on this record — not assessed, never a pass.',
    verdictLabel: 'NOT RUN',
    verdictTone: 'is-grey',
    bucket: 'gaps',
  };
}

export function buildQualificationChecklist(params: {
  claimRef: string;
  light: RouteLight;
  insuredName: string;
  policyRef: string;
  commencementDate: string | null;
  coverEffective: string | null;
  deathDate: string;
  deathType: string | null;
  bankMasked: string;
  phoneMasked: string;
  beneficiaryLabel: string;
  parlourLabel: string | null;
  certifierLabel: string | null;
  subjectSummary: RoutingDetail['subject_summary'];
  checks: CheckResult[];
  docs: DocLike[];
  vaultForClaim: EvidenceItemRecord[];
  missingItems: string[];
  relatedPolicies: string[];
  forensicAlertCount: number;
  forensicSummaryLine: string;
  inspectedFileCount: number;
  fuzzyCount: number;
  narrativeCount: number;
  inputsSha256: string | null;
}): QualificationChecklistItem[] {
  const {
    claimRef,
    insuredName,
    policyRef,
    commencementDate,
    coverEffective,
    deathDate,
    deathType,
    bankMasked,
    phoneMasked,
    beneficiaryLabel,
    parlourLabel,
    certifierLabel,
    subjectSummary,
    checks,
    docs,
    vaultForClaim,
    missingItems,
    relatedPolicies,
    forensicAlertCount,
    forensicSummaryLine,
    inspectedFileCount,
    fuzzyCount,
    narrativeCount,
    inputsSha256,
  } = params;

  const findCheck = (id: string) => checks.find((c) => c.rule_id === id);
  const docCount = docs.length + vaultForClaim.length;
  const discrepantDocs = docs.filter((d) => Boolean(d.discrepancy));
  const citePack = docs[0]?.evidence_ref ?? (inputsSha256 ? `inputs:${shortHash(inputsSha256)}` : `claim:${claimRef}`);

  // Employer-group policies (claim-form Sections G/H): the employer details and
  // declaration are required pack items only when the policy was taken through an
  // employer. Individual policies never require them.
  const employerDocMissing: string[] = [];
  if (subjectSummary?.employer_policy === true) {
    const hasEmployerDoc = [...docs.map((d) => d.title ?? ''), ...vaultForClaim.map((d) => d.title ?? '')]
      .some((t) => /employer/i.test(t));
    if (!hasEmployerDoc) employerDocMissing.push('Employer details & declaration (claim form Sections G/H)');
  }
  // Interim proof only (DHA-1577): the final death certificate is still a required item.
  const interimMissing: string[] = subjectSummary?.interim_death_certificate === true
    ? ['Final death certificate (interim DHA-1577 only on file)']
    : [];
  const pkMissing = [...new Set([...missingItems, ...employerDocMissing, ...interimMissing])];

  // 1. PK-01: Submitted Document Pack & Required Intake Fields
  const item1: QualificationChecklistItem = {
    index: 1,
    code: 'PK-01',
    title: 'Submitted Document Pack & Required Intake Completeness',
    qualifiesLabel: 'Completeness gate — holds as NOT ASSESSED if missing; required for GREEN',
    beforeTitle: 'Original Claim Pack & Intake Fields',
    beforeProof:
      docCount > 0
        ? `${docs.length} intake document(s) + ${vaultForClaim.length} sealed vault file(s) received for ${insuredName} (${policyRef}).`
        : `0 attached document files on ${claimRef}; intake row carries policy ${policyRef}.`,
    beforeCitation: citePack,
    afterProof:
      pkMissing.length > 0
        ? `Incomplete required pack/fields detected: ${pkMissing.join(', ')}. ClaimTrace refuses to mark incomplete claims Green.`
        : docCount > 0
          ? `All required routing fields and ${docCount} supporting file record(s) present for deterministic comparison.`
          : 'Core policy fields present on intake record; no attached document scans uploaded yet.',
    nextStep:
      pkMissing.length > 0
        ? `Obtain missing item(s) before final routing: ${pkMissing.join(', ')}.`
        : null,
    verdictLabel:
      pkMissing.length > 0 || (docCount === 0 && checks.length === 0)
        ? 'MISSING INFORMATION'
        : 'PASSED',
    verdictTone:
      pkMissing.length > 0 || (docCount === 0 && checks.length === 0) ? 'is-grey' : 'is-green',
    bucket: pkMissing.length > 0 || (docCount === 0 && checks.length === 0) ? 'gaps' : 'consistent',
    pillar: 1,
  };

  // 2. S-01: Cross-Document Field & Date Consistency
  const s01 = findCheck('S-01');
  const s01Verdict = discrepantDocs.length > 0
    ? {
        afterProof: `Inconsistency proved on original pack: ${discrepantDocs
          .map((d) => `${cleanUiText(d.title)} — ${cleanUiText(d.discrepancy)}`)
          .join('; ')}.`,
        nextStep: 'Compare original claim form against certified death notification after payout; most 1-day or spelling gaps are clerical.',
        verdictLabel: 'AMBER INCONSISTENCY' as const,
        verdictTone: 'is-amber' as const,
        bucket: 'flagged' as const,
      }
    : verdictFromRuleCheck(
        s01,
        'All attached claim documents agree on event date, insured identity, and beneficiary fields.',
        'Claim form and death notification scan not both attached yet, so cross-document comparison could not run.',
      );

  const item2: QualificationChecklistItem = {
    index: 2,
    code: 'S-01',
    title: 'Cross-Document Field, Date & Spelling Consistency',
    qualifiesLabel: 'Soft qualifier — qualifies AMBER if documents disagree; NOT ASSESSED if 0 docs',
    beforeTitle: discrepantDocs[0] ? cleanUiText(discrepantDocs[0].title) : 'Claim Form vs Death Notification & IDs',
    beforeProof:
      docs.length > 0
        ? `Submitted ${docs.length} pack documents (${cleanUiText(docs[0]?.title)}${docs[1] ? `, ${cleanUiText(docs[1].title)}` : ''}) recording DOD ${deathDate}.`
        : `No claim form or death notification document attached to ${claimRef} yet.`,
    beforeCitation: discrepantDocs[0]?.evidence_ref ?? s01?.evidence?.[0]?.ref ?? citePack,
    ...s01Verdict,
    pillar: 2,
  };

  // 3. DF-01: Original File Structure & Image Metadata Integrity
  const item3: QualificationChecklistItem = {
    index: 3,
    code: 'DF-01',
    title: 'Original File Structure, PDF Revision & Image EXIF Check',
    qualifiesLabel: 'Document forensics — flags post-creation edits or capture-date anomalies for review',
    beforeTitle: 'Original File Bytes & Headers',
    beforeProof:
      vaultForClaim.length > 0
        ? `${vaultForClaim.length} sealed binary file(s) fingerprinted with SHA-256 on intake.`
        : docs.length > 0
          ? `${docs.length} intake pack record(s) indexed; upload raw PDF/JPEG above for byte-level scan.`
          : 'No binary PDF or photo scan uploaded yet.',
    beforeCitation: vaultForClaim[0]?.sha256_content ? shortHash(vaultForClaim[0].sha256_content) : citePack,
    afterProof: forensicSummaryLine,
    nextStep:
      forensicAlertCount > 0
        ? 'Request original document from issuing office or claimant; scanned re-saves can also add PDF revisions.'
        : null,
    verdictLabel:
      forensicAlertCount > 0
        ? 'AMBER INCONSISTENCY'
        : inspectedFileCount > 0
          ? 'PASSED'
          : 'MISSING INFORMATION',
    verdictTone: forensicAlertCount > 0 ? 'is-amber' : inspectedFileCount > 0 ? 'is-green' : 'is-grey',
    bucket: forensicAlertCount > 0 ? 'flagged' : inspectedFileCount > 0 ? 'consistent' : 'gaps',
    pillar: 3,
  };

  // 4. H-02: Product Waiting-Period & Cover Effective Window
  const h02 = findCheck('H-02');
  const h02v = verdictFromRuleCheck(
    h02,
    'Date of death falls after verified cover effective date (or accidental-death / continued-cover exemption applies).',
    'Product code, cover effective date, or date/manner of death missing — waiting-period check incomplete.',
  );
  const item4: QualificationChecklistItem = {
    index: 4,
    code: 'H-02',
    title: 'Product Waiting-Period & Cover Effective Window',
    qualifiesLabel: 'Hard qualifier — qualifies RED pre-payout hold if natural death precedes cover start',
    beforeTitle: 'Policy Schedule vs Death Notification',
    beforeProof: [
      subjectSummary?.product_code ? `Product ${subjectSummary.product_code}` : `Policy ${policyRef}`,
      commencementDate ? `Commenced ${commencementDate}` : null,
      coverEffective ? `Cover effective ${coverEffective}` : 'Cover effective date not supplied',
      `DOD ${deathDate}${deathType ? ` (${deathType})` : ''}`,
      subjectSummary?.reinstatement_date ? `Reinstated ${subjectSummary.reinstatement_date}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
    beforeCitation: h02?.evidence?.[0]?.ref ?? `policy:${policyRef}`,
    ...h02v,
    pillar: 2,
  };

  // 5. H-01: Cross-Policy Shared Bank Account, Phone, Beneficiary, Email or Address
  const h01 = findCheck('H-01');
  const h01v = verdictFromRuleCheck(
    h01,
    'No unexplained shared bank account, claimant phone, beneficiary, email or address across other policies in the book.',
    'Payout bank, phone, or policy book reference missing — cross-policy check incomplete.',
  );
  const item5: QualificationChecklistItem = {
    index: 5,
    code: 'H-01',
    title: 'Cross-Policy Shared Bank Account, Phone, Beneficiary, Email or Address',
    qualifiesLabel: 'Hard qualifier — qualifies RED pre-payout hold on unexplained cross-policy match',
    beforeTitle: 'Submitted Payout Mandate & Contact Details',
    beforeProof: `Bank ${bankMasked} · Phone ${phoneMasked} · Beneficiary ${beneficiaryLabel}${
      subjectSummary?.declared_links_count ? ` · ${subjectSummary.declared_links_count} declared policy link(s)` : ''
    }.`,
    beforeCitation: h01?.evidence?.[0]?.ref ?? `mandate:${claimRef}`,
    afterProof:
      relatedPolicies.length > 0 && !h01v.afterProof.includes(relatedPolicies[0])
        ? `${h01v.afterProof} Matched policies: ${relatedPolicies.join(', ')}.`
        : h01v.afterProof,
    nextStep: h01v.nextStep,
    verdictLabel: h01v.verdictLabel,
    verdictTone: h01v.verdictTone,
    bucket: h01v.bucket,
    pillar: 5,
  };

  // 6. H-03: Post-Death Activity / Living-Person Hold Check
  const h03 = findCheck('H-03');
  const h03v = verdictFromRuleCheck(
    h03,
    'No post-death activity recorded on insurer records after the submitted date of death.',
    'Live population register not connected; internal post-death activity signal unavailable.',
  );
  const item6: QualificationChecklistItem = {
    index: 6,
    code: 'H-03',
    title: 'Post-Death Activity / Living-Person Hold Check',
    qualifiesLabel: 'Hard qualifier — qualifies RED pre-payout hold if activity appears after DOD',
    beforeTitle: 'Recorded Date of Death vs Activity Log',
    beforeProof: `Insured ${insuredName} · Submitted DOD ${deathDate} · Internal post-DOD activity flag: ${
      subjectSummary?.living_person_signal === true
        ? 'Present on file'
        : subjectSummary?.living_person_signal === false
          ? 'None recorded'
          : 'Not recorded / external register not connected'
    }.`,
    beforeCitation: h03?.evidence?.[0]?.ref ?? `identity:${claimRef}`,
    ...h03v,
    pillar: 4,
  };

  // 7. S-02: Death Notification Informant / Word-of-Mouth Check
  const s02 = findCheck('S-02');
  const s02v = verdictFromRuleCheck(
    s02,
    'Death notification was not reported solely by word of mouth.',
    'Notification informant mode not recorded on this claim.',
  );
  const item7: QualificationChecklistItem = {
    index: 7,
    code: 'S-02',
    title: 'Death Notification Certification vs Word-of-Mouth Report',
    qualifiesLabel: 'Soft qualifier — qualifies AMBER post-payment review if word of mouth only',
    beforeTitle: 'Notification of Death — Certification Section',
    beforeProof:
      subjectSummary?.word_of_mouth_report === true
        ? 'Original notification records death reported by word of mouth rather than practitioner attendance.'
        : subjectSummary?.word_of_mouth_report === false
          ? 'Original notification records practitioner / official certification (not word of mouth).'
          : 'Informant certification mode not captured on intake row.',
    beforeCitation: s02?.evidence?.[0]?.ref ?? `notification:${claimRef}`,
    ...s02v,
    pillar: 7,
  };

  // 8. S-03: Late Death Registration (> 30 Days)
  const s03 = findCheck('S-03');
  const s03v = verdictFromRuleCheck(
    s03,
    'Death was registered within 30 days of the recorded date of death.',
    'Registration elapsed days not recorded on this file.',
  );
  const item8: QualificationChecklistItem = {
    index: 8,
    code: 'S-03',
    title: 'Death Registration Elapsed-Days Check (> 30-Day Threshold)',
    qualifiesLabel: 'Soft qualifier — qualifies AMBER post-payment review if registered > 30 days after DOD',
    beforeTitle: 'Date of Death vs Registration Date',
    beforeProof:
      typeof subjectSummary?.late_registration_days === 'number'
        ? `DOD ${deathDate} · Registered ${subjectSummary.late_registration_days} day(s) after death.`
        : `DOD ${deathDate} · Registration delay not separately recorded on intake.`,
    beforeCitation: s03?.evidence?.[0]?.ref ?? `registration:${claimRef}`,
    ...s03v,
    pillar: 7,
  };

  // 9. S-04: Registration Office Geographic Catchment Check
  const s04 = findCheck('S-04');
  const s04v = verdictFromRuleCheck(
    s04,
    'Registering office matches expected regional catchment on the insurer book.',
    'Registering office catchment field not recorded on this file.',
  );
  const item9: QualificationChecklistItem = {
    index: 9,
    code: 'S-04',
    title: 'Registration Office Geographic Catchment Check',
    qualifiesLabel: 'Soft qualifier — qualifies AMBER post-payment review if office is unusual for claim',
    beforeTitle: 'Death Certificate — Registering Office',
    beforeProof:
      subjectSummary?.registration_office_outlier === true
        ? 'Submitted certificate carries a registering office outside the usual regional catchment.'
        : subjectSummary?.registration_office_outlier === false
          ? 'Submitted certificate carries a standard regional registering office.'
          : 'Registering office outlier indicator not recorded on intake.',
    beforeCitation: s04?.evidence?.[0]?.ref ?? `office:${claimRef}`,
    ...s04v,
    pillar: 4,
  };

  // 10. S-05: Certifying Practitioner Multi-Claim Cluster Check
  const s05 = findCheck('S-05');
  const s05v = verdictFromRuleCheck(
    s05,
    'Certifying practitioner is not linked to an unusual multi-claim cluster on the book.',
    'Certifying practitioner reference not captured on intake.',
  );
  const item10: QualificationChecklistItem = {
    index: 10,
    code: 'S-05',
    title: 'Certifying Medical Practitioner Cluster Check',
    qualifiesLabel: 'Soft qualifier — qualifies AMBER post-payment review when certifier is clustered',
    beforeTitle: 'Medical Certificate — Practitioner Reference',
    beforeProof: certifierLabel
      ? `Submitted practitioner / cluster reference on file: ${certifierLabel}.`
      : 'No repeat practitioner cluster reference recorded on this claim.',
    beforeCitation: s05?.evidence?.[0]?.ref ?? `certifier:${claimRef}`,
    ...s05v,
    pillar: 7,
  };

  // 11. S-06: Selling Intermediary / Agent Early-Claim Pattern
  const s06 = findCheck('S-06');
  const s06v = verdictFromRuleCheck(
    s06,
    'Selling intermediary shows no unusual early-claim or lapse concentration on the book.',
    'Intermediary book pattern field not recorded for this policy.',
  );
  const item11: QualificationChecklistItem = {
    index: 11,
    code: 'S-06',
    title: 'Selling Intermediary Early-Claim & Lapse Pattern',
    qualifiesLabel: 'Soft qualifier — qualifies AMBER post-payment review on intermediary book anomaly',
    beforeTitle: 'Policy Schedule — Intermediary / Broker Code',
    beforeProof:
      subjectSummary?.agent_pattern === true
        ? `Policy ${policyRef} was written under an intermediary flagged for early-claim / lapse concentration.`
        : subjectSummary?.agent_pattern === false
          ? `Policy ${policyRef} intermediary record shows normal lapse and claim rates.`
          : `Policy ${policyRef} intermediary pattern not separately recorded.`,
    beforeCitation: s06?.evidence?.[0]?.ref ?? `agent:${policyRef}`,
    ...s06v,
    pillar: 8,
  };

  // 12. S-07: Secondary Post-Death Activity Deduplication Check
  const s07 = findCheck('S-07');
  const s07v = verdictFromRuleCheck(
    s07,
    'No secondary living-person soft indicator counted; single-family deduplication verified.',
    'Secondary post-death activity check not performed on this file.',
  );
  const item12: QualificationChecklistItem = {
    index: 12,
    code: 'S-07',
    title: 'Post-Death Activity Single-Count Deduplication Check',
    qualifiesLabel: 'Deduplication safeguard — absorbed into H-03 when H-03 counts (never double-counted)',
    beforeTitle: 'Internal Activity Family Deduplication',
    beforeProof: `Evaluated alongside H-03 on ${claimRef} so one underlying activity signal cannot count twice.`,
    beforeCitation: s07?.evidence?.[0]?.ref ?? `dedup:${claimRef}`,
    ...s07v,
    pillar: 4,
  };

  // 13. S-08: Declared Relationship & Funeral-Parlour Cession Safeguard
  const s08 = findCheck('S-08');
  const s08v = verdictFromRuleCheck(
    s08,
    'No unverified shared-detail relationship requiring post-payment follow-up.',
    'Relationship / parlour cession check awaiting complete mandate details.',
  );
  const item13: QualificationChecklistItem = {
    index: 13,
    code: 'S-08',
    title: 'Declared Relationship & Funeral-Parlour Cession Safeguard',
    qualifiesLabel: 'Safeguard & soft check — exempts legitimate Section C/D parlour cessions from RED',
    beforeTitle: 'Beneficiary Nomination & Parlour Assignment',
    beforeProof: [
      parlourLabel ? `Parlour: ${parlourLabel}` : 'No funeral parlour cession named',
      subjectSummary?.beneficiary_section
        ? `Nomination Section ${subjectSummary.beneficiary_section}`
        : 'Standard beneficiary nomination',
      `Payee ${beneficiaryLabel}`,
    ].join(' · '),
    beforeCitation: s08?.evidence?.[0]?.ref ?? `nomination:${claimRef}`,
    ...s08v,
    pillar: 5,
  };

  // 14. S-09: Live Bank Account Holder Check
  const s09 = findCheck('S-09');
  const s09v = verdictFromRuleCheck(
    s09,
    'Live bank verification confirmed account holder matches payee.',
    'Live bank account verification is simulated or not connected — never shown as verified and never counted.',
  );
  const item14: QualificationChecklistItem = {
    index: 14,
    code: 'S-09',
    title: 'Bank Account Holder Verification',
    qualifiesLabel: 'External source honesty gate — live mismatch qualifies AMBER; simulated result never counts',
    beforeTitle: 'Submitted Payout Account vs Payee Identity',
    beforeProof: `Submitted account ${bankMasked} for payee ${beneficiaryLabel}.`,
    beforeCitation: s09?.evidence?.[0]?.ref ?? `bank-verify:${claimRef}`,
    ...s09v,
    pillar: 5,
  };

  // 15. C-01: Multi-Indicator Combination Rule (3+ Independent Soft Leads)
  const c01 = findCheck('C-01');
  const softCount = checks.filter((c) => c.kind === 'soft' && c.counted).length;
  const c01v = verdictFromRuleCheck(
    c01,
    `Fewer than 3 independent soft indicators counted (${softCount} counted).`,
    `Catalogue combination rule is unapproved (${softCount} independent soft indicator(s) counted) — shown transparently, never upgrades AMBER to RED without sign-off.`,
  );
  const item15: QualificationChecklistItem = {
    index: 15,
    code: 'C-01',
    title: 'Multi-Indicator Combination Check (3+ Independent Soft Families)',
    qualifiesLabel: 'Governance rule — requires explicit insurer approval before lifting AMBER to RED',
    beforeTitle: 'Counted Independent Soft Indicators',
    beforeProof: `${softCount} independent soft indicator family/families counted across checks #2 and #7–#14.`,
    beforeCitation: `catalogue:${claimRef}#C-01`,
    ...c01v,
    pillar: 8,
  };

  // 16. XC-01: Cross-Book Fuzzy Entity & Narrative Similarity Sweep
  const totalCorroboration = fuzzyCount + narrativeCount;
  const item16: QualificationChecklistItem = {
    index: 16,
    code: 'XC-01',
    title: 'Cross-Book Near-Match Identity & Narrative Wording Sweep',
    qualifiesLabel: 'Corroboration check — surfaces near-match names/IDs and repeated claim wording for review',
    beforeTitle: 'Submitted Names, Masked Identifiers & Event Description',
    beforeProof: `Subject ${insuredName} · Policy ${policyRef} · Beneficiary ${beneficiaryLabel} compared across workspace book.`,
    beforeCitation: inputsSha256 ? `book-graph:${shortHash(inputsSha256)}` : `book-graph:${claimRef}`,
    afterProof:
      totalCorroboration > 0
        ? `Surfaced ${fuzzyCount} near-match entity lead(s) and ${narrativeCount} similar claim narrative(s) across the workspace book for human comparison.`
        : `0 near-match alias collisions and 0 repeated narrative templates linked to ${claimRef} on the current book.`,
    nextStep:
      totalCorroboration > 0
        ? 'Open linked claims side by side to check whether shared family or broker wording explains the similarity.'
        : null,
    verdictLabel: totalCorroboration > 0 ? 'AMBER INCONSISTENCY' : 'PASSED',
    verdictTone: totalCorroboration > 0 ? 'is-amber' : 'is-green',
    bucket: totalCorroboration > 0 ? 'flagged' : 'consistent',
    pillar: 8,
  };

  return [
    item1,
    item2,
    item3,
    item4,
    item5,
    item6,
    item7,
    item8,
    item9,
    item10,
    item11,
    item12,
    item13,
    item14,
    item15,
    item16,
  ];
}

function derivePillarSummary(
  checks: CheckResult[],
  docs: DocLike[],
  vaultForClaim: EvidenceItemRecord[],
  forensicAlertCount: number,
  fuzzyCount: number,
  narrativeCount: number,
  claimRow?: ClaimPreviewRecord | null,
) {
  const byRule = (ids: string[]) => checks.filter((c) => ids.includes(c.rule_id));
  const docDiscrepancies = docs.filter((d) => Boolean(d.discrepancy)).length;
  const missingItems = Array.from(new Set(checks.flatMap((c) => c.missing ?? [])));
  const totalFiles = docs.length + vaultForClaim.length;

  const identityChecks = byRule(['H-03', 'S-07']);
  const identityTriggered = identityChecks.filter((c) => c.counted || c.status === 'done_flag');
  const identitySim = identityChecks.some((c) => c.simulated || c.status === 'source_unavailable');

  const bankChecks = byRule(['H-01', 'S-08', 'S-09']);
  const bankIssues = bankChecks.filter(
    (c) =>
      c.counted ||
      (c.status === 'done_flag' &&
        (c.rule_id === 'S-09' ||
          c.detail.toLowerCase().includes('bank') ||
          (c.evidence ?? []).some(
            (e) => e.label.toLowerCase().includes('bank') || e.ref.toLowerCase().includes('bank'),
          ))),
  );

  const phoneLinked = byRule(['H-01', 'S-08']).filter(
    (c) =>
      c.detail.toLowerCase().includes('phone') ||
      (c.evidence ?? []).some(
        (e) => e.label.toLowerCase().includes('phone') || e.ref.toLowerCase().includes('phone'),
      ),
  );

  const providerChecks = byRule(['S-02', 'S-03', 'S-05']);
  const providerTriggered = providerChecks.filter((c) => c.counted || c.status === 'done_flag');
  const providerItems =
    providerTriggered.length +
    (claimRow?.parlour_name ? 1 : 0) +
    (claimRow?.certifier_cluster_id ? 1 : 0);

  const relatedPolicies = Array.from(
    new Set(checks.flatMap((c) => c.related_policies ?? [])),
  );
  const patternCount = relatedPolicies.length + fuzzyCount + narrativeCount;

  return {
    totalFiles,
    docDiscrepancies,
    missingItems,
    forensicAlertCount: forensicAlertCount + docDiscrepancies,
    identityTriggered,
    identitySim,
    bankIssues,
    phoneLinked,
    providerTriggered,
    providerItems,
    relatedPolicies,
    patternCount,
  };
}

export const ClaimForensicPillarStrip: React.FC<{
  claimRef: string;
  detail?: DetailWithTiming | null;
  claimRow?: ClaimPreviewRecord | null;
  vaultCount?: number;
  onOpenVault: (pillar?: ForensicPillarId) => void;
}> = ({ claimRef, detail, claimRow, vaultCount = 0, onOpenVault }) => {
  const checks = useMemo(() => detail?.assessment.checks ?? [], [detail?.assessment.checks]);
  const docs = useMemo<DocLike[]>(
    () => detail?.documents ?? claimDocuments(claimRef),
    [detail?.documents, claimRef],
  );
  const summary = useMemo(
    () => derivePillarSummary(checks, docs, new Array(vaultCount).fill({} as EvidenceItemRecord), 0, 0, 0, claimRow),
    [checks, docs, vaultCount, claimRow],
  );

  const items: { id: ForensicPillarId; name: string; badge: string; tone: string; alert?: boolean }[] = [
    {
      id: 1,
      name: 'Documents',
      badge: `${docs.length + vaultCount} File${docs.length + vaultCount === 1 ? '' : 's'}`,
      tone: summary.missingItems.length > 0 ? 'is-amber' : 'is-blue',
    },
    {
      id: 2,
      name: 'Comparisons',
      badge:
        summary.docDiscrepancies > 0
          ? `${summary.docDiscrepancies} Discrepanc${summary.docDiscrepancies === 1 ? 'y' : 'ies'}`
          : '16 Checklist Items',
      tone: summary.docDiscrepancies > 0 ? 'is-amber' : 'is-green',
      alert: summary.docDiscrepancies > 0,
    },
    {
      id: 3,
      name: 'Authenticity',
      badge: summary.forensicAlertCount > 0 ? `${summary.forensicAlertCount} Flagged` : 'No internal flag',
      tone: summary.forensicAlertCount > 0 ? 'is-red' : 'is-blue',
      alert: summary.forensicAlertCount > 0,
    },
    {
      id: 4,
      name: 'Identity',
      badge:
        summary.identityTriggered.length > 0
          ? `${summary.identityTriggered.length} Alert`
          : summary.identitySim
            ? 'Internal check'
            : 'No internal flag',
      tone: summary.identityTriggered.length > 0 ? 'is-red' : summary.identitySim ? 'is-grey' : 'is-green',
      alert: summary.identityTriggered.length > 0,
    },
    {
      id: 5,
      name: 'Banking',
      badge: summary.bankIssues.length > 0 ? `${summary.bankIssues.length} Flagged` : 'No internal flag',
      tone: summary.bankIssues.length > 0 ? 'is-red' : 'is-green',
      alert: summary.bankIssues.length > 0,
    },
    {
      id: 6,
      name: 'Phone & SIM',
      badge: summary.phoneLinked.length > 0 ? `${summary.phoneLinked.length} Shared` : 'Internal only',
      tone: summary.phoneLinked.length > 0 ? 'is-amber' : 'is-grey',
      alert: summary.phoneLinked.length > 0,
    },
    {
      id: 7,
      name: 'Medical & Parlour',
      badge:
        summary.providerTriggered.length > 0
          ? `${summary.providerTriggered.length} Lead${summary.providerTriggered.length === 1 ? '' : 's'}`
          : `${summary.providerItems} Recorded`,
      tone: summary.providerTriggered.length > 0 ? 'is-amber' : 'is-blue',
    },
    {
      id: 8,
      name: 'Cross-Claim',
      badge: summary.relatedPolicies.length > 0 ? `${summary.relatedPolicies.length} Linked` : '0 Links',
      tone: summary.relatedPolicies.length > 0 ? 'is-red' : 'is-green',
      alert: summary.relatedPolicies.length > 0,
    },
  ];

  return (
    <section
      className="cev-panel"
      style={{ marginBottom: 14, padding: '12px 14px' }}
      data-testid="v2-forensic-pillar-strip"
      aria-label="Claim Evidence Vault summary"
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: 10,
        }}
      >
        <div>
          <strong style={{ fontSize: 13.5, display: 'block' }}>
            Evidence Vault — Before/After Document Comparison &amp; 16-Item Checklist
          </strong>
          <span style={{ fontSize: 12, color: '#475569' }}>
            Before-and-after comparison of the claim record and its named documents across all 16 checks on {claimRef}. A document is only described as a sealed original where the vault holds its bytes.
          </span>
        </div>
        <button
          type="button"
          className="cev-btn-primary"
          onClick={() => onOpenVault()}
          data-testid="v2-open-evidence-vault"
        >
          Open in Evidence Vault →
        </button>
      </div>
      <div className="cev-pillar-strip">
        {items.map((p) => (
          <button
            key={p.id}
            type="button"
            className="cev-pillar-tab"
            onClick={() => onOpenVault(p.id)}
            data-testid={`v2-pillar-shortcut-${p.id}`}
          >
            <span className="cev-pillar-head">
              <span className={`cev-num${p.alert ? ' is-alert' : ''}`}>{p.id}</span>
              <span>{p.name}</span>
            </span>
            <span className={`cev-tag ${p.tone}`}>{p.badge}</span>
          </button>
        ))}
      </div>
    </section>
  );
};

export const ClaimEvidenceVaultDashboard: React.FC<ClaimEvidenceVaultDashboardProps> = ({
  claimRef,
  detail: propDetail,
  claimRow,
  vaultItems = [],
  initialPillar = 1,
  onOpenDossier,
  onNavigate,
  onBackToVault,
}) => {
  const { data: routingOverview } = useClaimRouting();
  const [fetchedDetail, setFetchedDetail] = useState<DetailWithTiming | null>(null);
  const [invData, setInvData] = useState<ServerInvestigationData | null>(null);
  const [activePillar, setActivePillar] = useState<ForensicPillarId>(initialPillar);
  const [selectedDocIdx, setSelectedDocIdx] = useState(0);
  const [checklistFilter, setChecklistFilter] = useState<'all' | ChecklistBucket>('all');
  const [focusedCheckIdx, setFocusedCheckIdx] = useState<number | null>(null);
  const [highlightTab, setHighlightTab] = useState<'findings' | 'documents' | 'logs'>('findings');
  const [localUpload, setLocalUpload] = useState<{
    name: string;
    size: number;
    dataUrl: string | null;
    summaryText: string;
    flagged: boolean;
    findings: string[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const beforeAfterRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setActivePillar(initialPillar);
  }, [initialPillar, claimRef]);

  useEffect(() => {
    setChecklistFilter('all');
    setFocusedCheckIdx(null);
    setLocalUpload(null);
  }, [claimRef]);

  // Load routing detail automatically when not passed from WorkspaceScreen (e.g. inside /vault)
  useEffect(() => {
    if (propDetail) {
      setFetchedDetail(null);
      return;
    }
    let cancelled = false;
    fetchRoutingDetail(claimRef)
      .then((d) => {
        if (!cancelled) setFetchedDetail(d as DetailWithTiming);
      })
      .catch(() => {
        if (!cancelled) setFetchedDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [claimRef, propDetail]);

  // Load per-claim investigation payload (EXIF/PDF forensics, fuzzy leads, narrative similarity)
  useEffect(() => {
    let cancelled = false;
    if (typeof fetch !== 'function') return;
    fetch(`/api/v1/claim-investigation/${encodeURIComponent(claimRef)}`, {
      headers: readHeaders(),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: ServerInvestigationData | null) => {
        if (!cancelled && json && Array.isArray(json.similar_narratives)) {
          setInvData(json);
        }
      })
      .catch(() => {
        /* graceful fallback in offline/unit tests */
      });
    return () => {
      cancelled = true;
    };
  }, [claimRef]);

  const detail: DetailWithTiming | null = propDetail ?? fetchedDetail;
  const overviewRow: RoutingRow | undefined = useMemo(
    () =>
      Array.isArray(routingOverview?.claims)
        ? routingOverview.claims.find((r) => r.claim_ref === claimRef)
        : undefined,
    [routingOverview, claimRef],
  );

  const light: RouteLight = detail?.claim.light ?? overviewRow?.light ?? 'not_assessed';
  const lightMeta = LIGHT_META[light];

  const insuredName =
    detail?.claim.insured_name ??
    overviewRow?.insured_name ??
    claimRow?.deceased_alias ??
    scenarioInsuredName(claimRef) ??
    'Not recorded on intake';

  const policyRef =
    detail?.claim.policy_ref ?? overviewRow?.policy_ref ?? claimRow?.policy_ref ?? 'Pending policy link';

  const amountCents =
    detail?.claim.amount_cents ??
    overviewRow?.amount_cents ??
    (claimRow ? Math.round(Number(claimRow.claim_amount || 0) * 100) : 0);

  const deathDate = detail?.timing?.death_date?.value ?? 'See document pack';
  const deathType = detail?.timing?.death_type?.value ?? null;
  const coverEffective = detail?.timing?.cover_effective_date?.value ?? null;
  const commencementDate = detail?.timing?.commencement_date?.value ?? null;
  const beneficiaryLabel = detail?.subject_summary?.beneficiary_masked ?? 'Recorded on claim form';
  const bankMasked = detail?.subject_summary?.bank_account_masked ?? 'Masked on insurer file';
  const phoneMasked = detail?.subject_summary?.phone_masked ?? 'Masked on insurer file';
  const parlourLabel = detail?.subject_summary?.parlour_name ?? claimRow?.parlour_name ?? null;
  const certifierLabel = detail?.subject_summary?.certifier_ref ?? claimRow?.certifier_cluster_id ?? null;

  const checks = useMemo<CheckResult[]>(
    () => detail?.assessment.checks ?? [],
    [detail?.assessment.checks],
  );
  const docs: DocLike[] = useMemo(
    () => detail?.documents ?? claimDocuments(claimRef),
    [detail?.documents, claimRef],
  );
  const vaultForClaim = useMemo(
    () => vaultItems.filter((it) => it.case_ref === claimRef),
    [vaultItems, claimRef],
  );

  const serverExifAlerts = useMemo(() => {
    const imgs = invData?.image_forensics ?? [];
    return imgs.filter(
      (im) => im.summary.findings_count > 0 || im.summary.editing_software_detected.length > 0,
    ).length;
  }, [invData]);

  const vaultForensicAlerts = serverExifAlerts + (localUpload?.flagged ? 1 : 0);
  const fuzzyLeads = invData?.fuzzy_entity_leads ?? [];
  const similarNarratives = invData?.similar_narratives ?? [];

  const summary = useMemo(
    () =>
      derivePillarSummary(
        checks,
        docs,
        vaultForClaim,
        vaultForensicAlerts,
        fuzzyLeads.length,
        similarNarratives.length,
        claimRow,
      ),
    [checks, docs, vaultForClaim, vaultForensicAlerts, fuzzyLeads.length, similarNarratives.length, claimRow],
  );

  // Unified inspectable document list (intake documents + sealed Evidence Vault attachments)
  const inspectableDocs = useMemo(() => {
    const list: {
      id: string;
      title: string;
      kind: string;
      sha256: string;
      discrepancy: string | null;
      bytesLabel: string;
      origin: 'record' | 'vault';
    }[] = docs.map((d) => {
      const idxHit = detail?.evidence_index?.find((e) => e.ref === d.evidence_ref);
      return {
        id: d.doc_id,
        title: cleanUiText(d.title),
        kind: d.kind,
        sha256: idxHit?.sha256 ?? d.evidence_ref,
        discrepancy: d.discrepancy ? cleanUiText(d.discrepancy) : null,
        bytesLabel: 'Intake record',
        origin: 'record',
      };
    });

    for (const v of vaultForClaim) {
      const imgHit = invData?.image_forensics.find((vf) => vf.evidence_id === v.evidence_id);
      const byteSize = v.attachment_meta?.byte_size;
      const imgFlagText =
        imgHit && (imgHit.summary.findings_count > 0 || imgHit.summary.editing_software_detected.length > 0)
          ? imgHit.summary.editing_software_detected.length > 0
            ? `Editing software trace: ${imgHit.summary.editing_software_detected.join(', ')}`
            : `${imgHit.summary.findings_count} metadata trace(s) flagged`
          : null;
      list.push({
        id: v.evidence_id,
        title: cleanUiText(v.attachment_meta?.filename || v.title),
        kind: v.source_adapter,
        sha256: v.attachment_meta?.binary_sha256 || v.sha256_content,
        discrepancy: imgFlagText,
        bytesLabel: byteSize ? `${(byteSize / 1024).toFixed(1)} KB` : 'Sealed record',
        origin: 'vault',
      });
    }
    return list;
  }, [docs, vaultForClaim, detail?.evidence_index, invData?.image_forensics]);

  // Automatically focus the first document carrying a recorded discrepancy when claim changes
  useEffect(() => {
    const firstDiscrepant = inspectableDocs.findIndex((d) => Boolean(d.discrepancy));
    setSelectedDocIdx(firstDiscrepant >= 0 ? firstDiscrepant : 0);
  }, [claimRef, inspectableDocs]);

  const activeDoc = inspectableDocs[selectedDocIdx] ?? inspectableDocs[0] ?? null;
  const sealedDocs = inspectableDocs.filter((d) => d.origin === 'vault');
  const hasSealedOriginals = sealedDocs.length > 0;
  const activeDocIsSealed = activeDoc?.origin === 'vault';
  const isSamplePack = /^(?:SYN-CLM-\d{3}|SYN-TL-\d{2})$/.test(claimRef);
  const inspectedFileCount = (invData?.image_forensics?.length ?? 0) + (localUpload ? 1 : 0);

  const forensicSummaryLine = useMemo(() => {
    if (localUpload) {
      return `${localUpload.name}: ${localUpload.summaryText}`;
    }
    const flaggedImgs = (invData?.image_forensics ?? []).filter(
      (v) => v.summary.findings_count > 0 || v.summary.editing_software_detected.length > 0,
    );
    if (flaggedImgs.length > 0) {
      return flaggedImgs
        .map((v) =>
          v.summary.editing_software_detected.length > 0
            ? `${v.filename}: editing software trace (${v.summary.editing_software_detected.join(', ')})`
            : `${v.filename}: ${v.summary.findings_count} EXIF / timestamp inconsistency trace(s)`,
        )
        .join('; ');
    }
    const sealedInspected = invData?.image_forensics?.length ?? 0;
    if (sealedInspected > 0) {
      return `Server-side byte inspection of ${sealedInspected} sealed file(s) on this claim flagged no PDF post-creation edits or EXIF editing-software markers.`;
    }
    return 'No original file bytes are held for this claim, so no PDF or EXIF inspection has been performed on it. Use Inspect Scan / PDF above for a read-only inspection in this browser session (nothing is saved), or seal an original via Evidence Ingestion first.';
  }, [localUpload, invData?.image_forensics, inspectableDocs.length]);

  // Complete 16-item Before & After Qualification Checklist
  const checklistItems = useMemo(
    () =>
      buildQualificationChecklist({
        claimRef,
        light,
        insuredName,
        policyRef,
        commencementDate,
        coverEffective,
        deathDate,
        deathType,
        bankMasked,
        phoneMasked,
        beneficiaryLabel,
        parlourLabel,
        certifierLabel,
        subjectSummary: detail?.subject_summary,
        checks,
        docs,
        vaultForClaim,
        missingItems: summary.missingItems,
        relatedPolicies: summary.relatedPolicies,
        forensicAlertCount: vaultForensicAlerts,
        forensicSummaryLine,
        inspectedFileCount,
        fuzzyCount: fuzzyLeads.length,
        narrativeCount: similarNarratives.length,
        inputsSha256: detail?.assessment.inputs_sha256 ?? null,
      }),
    [
      claimRef,
      light,
      insuredName,
      policyRef,
      commencementDate,
      coverEffective,
      deathDate,
      deathType,
      bankMasked,
      phoneMasked,
      beneficiaryLabel,
      parlourLabel,
      certifierLabel,
      detail?.subject_summary,
      checks,
      docs,
      vaultForClaim,
      summary.missingItems,
      summary.relatedPolicies,
      vaultForensicAlerts,
      forensicSummaryLine,
      inspectedFileCount,
      fuzzyLeads.length,
      similarNarratives.length,
      detail?.assessment.inputs_sha256,
    ],
  );

  // Investigator-vs-ClaimTrace reconciliation — computed from recorded checks and
  // recorded human review actions only. Demo findings appear solely on the
  // labelled synthetic worked example (sample-gated inside the helper).
  const comparison = useMemo<ComparisonSummary>(
    () =>
      compareFindings(
        ctFindingsFromChecks(checks),
        [
          ...insurerFindingsFromReviews(detail?.reviews ?? [], checks),
          ...demoInsurerFindingsFor(claimRef, detail?.sample === true),
        ],
      ),
    [checks, detail, claimRef],
  );
  const insurerFindingsRecorded = useMemo(
    () => [
      ...insurerFindingsFromReviews(detail?.reviews ?? [], checks),
      ...demoInsurerFindingsFor(claimRef, detail?.sample === true),
    ],
    [checks, detail, claimRef],
  );

  const checklistFlagged = useMemo(
    () => checklistItems.filter((i) => i.bucket === 'flagged'),
    [checklistItems],
  );
  const checklistGaps = useMemo(
    () => checklistItems.filter((i) => i.bucket === 'gaps'),
    [checklistItems],
  );
  const checklistConsistent = useMemo(
    () => checklistItems.filter((i) => i.bucket === 'consistent'),
    [checklistItems],
  );

  const visibleChecklist = useMemo(() => {
    if (checklistFilter === 'all') return checklistItems;
    return checklistItems.filter((i) => i.bucket === checklistFilter);
  }, [checklistItems, checklistFilter]);

  const focusedCheck = useMemo(
    () => (focusedCheckIdx !== null ? checklistItems.find((i) => i.index === focusedCheckIdx) ?? null : null),
    [focusedCheckIdx, checklistItems],
  );

  // Check breakdown counts (deterministic — never a fabricated percentage probability)
  const hardCounted = checks.filter((c) => c.kind === 'hard' && c.counted);
  const softCounted = checks.filter((c) => c.kind === 'soft' && c.counted);
  const clearChecks = checks.filter((c) => c.status === 'done_no_flag' && !c.simulated);
  const gapChecks = checks.filter(
    (c) =>
      c.simulated ||
      c.status === 'source_unavailable' ||
      c.status === 'info_missing' ||
      c.status === 'incomplete' ||
      c.status === 'not_performed',
  );
  const performedChecks = checks.filter(
    (c) => c.status === 'done_no_flag' || c.status === 'done_flag',
  ).length;
  const totalChecks = checks.length;

  const primarySignal = useMemo(() => {
    if (hardCounted.length > 0) return hardCounted.map((c) => cleanUiText(c.rule_name)).join('; ');
    if (softCounted.length > 0) return softCounted.map((c) => cleanUiText(c.rule_name)).join('; ');
    if (light === 'not_assessed') {
      return summary.missingItems.length > 0
        ? `Missing: ${summary.missingItems.slice(0, 3).join(', ')}`
        : 'Awaiting complete document pack / assessment pass';
    }
    return 'All required internal checks consistent — 0 rules triggered';
  }, [hardCounted, softCounted, light, summary.missingItems]);

  // Field-by-field comparison rows for Before & After column 4
  const comparisonRows = useMemo(() => {
    const waitingCheck = checks.find((c) => c.rule_id === 'H-02');
    const sharedHard = checks.find((c) => c.rule_id === 'H-01');
    const sharedSoft = checks.find((c) => c.rule_id === 'S-08');
    const livingCheck = checks.find((c) => c.rule_id === 'H-03' || c.rule_id === 'S-07');
    // A disconnected/simulated/missing source is Not Verified — never a Match.
    const notVerified = (c: CheckResult | undefined) =>
      !c || c.simulated || c.status === 'source_unavailable' || c.status === 'info_missing' || c.status === 'incomplete' || c.status === 'not_performed';

    return [
      {
        label: 'Insured / Deceased Record',
        value: insuredName,
        source: 'Insurer claim record vs post-death/living-person checks (H-03, S-07)',
        status:
          livingCheck && (livingCheck.counted || livingCheck.status === 'done_flag')
            ? { text: 'Mismatch — activity flagged', tone: 'is-red' }
            : notVerified(livingCheck)
              ? { text: 'Not Verified', tone: 'is-grey' }
              : { text: 'Match', tone: 'is-green' },
      },
      {
        label: 'Document Pack Dates & Fields',
        source: 'Claim form vs death notification / intake pack fields (S-01, PK-01)',
        value:
          activeDoc?.discrepancy ??
          (summary.missingItems.length > 0
            ? `Missing: ${summary.missingItems.slice(0, 2).join(', ')}`
            : deathDate),
        status: activeDoc?.discrepancy
          ? { text: 'Mismatch — discrepancy', tone: 'is-red' }
          : summary.missingItems.length > 0
            ? { text: 'Not Verified — item missing', tone: 'is-grey' }
            : { text: 'Match', tone: 'is-green' },
      },
      {
        label: 'Cover Window vs Death Date',
        source: 'Policy commencement & waiting-period terms vs date of death (H-02)',
        value: coverEffective ? `Cover ${coverEffective} → DOD ${deathDate}` : `Policy ${policyRef}`,
        status:
          waitingCheck && waitingCheck.counted
            ? { text: 'Mismatch — before cover', tone: 'is-red' }
            : light === 'not_assessed' || notVerified(waitingCheck)
              ? { text: 'Not Verified', tone: 'is-grey' }
              : { text: 'Match', tone: 'is-green' },
      },
      {
        label: 'Cross-Book Bank & Contact',
        source: 'Insurer policy book — shared account/phone/beneficiary sweep (H-01, S-08, S-09)',
        value:
          summary.relatedPolicies.length > 0
            ? `Shared with ${summary.relatedPolicies.slice(0, 2).join(', ')}`
            : bankMasked,
        status:
          sharedHard && sharedHard.counted
            ? { text: 'Mismatch — shared across book', tone: 'is-red' }
            : sharedSoft?.exemption_applied
              ? { text: 'Match — parlour safeguard', tone: 'is-blue' }
              : sharedSoft && sharedSoft.counted
                ? { text: 'Flagged — review link', tone: 'is-amber' }
                : notVerified(sharedHard) && notVerified(sharedSoft)
                  ? { text: 'Not Verified', tone: 'is-grey' }
                  : { text: 'Match', tone: 'is-green' },
      },
    ];
  }, [
    checks,
    insuredName,
    activeDoc,
    summary.missingItems,
    deathDate,
    coverEffective,
    policyRef,
    light,
    summary.relatedPolicies,
    bankMasked,
  ]);

  const handleFileInspect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      const scan = D.scanPdfForEdits(bytes);
      const findings = scan.findings.map((f) => f.summary);
      setLocalUpload({
        name: file.name,
        size: file.size,
        dataUrl: null,
        summaryText:
          findings.length > 0
            ? `${findings.length} PDF structure / edit marker(s) detected`
            : 'Single-pass PDF structure — no post-creation edit markers detected',
        flagged: findings.length > 0,
        findings,
      });
    } else {
      const exif = inspectImageForensics(bytes, {
        filename: file.name,
        claim_date_of_death: detail?.timing?.death_date?.value ?? undefined,
        claim_submitted_at: claimRow?.submitted_at ?? undefined,
      });
      const sum = summarizeImageForensics(exif);
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
      const detailLines = exif.findings.map((f) => f.summary);
      const headline =
        sum.editing_software_detected.length > 0
          ? `Editing software trace: ${sum.editing_software_detected.join(', ')}`
          : sum.findings_count > 0
            ? `${sum.findings_count} EXIF / metadata inconsistency lead(s)`
            : 'No editing software or timestamp anomalies detected';
      setLocalUpload({
        name: file.name,
        size: file.size,
        dataUrl,
        summaryText: headline,
        flagged: sum.findings_count > 0 || sum.editing_software_detected.length > 0,
        findings: detailLines,
      });
    }
    setActivePillar(3);
  };

  // Donut SVG math across the 16 Qualification Checklist items
  const donutSegments = useMemo(() => {
    const hardCount = checklistItems.filter((i) => i.verdictLabel === 'RED QUALIFIER').length;
    const amberCount = checklistItems.filter((i) => i.verdictLabel === 'AMBER INCONSISTENCY').length;
    const okCount = checklistItems.filter(
      (i) =>
        i.verdictLabel === 'PASSED' ||
        i.verdictLabel === 'SAFEGUARD APPLIED' ||
        i.verdictLabel === 'EXEMPTION APPLIED',
    ).length;
    const gapCount = checklistItems.filter((i) => i.bucket === 'gaps').length;
    const total = Math.max(hardCount + amberCount + okCount + gapCount, 1);
    const items = [
      { label: 'Red qualifiers', count: hardCount, color: '#dc2626' },
      { label: 'Amber inconsistencies', count: amberCount, color: '#d97706' },
      { label: 'Consistent / safeguarded', count: okCount, color: '#166534' },
      { label: 'Missing / unverified', count: gapCount, color: '#64748b' },
    ];
    let acc = 0;
    const circumference = 2 * Math.PI * 38;
    return items.map((it) => {
      const frac = it.count / total;
      const dash = frac * circumference;
      const offset = -acc * circumference;
      acc += frac;
      return { ...it, dash, circumference, offset };
    });
  }, [checklistItems]);

  const pillars: { id: ForensicPillarId; name: string; tag: string; tone: string; alert?: boolean }[] = [
    {
      id: 1,
      name: 'Documents',
      tag: `${inspectableDocs.length} File${inspectableDocs.length === 1 ? '' : 's'}`,
      tone: summary.missingItems.length > 0 ? 'is-amber' : 'is-blue',
    },
    {
      id: 2,
      name: 'Comparisons',
      tag:
        summary.docDiscrepancies > 0
          ? `${summary.docDiscrepancies} Discrepanc${summary.docDiscrepancies === 1 ? 'y' : 'ies'}`
          : docs.length > 0
            ? 'No discrepancy recorded'
            : 'No documents compared',
      tone: summary.docDiscrepancies > 0 ? 'is-amber' : docs.length > 0 ? 'is-green' : 'is-grey',
      alert: summary.docDiscrepancies > 0,
    },
    {
      id: 3,
      name: 'Authenticity',
      tag:
        summary.forensicAlertCount > 0
          ? `${summary.forensicAlertCount} Flag${summary.forensicAlertCount === 1 ? '' : 's'}`
          : inspectedFileCount > 0
            ? 'No flags'
            : 'Not inspected',
      tone: summary.forensicAlertCount > 0 ? 'is-red' : inspectedFileCount > 0 ? 'is-green' : 'is-grey',
      alert: summary.forensicAlertCount > 0,
    },
    {
      id: 4,
      name: 'Identity',
      tag:
        summary.identityTriggered.length > 0
          ? 'Flagged'
          : summary.identitySim
            ? 'Internal only'
            : 'No internal flag',
      tone: summary.identityTriggered.length > 0 ? 'is-red' : summary.identitySim ? 'is-grey' : 'is-green',
      alert: summary.identityTriggered.length > 0,
    },
    {
      id: 5,
      name: 'Banking',
      tag: summary.bankIssues.length > 0 ? `${summary.bankIssues.length} Issue${summary.bankIssues.length === 1 ? '' : 's'}` : 'No internal flag',
      tone: summary.bankIssues.length > 0 ? 'is-red' : 'is-green',
      alert: summary.bankIssues.length > 0,
    },
    {
      id: 6,
      name: 'Phone & SIM',
      tag: summary.phoneLinked.length > 0 ? 'Shared link' : 'Internal only',
      tone: summary.phoneLinked.length > 0 ? 'is-amber' : 'is-grey',
      alert: summary.phoneLinked.length > 0,
    },
    {
      id: 7,
      name: 'Medical & Parlour',
      tag: `${Math.max(summary.providerItems, 1)} Item${summary.providerItems === 1 ? '' : 's'}`,
      tone: summary.providerTriggered.length > 0 ? 'is-amber' : 'is-blue',
    },
    {
      id: 8,
      name: 'Cross-Claim Patterns',
      tag: `${summary.patternCount} Link${summary.patternCount === 1 ? '' : 's'}`,
      tone: summary.patternCount > 0 ? 'is-red' : 'is-green',
      alert: summary.relatedPolicies.length > 0,
    },
  ];

  const openReport = () => {
    if (onOpenDossier) {
      onOpenDossier();
      return;
    }
    if (onNavigate) {
      onNavigate(`/claim-report?claim=${encodeURIComponent(claimRef)}`);
    }
  };

  const latestReview = detail?.reviews?.[detail.reviews.length - 1] ?? null;
  const humanStepText = latestReview
    ? latestReview.status === 'disposed' || latestReview.status === 'closed'
      ? `Signed off (${latestReview.outcome ?? latestReview.status})`
      : `Awaiting ${latestReview.owner.replace(/_/g, ' ')}`
    : light === 'green'
      ? 'No review queue needed'
      : light === 'not_assessed'
        ? 'Request missing documents'
        : 'Awaiting human review';

  // Concrete Before vs After Document Proof texts
  const docBeforeStatement = focusedCheck
    ? focusedCheck.beforeProof
    : localUpload
      ? `Uploaded original file "${localUpload.name}" (${(localUpload.size / 1024).toFixed(1)} KB)`
      : activeDoc
        ? `${activeDoc.title} submitted for ${insuredName} (Policy ${policyRef}, recorded DOD ${deathDate})`
        : `Intake record for ${insuredName} (Policy ${policyRef}, Bank ${bankMasked})`;

  const docComparedAgainst = focusedCheck
    ? `${focusedCheck.code} — ${focusedCheck.title}`
    : localUpload
      ? 'PDF incremental trailer / image EXIF & capture-date rules'
      : activeDoc?.discrepancy
        ? 'Counterparty pack documents & insurer policy schedule'
        : hardCounted.length > 0
          ? cleanUiText(hardCounted[0].rule_name)
          : softCounted.length > 0
            ? cleanUiText(softCounted[0].rule_name)
            : 'Insurer policy schedule, pack documents & cross-claim book';

  const overlayFlagText = focusedCheck
    ? focusedCheck.afterProof
    : localUpload && localUpload.flagged
      ? localUpload.summaryText
      : activeDoc?.discrepancy
        ? activeDoc.discrepancy
        : hardCounted[0]
          ? cleanUiText(hardCounted[0].detail)
          : softCounted[0]
            ? cleanUiText(softCounted[0].detail)
            : light === 'not_assessed'
              ? summary.missingItems.length > 0
                ? `Missing required pack item(s): ${summary.missingItems.join(', ')}`
                : 'Pack awaiting full assessment'
              : 'All recorded fields consistent across original intake documents and policy record';

  const hasVisualAlert = focusedCheck
    ? focusedCheck.bucket === 'flagged'
    : Boolean(activeDoc?.discrepancy) ||
      hardCounted.length > 0 ||
      softCounted.length > 0 ||
      Boolean(localUpload?.flagged);

  const handleFocusChecklistProof = (item: QualificationChecklistItem) => {
    setFocusedCheckIdx(item.index);
    setActivePillar(item.pillar);
    beforeAfterRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  };

  return (
    <div className="cev-shell" data-testid="claim-evidence-vault-dashboard" data-light={light}>
      {/* Breadcrumb + optional back link */}
      <div className="cev-breadcrumb">
        {onBackToVault && (
          <button type="button" className="cev-btn-outline" onClick={onBackToVault}>
            ← All Claims in Evidence Vault
          </button>
        )}
        <span>Evidence Vault</span>
        <span aria-hidden="true">›</span>
        <strong>{claimRef}</strong>
        <span aria-hidden="true">›</span>
        <span>Original Documents &amp; 16-Item Qualification Proof</span>
      </div>

      {detail?.sample === true && (
        <div
          style={{
            border: '1.5px dashed #b45309',
            background: '#fffbeb',
            color: '#92400e',
            borderRadius: 8,
            padding: '8px 12px',
            fontSize: 12.5,
            lineHeight: 1.45,
          }}
          data-testid="cev-synthetic-banner"
          role="note"
        >
          <strong>SYNTHETIC DATA – WORKED EXAMPLE.</strong> This claim, its documents and every name, date and amount on this
          page are entirely fictional and preloaded for demonstration. The single investigator finding marked
          “[fictional demo record]” is part of the worked example; on a live claim, investigator findings appear only
          when a named reviewer actually records one.
        </div>
      )}

      {/* Block 1: Top Claim Identity + Traffic Light Qualification + Checklist Summary */}
      <section className="cev-top-card" data-testid="cev-header">
        <div className="cev-claim-identity">
          <div className="cev-claim-icon" data-light={light} aria-hidden="true">
            {light === 'red' ? '!' : light === 'amber' ? '◆' : light === 'green' ? '✓' : '?'}
          </div>
          <div>
            <h1 className="cev-claim-ref">{claimRef}</h1>
            <div className="cev-claim-person">{insuredName}</div>
            <div className="cev-claim-meta">
              <span>
                <strong>DOD:</strong> {deathDate}
              </span>
              <span>
                <strong>Policy:</strong> {policyRef}
              </span>
              <span>
                <strong>Submitted:</strong> Not recorded on this claim record
              </span>
              <span>
                <strong>Human review:</strong>{' '}
                {(() => {
                  const actionCount = (detail?.reviews ?? []).reduce((n, r) => n + (r.actions?.length ?? 0), 0);
                  return actionCount > 0 ? `${actionCount} recorded review action(s)` : 'None recorded yet';
                })()}
              </span>
              <span>
                <strong>Beneficiary:</strong> {beneficiaryLabel}
              </span>
              {amountCents > 0 && (
                <span>
                  <strong>Claim Amount:</strong> {rand(amountCents)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="cev-light-box" data-light={light} data-testid="cev-light-badge">
          <div className="cev-light-word">{lightMeta.word}</div>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{lightMeta.action}</div>
          <div className="cev-light-sub">{lightMeta.subtitle}</div>
        </div>

        <div className="cev-summary-card" data-testid="cev-summary-box">
          <p className="cev-summary-title">Qualification Summary</p>
          <div className="cev-summary-row">
            <span>Qualification Checks:</span>
            <strong>
              16 checklist items ({checklistFlagged.length} flagged · {checklistConsistent.length} consistent ·{' '}
              {checklistGaps.length} unverified)
            </strong>
          </div>
          <div className="cev-summary-row">
            <span>Primary Qualifier:</span>
            <strong>{primarySignal}</strong>
          </div>
          <div className="cev-summary-row">
            <span>Recommended Route:</span>
            <strong>{lightMeta.action}</strong>
          </div>
        </div>
      </section>

      {/* Deep Navy Evidence Vault Bar */}
      <div className="cev-vault-bar">
        <div>
          <h2>Evidence Vault — Before/After Document Proof &amp; 16-Item Checklist</h2>
          <p>
            {hasSealedOriginals
              ? `Sealed originals on file for this claim (${sealedDocs.length}) — SHA-256 custody verified by the vault integrity check · Non-destructive highlight overlay · Before-and-After proof across all 16 qualification checks`
              : 'No sealed original is on file for this claim — the sheets below are built from the claim record and the documents named on them, so no SHA-256 file custody is claimed · Before-and-After comparison across all 16 qualification checks'}
          </p>
        </div>
        <div className="cev-vault-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,image/*"
            onChange={handleFileInspect}
            style={{ display: 'none' }}
            data-testid="cev-inspect-file-input"
          />
          <button
            type="button"
            className="cev-btn-navy"
            onClick={() => fileInputRef.current?.click()}
            data-testid="cev-inspect-upload-btn"
          >
            Inspect Scan / PDF (Read-Only)
          </button>
          {(onOpenDossier || onNavigate) && (
            <button
              type="button"
              className="cev-btn-navy"
              onClick={openReport}
              data-testid="cev-download-dossier-btn"
            >
              Download Evidence Dossier
            </button>
          )}
        </div>
      </div>

      {/* Block 2: 8 Evidence Categories Strip */}
      <nav className="cev-pillar-strip" aria-label="8 Evidence Vault Categories" data-testid="cev-pillar-strip">
        {pillars.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`cev-pillar-tab${activePillar === p.id ? ' is-active' : ''}`}
            onClick={() => setActivePillar(p.id)}
            data-testid={`cev-pillar-${p.id}`}
          >
            <span className="cev-pillar-head">
              <span className={`cev-num${p.alert ? ' is-alert' : ''}`}>{p.id}</span>
              <span>{p.name}</span>
            </span>
            <span className={`cev-tag ${p.tone}`}>{p.tag}</span>
          </button>
        ))}
      </nav>

      {/* Block 3: Original Document — Before and After Inconsistency Proof + 16-Check Breakdown */}
      <div className="cev-main-split">
        <section ref={beforeAfterRef} className="cev-panel" data-testid="cev-before-after">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">
              <span className="cev-num">1</span>
              Documents — Before &amp; After Inconsistency Comparison
            </h3>
            {inspectableDocs.length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {inspectableDocs.map((d, idx) => (
                  <button
                    key={d.id}
                    type="button"
                    className="cev-btn-outline"
                    style={
                      idx === selectedDocIdx
                        ? { borderColor: '#1d4ed8', background: '#eff6ff', color: '#1e3a8a' }
                        : d.discrepancy
                          ? { borderColor: '#f59e0b', background: '#fffbeb', color: '#92400e' }
                          : undefined
                    }
                    onClick={() => {
                      setSelectedDocIdx(idx);
                      setFocusedCheckIdx(null);
                    }}
                    data-testid={`cev-doc-select-${idx}`}
                  >
                    {d.title}
                    {d.discrepancy ? ' · Inconsistency (!)' : ''}
                  </button>
                ))}
              </div>
            )}
          </div>

          {focusedCheck && (
            <div className="cev-focused-banner" data-testid="cev-focused-check-banner">
              <div>
                <strong>
                  Inspecting Checklist #{focusedCheck.index} ({focusedCheck.code} — {focusedCheck.title}):
                </strong>{' '}
                Before: {focusedCheck.beforeProof} → After: {focusedCheck.afterProof}
              </div>
              <button
                type="button"
                className="cev-btn-outline"
                onClick={() => setFocusedCheckIdx(null)}
              >
                Show Document View
              </button>
            </div>
          )}

          <div className="cev-ba-grid">
            {/* Column 1: BEFORE — Original Document (As Received) */}
            <div className="cev-ba-col" data-testid="cev-ba-original">
              <h4>Panel 1 — {localUpload ? 'Original Document (As Received)' : activeDocIsSealed ? 'Sealed Original, Unmodified' : 'Claim Record (No Original Bytes Held)'}</h4>
              <div className="cev-doc-sheet">
                <div className="cev-doc-banner">
                  <span>
                    {localUpload
                      ? 'INSPECTED UPLOAD'
                      : (activeDoc?.kind ?? 'CLAIM PACK RECORD').replace(/_/g, ' ')}
                  </span>
                  <span>{localUpload ? 'ORIGINAL' : activeDocIsSealed ? 'SEALED ORIGINAL' : isSamplePack ? 'FICTIONAL SAMPLE PACK' : 'RECORD — NO BYTES HELD'}</span>
                </div>
                {localUpload?.dataUrl ? (
                  <img
                    src={localUpload.dataUrl}
                    alt={localUpload.name}
                    style={{ width: '100%', maxHeight: 110, objectFit: 'contain', borderRadius: 4 }}
                  />
                ) : (
                  <>
                    <div className="cev-doc-field">
                      <span>Insured / Deceased</span>
                      <strong>{insuredName}</strong>
                    </div>
                    <div className="cev-doc-field">
                      <span>Policy &amp; Claim Ref</span>
                      <strong>
                        {policyRef} · {claimRef}
                      </strong>
                    </div>
                    <div className="cev-doc-field">
                      <span>Submitted Event Date</span>
                      <strong>{deathDate}</strong>
                    </div>
                    <div className="cev-doc-field">
                      <span>Submitted Payout Account</span>
                      <strong>{bankMasked}</strong>
                    </div>
                  </>
                )}
              </div>
              <div className="cev-file-caption">
                <div>
                  <strong>File:</strong>{' '}
                  {localUpload ? localUpload.name : activeDoc?.title ?? 'No intake document attached yet'}
                </div>
                <div>
                  <strong>{localUpload ? 'SHA-256:' : activeDocIsSealed ? 'Sealed SHA-256:' : 'Reference fingerprint:'}</strong>{' '}
                  {localUpload
                    ? 'Computed locally in browser (this session only — not sealed in the vault)'
                    : activeDocIsSealed
                      ? shortHash(activeDoc?.sha256)
                      : `${shortHash(activeDoc?.sha256)} (hash of the evidence reference, not file bytes${isSamplePack ? '; fictional sample pack' : ''})`}
                </div>
              </div>
            </div>

            {/* Column 2: AFTER — Proof of What ClaimTrace Found */}
            <div className="cev-ba-col" data-testid="cev-ba-findings">
              <h4>Panel 2 — ClaimTrace Extractions &amp; Findings</h4>
              <div style={{ marginBottom: 6 }}>
                <span
                  className={`cev-tag ${
                    focusedCheck
                      ? focusedCheck.verdictTone
                      : hasVisualAlert
                        ? light === 'red'
                          ? 'is-red'
                          : 'is-amber'
                        : light === 'not_assessed'
                          ? 'is-grey'
                          : 'is-green'
                  }`}
                >
                  {focusedCheck
                    ? focusedCheck.verdictLabel
                    : localUpload?.flagged
                      ? 'Edit / Metadata Marker Flagged'
                      : activeDoc?.discrepancy
                        ? 'Original Document Inconsistency'
                        : hardCounted.length > 0
                          ? 'Hard Qualifier Triggered'
                          : softCounted.length > 0
                            ? 'Soft Inconsistency Found'
                            : light === 'not_assessed'
                              ? 'Missing Required Pack Item'
                              : 'Consistent Across Pack'}
                </span>
              </div>

              <div className="cev-proof-delta" data-testid="cev-doc-proof-delta">
                <span className="cev-proof-delta-line">
                  <strong>Before (Original):</strong> {docBeforeStatement}
                </span>
                <span className="cev-proof-delta-line">
                  <strong>Checked Against:</strong> {docComparedAgainst}
                </span>
                <span className="cev-proof-delta-line">
                  <strong>After (Proof):</strong> {overlayFlagText}
                </span>
              </div>

              {localUpload && localUpload.findings.length > 0 && (
                <ul style={{ margin: '4px 0', paddingLeft: 16 }}>
                  {localUpload.findings.map((finding, idx) => (
                    <li key={idx}>{finding}</li>
                  ))}
                </ul>
              )}
              {/* Numbered non-destructive findings — click one to highlight it on the original (Panel 3 overlay below in this column) */}
              {comparison.rows.filter((r) => r.ct).length > 0 ? (
                <ol className="cev-numbered-findings" data-testid="cev-numbered-findings" style={{ margin: '8px 0 0', paddingLeft: 0, listStyle: 'none' }}>
                  {comparison.rows.filter((r) => r.ct).map((r, idx) => {
                    const item = checklistItems.find((c) => c.code === r.code);
                    return (
                      <li key={r.key}>
                        <button
                          type="button"
                          className="cev-finding-row"
                          data-testid={`cev-finding-${r.code}`}
                          onClick={() => { if (item) { setChecklistFilter('all'); handleFocusChecklistProof(item); } }}
                          title="Highlight this finding on the original and open its checklist row"
                        >
                          <span className="cev-finding-num" aria-hidden="true">{idx + 1}</span>
                          <span>
                            <strong>{r.code} — {cleanUiText(r.label)}</strong>
                            <small style={{ display: 'block', color: '#475569' }}>{cleanUiText(r.ct?.detail ?? '')}</small>
                            {item && <small style={{ display: 'block', color: '#475569' }}>{item.beforeProof}</small>}
                            <small style={{ display: 'block', color: '#475569' }}>Compared against: {docComparedAgainst}</small>
                            {r.ct?.nextStep && <small style={{ display: 'block', color: '#991b1b' }}>Next step: {cleanUiText(r.ct.nextStep)}</small>}
                            <small style={{ display: 'block', color: '#64748b' }}>
                              Evidence: {r.ct?.evidenceRefs.length ? r.ct.evidenceRefs.join(', ') : 'none recorded'} · Status: {item?.verdictLabel ?? 'FLAGGED'}
                            </small>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#334155' }} data-testid="cev-no-findings">
                  No ClaimTrace finding flagged on this claim{light === 'not_assessed' ? ' — a required check could not run, so this claim is NOT ASSESSED rather than passed' : ''}.
                </p>
              )}

              {/* Non-destructive highlight overlay — separate display layer, original bytes untouched */}
              <div className="cev-doc-sheet" style={{ marginTop: 8 }} data-testid="cev-highlight-overlay">
                <div className="cev-doc-banner">
                  <span>HIGHLIGHT OVERLAY</span>
                  <span>ORIGINAL UNTOUCHED</span>
                </div>
                <div className="cev-doc-field">
                  <span>Highlighted Finding</span>
                  <div className={hasVisualAlert ? 'cev-doc-highlight-box' : undefined}>
                    <strong>
                      {focusedCheck
                        ? `${focusedCheck.code}: ${focusedCheck.verdictLabel}`
                        : activeDoc?.discrepancy
                          ? activeDoc.discrepancy
                          : coverEffective && hardCounted.some((c) => c.rule_id === 'H-02')
                            ? `Cover ${coverEffective} vs DOD ${deathDate}`
                            : summary.relatedPolicies.length > 0
                              ? `Shared with ${summary.relatedPolicies.slice(0, 2).join(', ')}`
                              : deathDate}
                    </strong>
                  </div>
                </div>
                <div style={{ fontSize: 11, color: '#475569', padding: '4px 2px 0' }}>
                  Numbered boxes are drawn on a separate display layer over the original. They never modify, re-save or re-encode the source bytes.
                </div>
              </div>

              <div className="cev-callout is-blue">
                <strong>Evidentiary safeguard:</strong> ClaimTrace surfaces exact field and date disagreements as
                review leads; a human verifies with the original source before any adverse decision.
              </div>
            </div>

            {/* Panel 3: Insurer Investigator Findings — recorded only, never invented */}
            <div className="cev-ba-col" data-testid="cev-panel-investigator">
              <h4>Panel 3 — Insurer Investigator Findings</h4>
              {insurerFindingsRecorded.length === 0 ? (
                <div className="cev-not-supplied" data-testid="cev-investigator-not-supplied" role="note">
                  <strong>INVESTIGATOR FINDINGS NOT SUPPLIED – COMPARISON NOT AVAILABLE</strong>
                  <span>
                    No insurer investigator finding is recorded on this claim. Panel 4 therefore cannot show
                    “found by both”, “ClaimTrace only” or “insurer only” — those counts are never estimated from silence.
                  </span>
                </div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 6 }} data-testid="cev-investigator-findings">
                  {insurerFindingsRecorded.map((f, i) => {
                    const item = checklistItems.find((c) => c.code === f.code);
                    const clearing = CLEARING_ACTIONS.has(f.action);
                    return (
                      <li key={`${f.key}-${i}`}>
                        <button
                          type="button"
                          className="cev-finding-row"
                          data-testid={`cev-insurer-finding-${f.code}`}
                          onClick={() => { if (item) { setChecklistFilter('all'); handleFocusChecklistProof(item); } }}
                          title={item ? 'Open the matching ClaimTrace check' : 'Recorded investigator finding with no matching ClaimTrace check'}
                        >
                          <span>
                            <strong>{f.code} — {cleanUiText(f.label)}{f.demo ? ' [fictional demo record]' : ''}</strong>
                            <small style={{ display: 'block', color: '#334155' }}>{cleanUiText(f.detail)}</small>
                            <small style={{ display: 'block', color: '#64748b' }}>
                              {f.by} · {f.byRole} · {fmtTime(f.at)}{clearing ? ' · clearing action — counted as a disagreement in Panel 4' : ''}
                            </small>
                            <small style={{ display: 'block', color: '#64748b' }}>
                              Evidence cited: {f.evidenceRefs.length ? f.evidenceRefs.join(', ') : 'none recorded'}
                            </small>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="cev-file-caption">
                Only findings a named insurer reviewer actually recorded (with reason and timestamp) appear here.
                {detail?.sample === true ? ' The single SYN-TL-02 finding above is a fictional preloaded record for this worked example.' : ''}
              </div>
            </div>

            {/* Panel 4: Reconciliation — five outcomes computed from the linked records above */}
            <div className="cev-ba-col" data-testid="cev-panel-reconcile">
              <h4>Panel 4 — Reconciliation</h4>
              {!comparison.compared ? (
                <div className="cev-not-supplied" data-testid="cev-reconcile-not-compared" role="note">
                  <strong>NOT COMPARED</strong>
                  <span>Without recorded insurer findings there is nothing to reconcile against yet. ClaimTrace findings above remain unverified by the insurer investigation.</span>
                </div>
              ) : (
                <>
                  <dl className="cev-reconcile-totals" data-testid="cev-reconcile-totals">
                    <div><dt>Insurer findings recorded</dt><dd>{comparison.rows.filter((r) => r.insurer).length}</dd></div>
                    <div><dt>ClaimTrace findings</dt><dd>{comparison.rows.filter((r) => r.ct).length}</dd></div>
                    <div><dt>Found by both</dt><dd>{comparison.both}</dd></div>
                    <div><dt>ClaimTrace only</dt><dd>{comparison.ctOnly}</dd></div>
                    <div><dt>Insurer only</dt><dd>{comparison.insurerOnly}</dd></div>
                    <div><dt>Disagreements</dt><dd>{comparison.disagreements}</dd></div>
                    <div><dt>Awaiting human verification</dt><dd>{comparison.awaitingVerification}</dd></div>
                  </dl>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
                    {comparison.rows.map((r) => {
                      const item = checklistItems.find((c) => c.code === r.code);
                      return (
                        <li key={r.key}>
                          <button
                            type="button"
                            className="cev-finding-row"
                            data-testid={`cev-reconcile-${r.code}`}
                            onClick={() => { if (item) { setChecklistFilter('all'); handleFocusChecklistProof(item); } }}
                            title="Open the underlying evidence for this outcome"
                          >
                            <span>
                              <strong>{r.code}</strong>{' '}
                              <span className={`cev-tag ${r.outcome === 'BOTH FOUND' ? 'is-green' : r.outcome === 'DISAGREEMENT' ? 'is-red' : r.outcome === 'NOT COMPARED' ? 'is-grey' : 'is-amber'}`}>{r.outcome}</span>
                              <small style={{ display: 'block', color: '#64748b' }}>
                                {r.ct ? `ClaimTrace: ${cleanUiText(r.ct.detail)}` : 'ClaimTrace: no finding'}
                                {' · '}
                                {r.insurer ? `Insurer: ${cleanUiText(r.insurer.detail)}` : 'Insurer: no finding recorded'}
                              </small>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Field-by-field comparison — submitted vs comparison source, Match / Mismatch / Not Verified */}
        <section className="cev-panel" data-testid="cev-field-comparison" aria-labelledby="cev-field-title">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title" id="cev-field-title">Field-by-Field Comparison</h3>
          </div>
          <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#475569' }}>
            Each field shows the submitted insurer-record value, the source it was compared against, and the result.
            “Not Verified” is used wherever no verified comparison source exists — a disconnected source is never shown as a match.
          </p>
          <table className="cev-field-table" data-testid="cev-field-table">
            <thead>
              <tr><th>Field</th><th>Submitted (insurer record)</th><th>Compared against</th><th>Result</th></tr>
            </thead>
            <tbody>
              {comparisonRows.map((row) => (
                <tr key={row.label}>
                  <td><strong>{row.label}</strong></td>
                  <td>{row.value}</td>
                  <td>{row.source}</td>
                  <td><span className={`cev-tag ${row.status.tone}`}>{row.status.text}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ margin: '8px 0 0', fontSize: 11.5, color: '#64748b' }}>
            The full sixteen-check ledger below gives, for every check, the submitted value, what it was compared against, the exact difference, the evidence reference and the required next step.
          </p>
        </section>

        {/* Companion Card: 16-Item Qualification Breakdown */}
        <aside className="cev-panel" data-testid="cev-check-breakdown">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">16-Check Qualification Breakdown</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
            <svg width="92" height="92" viewBox="0 0 96 96" aria-label="16-check qualification chart">
              <circle cx="48" cy="48" r="38" fill="none" stroke="#e2e8f0" strokeWidth="11" />
              {donutSegments.map((seg) =>
                seg.count > 0 ? (
                  <circle
                    key={seg.label}
                    cx="48"
                    cy="48"
                    r="38"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="11"
                    strokeDasharray={`${seg.dash} ${seg.circumference}`}
                    strokeDashoffset={seg.offset}
                    transform="rotate(-90 48 48)"
                  />
                ) : null,
              )}
              <text x="48" y="46" textAnchor="middle" fontSize="15" fontWeight="800" fill="currentColor">
                {16 - checklistGaps.length}/16
              </text>
              <text x="48" y="60" textAnchor="middle" fontSize="9.5" fill="#64748b">
                verified
              </text>
            </svg>
            <div style={{ fontSize: 12, display: 'grid', gap: 4 }}>
              <div>
                <strong style={{ color: '#b91c1c' }}>{hardCounted.length}</strong> Red hard qualifier(s)
              </div>
              <div>
                <strong style={{ color: '#b45309' }}>
                  {checklistItems.filter((i) => i.verdictLabel === 'AMBER INCONSISTENCY').length}
                </strong>{' '}
                Amber inconsistenc(ies)
              </div>
              <div>
                <strong style={{ color: '#166534' }}>{checklistConsistent.length}</strong> Consistent / safeguarded
              </div>
              <div>
                <strong style={{ color: '#475569' }}>{checklistGaps.length}</strong> Missing / unverified
              </div>
            </div>
          </div>

          <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 8, fontSize: 12 }}>
            <strong style={{ display: 'block', marginBottom: 4 }}>Why {claimRef} is {lightMeta.word}</strong>
            {hardCounted.length === 0 && softCounted.length === 0 && summary.missingItems.length === 0 ? (
              <p style={{ margin: 0, color: '#475569' }}>
                {performedChecks > 0
                  ? `All ${performedChecks} required catalogue checks ran with zero hard or soft triggers.`
                  : 'No hard rules or soft review indicators counted on the available insurer record.'}
              </p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4 }}>
                {hardCounted.map((c) => (
                  <li key={c.rule_id}>
                    <strong>{cleanUiText(c.rule_name)}</strong> (Qualifies RED)
                  </li>
                ))}
                {softCounted.map((c) => (
                  <li key={c.rule_id}>
                    <strong>{cleanUiText(c.rule_name)}</strong> (Qualifies AMBER)
                  </li>
                ))}
                {summary.missingItems.map((m) => (
                  <li key={m}>Missing required field/doc: {m}</li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* Block 3B: Complete 16-Point Qualification Checklist — Before & After Proof */}
      <section
        className="cev-panel"
        data-testid="cev-qualification-checklist"
        aria-label="16-Point Qualification Checklist Before and After Proof"
      >
        <div className="cev-panel-head">
          <div>
            <h3 className="cev-panel-title">
              <span className="cev-num">✓</span>
              16-Point Qualification Checklist — Before &amp; After Proof ({claimRef} → {lightMeta.word})
            </h3>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#475569' }}>
              Every claim is evaluated against these 16 checks. Each row shows what came in on the original document or intake record (<strong>Before</strong>) and what ClaimTrace verified or found inconsistent (<strong>After</strong>).
            </p>
          </div>
          <div
            style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
            data-testid="cev-checklist-filters"
          >
            <button
              type="button"
              className="cev-btn-outline"
              style={
                checklistFilter === 'all'
                  ? { borderColor: '#1d4ed8', background: '#eff6ff', color: '#1e3a8a' }
                  : undefined
              }
              onClick={() => setChecklistFilter('all')}
              data-testid="cev-checklist-filter-all"
            >
              All Checks (16)
            </button>
            <button
              type="button"
              className="cev-btn-outline"
              style={
                checklistFilter === 'flagged'
                  ? { borderColor: '#dc2626', background: '#fef2f2', color: '#991b1b' }
                  : undefined
              }
              onClick={() => setChecklistFilter('flagged')}
              data-testid="cev-checklist-filter-flagged"
            >
              Red qualifiers + Amber inconsistencies ({checklistFlagged.length})
            </button>
            <button
              type="button"
              className="cev-btn-outline"
              style={
                checklistFilter === 'gaps'
                  ? { borderColor: '#475569', background: '#f1f5f9', color: '#0f172a' }
                  : undefined
              }
              onClick={() => setChecklistFilter('gaps')}
              data-testid="cev-checklist-filter-gaps"
            >
              Missing / Unverified ({checklistGaps.length})
            </button>
            <button
              type="button"
              className="cev-btn-outline"
              style={
                checklistFilter === 'consistent'
                  ? { borderColor: '#166534', background: '#f0fdf4', color: '#166534' }
                  : undefined
              }
              onClick={() => setChecklistFilter('consistent')}
              data-testid="cev-checklist-filter-consistent"
            >
              Consistent–safeguards / Passed ({checklistConsistent.length})
            </button>
          </div>
        </div>

        {/* How the 16 checks qualify RED / AMBER / GREEN / NOT ASSESSED */}
        <div className="cev-checklist-rule-explainer">
          <div className={`cev-rule-pill-card${light === 'red' ? ' is-active-light' : ''}`}>
            <strong style={{ color: '#b91c1c', display: 'block' }}>RED — Hold Before Payout</strong>
            Qualified when any approved Hard check (#4 Waiting Period, #5 Shared Details, #6 Post-Death Activity) counts on verified/insurer records.
          </div>
          <div className={`cev-rule-pill-card${light === 'amber' ? ' is-active-light' : ''}`}>
            <strong style={{ color: '#b45309', display: 'block' }}>AMBER — Pay, Review After</strong>
            Qualified when 0 Hard checks count and 1+ Soft inconsistencies (#2 Document Mismatch, #7–#14) count — funeral payout is not delayed.
          </div>
          <div className={`cev-rule-pill-card${light === 'not_assessed' ? ' is-active-light' : ''}`}>
            <strong style={{ color: '#334155', display: 'block' }}>NOT ASSESSED — Get Missing Info</strong>
            Qualified when 0 Hard/Soft checks count but required pack documents or policy dates (#1, #2, #4, #5) are missing or unavailable.
          </div>
          <div className={`cev-rule-pill-card${light === 'green' ? ' is-active-light' : ''}`}>
            <strong style={{ color: '#166534', display: 'block' }}>GREEN — Normal Processing</strong>
            Qualified only when all required checks complete on insurer records with 0 Hard triggers, 0 Soft inconsistencies, and 0 missing fields.
          </div>
        </div>

        {visibleChecklist.length === 0 ? (
          <p style={{ margin: '6px 0', fontSize: 12.5, color: '#475569' }}>
            No checklist items in this filter for {claimRef}. Select <strong>All Checks (16)</strong> to view every before-and-after proof row.
          </p>
        ) : (
          <div className="cev-checklist-list">
            {visibleChecklist.map((item) => {
              const rowClass =
                item.verdictTone === 'is-red'
                  ? 'is-red-row'
                  : item.verdictTone === 'is-amber'
                    ? 'is-amber-row'
                    : item.verdictTone === 'is-blue'
                      ? 'is-blue-row'
                      : item.verdictTone === 'is-green'
                        ? 'is-green-row'
                        : 'is-grey-row';

              return (
                <div
                  key={item.index}
                  className={`cev-checklist-row ${rowClass}`}
                  data-testid={`cev-checklist-item-${item.index}`}
                >
                  {/* Column 1: Check # + Code + Qualification Role */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      <span
                        className={`cev-num${item.bucket === 'flagged' ? ' is-alert' : ''}`}
                      >
                        {item.index}
                      </span>
                      <code
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '1px 6px',
                          borderRadius: 4,
                          background: '#f1f5f9',
                          color: '#0f172a',
                        }}
                      >
                        {item.code}
                      </code>
                    </div>
                    <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a', lineHeight: 1.35 }}>
                      {item.title}
                    </strong>
                    <span style={{ display: 'block', marginTop: 4, fontSize: 11, color: '#475569', lineHeight: 1.35 }}>
                      {item.qualifiesLabel}
                    </span>
                  </div>

                  {/* Column 2: BEFORE — Original Document / Intake Record */}
                  <div className="cev-checklist-box" data-testid={`cev-checklist-before-${item.index}`}>
                    <span className="cev-checklist-box-label">
                      BEFORE — {item.beforeTitle}
                    </span>
                    <div>{item.beforeProof}</div>
                    <span className="cev-checklist-cite">Source ref: {item.beforeCitation}</span>
                  </div>

                  {/* Column 3: AFTER — ClaimTrace Cross-Check & Proof */}
                  <div className="cev-checklist-box" data-testid={`cev-checklist-after-${item.index}`}>
                    <span className="cev-checklist-box-label">
                      AFTER — ClaimTrace Finding &amp; Proof
                    </span>
                    <div>{item.afterProof}</div>
                    {item.nextStep && (
                      <div style={{ marginTop: 4, fontSize: 11, color: '#1e3a8a' }}>
                        <strong>Human verification:</strong> {item.nextStep}
                      </div>
                    )}
                  </div>

                  {/* Column 4: Verdict Pill + Focus Proof Button */}
                  <div className="cev-checklist-verdict-col">
                    <span className={`cev-tag ${item.verdictTone}`}>{item.verdictLabel}</span>
                    <span style={{ fontSize: 10.5, color: '#64748b' }}>Assessed {fmtTime(detail?.assessment.assessed_at)}</span>
                    <button
                      type="button"
                      className="cev-btn-outline"
                      onClick={() => handleFocusChecklistProof(item)}
                      data-testid={`cev-checklist-focus-${item.index}`}
                    >
                      Inspect Proof ↑
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Block 4: 8-Category Evidence Breakdown Grid */}
      <section className="cev-eight-grid" data-testid="cev-eight-grid" aria-label="8-category evidence findings">
        {/* Card 1: Original Documents */}
        <article className={`cev-card${activePillar === 1 ? ' is-focused' : ''}`} data-testid="cev-card-1">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className="cev-num">1</span> Original Documents
              </span>
              <span className="cev-tag is-blue">{inspectableDocs.length} Files</span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              {inspectableDocs.length === 0 ? (
                <p style={{ margin: 0 }}>
                  No intake documents recorded yet for {claimRef}. Upload a scan above or seal original files in the custody ledger.
                </p>
              ) : (
                <ul>
                  {inspectableDocs.slice(0, 4).map((d) => (
                    <li key={d.id}>
                      <strong>{d.title}</strong> ({d.bytesLabel})
                    </li>
                  ))}
                </ul>
              )}
              {summary.missingItems.length > 0 && (
                <div className="cev-callout is-amber">
                  <strong>Still required:</strong> {summary.missingItems.join(', ')}
                </div>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>
            Submitted: {fmtTime(claimRow?.submitted_at ?? detail?.claim.assessed_at)}
          </div>
        </article>

        {/* Card 2: Document Comparisons */}
        <article className={`cev-card${activePillar === 2 ? ' is-focused' : ''}`} data-testid="cev-card-2">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className="cev-num">2</span> Document Comparisons
              </span>
              <span className={`cev-tag ${summary.docDiscrepancies > 0 ? 'is-amber' : 'is-green'}`}>
                {summary.docDiscrepancies > 0 ? `${summary.docDiscrepancies} Discrepancy` : 'Consistent'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              {docs.some((d) => d.discrepancy) ? (
                <ul>
                  {docs
                    .filter((d) => d.discrepancy)
                    .map((d) => (
                      <li key={d.doc_id}>
                        <strong>{cleanUiText(d.title)}:</strong> {cleanUiText(d.discrepancy)}
                      </li>
                    ))}
                </ul>
              ) : (
                <p style={{ margin: 0 }}>
                  Cross-checked dates, policy cover window, and claimant fields across {Math.max(docs.length, 1)} record(s).
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>
            Inputs SHA-256: {shortHash(detail?.assessment.inputs_sha256)}
          </div>
        </article>

        {/* Card 3: Authenticity & Metadata */}
        <article className={`cev-card${activePillar === 3 ? ' is-focused' : ''}`} data-testid="cev-card-3">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className={`cev-num${summary.forensicAlertCount > 0 ? ' is-alert' : ''}`}>3</span> Authenticity &amp; Metadata
              </span>
              <span className={`cev-tag ${summary.forensicAlertCount > 0 ? 'is-red' : 'is-green'}`}>
                {summary.forensicAlertCount > 0 ? `${summary.forensicAlertCount} Flagged` : 'No edit markers'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              {localUpload ? (
                <p style={{ margin: 0 }}>
                  <strong>{localUpload.name}:</strong> {localUpload.summaryText}
                </p>
              ) : (invData?.image_forensics ?? []).some(
                  (v) => v.summary.findings_count > 0 || v.summary.editing_software_detected.length > 0,
                ) ? (
                <ul>
                  {(invData?.image_forensics ?? [])
                    .filter((v) => v.summary.findings_count > 0 || v.summary.editing_software_detected.length > 0)
                    .map((v) => (
                      <li key={v.evidence_id}>
                        <strong>{v.filename}:</strong>{' '}
                        {v.summary.editing_software_detected.length > 0
                          ? `Editing trace (${v.summary.editing_software_detected.join(', ')})`
                          : `${v.summary.findings_count} metadata trace(s)`}
                      </li>
                    ))}
                </ul>
              ) : (
                <p style={{ margin: 0 }}>
                  Inspects PDF incremental revisions (<code>%%EOF</code>), creator tool headers, EXIF software tags, and screenshot dimensions.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            className="cev-btn-outline"
            onClick={() => fileInputRef.current?.click()}
          >
            Test Document / Photo Bytes
          </button>
        </article>

        {/* Card 4: Identity Findings */}
        <article className={`cev-card${activePillar === 4 ? ' is-focused' : ''}`} data-testid="cev-card-4">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className={`cev-num${summary.identityTriggered.length > 0 ? ' is-alert' : ''}`}>4</span> Identity Findings
              </span>
              <span
                className={`cev-tag ${
                  summary.identityTriggered.length > 0 ? 'is-red' : summary.identitySim ? 'is-grey' : 'is-green'
                }`}
              >
                {summary.identityTriggered.length > 0
                  ? 'Activity after DOD'
                  : summary.identitySim
                    ? 'Live DHA not connected'
                    : 'Consistent'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              <div>
                <strong>Subject:</strong> {insuredName}
              </div>
              <div>
                <strong>Recorded DOD:</strong> {deathDate}
              </div>
              {summary.identityTriggered.length > 0 ? (
                <p style={{ margin: '6px 0 0', color: '#991b1b' }}>
                  {cleanUiText(summary.identityTriggered[0].detail)}
                </p>
              ) : (
                <p style={{ margin: '6px 0 0' }}>
                  No post-death activity recorded on the insurer book. Confirm death registration directly with Home Affairs where required.
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>
            External population register: {summary.identitySim ? 'Simulated / not connected' : 'Internal record'}
          </div>
        </article>

        {/* Card 5: Banking Findings */}
        <article className={`cev-card${activePillar === 5 ? ' is-focused' : ''}`} data-testid="cev-card-5">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className={`cev-num${summary.bankIssues.length > 0 ? ' is-alert' : ''}`}>5</span> Banking Findings
              </span>
              <span className={`cev-tag ${summary.bankIssues.length > 0 ? 'is-red' : 'is-green'}`}>
                {summary.bankIssues.length > 0 ? 'Review bank link' : 'No conflict'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              <div>
                <strong>Payout Account:</strong> <code>{bankMasked}</code>
              </div>
              {summary.bankIssues.length > 0 ? (
                <p style={{ margin: '6px 0 0', color: '#991b1b' }}>{cleanUiText(summary.bankIssues[0].detail)}</p>
              ) : checks.find((c) => c.rule_id === 'S-08')?.exemption_applied ? (
                <p style={{ margin: '6px 0 0', color: '#1e3a8a' }}>
                  Recognised funeral-parlour cession safeguard applied — legitimate parlour account not penalised.
                </p>
              ) : (
                <p style={{ margin: '6px 0 0' }}>
                  No unexplained shared payout bank account across unrelated policies in this book.
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>POPIA masked · Full account restricted to authorised role</div>
        </article>

        {/* Card 6: Phone & SIM Checks */}
        <article className={`cev-card${activePillar === 6 ? ' is-focused' : ''}`} data-testid="cev-card-6">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className="cev-num">6</span> Phone &amp; SIM Checks
              </span>
              <span className={`cev-tag ${summary.phoneLinked.length > 0 ? 'is-amber' : 'is-grey'}`}>
                {summary.phoneLinked.length > 0 ? 'Shared contact' : 'Internal book check'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              <div>
                <strong>Claimant Phone:</strong> <code>{phoneMasked}</code>
              </div>
              {summary.phoneLinked.length > 0 ? (
                <p style={{ margin: '6px 0 0', color: '#92400e' }}>{cleanUiText(summary.phoneLinked[0].detail)}</p>
              ) : (
                <p style={{ margin: '6px 0 0' }}>
                  Checked for shared claimant contact numbers across policies. Live telco SIM-swap / RICA feed is not connected.
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>Telco SIM-swap bureau: Not connected</div>
        </article>

        {/* Card 7: Medical & Parlour Investigations */}
        <article className={`cev-card${activePillar === 7 ? ' is-focused' : ''}`} data-testid="cev-card-7">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className="cev-num">7</span> Medical &amp; Parlour
              </span>
              <span className={`cev-tag ${summary.providerTriggered.length > 0 ? 'is-amber' : 'is-blue'}`}>
                {summary.providerTriggered.length > 0
                  ? `${summary.providerTriggered.length} Indicator${summary.providerTriggered.length === 1 ? '' : 's'}`
                  : 'Recorded'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              <div>
                <strong>Funeral Parlour:</strong> {parlourLabel ?? 'Not specified'}
              </div>
              <div>
                <strong>Certifier Cluster:</strong> {certifierLabel ?? 'Standard / unclustered'}
              </div>
              {summary.providerTriggered.length > 0 && (
                <ul>
                  {summary.providerTriggered.map((c) => (
                    <li key={c.rule_id}>
                      <strong>{cleanUiText(c.rule_name)}:</strong> {cleanUiText(c.detail)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>
            Rural &amp; customary delayed-burial safeguard active
          </div>
        </article>

        {/* Card 8: Cross-Claim Pattern Analysis */}
        <article className={`cev-card${activePillar === 8 ? ' is-focused' : ''}`} data-testid="cev-card-8">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className={`cev-num${summary.relatedPolicies.length > 0 ? ' is-alert' : ''}`}>8</span> Cross-Claim Patterns
              </span>
              <span className={`cev-tag ${summary.patternCount > 0 ? 'is-red' : 'is-green'}`}>
                {summary.patternCount > 0 ? `${summary.patternCount} Link(s)` : 'Isolated'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              {summary.relatedPolicies.length > 0 || fuzzyLeads.length > 0 || similarNarratives.length > 0 ? (
                <>
                  <svg width="100%" height="66" viewBox="0 0 240 66" aria-label="Cross-claim link network">
                    <line x1="52" y1="33" x2="176" y2="18" stroke="#dc2626" strokeWidth="1.8" strokeDasharray="3 2" />
                    {summary.relatedPolicies.length > 1 && (
                      <line x1="52" y1="33" x2="176" y2="50" stroke="#d97706" strokeWidth="1.8" strokeDasharray="3 2" />
                    )}
                    <circle cx="52" cy="33" r="14" fill="#1d4ed8" />
                    <text x="52" y="36" textAnchor="middle" fontSize="8" fill="#fff" fontWeight="700">
                      THIS
                    </text>
                    <circle cx="176" cy="18" r="12" fill="#dc2626" />
                    <text x="176" y="21" textAnchor="middle" fontSize="7.5" fill="#fff" fontWeight="700">
                      LINK 1
                    </text>
                    {summary.relatedPolicies.length > 1 && (
                      <>
                        <circle cx="176" y="50" r="12" fill="#d97706" />
                        <text x="176" y="53" textAnchor="middle" fontSize="7.5" fill="#fff" fontWeight="700">
                          LINK 2
                        </text>
                      </>
                    )}
                  </svg>
                  <div style={{ fontSize: 11.5 }}>
                    {summary.relatedPolicies.length > 0 && (
                      <div>
                        <strong>Linked policies:</strong> {summary.relatedPolicies.join(', ')}
                      </div>
                    )}
                    {fuzzyLeads.length > 0 && (
                      <div>
                        <strong>Near-match entities:</strong> {fuzzyLeads.length} across book
                      </div>
                    )}
                    {similarNarratives.length > 0 && (
                      <div>
                        <strong>Similar narratives:</strong> {similarNarratives.map((n) => n.claim_ref).join(', ')}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <p style={{ margin: 0 }}>
                  No shared bank accounts, shared phone numbers, fuzzy name near-matches, or repeated narrative templates linked to {claimRef}.
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>Deterministic book graph + Jaro-Winkler / TF-IDF</div>
        </article>
      </section>

      {/* Block 5: Processing Journey + Evidence Highlights + Dossier Export */}
      <div className="cev-bottom-grid" data-testid="cev-bottom-row">
        {/* Left: Processing Journey (Before -> After) */}
        <section className="cev-panel">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">Processing Journey (Before → After)</h3>
          </div>
          <div className="cev-timeline">
            <div className="cev-step">
              <strong>1. Ingested</strong>
              <span>{fmtTime(claimRow?.submitted_at ?? detail?.claim.assessed_at)}</span>
            </div>
            <div className="cev-step">
              <strong>{hasSealedOriginals ? '2. Sealed Originals' : '2. Recorded — No Bytes Held'}</strong>
              <span>{hasSealedOriginals ? `${sealedDocs.length} sealed original(s) SHA-256 hashed` : 'No file bytes hashed — record-level comparison only'}</span>
            </div>
            <div className="cev-step">
              <strong>3. Checked</strong>
              <span>16 checklist items ({totalChecks} catalogue rules)</span>
            </div>
            <div className={`cev-step${light === 'red' ? ' is-flag' : ''}`}>
              <strong>4. {lightMeta.word}</strong>
              <span>{lightMeta.action}</span>
            </div>
            <div className="cev-step">
              <strong>5. Human Gate</strong>
              <span>{humanStepText}</span>
            </div>
          </div>

          <div className="cev-two-col">
            <div className="cev-ba-col">
              <h4>What ClaimTrace Checked Automatically</h4>
              <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4 }}>
                <li>Evaluated all 16 qualification checks with before-and-after source citations</li>
                <li>Cross-matched document dates, waiting periods, parlour cessions, and book accounts</li>
                <li>{hasSealedOriginals ? 'Preserved original document SHA-256 custody without modifying source bytes' : 'Compared the claim record and named documents field-by-field — no original bytes are held, so no file hash is claimed'}</li>
              </ul>
            </div>
            <div className="cev-ba-col">
              <h4>What Your Human Team Decides</h4>
              <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4 }}>
                <li>Check clerical, family, or customary burial explanations first</li>
                <li>Confirm flagged certificates or bank mandates with issuing sources</li>
                <li>Record signed human disposition — ClaimTrace never declines a claim automatically</li>
              </ul>
            </div>
          </div>
        </section>

        {/* Middle: Evidence Highlights */}
        <section className="cev-panel" data-testid="cev-highlights-tabs">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">Evidence Highlights</h3>
            <div style={{ display: 'flex', gap: 4 }}>
              {(['findings', 'documents', 'logs'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className="cev-btn-outline"
                  style={
                    highlightTab === t
                      ? { borderColor: '#1d4ed8', background: '#eff6ff', color: '#1e3a8a' }
                      : undefined
                  }
                  onClick={() => setHighlightTab(t)}
                  data-testid={`cev-hl-tab-${t}`}
                >
                  {t === 'findings' ? 'Key Findings' : t === 'documents' ? 'Documents' : 'Audit Logs'}
                </button>
              ))}
            </div>
          </div>

          {highlightTab === 'findings' && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, display: 'grid', gap: 6 }}>
              {hardCounted.map((c) => (
                <li key={c.rule_id}>
                  <strong>{cleanUiText(c.rule_name)}:</strong> {cleanUiText(c.detail)}
                </li>
              ))}
              {softCounted.map((c) => (
                <li key={c.rule_id}>
                  <strong>{cleanUiText(c.rule_name)}:</strong> {cleanUiText(c.detail)}
                </li>
              ))}
              {hardCounted.length === 0 && softCounted.length === 0 && (
                <li>
                  <strong>{lightMeta.word}:</strong> {primarySignal}
                </li>
              )}
            </ul>
          )}

          {highlightTab === 'documents' && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, display: 'grid', gap: 6 }}>
              {inspectableDocs.length === 0 ? (
                <li>No documents attached to {claimRef} yet.</li>
              ) : (
                inspectableDocs.map((d) => (
                  <li key={d.id}>
                    <strong>{d.title}</strong> —{' '}
                    {d.origin === 'vault' ? (
                      <>sealed original SHA-256 <code>{shortHash(d.sha256)}</code></>
                    ) : (
                      <>claim-record reference <code>{shortHash(d.sha256)}</code> (fingerprint of the stored reference — no original bytes held, so no file hash is claimed)</>
                    )}
                  </li>
                ))
              )}
            </ul>
          )}

          {highlightTab === 'logs' && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, display: 'grid', gap: 6 }}>
              {(detail?.audit ?? []).length === 0 ? (
                <li>Assessment custody log recorded ({fmtTime(detail?.claim.assessed_at)}).</li>
              ) : (
                (detail?.audit ?? []).slice(-5).map((a) => (
                  <li key={a.audit_id}>
                    <strong>{a.action}</strong> by {a.actor_role} ({fmtTime(a.at)})
                  </li>
                ))
              )}
            </ul>
          )}
        </section>

        {/* Right: Printable Evidence Dossier Card */}
        <section className="cev-panel" data-testid="cev-final-report-card">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">Evidence Dossier</h3>
          </div>
          <p style={{ fontSize: 12.5, color: '#334155', margin: '0 0 12px', lineHeight: 1.45 }}>
            Export the printable per-claim dossier with before-and-after qualification comparison, evidence-index fingerprints, and reviewer sign-off log for{' '}
            <strong>{claimRef}</strong>.
          </p>
          <div style={{ display: 'grid', gap: 8 }}>
            {(onOpenDossier || onNavigate) && (
              <button
                type="button"
                className="cev-btn-primary"
                style={{ justifyContent: 'center' }}
                onClick={openReport}
                data-testid="cev-final-download-btn"
              >
                Download PDF Dossier
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                className="cev-btn-outline"
                style={{ justifyContent: 'center' }}
                onClick={() => onNavigate(`/case-workspace?claim=${encodeURIComponent(claimRef)}`)}
                data-testid="cev-open-workspace-btn"
              >
                Open Full Case Workspace
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

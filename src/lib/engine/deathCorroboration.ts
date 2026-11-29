// P1-3 (Test 3): death corroboration engine. Corroboration needs at least
// two INDEPENDENT evidence groups. Conflicts never produce a verdict - they
// create a human-review task with innocent explanations. The engine never
// says "fake death"; unknown is a data gap.

export type EvidenceGroup = 'medical' | 'mortuary' | 'police' | 'community' | 'financial' | 'telecom';

export interface DeathEvidence {
  evidence_id: string;
  group: EvidenceGroup;
  source: string; // e.g. 'treating-doctor-letter', 'mortuary-register'
  description: string;
  // Correlation keys used only inside the tenant's own records:
  death_certificate_hash?: string;
  doctor_signature_id?: string;
  mortuary_id?: string;
}

export interface ClaimContext {
  claim_id: string;
  deceased_person_id: string;
  date_of_death?: string;
  // Other claims in the same tenant, for cross-claim duplicate checks.
  other_claims: Array<{ claim_id: string; deceased_person_id: string }>;
  // Post-death activity observed on the deceased's accounts (sample feeds).
  post_death_activity: Array<{ kind: 'phone' | 'bank' | 'policy'; description: string; at: string }>;
}

export interface CorroborationConflict {
  kind: 'post_death_activity' | 'duplicate_death_claim' | 'shared_death_certificate' | 'shared_doctor_signature' | 'shared_mortuary';
  summary: string;
  innocent_explanations: string[];
  human_review_task: string;
}

export type CorroborationStatus = 'corroborated' | 'partially_corroborated' | 'data_gap' | 'conflicts_for_human_review';

export interface CorroborationResult {
  status: CorroborationStatus;
  independent_groups_found: EvidenceGroup[];
  independent_group_count: number;
  conflicts: CorroborationConflict[];
  innocent_explanations: string[];
  human_review_required: boolean;
  never_a_verdict: true;
}

export const EVIDENCE_GROUPS: Record<EvidenceGroup, { label: string; examples: string[] }> = {
  medical: { label: 'Medical', examples: ['treating doctor letter', 'hospital record', 'death certificate medical cause'] },
  mortuary: { label: 'Mortuary', examples: ['mortuary register entry', 'funeral parlour confirmation'] },
  police: { label: 'Police', examples: ['SAPS occurrence entry', 'accident report'] },
  community: { label: 'Community', examples: ['family statement', 'employer confirmation', 'traditional authority letter'] },
  financial: { label: 'Financial', examples: ['estate account opened', 'bank notification of death'] },
  telecom: { label: 'Telecom', examples: ['network deregistration', 'RICA record closed'] },
};

export function corroborateDeath(input: ClaimContext, evidence: DeathEvidence[], shared?: {
  same_certificate_hash?: string[]; // other claim_ids sharing the death certificate hash
  same_doctor_signature?: string[];
  same_mortuary?: string[];
}): CorroborationResult {
  const groups = [...new Set(evidence.map((e) => e.group))];
  const conflicts: CorroborationConflict[] = [];

  for (const a of input.post_death_activity) {
    if (input.date_of_death && a.at < input.date_of_death) continue; // before death is not a conflict
    conflicts.push({
      kind: 'post_death_activity',
      summary: `Activity on the deceased's ${a.kind} after the recorded date of death: ${a.description}`,
      innocent_explanations: [
        'A family member using a shared account or phone after the death',
        'A delayed or mis-dated transaction posting',
        'The recorded date of death being corrected later',
      ],
      human_review_task: 'A person checks the activity timestamp and account holder against the death record.',
    });
  }

  const dupes = input.other_claims.filter((c) => c.deceased_person_id === input.deceased_person_id);
  if (dupes.length > 0) {
    conflicts.push({
      kind: 'duplicate_death_claim',
      summary: `The same deceased person appears on ${dupes.length} other claim(s): ${dupes.map((d) => d.claim_id).join(', ')}.`,
      innocent_explanations: [
        'Separate legitimate policies on the same life with different insurers or products',
        'A duplicate capture of the same claim during migration',
      ],
      human_review_task: 'A person confirms whether each policy is legitimate and consent was captured.',
    });
  }
  if (shared?.same_certificate_hash?.length) {
    conflicts.push({
      kind: 'shared_death_certificate',
      summary: `The same death-certificate hash is attached to other claim(s): ${shared.same_certificate_hash.join(', ')}.`,
      innocent_explanations: ['The same certified copy legitimately uploaded to two policies on one life'],
      human_review_task: 'A person compares the certificate scans side by side.',
    });
  }
  if (shared?.same_doctor_signature?.length) {
    conflicts.push({
      kind: 'shared_doctor_signature',
      summary: `The same doctor signature recurs across unrelated records: ${shared.same_doctor_signature.join(', ')}.`,
      innocent_explanations: ['A single practitioner serving a small community', 'A hospital stamp used by several doctors'],
      human_review_task: 'A person verifies the practitioner on the HPCSA public register.',
    });
  }
  if (shared?.same_mortuary?.length) {
    conflicts.push({
      kind: 'shared_mortuary',
      summary: `The same mortuary appears on unrelated claims: ${shared.same_mortuary.join(', ')}.`,
      innocent_explanations: ['The only mortuary serving a rural area'],
      human_review_task: 'A person confirms the mortuary register entry by phone on the published number.',
    });
  }

  let status: CorroborationStatus;
  if (conflicts.length > 0) status = 'conflicts_for_human_review';
  else if (groups.length >= 2) status = 'corroborated';
  else if (groups.length === 1) status = 'partially_corroborated';
  else status = 'data_gap';

  return {
    status,
    independent_groups_found: groups,
    independent_group_count: groups.length,
    conflicts,
    innocent_explanations: [...new Set(conflicts.flatMap((c) => c.innocent_explanations))],
    human_review_required: conflicts.length > 0 || status === 'partially_corroborated' || status === 'data_gap',
    never_a_verdict: true,
  };
}

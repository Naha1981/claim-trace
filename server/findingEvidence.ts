// Supporting Evidence panel: a READ MODEL for one finding on one claim (PLAN.md §8).
//
// It reads what ClaimTrace already holds: the stored assessment, the claim's routing facts, the
// policy book, reviews and the routing audit trail. It computes nothing about the light, never
// changes an assessment and writes nothing (the route records one read-audit line).
//
// Honesty rules, all enforced here:
//   - Bank account numbers leave as "•••• 1234" only. No role sees the full number in this version:
//     who may is an owner decision that has not been made yet (PLAN.md §11, decision 4).
//   - A simulated result is "simulated", never "passed".
//   - Where ClaimTrace has no record (a bank statement file, its page, an account holder name), the
//     section says so and why. Nothing is invented: no page numbers, no highlights, no names.
//   - Leads, not decisions. Wording stays "possible", "inconsistency", "lead".
//
// First rule: H-01 (shared bank account, phone or beneficiary). Other rules follow in later phases.

import type { AssessmentRecord, ReviewItem, RoutingAudit } from './claimRouting';
import type { BookPolicy, CheckResult, FactSource, PolicyBook, RouteLight, RoutingFacts } from '../src/lib/engine/routing/types';
import type { RuleDef } from '../src/lib/engine/routing/catalogue';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';
import { sharedMatches, type Shared } from '../src/lib/engine/routing/assess';
import { explanationFor } from '../src/lib/engine/routing/explanations';
import { bankAccountProblem } from '../src/lib/engine/claimDataChecks';

/** One vocabulary for every state on the panel (PLAN.md §8). */
export type EvidenceState = 'passed' | 'mismatch' | 'needs_review' | 'missing' | 'not_checked' | 'unavailable' | 'simulated';
export type Tri = 'same' | 'different' | 'unknown';

export const SUPPORTED_EVIDENCE_RULES: readonly string[] = ['H-01'];
export const CLOSING_LINE = 'A repeated account is a lead for a person to review. It is not proof of anything.';
export const STATEMENT_MAX_AGE_MONTHS = 3;
export const MASKING_NOTE = 'Full account numbers are hidden for every role in this version. Only the last four characters are shown.';

const FIELD_WORD: Record<Shared['field'], string> = { bank_account: 'bank account', phone: 'phone number', beneficiary_id: 'beneficiary', email: 'email address', physical_address: 'physical address' };
const LINK_WORD: Record<string, string> = { family: 'family', representative: 'representative or executor', funeral_parlour: 'funeral parlour', group_scheme: 'group or society scheme' };

/** "•••• 1234": the last four letters or digits only. Never the full value. */
export function maskAccount(raw: string | null | undefined): string | null {
  const v = String(raw ?? '').replace(/[^0-9A-Za-z]/g, '');
  if (!v) return null;
  return `•••• ${v.slice(-4)}`;
}

const norm = (v: string | null | undefined) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const compare = (a: string | null | undefined, b: string | null | undefined): Tri => (!norm(a) || !norm(b) ? 'unknown' : norm(a) === norm(b) ? 'same' : 'different');
const provenanceOf = (s: FactSource | undefined): 'insurer_record' | 'live_verification' | 'simulated' | 'unavailable' => (s === 'insurer_record' || s === 'live_verification' || s === 'simulated' ? s : 'unavailable');

export interface EvidenceInputs {
  /** The claim's latest stored assessment. */
  assessment: AssessmentRecord;
  /** Every stored assessment of this claim, oldest first. */
  history: AssessmentRecord[];
  /** The rule as the catalogue holds it now (for its name and version). */
  rule: RuleDef | undefined;
  /** The routing facts and policy book the claim is assessed from. Null when ClaimTrace no longer holds them. */
  facts: RoutingFacts | null;
  book: PolicyBook | null;
  /** The claim-book rows of this workspace only (deceased alias, parlour). */
  claimBook: ClaimPreviewRecord[];
  /** The latest light of every claim in this workspace, for related-claim links. */
  lightOf: (claimRef: string) => RouteLight | null;
  reviews: ReviewItem[];
  audit: RoutingAudit[];
  /**
   * Account holder names, by policy reference, from a source the insurer holds. Used only to answer
   * same / different / unknown. No such source is connected yet, so the route passes none and every
   * answer is "unknown". The names themselves never leave this module.
   */
  holderNames?: ReadonlyMap<string, string>;
}

export function buildFindingEvidence(input: EvidenceInputs, ruleId: string) {
  const a = input.assessment;
  const check = a.checks.find((c) => c.rule_id === ruleId) as CheckResult;
  const f = input.facts;
  const why_text = explanationFor(ruleId, input.rule?.exemptions ?? []);
  const linkFor = (ref: string) => f?.declared_links.find((l) => l.policy_ref === ref);
  const byClaim = new Map(input.claimBook.map((c) => [c.claim_id, c]));

  // ---- 3 Cross-claim matches: exactly the matches H-01 used, grouped per policy.
  const raw: Shared[] = f && input.book && (input.book.source === 'insurer_record' || input.book.source === 'live_verification') ? sharedMatches(f, input.book) : [];
  const perPolicy = new Map<string, { policy: BookPolicy; fields: Shared['field'][] }>();
  for (const m of raw) {
    const cur = perPolicy.get(m.policy.policy_ref) ?? { policy: m.policy, fields: [] };
    if (!cur.fields.includes(m.field)) cur.fields.push(m.field);
    perPolicy.set(m.policy.policy_ref, cur);
  }
  const ownDeceased = byClaim.get(a.claim_ref)?.deceased_alias;
  const ownHolder = input.holderNames?.get(a.policy_ref);
  const matches = [...perPolicy.values()].map(({ policy, fields }) => {
    const link = linkFor(policy.policy_ref);
    const sourceLinked = fields.every((k) => !!f?.[k]?.evidence_ref) && !!policy.evidence_ref;
    const otherClaim = policy.claim_ref && input.lightOf(policy.claim_ref) ? policy.claim_ref : null;
    const state: EvidenceState = !sourceLinked ? 'missing' : link?.verified ? 'passed' : 'needs_review';
    return {
      policy_ref: policy.policy_ref,
      claim_ref: otherClaim,
      claim_light: otherClaim ? input.lightOf(otherClaim) : null,
      link: otherClaim ? `/claim-report?claim=${encodeURIComponent(otherClaim)}` : null,
      no_claim_note: otherClaim ? null : 'A policy in the insurer\'s book. No claim on it is in this workspace.',
      shared: fields.map((k) => FIELD_WORD[k]),
      relationship: link ? { kind: LINK_WORD[link.kind] ?? link.kind, verified: link.verified } : null,
      source_linked: sourceLinked,
      state,
      state_note: !sourceLinked ? 'Not linked to a source record on both sides, so it cannot count.'
        : link?.verified ? `Explained by a verified ${LINK_WORD[link.kind] ?? link.kind} relationship. Not counted.`
          : link ? `A ${LINK_WORD[link.kind] ?? link.kind} relationship is declared but not verified yet.`
            : 'No relationship on file explains this match. A person checks it.',
      holder_name_same: compare(ownHolder, input.holderNames?.get(policy.policy_ref)),
      deceased_differs: ((): Tri => { const c = compare(ownDeceased, otherClaim ? byClaim.get(otherClaim)?.deceased_alias : null); return c === 'unknown' ? 'unknown' : c === 'same' ? 'same' : 'different'; })(),
      policy_differs: 'different' as Tri,
      beneficiary_differs: compare(f?.beneficiary_id.value, policy.beneficiary_id),
    };
  });
  const holderKnown = matches.some((m) => m.holder_name_same !== 'unknown');

  // ---- 2 The document itself.
  const bank = f?.bank_account;
  const masked = maskAccount(bank?.value ?? null);
  const document = {
    evidence_ref: bank?.evidence_ref ?? null,
    doc_type: 'Bank details on the claim record',
    original_on_file: false,
    page: null,
    statement_date: null,
    statement_age_days: null,
    requirement: `Bank statement no older than ${STATEMENT_MAX_AGE_MONTHS} months`,
    meets_requirement: 'not_checked' as EvidenceState,
    extracted_fields: masked ? [{ name: 'Account number', masked_value: masked, page: null, box: null, confidence: null, position: 'Position not recorded' }] : [],
    provenance: provenanceOf(bank?.source),
    note: !f ? 'ClaimTrace no longer holds the routing record for this claim, so the account value cannot be shown.'
      : !masked ? 'This claim has no bank account on its record.'
        : 'No bank statement file is on record for this claim, so its page, its date and its age against the requirement cannot be shown. The account value comes from the claim record named above.',
  };

  // ---- 4 Verification results.
  const assessedAt = a.assessed_at;
  const flaggedOrMatched = matches.length > 0;
  const bv = f?.bank_verification;
  const avs = !bv ? { state: 'not_checked' as EvidenceState, detail: 'No bank account verification was requested for this claim.', source: 'None requested', checked_at: null as string | null }
    : bv.source === 'simulated' ? { state: 'simulated' as EvidenceState, detail: 'Simulated, not completed. A simulated result is never treated as verified.', source: 'Simulated AVS-R (no bank was contacted)', checked_at: null }
      : bv.value === 'matched' ? { state: 'passed' as EvidenceState, detail: 'The bank confirmed the account holder.', source: bv.source === 'live_verification' ? 'Live AVS-R' : 'Insurer record', checked_at: assessedAt }
        : bv.value === 'mismatch' ? { state: 'mismatch' as EvidenceState, detail: 'The bank did not confirm the account holder.', source: bv.source === 'live_verification' ? 'Live AVS-R' : 'Insurer record', checked_at: assessedAt }
          : { state: 'unavailable' as EvidenceState, detail: 'Requested, but no answer has come back.', source: 'AVS-R', checked_at: null };
  const rawAccount = bank?.value ?? '';
  const format = !rawAccount ? { state: 'missing' as EvidenceState, detail: 'No account number on the claim record.' }
    : !/^[\d\s-]+$/.test(rawAccount.trim()) ? { state: 'not_checked' as EvidenceState, detail: 'The value is a reference, not an account number, so its format was not checked.' }
      : bankAccountProblem(rawAccount) ? { state: 'mismatch' as EvidenceState, detail: `The account number ${bankAccountProblem(rawAccount)}.` }
        : { state: 'passed' as EvidenceState, detail: 'The account number has a possible length and is not a placeholder. Whether it exists needs the bank.' };
  const unlinked = matches.filter((m) => !m.source_linked).length;
  const verification = [
    { check: 'Source record on both sides of every match', status: !flaggedOrMatched ? 'not_checked' as EvidenceState : unlinked ? 'missing' as EvidenceState : 'passed' as EvidenceState,
      detail: !flaggedOrMatched ? 'No match to link.' : unlinked ? `${unlinked} match${unlinked === 1 ? '' : 'es'} not linked to a source record on both sides.` : 'Every match points to a source record on both sides.',
      source: 'ClaimTrace rules (H-01)', checked_at: assessedAt },
    { check: 'Account number format', status: format.state, detail: format.detail, source: 'ClaimTrace data checks (no bank contacted)', checked_at: assessedAt },
    { check: 'Bank account holder verification (AVS-R)', status: avs.state, detail: avs.detail, source: avs.source, checked_at: avs.checked_at },
    { check: 'Account holder name on each matching policy', status: holderKnown ? 'passed' as EvidenceState : 'unavailable' as EvidenceState,
      detail: holderKnown ? 'Compared as same, different or unknown. Names are not shown.' : 'Account holder names are not on file yet, so each match shows "unknown".',
      source: holderKnown ? 'Insurer record' : 'No source connected', checked_at: holderKnown ? assessedAt : null },
  ];

  // ---- 5 People and providers.
  const parlour = byClaim.get(a.claim_ref)?.parlour_name?.trim();
  const people = {
    providers: parlour ? [{ role: 'Funeral parlour on the claim', name: parlour }] : [],
    declared_links: (f?.declared_links ?? []).map((l) => ({ policy_ref: l.policy_ref, kind: LINK_WORD[l.kind] ?? l.kind, verified: l.verified, state: (l.verified ? 'passed' : 'needs_review') as EvidenceState })),
    shared_bank_account: matches.filter((m) => m.shared.includes('bank account')).length,
    shared_phone: matches.filter((m) => m.shared.includes('phone number')).length,
    shared_ids: matches.filter((m) => m.shared.includes('beneficiary')).length,
    shared_address: { state: 'not_checked' as EvidenceState, detail: 'Addresses are not part of this rule.' },
    legitimate_explanation: why_text.innocent,
  };

  // ---- 6 Document forensics: indicators only, never "confirmed".
  const inc = f?.document_inconsistencies;
  const forensics = {
    indicators: (inc?.value ?? []).map((d) => ({ label: d.summary, strength: 'Inconsistency to check', evidence_ref: d.evidence_ref })),
    metadata: null,
    fingerprint: null,
    upload_history: [] as string[],
    note: !inc ? 'No document check has run for this claim.'
      : (inc.value ?? []).length ? 'Inconsistencies are indicators for a person to check. None of them is confirmed.'
        : 'The documents on record were compared and no inconsistency was recorded. No original file is on record, so there is no file metadata or fingerprint to show.',
  };

  // ---- 7 Status, notes, outcome, audit.
  const reviews = input.reviews;
  const actions = reviews.flatMap((r) => r.actions.map((x) => ({ action: x.action, by_role: x.by_role, at: x.at, reason: x.reason })));
  const decided = reviews.some((r) => r.status === 'disposed' || r.status === 'closed');
  const relation: EvidenceState = matches.length === 0 ? 'not_checked' : matches.every((m) => m.relationship?.verified) ? 'passed' : matches.some((m) => m.relationship) ? 'needs_review' : 'missing';
  const status = {
    items: [
      { label: 'Source records linked on both sides', state: verification[0].status },
      { label: 'A relationship that explains the match', state: relation },
      { label: 'Account holder confirmed by the bank', state: avs.state },
      { label: 'A person has reviewed this finding', state: (decided ? 'passed' : 'needs_review') as EvidenceState },
    ],
    notes: actions.map((x) => x.reason).filter(Boolean),
    reviewer_actions: actions,
    outcome: reviews.map((r) => r.outcome).filter(Boolean).at(-1) ?? null,
    audit: input.audit.slice(-25).map((x) => ({ at: x.at, action: x.action, actor_role: x.actor_role })),
  };

  const firstFlag = input.history.find((h) => h.checks.some((c) => c.rule_id === ruleId && c.status === 'done_flag'));
  return {
    header: {
      rule_id: check.rule_id, rule_name: check.rule_name, light: a.light, kind: check.kind,
      rule_version: input.rule?.version ?? null, catalogue_version: a.catalogue_version,
      assessed_at: a.assessed_at, inputs_sha256: a.inputs_sha256,
      check_status: check.status, counted: check.counted, simulated: check.simulated,
    },
    why: {
      detail: check.detail,
      why_it_matters: input.rule?.description ?? null,
      innocent_explanation: why_text.innocent,
      clears_when: why_text.clears,
      next_step: check.required_verification,
      exemption_applied: check.exemption_applied,
      claims_sharing: perPolicy.size ? perPolicy.size + 1 : (check.related_policies.length ? check.related_policies.length + 1 : 0),
      first_detected_at: firstFlag?.assessed_at ?? null,
    },
    document,
    matches,
    verification,
    people,
    forensics,
    status,
    masking: { applied: true, note: MASKING_NOTE },
    decides: false,
    closing_line: CLOSING_LINE,
  };
}

export type FindingEvidence = ReturnType<typeof buildFindingEvidence>;

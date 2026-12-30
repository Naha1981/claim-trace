// The versioned rule catalogue for the insurer traffic-light model.
//
// Every rule that can colour a claim lives here with its approval record. Only
// APPROVED and ENABLED rules count toward the light. A proposed rule still runs
// and is shown, labelled "proposed, not counted", so an insurer can see what it
// would do before approving it. Waiting periods come from each product's own
// verified terms; there is no generic waiting period anywhere in this model.
//
// The approvals below are a SYNTHETIC PILOT record so the fictional sample can
// show every colour. They are illustrative, not an insurer approval, and every
// number in this file is illustrative until an insurer sets its own.
//
// Changes: only a signed-in person with the rules permission can change a rule
// (server/claimRouting.ts checks the role and audits it). changeRule() refuses
// any actor that is not a person, so no AI or agent can change a rule.

export type RuleKind = 'soft' | 'hard' | 'combination';
export type ApprovalStatus = 'approved' | 'proposed';

export interface ApprovalRecord {
  status: ApprovalStatus;
  by_role: string | null;
  by: string | null;
  at: string | null;
  reference: string;
  /** True for the fictional pilot record. An insurer approval would be false. */
  synthetic: boolean;
}

export interface RuleDef {
  rule_id: string;
  name: string;
  description: string;
  kind: RuleKind;
  enabled: boolean;
  /** Product codes the rule applies to, or 'all'. */
  products: string[] | 'all';
  benefits: string[] | 'all';
  conditions: string[];
  required_evidence: string[];
  /** required: the claim is not fully assessed unless this check can run. optional: shown, never blocks completeness. */
  completeness_requirement: 'required' | 'optional';
  completeness_facts: string[];
  exemptions: string[];
  /** Findings in one family share a source. Only one per family counts, and a hard finding absorbs its family's soft ones. */
  family: string;
  version: number;
  effective_date: string;
  approval: ApprovalRecord;
  /** Set when a threshold in the rule has not been approved by an insurer. */
  threshold_note: string | null;
}

export interface ProductTerms {
  product_code: string;
  name: string;
  benefit_code: string;
  natural_death_waiting_months: number;
  accidental_death_waiting_months: number;
  reinstatement_restarts_waiting: boolean;
  exceptions: string[];
  terms_source: string;
  terms_verified: boolean;
  version: number;
  effective_date: string;
  approval: ApprovalRecord;
}

export interface ReviewConfig {
  /** Business hours a red pre-payout review has before it is overdue. Illustrative until the insurer sets it. */
  red_review_business_hours: number;
  /** Business days to complete an amber post-payment review. Illustrative until the insurer sets it. */
  amber_review_business_days: number;
  status: ApprovalStatus;
  note: string;
}

export interface CatalogueChange {
  version: number;
  at: string;
  by: string;
  by_role: string;
  rule_id: string;
  change: string;
  reason: string;
}

export interface RuleCatalogue {
  catalogue_id: string;
  version: number;
  effective_date: string;
  rules: RuleDef[];
  products: ProductTerms[];
  review: ReviewConfig;
  history: CatalogueChange[];
}

const PILOT: ApprovalRecord = {
  status: 'approved',
  by_role: 'compliance',
  by: 'synthetic-pilot-compliance',
  at: '2026-12-14',
  reference: 'SYNTHETIC PILOT APPROVAL: illustrative only, not an insurer approval',
  synthetic: true,
};
const PROPOSED: ApprovalRecord = {
  status: 'proposed', by_role: null, by: null, at: null,
  reference: 'Proposed. Not approved by any insurer; shown but never counted.',
  synthetic: true,
};

const rule = (r: Omit<RuleDef, 'version' | 'effective_date' | 'approval' | 'benefits' | 'threshold_note'> & Partial<Pick<RuleDef, 'approval' | 'benefits' | 'threshold_note'>>): RuleDef => ({
  benefits: 'all', threshold_note: null, approval: PILOT, version: 1, effective_date: '2026-12-14', ...r,
});

export const DEFAULT_RULES: RuleDef[] = [
  rule({
    rule_id: 'H-01', name: 'Shared bank account, phone, beneficiary, email or address across policies', kind: 'hard', enabled: true,
    description: 'The same bank account, phone number, beneficiary, email address or physical address appears on this claim and on another policy in the same insurer\'s book, with no verified relationship that explains it. Email and address match only when the file carries them on both claims.',
    products: 'all',
    conditions: [
      'The claim\'s bank account, phone, beneficiary, email or address matches one held on at least one other policy.',
      'Each match is linked to a source record on both sides.',
      'No verified family, representative, funeral parlour or group-scheme relationship explains the match.',
    ],
    required_evidence: ['Source record for the claim\'s value', 'Source record for each matching policy'],
    completeness_requirement: 'required', completeness_facts: ['bank_account', 'phone', 'beneficiary_id', 'policy_book'],
    exemptions: ['Verified family relationship', 'Verified representative or executor', 'Verified funeral parlour paid directly', 'Verified group or society scheme'],
    family: 'shared_details',
  }),
  rule({
    rule_id: 'H-02', name: 'Natural death inside the product\'s verified waiting period', kind: 'hard', enabled: true,
    description: 'A natural death happened before the waiting period set by this product\'s own verified terms had ended.',
    products: 'all',
    conditions: [
      'The product\'s terms are in the catalogue and verified.',
      'Commencement date, cover effective date, death date and death type are on the insurer record.',
      'Lapse and reinstatement history is known; a reinstatement restarts the waiting period only when the terms say so.',
      'No waiting-period exception (for example continued cover) is on file.',
      'The death is natural. An unnatural death is covered from the start and never flags here.',
    ],
    required_evidence: ['Policy schedule or product terms', 'Commencement and cover effective dates', 'Death notification showing date and type of death'],
    completeness_requirement: 'required', completeness_facts: ['product_terms', 'commencement_date', 'cover_effective_date', 'death_date', 'death_type', 'reinstatement_date', 'waiting_period_exception'],
    exemptions: ['Waiting-period exception on file (for example continued cover from a previous insurer)', 'Unnatural death'],
    family: 'waiting_period',
  }),
  // Step 3, owner decision D1 (24 Dec 2026): a possible living-person signal
  // holds the claim for review before payout instead of paying and reviewing
  // later. The rule is to be confirmed with Lawrence; until then it is part of
  // the synthetic pilot catalogue like the other rules here, and the approval
  // record says so. S-07 below still shows the same signal as a soft indicator
  // on claims whose catalogue does not carry this rule; when both run, the
  // hard finding absorbs the soft one (same family, never counted twice).
  rule({
    rule_id: 'H-03', name: 'Possible living-person signal — hold before payout', kind: 'hard', enabled: true,
    description: 'A record suggests the person may still be active after the date of death (owner decision D1: hold and verify before payout, rather than pay and review later; rule to be confirmed with Lawrence).',
    products: 'all',
    conditions: [
      'A living-person signal is recorded on the claim from the insurer record.',
    ],
    required_evidence: ['The record showing activity after the date of death'],
    completeness_requirement: 'optional', completeness_facts: ['living_person_signal'],
    exemptions: ['Activity shown to be a family member using a shared account, recorded by a person'],
    family: 'identity',
  }),
  rule({
    rule_id: 'S-01', name: 'Document inconsistency', kind: 'soft', enabled: true,
    description: 'Two documents on the claim disagree (for example a date or a name). Often a capture error.',
    products: 'all', conditions: ['A document check recorded an inconsistency on this claim.'],
    required_evidence: ['The two documents that disagree'], completeness_requirement: 'optional', completeness_facts: ['document_inconsistencies'],
    exemptions: ['Inconsistency already explained on file'], family: 'documents',
  }),
  rule({
    rule_id: 'S-02', name: 'Death reported by word of mouth', kind: 'soft', enabled: true,
    description: 'The death notification records that the death was reported by word of mouth rather than by a medical practitioner.',
    products: 'all', conditions: ['Death notification box for "reported by word of mouth" is marked.'],
    required_evidence: ['Death notification'], completeness_requirement: 'optional', completeness_facts: ['word_of_mouth_report'],
    exemptions: [], family: 'death_report',
  }),
  rule({
    rule_id: 'S-03', name: 'Late death registration', kind: 'soft', enabled: true,
    description: 'The death was registered a long time after it happened.',
    products: 'all', conditions: ['More than 30 days between death and registration.'],
    required_evidence: ['Death notification', 'Registration record'], completeness_requirement: 'optional', completeness_facts: ['late_registration_days'],
    exemptions: ['Rural or cross-border registration delay explained on file'], family: 'death_report',
    threshold_note: 'Proposed threshold (30 days), illustrative. Not approved by an insurer.',
  }),
  rule({
    rule_id: 'S-04', name: 'Unusual registration office', kind: 'soft', enabled: true,
    description: 'The registration office is unusual for this claim compared with the rest of the book.',
    products: 'all', conditions: ['Registration office marked as an outlier in the book.'],
    required_evidence: ['Registration record'], completeness_requirement: 'optional', completeness_facts: ['registration_office_outlier'],
    exemptions: [], family: 'registration',
  }),
  rule({
    rule_id: 'S-05', name: 'Shared certifying doctor or doctor-province mismatch', kind: 'soft', enabled: true,
    description: 'The certifying doctor appears on a group of other claims, appears on many claims in the book, or practises in a different province from the province of death.',
    products: 'all', conditions: ['Certifier belongs to a cluster in the book, or the doctor\'s practice province differs from the province of death.'],
    required_evidence: ['Medical certificate'], completeness_requirement: 'optional', completeness_facts: ['certifier_cluster'],
    exemptions: ['Doctor serving a large hospital or hospice'], family: 'providers',
  }),
  rule({
    rule_id: 'S-06', name: 'Agent pattern', kind: 'soft', enabled: true,
    description: 'The selling agent\'s book shows an unusual pattern of early claims or lapses.',
    products: 'all', conditions: ['Agent marked with a churn pattern.'],
    required_evidence: ['Agent book extract'], completeness_requirement: 'optional', completeness_facts: ['agent_pattern'],
    exemptions: [], family: 'agent',
  }),
  rule({
    rule_id: 'S-07', name: 'Possible living-person signal', kind: 'soft', enabled: true,
    description: 'A record suggests the person may still be active (for example recent activity after the death date).',
    products: 'all', conditions: ['A living-person signal is recorded on the claim.'],
    required_evidence: ['The record showing activity'], completeness_requirement: 'optional', completeness_facts: ['living_person_signal'],
    exemptions: ['Activity by a family member using a shared account'], family: 'identity',
  }),
  rule({
    rule_id: 'S-08', name: 'Shared details with a relationship still to confirm', kind: 'soft', enabled: true,
    description: 'A bank account, phone or beneficiary is shared with another policy and the insurer has a declared relationship on file that is not yet verified.',
    products: 'all', conditions: ['A shared value matches another policy.', 'A family, representative, parlour or scheme relationship is declared but not verified.'],
    required_evidence: ['Source record for both values', 'The declared relationship'], completeness_requirement: 'optional', completeness_facts: ['bank_account', 'phone', 'beneficiary_id', 'policy_book'],
    exemptions: ['Relationship verified (then nothing is flagged)'], family: 'shared_details',
  }),
  rule({
    rule_id: 'S-09', name: 'Bank account holder check (AVS-R)', kind: 'soft', enabled: true,
    description: 'A live bank account verification said the account holder does not match. A simulated result never counts.',
    products: 'all', conditions: ['A LIVE bank account verification returned a mismatch.'],
    required_evidence: ['Bank verification response'], completeness_requirement: 'optional', completeness_facts: ['bank_verification'],
    exemptions: ['Account in a spouse\'s or estate\'s name explained on file'], family: 'bank_verification',
  }),
  rule({
    rule_id: 'C-01', name: 'Three or more independent soft indicators', kind: 'combination', enabled: false,
    description: 'Would make a claim red when three or more soft indicators from different families fire. Not approved: three or more soft indicators stay amber.',
    products: 'all', conditions: ['Three or more counted soft indicators from different families.'],
    required_evidence: ['The evidence for each soft indicator'], completeness_requirement: 'optional', completeness_facts: [],
    exemptions: [], family: 'combination', approval: PROPOSED,
    threshold_note: 'Proposed combination (3 indicators), illustrative. Not approved by an insurer, so it never counts.',
  }),
];

export const DEFAULT_PRODUCTS: ProductTerms[] = [
  {
    product_code: 'SYN-FUN-STD', name: 'Synthetic Family Funeral Standard', benefit_code: 'FUNERAL-CASH',
    natural_death_waiting_months: 6, accidental_death_waiting_months: 0, reinstatement_restarts_waiting: true,
    exceptions: ['Continued cover from a previous insurer waives the waiting period (fictional term)'],
    terms_source: 'Fictional product schedule SYN-FUN-STD v3', terms_verified: true, version: 3, effective_date: '2026-01-01', approval: PILOT,
  },
  {
    product_code: 'SYN-FUN-PLUS', name: 'Synthetic Funeral Plus', benefit_code: 'FUNERAL-CASH',
    natural_death_waiting_months: 3, accidental_death_waiting_months: 0, reinstatement_restarts_waiting: false,
    exceptions: [],
    terms_source: 'Fictional product schedule SYN-FUN-PLUS v1', terms_verified: true, version: 1, effective_date: '2026-03-01', approval: PILOT,
  },
  {
    product_code: 'SYN-FUN-NEW', name: 'Synthetic Funeral Starter (terms not verified)', benefit_code: 'FUNERAL-CASH',
    natural_death_waiting_months: 6, accidental_death_waiting_months: 0, reinstatement_restarts_waiting: true,
    exceptions: [],
    terms_source: 'Draft fictional schedule SYN-FUN-NEW, not yet verified', terms_verified: false, version: 1, effective_date: '2026-11-01', approval: PROPOSED,
  },
];

export const DEFAULT_REVIEW_CONFIG: ReviewConfig = {
  red_review_business_hours: 8,
  amber_review_business_days: 10,
  status: 'proposed',
  note: 'Proposed review times, illustrative. The insurer sets its own; they never pause or change the PPR claim clock.',
};

export function defaultCatalogue(): RuleCatalogue {
  return structuredClone({
    // v2 (Step 3, 24 Dec 2026): H-03 added — a possible living-person signal
    // holds before payout (owner decision D1; to be confirmed with Lawrence).
    catalogue_id: 'ct-routing-synthetic', version: 2, effective_date: '2026-12-24',
    rules: DEFAULT_RULES, products: DEFAULT_PRODUCTS, review: DEFAULT_REVIEW_CONFIG,
    history: [{
      version: 2, at: '2026-12-24T00:00:00Z', by: 'claimtrace', by_role: 'system', rule_id: 'H-03',
      change: 'added hard rule: possible living-person signal holds before payout',
      reason: 'Step 3 owner decision D1: hold the claim that says the person may be alive, rather than pay and review later. Rule to be confirmed with Lawrence.',
    }],
  });
}

/**
 * Add any catalogue rules/products the code now ships that a stored workspace
 * catalogue does not have yet (its catalogue was saved before they existed).
 * Rules already there keep the workspace's own version, so a person's own rule
 * changes are never overwritten. When anything is added the version rises, so
 * stored assessments are worked out again against the new catalogue.
 * Returns the same catalogue when nothing is missing.
 */
export function withDefaultAdditions(cat: RuleCatalogue): RuleCatalogue {
  const def = defaultCatalogue();
  const missingRules = def.rules.filter((r) => !cat.rules.some((x) => x.rule_id === r.rule_id));
  const missingProducts = def.products.filter((p) => !cat.products.some((x) => x.product_code === p.product_code));
  if (!missingRules.length && !missingProducts.length) return cat;
  const next = structuredClone(cat);
  next.rules.push(...structuredClone(missingRules));
  next.products.push(...structuredClone(missingProducts));
  next.version += 1;
  next.effective_date = def.effective_date;
  next.history.push({
    version: next.version, at: `${def.effective_date}T00:00:00Z`, by: 'claimtrace', by_role: 'system',
    rule_id: missingRules.map((r) => r.rule_id).join(', ') || 'products',
    change: `added from the ClaimTrace update (${missingRules.map((r) => r.rule_id).join(', ') || 'product terms'})`,
    reason: 'Rules added in code after this workspace catalogue was saved are carried over so the workspace routes claims the same way as a new one. Existing rule settings are kept.',
  });
  return next;
}

export const ruleById = (cat: RuleCatalogue, id: string) => cat.rules.find((r) => r.rule_id === id);
export const productTerms = (cat: RuleCatalogue, code: string | null | undefined) =>
  code ? cat.products.find((p) => p.product_code.toLowerCase() === code.trim().toLowerCase()) : undefined;
export const ruleCounts = (r: RuleDef) => r.enabled && r.approval.status === 'approved';
export const ruleApplies = (r: RuleDef, product: string | null | undefined) =>
  r.products === 'all' || (!!product && r.products.map((p) => p.toLowerCase()).includes(product.toLowerCase()));

export interface RuleChange {
  enabled?: boolean;
  /** approve or revoke the rule's approval. */
  approval?: 'approve' | 'revoke';
}

export interface ChangeActor {
  user_id: string;
  role: string;
  /** Only 'person' may change a rule. Anything else is refused. */
  kind: 'person' | 'agent' | 'ai' | 'system';
}

export class RuleChangeRefused extends Error {}

/** A new catalogue version with the change and a history line. The old version is never edited. */
export function changeRule(cat: RuleCatalogue, ruleId: string, change: RuleChange, actor: ChangeActor, reason: string, at: string): RuleCatalogue {
  if (actor.kind !== 'person') throw new RuleChangeRefused('Only a signed-in person with the rules permission can change a rule. AI and agents cannot.');
  if (!reason.trim()) throw new RuleChangeRefused('A reason is required for every rule change.');
  const next = structuredClone(cat);
  const r = next.rules.find((x) => x.rule_id === ruleId);
  if (!r) throw new RuleChangeRefused(`No rule ${ruleId} in the catalogue.`);
  const parts: string[] = [];
  if (change.enabled !== undefined && change.enabled !== r.enabled) { r.enabled = change.enabled; parts.push(change.enabled ? 'enabled' : 'disabled'); }
  if (change.approval === 'approve' && r.approval.status !== 'approved') {
    r.approval = { status: 'approved', by_role: actor.role, by: actor.user_id, at, reference: `Approved in ClaimTrace by ${actor.role}: ${reason.trim()}`, synthetic: true };
    parts.push('approved');
  }
  if (change.approval === 'revoke' && r.approval.status !== 'proposed') {
    r.approval = { status: 'proposed', by_role: null, by: null, at: null, reference: `Approval revoked by ${actor.role}: ${reason.trim()}`, synthetic: true };
    parts.push('approval revoked');
  }
  if (!parts.length) throw new RuleChangeRefused('Nothing would change.');
  r.version += 1;
  r.effective_date = at.slice(0, 10);
  next.version += 1;
  next.effective_date = at.slice(0, 10);
  next.history.push({ version: next.version, at, by: actor.user_id, by_role: actor.role, rule_id: ruleId, change: parts.join(', '), reason: reason.trim() });
  return next;
}

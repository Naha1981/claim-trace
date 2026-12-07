// Agent and provider risk scores (pilot spec P1-6, pack Tests 7 and 8).
// Sample data only. Scores only recommend review bands; they never block an
// agent or provider automatically, and every detection is a lead with an
// innocent explanation. Bands: 85+ Trusted, 70-84 Watch, 50-69 Elevated,
// <50 Investigate.

export type IntegrityBand = 'trusted' | 'watch' | 'elevated' | 'investigate';

export function bandFor(score: number): IntegrityBand {
  if (score >= 85) return 'trusted';
  if (score >= 70) return 'watch';
  if (score >= 50) return 'elevated';
  return 'investigate';
}

export interface AgentFacts {
  agent_id: string;
  tenant_id: string;
  policies_sold: number;
  // Detection inputs. Rates are 0..1; counts are whole numbers.
  ghost_policy_count?: number; // policies with no real policyholder behind them
  post_clawback_lapse_count?: number; // policies lapsing right after commission clawback window
  own_phone_on_claim_count?: number; // agent's own phone number appearing on claims
  duplicate_policy_count?: number; // same-life duplicate policies written by this agent
  early_claim_count?: number; // claims within the early window after issue
  lapse_rate?: number;
  complaint_rate?: number;
  appeal_overturn_rate?: number;
  // Peer baselines for rates (0..1). Used so a small book is not punished
  // for normal variation (innocent control).
  peer_lapse_rate?: number;
  peer_complaint_rate?: number;
  peer_appeal_overturn_rate?: number;
}

export interface Detection {
  rule_id: string;
  flag: string;
  severity: 'review' | 'priority_review';
  detail: string;
  innocent_explanations: string[];
  next_human_step: string;
}

export interface IntegrityScore {
  subject_id: string;
  score: number; // 0..100
  band: IntegrityBand;
  components: { name: string; deduction: number; detail: string }[];
  detections: Detection[];
  recommendation: string; // band wording only; never an automatic action
  automatic_action: false;
}

// Six score components, one per detection family. Deductions are capped so no
// single component can zero the score on its own.
const COMPONENT_CAP = 30;
const RATE_MULTIPLIER = 2; // how far above peer baseline counts as elevated

function rateElevated(rate: number | undefined, peer: number | undefined): boolean {
  if (rate === undefined) return false;
  const baseline = peer ?? 0;
  return rate > 0 && rate > Math.max(baseline * RATE_MULTIPLIER, baseline + 0.05);
}

export function agentIntegrityScore(f: AgentFacts): IntegrityScore {
  const components: IntegrityScore['components'] = [];
  const detections: Detection[] = [];
  const deduct = (name: string, raw: number, detail: string) => {
    const deduction = Math.min(COMPONENT_CAP, Math.round(raw));
    if (deduction > 0) components.push({ name, deduction, detail });
    return deduction;
  };
  const person = 'A person from the insurer\u2019s agency team reviews this with the agent before any action.';

  if ((f.ghost_policy_count ?? 0) > 0) {
    deduct('ghost_policies', (f.ghost_policy_count ?? 0) * 10, `${f.ghost_policy_count} polic${f.ghost_policy_count === 1 ? 'y' : 'ies'} with no reachable policyholder`);
    detections.push({
      rule_id: 'AI-01', flag: 'possible_ghost_policies', severity: 'priority_review',
      detail: `${f.ghost_policy_count} policy record(s) sold by this agent have no reachable policyholder behind them.`,
      innocent_explanations: ['Capturing errors or outdated contact details can make a real policyholder unreachable.'],
      next_human_step: person,
    });
  }
  if ((f.post_clawback_lapse_count ?? 0) > 0) {
    deduct('post_clawback_lapses', (f.post_clawback_lapse_count ?? 0) * 6, `${f.post_clawback_lapse_count} lapse(s) just after the clawback window`);
    detections.push({
      rule_id: 'AI-02', flag: 'post_clawback_lapse_pattern', severity: 'review',
      detail: `${f.post_clawback_lapse_count} polic${f.post_clawback_lapse_count === 1 ? 'y' : 'ies'} lapsed just after the commission clawback window closed.`,
      innocent_explanations: ['Premium affordability pressure clusters around debit dates; timing alone proves nothing.'],
      next_human_step: person,
    });
  }
  if ((f.own_phone_on_claim_count ?? 0) > 0) {
    deduct('own_phone_on_claims', (f.own_phone_on_claim_count ?? 0) * 12, `agent phone on ${f.own_phone_on_claim_count} claim(s)`);
    detections.push({
      rule_id: 'AI-03', flag: 'agent_contact_on_claim', severity: 'priority_review',
      detail: `The agent\u2019s own phone number appears as a contact on ${f.own_phone_on_claim_count} claim(s).`,
      innocent_explanations: ['Agents often help clients who have no phone of their own; a shared number is not wrongdoing on its own.'],
      next_human_step: person,
    });
  }
  if ((f.duplicate_policy_count ?? 0) > 0) {
    deduct('duplicate_policies', (f.duplicate_policy_count ?? 0) * 8, `${f.duplicate_policy_count} duplicate polic${f.duplicate_policy_count === 1 ? 'y' : 'ies'}`);
    detections.push({
      rule_id: 'AI-04', flag: 'duplicate_policies_written', severity: 'review',
      detail: `${f.duplicate_policy_count} duplicate polic${f.duplicate_policy_count === 1 ? 'y' : 'ies'} on the same life were written by this agent.`,
      innocent_explanations: ['A client may genuinely hold two policies, or a replacement policy was captured as a new one.'],
      next_human_step: person,
    });
  }
  if ((f.early_claim_count ?? 0) > 0) {
    deduct('early_claims', (f.early_claim_count ?? 0) * 8, `${f.early_claim_count} claim(s) soon after issue`);
    detections.push({
      rule_id: 'AI-05', flag: 'early_claim_pattern', severity: 'review',
      detail: `${f.early_claim_count} claim(s) arrived soon after policy issue on this agent\u2019s book.`,
      innocent_explanations: ['Funeral claims can be early by chance; natural deaths do not follow waiting periods.'],
      next_human_step: person,
    });
  }
  const rateBits: string[] = [];
  let rateRaw = 0;
  if (rateElevated(f.lapse_rate, f.peer_lapse_rate)) { rateRaw += 10; rateBits.push(`lapse ${(100 * (f.lapse_rate ?? 0)).toFixed(0)}% vs peer ${(100 * (f.peer_lapse_rate ?? 0)).toFixed(0)}%`); }
  if (rateElevated(f.complaint_rate, f.peer_complaint_rate)) { rateRaw += 10; rateBits.push(`complaints ${(100 * (f.complaint_rate ?? 0)).toFixed(0)}% vs peer ${(100 * (f.peer_complaint_rate ?? 0)).toFixed(0)}%`); }
  if (rateElevated(f.appeal_overturn_rate, f.peer_appeal_overturn_rate)) { rateRaw += 10; rateBits.push(`appeal overturns ${(100 * (f.appeal_overturn_rate ?? 0)).toFixed(0)}% vs peer ${(100 * (f.peer_appeal_overturn_rate ?? 0)).toFixed(0)}%`); }
  if (rateRaw > 0) {
    deduct('book_rates_vs_peers', rateRaw, rateBits.join('; '));
    detections.push({
      rule_id: 'AI-06', flag: 'book_rates_above_peers', severity: 'review',
      detail: `Book rates sit well above the peer baseline: ${rateBits.join('; ')}.`,
      innocent_explanations: ['A small book swings widely; a rural book lapses more in lean months. Peer-adjusted review, not a verdict.'],
      next_human_step: person,
    });
  }

  const score = Math.max(0, 100 - components.reduce((s, c) => s + c.deduction, 0));
  const band = bandFor(score);
  const recommendation = {
    trusted: 'Band Trusted: no review indicated by these signals.',
    watch: 'Band Watch: a person keeps an eye on new business from this agent.',
    elevated: 'Band Elevated: a person reviews this agent\u2019s recent book with them.',
    investigate: 'Band Investigate: a person opens a formal review of this agent\u2019s book. The score itself changes nothing.',
  }[band];
  return { subject_id: f.agent_id, score, band, components, detections, recommendation, automatic_action: false };
}

// ---------- Provider score ----------
export type ProviderType = 'funeral_parlour' | 'doctor' | 'mortuary' | 'hospital' | 'clinic' | 'bank' | 'other';

/** Peer groups compare like with like: a hospital is never compared with a single doctor. */
export const PROVIDER_PEER_GROUP: Record<ProviderType, string> = {
  funeral_parlour: 'Funeral parlours', doctor: 'Individual doctors', mortuary: 'Mortuaries',
  hospital: 'Hospitals', clinic: 'Clinics and day hospitals', bank: 'Banks', other: 'Other providers',
};

export interface ProviderFacts {
  provider_id: string;
  tenant_id: string;
  provider_type: ProviderType;
  phone_on_multiple_claims?: number;
  address_on_multiple_claims?: number;
  claim_volume?: number;
  peer_claim_volume?: number; // baseline for the same provider type
  fraud_linked_claim_count?: number; // claims a person already confirmed
  duplicate_document_count?: number;
  document_anomaly_count?: number;
  /** Hospitals and clinics: deaths recorded at this facility that its own admission register cannot confirm. */
  unconfirmed_admission_count?: number;
  /** Hospitals and clinics: death notifications signed by staff the facility says are not on its staff list. */
  unknown_signatory_count?: number;
}

export function providerIntegrityScore(f: ProviderFacts): IntegrityScore {
  const components: IntegrityScore['components'] = [];
  const detections: Detection[] = [];
  const deduct = (name: string, raw: number, detail: string) => {
    const deduction = Math.min(COMPONENT_CAP, Math.round(raw));
    if (deduction > 0) components.push({ name, deduction, detail });
  };
  const person = 'A person verifies this directly with the provider before any action.';

  if ((f.phone_on_multiple_claims ?? 0) > 1) {
    deduct('shared_phone', (f.phone_on_multiple_claims ?? 0) * 4, `phone on ${f.phone_on_multiple_claims} claims`);
    detections.push({
      rule_id: 'PI-01', flag: 'provider_phone_reused', severity: 'review',
      detail: `The provider\u2019s phone number appears on ${f.phone_on_multiple_claims} claims.`,
      innocent_explanations: ['One provider legitimately serves many families; that is the business.'],
      next_human_step: person,
    });
  }
  if ((f.address_on_multiple_claims ?? 0) > 1) {
    deduct('shared_address', (f.address_on_multiple_claims ?? 0) * 3, `address on ${f.address_on_multiple_claims} claims`);
    detections.push({
      rule_id: 'PI-02', flag: 'provider_address_reused', severity: 'review',
      detail: `The provider\u2019s address appears on ${f.address_on_multiple_claims} claims.`,
      innocent_explanations: ['A single parlour or practice address on many claims is expected.'],
      next_human_step: person,
    });
  }
  // Volume vs peer baseline with innocent control: only count volume far
  // above the peer median, and never below an absolute floor.
  const vol = f.claim_volume ?? 0;
  const peerVol = f.peer_claim_volume ?? 0;
  if (vol >= 10 && peerVol > 0 && vol > peerVol * 3) {
    deduct('volume_vs_peers', 10, `volume ${vol} vs peer baseline ${peerVol}`);
    detections.push({
      rule_id: 'PI-03', flag: 'volume_well_above_peers', severity: 'review',
      detail: `Claim volume ${vol} is more than 3x the peer baseline ${peerVol} for this provider type.`,
      innocent_explanations: ['A large or rural provider naturally handles more claims than small peers.'],
      next_human_step: person,
    });
  }
  if ((f.fraud_linked_claim_count ?? 0) > 0) {
    deduct('confirmed_linked_claims', (f.fraud_linked_claim_count ?? 0) * 12, `${f.fraud_linked_claim_count} claim(s) a person already confirmed`);
    detections.push({
      rule_id: 'PI-04', flag: 'confirmed_fraud_linked_claims', severity: 'priority_review',
      detail: `${f.fraud_linked_claim_count} claim(s) involving this provider were confirmed by a person in earlier reviews.`,
      innocent_explanations: ['A provider can be named on a claim without knowing anything about it.'],
      next_human_step: person,
    });
  }
  if ((f.duplicate_document_count ?? 0) > 0) {
    deduct('duplicate_documents', (f.duplicate_document_count ?? 0) * 6, `${f.duplicate_document_count} duplicate document(s)`);
    detections.push({
      rule_id: 'PI-05', flag: 'duplicate_documents_seen', severity: 'review',
      detail: `${f.duplicate_document_count} document(s) from this provider match documents on other claims.`,
      innocent_explanations: ['Standard form letters hash alike; a template match is not a match of content.'],
      next_human_step: person,
    });
  }
  if ((f.document_anomaly_count ?? 0) > 0) {
    deduct('document_anomalies', (f.document_anomaly_count ?? 0) * 5, `${f.document_anomaly_count} document anomal${f.document_anomaly_count === 1 ? 'y' : 'ies'}`);
    detections.push({
      rule_id: 'PI-06', flag: 'document_anomalies_seen', severity: 'review',
      detail: `${f.document_anomaly_count} document finding(s) from the forensics checks involve this provider.`,
      innocent_explanations: ['Scanning and date-format issues produce findings on clean documents too.'],
      next_human_step: person,
    });
  }

  // Hospital and clinic checks (December 2026). These rely on the facility
  // answering a verification request; a facility that has not answered is a
  // data gap, not a deduction.
  if ((f.provider_type === 'hospital' || f.provider_type === 'clinic') && (f.unconfirmed_admission_count ?? 0) > 0) {
    deduct('unconfirmed_admissions', (f.unconfirmed_admission_count ?? 0) * 8, `${f.unconfirmed_admission_count} death(s) not on the admission register`);
    detections.push({
      rule_id: 'PI-07', flag: 'facility_cannot_confirm_admission', severity: 'priority_review',
      detail: `${f.unconfirmed_admission_count} claim(s) record a death at this facility that its admission register does not confirm.`,
      innocent_explanations: ['Patients brought in dead are often not admitted; registers are kept per ward and may be incomplete.'],
      next_human_step: 'A person asks the facility\u2019s records office, on its published number, to search again.',
    });
  }
  if ((f.provider_type === 'hospital' || f.provider_type === 'clinic') && (f.unknown_signatory_count ?? 0) > 0) {
    deduct('unknown_signatories', (f.unknown_signatory_count ?? 0) * 8, `${f.unknown_signatory_count} signatory(ies) not known to the facility`);
    detections.push({
      rule_id: 'PI-08', flag: 'signatory_not_known_to_facility', severity: 'priority_review',
      detail: `${f.unknown_signatory_count} death notification(s) were signed by someone the facility does not list as staff.`,
      innocent_explanations: ['Locum and community-service doctors are often missing from staff lists.'],
      next_human_step: 'A person checks the signatory with the HPCSA register and the facility.',
    });
  }

  const score = Math.max(0, 100 - components.reduce((s, c) => s + c.deduction, 0));
  const band = bandFor(score);
  const recommendation = {
    trusted: 'Band Trusted: no review indicated by these signals.',
    watch: 'Band Watch: a person keeps an eye on claims naming this provider.',
    elevated: 'Band Elevated: a person reviews recent claims naming this provider.',
    investigate: 'Band Investigate: a person opens a formal review of claims naming this provider. The score itself changes nothing.',
  }[band];
  return { subject_id: f.provider_id, score, band, components, detections, recommendation, automatic_action: false };
}

// Leaderboards: lowest scores first, bands attached. Presentation only.
export interface LeaderboardRow { subject_id: string; score: number; band: IntegrityBand; detection_count: number }

export function leaderboard(scores: IntegrityScore[]): LeaderboardRow[] {
  return scores
    .map((s) => ({ subject_id: s.subject_id, score: s.score, band: s.band, detection_count: s.detections.length }))
    .sort((a, b) => a.score - b.score || a.subject_id.localeCompare(b.subject_id));
}

// ---------- Separate agent dimension scores (December 2026) ----------
// Integrity (above) asks whether a book shows signs of dishonesty. These three
// scores ask different questions, so a careless agent is not mistaken for a
// dishonest one:
//   sales quality          - was the right cover sold to the right person?
//   customer experience    - how do this agent's customers fare afterwards?
//   operational reliability- is the paperwork complete and on time?
// Rates are compared with the agent's peer group. A dimension with no data
// returns no score at all ("no data"); it never defaults to Trusted.

export type AgentDimension = 'sales_quality' | 'customer_experience' | 'operational_reliability';

export interface AgentQualityFacts {
  agent_id: string;
  tenant_id: string;
  // sales quality
  early_lapse_rate?: number; // lapsed within 6 months
  peer_early_lapse_rate?: number;
  cooling_off_cancel_rate?: number;
  peer_cooling_off_cancel_rate?: number;
  replacement_policy_count?: number; // existing cover replaced by a new policy from the same agent
  unaffordable_premium_count?: number; // premium above the insurer's affordability guide for declared income
  // customer experience
  complaint_rate?: number;
  peer_complaint_rate?: number;
  ombud_complaint_count?: number;
  unreachable_policyholder_rate?: number; // welcome call cannot reach the policyholder
  peer_unreachable_policyholder_rate?: number;
  claim_decline_rate?: number; // declines on this agent's book (may show cover misdescribed at sale)
  peer_claim_decline_rate?: number;
  // operational reliability
  incomplete_application_rate?: number;
  peer_incomplete_application_rate?: number;
  median_days_sale_to_submission?: number;
  peer_median_days_sale_to_submission?: number;
  late_banked_premium_count?: number;
  missing_kyc_count?: number;
}

export interface AgentDimensionScore {
  dimension: AgentDimension;
  subject_id: string;
  score: number | null;
  band: IntegrityBand | 'no_data';
  components: { name: string; deduction: number; detail: string }[];
  detections: Detection[];
  inputs_missing: string[];
  recommendation: string;
  automatic_action: false;
}

interface DimInput {
  key: string;
  rule_id: string;
  label: string;
  kind: 'rate' | 'count' | 'days';
  value?: number;
  peer?: number;
  per_unit: number; // deduction per unit (counts) or flat (rates/days)
  innocent: string;
}

function dimensionScore(dimension: AgentDimension, agentId: string, inputs: DimInput[], step: string): AgentDimensionScore {
  const components: AgentDimensionScore['components'] = [];
  const detections: Detection[] = [];
  const missing = inputs.filter((i) => i.value === undefined).map((i) => i.label);
  for (const i of inputs) {
    if (i.value === undefined) continue;
    let deduction = 0;
    let detail = '';
    if (i.kind === 'rate' && rateElevated(i.value, i.peer)) {
      deduction = i.per_unit;
      detail = `${i.label} ${Math.round(i.value * 100)}% vs peers ${Math.round((i.peer ?? 0) * 100)}%`;
    } else if (i.kind === 'days' && i.peer !== undefined && i.value > i.peer * 2 && i.value - i.peer >= 3) {
      deduction = i.per_unit;
      detail = `${i.label} ${i.value} days vs peers ${i.peer} days`;
    } else if (i.kind === 'count' && i.value > 0) {
      deduction = i.value * i.per_unit;
      detail = `${i.label}: ${i.value}`;
    }
    deduction = Math.min(COMPONENT_CAP, Math.round(deduction));
    if (deduction > 0) {
      components.push({ name: i.key, deduction, detail });
      detections.push({ rule_id: i.rule_id, flag: i.key, severity: 'review', detail, innocent_explanations: [i.innocent], next_human_step: step });
    }
  }
  if (missing.length === inputs.length) {
    return { dimension, subject_id: agentId, score: null, band: 'no_data', components, detections, inputs_missing: missing, recommendation: 'No data: this score cannot be calculated yet. No data is not the same as a good score.', automatic_action: false };
  }
  const score = Math.max(0, 100 - components.reduce((s, c) => s + c.deduction, 0));
  const band = bandFor(score);
  const words: Record<AgentDimension, string> = {
    sales_quality: 'sales practice', customer_experience: 'customer outcomes', operational_reliability: 'paperwork and turnaround',
  };
  const recommendation = band === 'trusted'
    ? `Band Trusted on ${words[dimension]}.`
    : `Band ${band[0].toUpperCase()}${band.slice(1)} on ${words[dimension]}: coaching or a review conversation, decided by a person. This is not an integrity finding.`;
  return { dimension, subject_id: agentId, score, band, components, detections, inputs_missing: missing, recommendation, automatic_action: false };
}

export function agentDimensionScores(f: AgentQualityFacts): Record<AgentDimension, AgentDimensionScore> {
  const step = 'The agency manager discusses this with the agent; it feeds coaching, not discipline, unless a person decides otherwise.';
  return {
    sales_quality: dimensionScore('sales_quality', f.agent_id, [
      { key: 'early_lapses', rule_id: 'AQ-S1', label: 'Lapses within 6 months', kind: 'rate', value: f.early_lapse_rate, peer: f.peer_early_lapse_rate, per_unit: 15, innocent: 'Job losses in one area hit one agent\u2019s book harder.' },
      { key: 'cooling_off_cancels', rule_id: 'AQ-S2', label: 'Cooling-off cancellations', kind: 'rate', value: f.cooling_off_cancel_rate, peer: f.peer_cooling_off_cancel_rate, per_unit: 10, innocent: 'Customers change their minds after talking to family.' },
      { key: 'replacements', rule_id: 'AQ-S3', label: 'Existing cover replaced by the same agent', kind: 'count', value: f.replacement_policy_count, per_unit: 4, innocent: 'Replacing an old, expensive policy can be in the customer\u2019s interest.' },
      { key: 'affordability', rule_id: 'AQ-S4', label: 'Premiums above the affordability guide', kind: 'count', value: f.unaffordable_premium_count, per_unit: 3, innocent: 'Declared income may miss household or informal income.' },
    ], step),
    customer_experience: dimensionScore('customer_experience', f.agent_id, [
      { key: 'complaints', rule_id: 'AQ-C1', label: 'Complaint rate', kind: 'rate', value: f.complaint_rate, peer: f.peer_complaint_rate, per_unit: 15, innocent: 'Complaints often concern the product or the insurer, not the agent.' },
      { key: 'ombud_complaints', rule_id: 'AQ-C2', label: 'Ombud complaints', kind: 'count', value: f.ombud_complaint_count, per_unit: 8, innocent: 'An ombud complaint is a question, not a ruling.' },
      { key: 'unreachable', rule_id: 'AQ-C3', label: 'Welcome call could not reach the policyholder', kind: 'rate', value: f.unreachable_policyholder_rate, peer: f.peer_unreachable_policyholder_rate, per_unit: 10, innocent: 'Rural areas have poor signal and phones are shared.' },
      { key: 'claim_declines', rule_id: 'AQ-C4', label: 'Claim declines on this book', kind: 'rate', value: f.claim_decline_rate, peer: f.peer_claim_decline_rate, per_unit: 10, innocent: 'A few large waiting-period declines can skew a small book.' },
    ], step),
    operational_reliability: dimensionScore('operational_reliability', f.agent_id, [
      { key: 'incomplete_applications', rule_id: 'AQ-O1', label: 'Incomplete applications', kind: 'rate', value: f.incomplete_application_rate, peer: f.peer_incomplete_application_rate, per_unit: 10, innocent: 'A new form version often causes a burst of incomplete applications.' },
      { key: 'slow_submission', rule_id: 'AQ-O2', label: 'Median days from sale to submission', kind: 'days', value: f.median_days_sale_to_submission, peer: f.peer_median_days_sale_to_submission, per_unit: 10, innocent: 'Remote areas with poor connectivity submit in batches.' },
      { key: 'late_banking', rule_id: 'AQ-O3', label: 'Cash premiums banked late', kind: 'count', value: f.late_banked_premium_count, per_unit: 3, innocent: 'Bank branches can be far away; late banking is not missing money.' },
      { key: 'missing_kyc', rule_id: 'AQ-O4', label: 'Applications missing identity documents', kind: 'count', value: f.missing_kyc_count, per_unit: 2, innocent: 'Documents are often sent separately and matched later.' },
    ], step),
  };
}

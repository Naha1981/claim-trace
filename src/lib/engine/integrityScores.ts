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
export type ProviderType = 'funeral_parlour' | 'doctor' | 'mortuary' | 'bank' | 'other';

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

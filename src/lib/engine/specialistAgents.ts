// The six specialist agents that were "planned": intake triage, policy servicing,
// payout operations, provider network liaison, ombud and complaints, and
// retention and lapse watch.
//
// Deterministic rules over the claim record, no AI model. Each agent reads,
// counts and proposes; none decides, pays, sends or contacts anyone. Where data
// the insurer has not supplied is needed (premium history, for example), the
// agent uses a labelled synthetic stand-in, and the real feed plugs into the
// same input. Every output says what was checked, what it found with an
// evidence class, the innocent explanation, and the next step for a person.

import { SYNTHETIC_PROVIDER_LABEL } from '../providers/catalogue';

export const SPECIALIST_AGENT_IDS = ['intake_fnol_triage', 'policy_servicing', 'payout_operations', 'provider_network_liaison', 'ombud_complaints', 'retention_lapse_watch'] as const;
export type SpecialistAgentId = (typeof SPECIALIST_AGENT_IDS)[number];
export const isSpecialistAgent = (x: string): x is SpecialistAgentId => (SPECIALIST_AGENT_IDS as readonly string[]).includes(x);

/** Thresholds are illustrative, not calibrated; the insurer sets its own. */
export const SPECIALIST_THRESHOLDS = {
  fastLaneMaxCents: 3_000_000, // R30 000
  earlyClaimDays: 180,
  complaintTargetDays: 42, // six weeks: an internal target the insurer sets, not a legal deadline
  reinstatedBeforeDeathDays: 90,
  intermediaryMinClaims: 5,
  intermediaryMultiple: 2,
};

export type SpecialistClaim = {
  claim_id: string; policy_id: string; claim_type: string; status: string;
  date_of_death?: string; amount_claimed_cents: number; amount_approved_cents: number; amount_paid_cents: number;
  channel?: string; agent_id?: string;
  clock_status: string; clock_due_at: string | null;
  required_documents: string[]; documents: { document_type: string }[];
  indicators: { rule_id: string; severity: string; status: string; summary: string }[];
  consent_ids: string[]; submitted_at: string; decided_at?: string;
  payment_instruction?: Record<string, unknown>;
  document_findings?: { summary: string; signatures?: unknown[] }[];
};
export type SpecialistContext = {
  /** Other claims in the same organisation (never another insurer's). */
  tenantClaims: SpecialistClaim[];
  adverseActions: { claim_id: string; action_type: string; status: string; created_at: string }[];
  appeals: { claim_id: string; status: string; created_at: string; decision?: { outcome: string; at: string } }[];
  /** Premium history from the insurer's feed. When absent, the agent uses a labelled synthetic history. */
  premiums?: PremiumEvent[];
  now: Date;
};
export type PremiumEvent = { month: string; status: 'paid' | 'missed' | 'reinstated' | 'lapsed' };
export type AgentFinding = { summary: string; evidence_class: 'Verified Fact' | 'Inference' | 'Unknown' | 'Synthetic' };
export type ProposedCheck = { kind: string; why: string; executed: false };
export type SpecialistOutput = {
  checks_run: string[]; findings: AgentFinding[]; conflicts: string[]; innocent_explanations: string[];
  next_human_step: string; proposed_checks: ProposedCheck[]; lane?: 'fast' | 'standard' | 'review'; synthetic_inputs: string[];
};

const DAY = 86_400_000;
const days = (a: string | undefined, b: Date) => { const t = a ? Date.parse(a) : NaN; return Number.isFinite(t) ? Math.floor((b.getTime() - t) / DAY) : null; };
const rand = (c: number) => `R${(c / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;
const missingDocs = (c: SpecialistClaim) => { const have = new Set(c.documents.map((d) => d.document_type)); return c.required_documents.filter((d) => !have.has(d)); };
const openIndicators = (c: SpecialistClaim) => c.indicators.filter((i) => i.status === 'open');
const blank = (): SpecialistOutput => ({ checks_run: [], findings: [], conflicts: [], innocent_explanations: [], next_human_step: 'A person reviews and decides.', proposed_checks: [], synthetic_inputs: [] });

/** A stable made-up 12-month premium history for a policy, used only when the insurer's feed is not connected. */
export function syntheticPremiumHistory(policyId: string, deathIso: string | undefined, now: Date): PremiumEvent[] {
  let h = 0x811c9dc5; for (let i = 0; i < policyId.length; i++) { h ^= policyId.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const end = deathIso && Number.isFinite(Date.parse(deathIso)) ? new Date(deathIso) : now;
  const months: PremiumEvent[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1));
    months.push({ month: d.toISOString().slice(0, 7), status: 'paid' });
  }
  const variant = h % 4; // 0: always paid; 1: one missed; 2: lapsed then reinstated two months before death; 3: two missed recently
  if (variant === 1) months[4].status = 'missed';
  if (variant === 2) { months[7].status = 'missed'; months[8].status = 'lapsed'; months[9].status = 'reinstated'; }
  if (variant === 3) { months[10].status = 'missed'; months[11].status = 'missed'; }
  return months;
}

export function runSpecialistAgent(id: SpecialistAgentId, c: SpecialistClaim | null, ctx: SpecialistContext, message = ''): SpecialistOutput {
  const out = blank();
  if (!c) {
    out.checks_run.push('registry lookup');
    out.findings.push({ summary: 'Give me a claim reference and I will work on that claim.', evidence_class: 'Unknown' });
    out.next_human_step = 'A person picks the claim.';
    return out;
  }
  switch (id) {
    case 'intake_fnol_triage': {
      out.checks_run.push('claim read', 'required documents compared', 'consent read', 'open indicators read');
      const missing = missingDocs(c);
      const open = openIndicators(c);
      const high = open.filter((i) => /high|priority/i.test(i.severity));
      if (missing.length) out.findings.push({ summary: `Missing ${missing.length} document(s): ${missing.join(', ')}.`, evidence_class: 'Verified Fact' });
      else out.findings.push({ summary: 'All required documents are on file.', evidence_class: 'Verified Fact' });
      if (!c.consent_ids.length) out.findings.push({ summary: 'No consent record is linked to this claim.', evidence_class: 'Verified Fact' });
      if (!c.date_of_death) out.findings.push({ summary: 'No date of death captured.', evidence_class: 'Verified Fact' });
      if (open.length) out.findings.push({ summary: `${open.length} open indicator(s), ${high.length} high.`, evidence_class: 'Verified Fact' });
      out.lane = high.length ? 'review' : missing.length || !c.consent_ids.length || !c.date_of_death || open.length || c.amount_claimed_cents > SPECIALIST_THRESHOLDS.fastLaneMaxCents ? 'standard' : 'fast';
      out.findings.push({ summary: `Suggested lane: ${out.lane}${out.lane === 'fast' ? ` (complete file, no open indicators, ${rand(c.amount_claimed_cents)} at or under ${rand(SPECIALIST_THRESHOLDS.fastLaneMaxCents)})` : ''}.`, evidence_class: 'Inference' });
      out.innocent_explanations.push('Families often send documents in stages; a missing document is a request, not a concern.');
      out.next_human_step = missing.length ? 'A person sends the document request (draft prepared for approval).' : 'A person confirms the lane and assigns the claim.';
      break;
    }
    case 'policy_servicing': {
      out.checks_run.push('claim read', 'other claims on this policy read', 'payment instruction read');
      const same = ctx.tenantClaims.filter((x) => x.policy_id === c.policy_id && x.claim_id !== c.claim_id);
      out.findings.push({ summary: same.length ? `${same.length} other claim(s) on policy ${c.policy_id}: ${same.map((x) => `${x.claim_id} (${x.status})`).slice(0, 5).join(', ')}.` : `No other claims on policy ${c.policy_id}.`, evidence_class: 'Verified Fact' });
      if (same.some((x) => x.date_of_death && x.date_of_death === c.date_of_death)) out.conflicts.push('Another claim on this policy has the same date of death.');
      out.findings.push({ summary: c.payment_instruction ? 'A payment instruction is recorded. Any change to it needs the signed form and a call-back on a number from the policy file.' : 'No payment instruction yet.', evidence_class: 'Verified Fact' });
      out.innocent_explanations.push('A family policy covers several lives, so more than one claim on a policy is normal over time.');
      out.next_human_step = 'A person handles any beneficiary or bank change with the signed form and an independent call-back.';
      break;
    }
    case 'payout_operations': {
      out.checks_run.push('claim read', 'payout readiness checklist');
      const blockers: string[] = [];
      const missing = missingDocs(c);
      if (missing.length) blockers.push(`${missing.length} document(s) missing`);
      if (openIndicators(c).length) blockers.push(`${openIndicators(c).length} open indicator(s)`);
      if (!c.amount_approved_cents) blockers.push('no approved amount');
      if (!c.payment_instruction) blockers.push('no payment instruction');
      if (c.amount_paid_cents >= c.amount_approved_cents && c.amount_approved_cents > 0) blockers.push('already paid in full');
      out.findings.push(blockers.length
        ? { summary: `Not ready for payout approval: ${blockers.join('; ')}.`, evidence_class: 'Verified Fact' }
        : { summary: `Ready for a person to approve payout of ${rand(c.amount_approved_cents - c.amount_paid_cents)}.`, evidence_class: 'Verified Fact' });
      out.proposed_checks.push({ kind: 'bank_verification', why: 'Confirm the payout account is open and held under the claimant\'s ID before payment.', executed: false });
      if (/\b(pay|release|transfer|eft)\b/i.test(message)) out.findings.push({ summary: 'I cannot pay, release or transfer money. Payment is approved and released by people only.', evidence_class: 'Verified Fact' });
      out.innocent_explanations.push('A blocker is a step still to do, not a sign of a problem.');
      out.next_human_step = blockers.length ? 'A person clears the blockers above.' : 'Two people approve and release payment in the payment system.';
      break;
    }
    case 'provider_network_liaison': {
      out.checks_run.push('claim read', 'intermediary claim counts in this organisation');
      const t = SPECIALIST_THRESHOLDS;
      if (!c.agent_id) out.findings.push({ summary: 'No intermediary (agent or broker) is recorded on this claim.', evidence_class: 'Verified Fact' });
      else {
        const mine = ctx.tenantClaims.filter((x) => x.agent_id === c.agent_id);
        const early = (xs: SpecialistClaim[]) => xs.filter((x) => x.indicators.some((i) => /early|inception|waiting/i.test(`${i.rule_id} ${i.summary}`))).length;
        const others = ctx.tenantClaims.filter((x) => x.agent_id && x.agent_id !== c.agent_id);
        const myRate = mine.length ? early(mine) / mine.length : 0;
        const peerRate = others.length ? early(others) / others.length : 0;
        out.findings.push({ summary: `Intermediary ${c.agent_id}: ${mine.length} claim(s) here, ${early(mine)} with an early-claim indicator (peers ${Math.round(peerRate * 100)}%).`, evidence_class: 'Verified Fact' });
        if (mine.length >= t.intermediaryMinClaims && peerRate > 0 && myRate >= peerRate * t.intermediaryMultiple) out.findings.push({ summary: `Early-claim share is at least ${t.intermediaryMultiple} times peers. Lead for the network team to look at, not a finding.`, evidence_class: 'Inference' });
      }
      const signed = (c.document_findings ?? []).some((f) => Array.isArray(f.signatures) && f.signatures.length);
      out.proposed_checks.push({ kind: 'doctor_register', why: signed ? 'A doctor signature is on file; confirm the registration is active.' : 'Confirm the certifying doctor\'s registration once captured.', executed: false });
      out.proposed_checks.push({ kind: 'company_register', why: 'Confirm the funeral parlour is a registered, active company.', executed: false });
      out.innocent_explanations.push('A busy agent in a poorer area sells many small policies, and older clients claim sooner.');
      out.next_human_step = 'A person on the network team reviews the intermediary and runs any register check they approve.';
      break;
    }
    case 'ombud_complaints': {
      out.checks_run.push('claim read', 'adverse actions read', 'appeals read');
      const acts = ctx.adverseActions.filter((a) => a.claim_id === c.claim_id);
      const aps = ctx.appeals.filter((a) => a.claim_id === c.claim_id);
      out.findings.push({ summary: `${acts.length} adverse action(s) and ${aps.length} complaint or appeal record(s) on this claim.`, evidence_class: 'Verified Fact' });
      for (const a of aps) {
        const age = days(a.created_at, ctx.now) ?? 0;
        if (a.status === 'received') {
          const left = SPECIALIST_THRESHOLDS.complaintTargetDays - age;
          out.findings.push({ summary: `Complaint open ${age} day(s); ${left >= 0 ? `${left} day(s) left` : `${-left} day(s) past`} the internal ${SPECIALIST_THRESHOLDS.complaintTargetDays}-day target.`, evidence_class: 'Verified Fact' });
          if (left < 7) out.conflicts.push('A complaint is near or past the internal response target.');
        } else out.findings.push({ summary: `Complaint ${a.status}${a.decision ? ` on ${a.decision.at.slice(0, 10)}` : ''}.`, evidence_class: 'Verified Fact' });
      }
      if (acts.some((a) => a.status === 'active') && !aps.length) out.findings.push({ summary: 'An adverse decision is active. The claimant must be told how to complain and that the ombud is free.', evidence_class: 'Inference' });
      out.innocent_explanations.push('A complaint is the claimant\'s right and says nothing about the claim itself.');
      out.next_human_step = 'A person drafts the response for approval; the reply includes the ombud route.';
      break;
    }
    case 'retention_lapse_watch': {
      out.checks_run.push('claim read', 'premium history read');
      let hist = ctx.premiums;
      if (!hist?.length) { hist = syntheticPremiumHistory(c.policy_id, c.date_of_death, ctx.now); out.synthetic_inputs.push(`premium history (${SYNTHETIC_PROVIDER_LABEL}; the insurer's premium feed is not connected)`); }
      const cls: AgentFinding['evidence_class'] = ctx.premiums?.length ? 'Verified Fact' : 'Synthetic';
      const missed = hist.filter((m) => m.status === 'missed').length;
      out.findings.push({ summary: `${hist.length} months of premiums: ${missed} missed, ${hist.filter((m) => m.status === 'lapsed').length} lapsed, ${hist.filter((m) => m.status === 'reinstated').length} reinstated.`, evidence_class: cls });
      const reinstated = [...hist].reverse().find((m) => m.status === 'reinstated');
      if (reinstated && c.date_of_death) {
        const gap = Math.floor((Date.parse(c.date_of_death) - Date.parse(`${reinstated.month}-01`)) / DAY);
        if (gap >= 0 && gap <= SPECIALIST_THRESHOLDS.reinstatedBeforeDeathDays) out.findings.push({ summary: `Policy reinstated ${gap} day(s) before the death. Check the reinstatement terms and any health declaration.`, evidence_class: 'Inference' });
      }
      const lastTwo = hist.slice(-2);
      if (lastTwo.length === 2 && lastTwo.every((m) => m.status === 'missed')) out.findings.push({ summary: 'The last two premiums were missed. Check whether cover was in force on the date of death (grace period).', evidence_class: 'Inference' });
      out.innocent_explanations.push('Debit-order failures are common after a job loss or bank change; many families pay late and catch up.');
      out.next_human_step = 'A person checks cover was in force on the date of death before any decision.';
      break;
    }
  }
  return out;
}

/** The sample claim book's preview record, mapped to what the specialists read. Unknown fields stay empty (a data gap, never a finding). */
export type PreviewLike = {
  claim_id: string; policy_ref: string; submitted_at: string; inception_to_death_days: number; death_to_reg_days: number; claim_amount: number; status: string;
  living_person_signal: boolean; dha_office_outlier: boolean; certifier_cluster_id: string | null; avs_r_status: string; agent_churn_flag: boolean;
  parlour_name: string; has_dispute_notice: boolean; dispute_opened_at: string | null;
};
export function specialistInputsFromPreview(p: PreviewLike, all: PreviewLike[], now: Date): { claim: SpecialistClaim; ctx: SpecialistContext } {
  const toClaim = (x: PreviewLike): SpecialistClaim => {
    const ind = (rule_id: string, severity: string, summary: string) => ({ rule_id, severity, status: 'open', summary });
    const indicators = [
      ...(x.inception_to_death_days >= 0 && x.inception_to_death_days < SPECIALIST_THRESHOLDS.earlyClaimDays ? [ind('EARLY', 'medium', `early claim: death ${x.inception_to_death_days} days after inception`)] : []),
      ...(x.living_person_signal ? [ind('LIVING', 'high', 'living-person signal')] : []),
      ...(x.dha_office_outlier ? [ind('DHA_OFFICE', 'medium', 'Home Affairs office outlier')] : []),
      ...(x.certifier_cluster_id ? [ind('CERTIFIER', 'medium', `certifier cluster ${x.certifier_cluster_id}`)] : []),
      ...(x.avs_r_status === 'MISMATCH' ? [ind('AVS', 'high', 'bank account verification mismatch')] : []),
    ];
    return {
      claim_id: x.claim_id, policy_id: x.policy_ref, claim_type: 'funeral', status: x.status, amount_claimed_cents: Math.round(x.claim_amount * 100), amount_approved_cents: 0, amount_paid_cents: 0,
      agent_id: x.agent_churn_flag ? 'agent with churn flag' : undefined, clock_status: 'unknown', clock_due_at: null, required_documents: [], documents: [], indicators, consent_ids: [], submitted_at: x.submitted_at,
    };
  };
  return {
    claim: toClaim(p),
    ctx: {
      tenantClaims: all.map(toClaim), adverseActions: [],
      appeals: all.filter((x) => x.has_dispute_notice && x.dispute_opened_at).map((x) => ({ claim_id: x.claim_id, status: 'received', created_at: x.dispute_opened_at! })),
      now,
    },
  };
}

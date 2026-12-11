import type { ClaimRow, Finding } from './leakageEngine';
import { policyAge, POLICY_AGE_BAND_LABELS } from './policyAge';

// F-4 risk tiering. Turns the rule findings on one claim into a score and a
// tier, with a plain "why this tier" line. A tier is review priority only: a
// lead, never a verdict, and never an automatic decision.
//
// Thresholds and weights are illustrative defaults. An insurer can pass its own
// through TieringConfig (see docs/LOOKBACK_SPEC.md).

export type RiskTier = 'High' | 'Medium' | 'Low';

export type TieringConfig = {
  high_at: number; // score at or above this is High
  medium_at: number; // score at or above this is Medium
  ring_size: number; // claims (or lives) on one account, document, beneficiary or holder that make a ring
  same_life_policies: number; // policies on one insured life that make the same-life-many-policies signature
  early_days: number; // a claim this many days or fewer after policy start weighs at least 3
  waiting_weight: number; // weight of a claim inside the waiting period (months 1-6)
  family_cap_volume: number; // a shared-surname group at or above this size is not softened
  weights: Record<string, number>;
};

export const DEFAULT_RULE_WEIGHT: Record<string, number> = {
  'Possible duplicate payment': 3,
  'Paid twice under one claim reference': 5,
  'Unnatural death without a SAPS case number': 2,
  'SAPS case number is not in the usual format': 2,
  'SAPS case opened before the death': 3,
  'Same insured, date and amount on different references': 3,
  'Shared bank account across unrelated claims': 3,
  'Reused document across claims': 3,
  'Beneficiary across unrelated lives': 3,
  'Same insured identity paid more than once': 3,
  "Cover held over another person's life": 3,
  'Claim soon after policy start': 3, // months 7-12; months 1-6 use waiting_weight
  'Natural death inside the waiting period': 5,
  'Amount far above typical claim': 2,
  'Claim reported long after the event': 2,
  'Originator concentration': 1,
  'Elevated early-claim rate against peers': 4,
  'Funeral parlour across many claims': 1,
  'Certifying doctor across many claims': 1,
  // The file contradicts itself: a person checks before payment.
  'ID number fails its check digit': 5,
  'ID gender digit differs from the recorded gender': 5,
  'Birth date differs from the ID number': 5,
  'Bank account number cannot be valid': 5,
  'One ID number under different names': 3,
  'Shared phone number across unrelated claims': 2,
  'Shared e-mail address across unrelated claims': 2,
  'Shared address across unrelated claims': 2,
  // Leakage: money already out of the door.
  'Paid above the cover amount': 5,
  'Paid more than the benefit due': 5,
  'Parlour paid more than its invoice': 5,
  'Premium arrears not deducted from the payout': 3,
  'Paid while premiums had stopped': 4,
  'Excess not recovered': 3,
  'Salvage not recovered': 3,
  'Third-party recovery not claimed': 3,
  'Paid less than the benefit due': 2,
  'Policy reinstated shortly before death': 3,
  'Many late death registrations at one Home Affairs office': 2,
};

export const DEFAULT_TIERING: TieringConfig = {
  high_at: 5,
  medium_at: 3,
  ring_size: 4,
  same_life_policies: 3,
  early_days: 90,
  waiting_weight: 4,
  family_cap_volume: 8,
  weights: DEFAULT_RULE_WEIGHT,
};

// Rules that can form a ring when one value links several claims or lives.
const RING_RULES = new Set([
  'Shared bank account across unrelated claims',
  'Reused document across claims',
  'Beneficiary across unrelated lives',
  'Same insured identity paid more than once',
  "Cover held over another person's life",
  'Shared phone number across unrelated claims',
  'Shared e-mail address across unrelated claims',
]);
const CONTACT_RULES = new Set(['Shared phone number across unrelated claims', 'Shared e-mail address across unrelated claims']);

// Independent families. Two different families on one claim earn a stacking
// bonus; two rules from one family share a source and do not.
const FAMILY: Record<string, string> = {
  'Possible duplicate payment': 'payment',
  'Paid twice under one claim reference': 'payment',
  'Unnatural death without a SAPS case number': 'registry',
  'SAPS case number is not in the usual format': 'registry',
  'SAPS case opened before the death': 'registry',
  'Same insured, date and amount on different references': 'payment',
  'Same insured identity paid more than once': 'life',
  'Shared bank account across unrelated claims': 'money',
  'Beneficiary across unrelated lives': 'people',
  "Cover held over another person's life": 'people',
  'Reused document across claims': 'document',
  'Claim soon after policy start': 'timing',
  'Natural death inside the waiting period': 'timing',
  'Elevated early-claim rate against peers': 'timing',
  'Claim reported long after the event': 'timing',
  'Amount far above typical claim': 'amount',
  'ID number fails its check digit': 'identity',
  'ID gender digit differs from the recorded gender': 'identity',
  'Birth date differs from the ID number': 'identity',
  'One ID number under different names': 'identity',
  'Bank account number cannot be valid': 'money',
  'Shared phone number across unrelated claims': 'contact',
  'Shared e-mail address across unrelated claims': 'contact',
  'Shared address across unrelated claims': 'contact',
  'Paid above the cover amount': 'overpaid',
  'Paid more than the benefit due': 'overpaid',
  'Parlour paid more than its invoice': 'overpaid',
  'Premium arrears not deducted from the payout': 'overpaid',
  'Paid while premiums had stopped': 'policy',
  'Policy reinstated shortly before death': 'policy',
  'Many late death registrations at one Home Affairs office': 'registry',
};

const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();
const surname = (name: string | undefined) => {
  const parts = norm(name).split(/\s+/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 1] : '';
};
const dayGap = (from: string | undefined, to: string | undefined) => {
  const a = Date.parse(from ?? '');
  const b = Date.parse(to ?? '');
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86400000) : NaN;
};

export type TierResult = { score: number; tier: RiskTier; basis: string; ring: boolean };

export function tierFromScore(score: number, cfg: TieringConfig = DEFAULT_TIERING): RiskTier {
  if (score >= cfg.high_at) return 'High';
  if (score >= cfg.medium_at) return 'Medium';
  return 'Low';
}

// Size of the link: distinct lives for people rules, distinct claims otherwise.
function linkSize(f: Finding): number {
  if (f.rule === 'Beneficiary across unrelated lives' || f.rule === "Cover held over another person's life") {
    return new Set(f.evidence_rows.map((r) => norm(r.insured_id || r.insured_name || r.claim_ref))).size;
  }
  if (CONTACT_RULES.has(f.rule)) return new Set(f.evidence_rows.map((r) => norm(r.claimant_name || r.beneficiary_name || r.claim_ref))).size;
  return f.claim_refs.length;
}

// One family can explain a group that shares a surname and is not too big.
// Softens a ring to Medium, never removes the flag, and says so.
function looksLikeOneFamily(f: Finding, cfg: TieringConfig): boolean {
  if (f.claim_refs.length >= cfg.family_cap_volume) return false;
  const rows = f.evidence_rows;
  // Prefer the insured names. Fall back to claimant names only when they are
  // different people: one claimant for every life is a collector, not a family.
  let names = rows.map((r) => surname(r.insured_name));
  if (names.some((n) => !n)) {
    if (new Set(rows.map((r) => norm(r.claimant_name))).size < 2) return false;
    names = rows.map((r) => surname(r.claimant_name));
  }
  if (names.some((n) => !n)) return false;
  return new Set(names).size === 1;
}

export function scoreClaim(findings: Finding[], claimRows: ClaimRow[], cfg: TieringConfig = DEFAULT_TIERING): TierResult {
  const rules = [...new Set(findings.map((f) => f.rule))];
  const first = claimRows[0];
  const parts: string[] = [];
  let base = 0;
  for (const rule of rules) {
    let w = cfg.weights[rule] ?? 1;
    let label = rule;
    if (rule === 'Claim soon after policy start' && first) {
      const d = dayGap(first.policy_inception_date, first.claim_date);
      if (Number.isFinite(d) && d >= 0 && d <= cfg.early_days) w = Math.max(w, 3);
      const band = policyAge(first).band;
      if (band === 'waiting') w = Math.max(w, cfg.waiting_weight ?? DEFAULT_TIERING.waiting_weight);
      if (band === 'waiting' || band === 'months_7_12') label = `${rule}, ${POLICY_AGE_BAND_LABELS[band].toLowerCase()}`;
    }
    base += w;
    parts.push(`${label} (${w})`);
  }

  const families = new Set(rules.filter((r) => (cfg.weights[r] ?? 1) >= 2).map((r) => FAMILY[r]).filter(Boolean));
  const stacked = families.size >= 2;
  let score = base + (stacked ? 1 : 0);
  const notes: string[] = [];
  if (stacked) notes.push('two independent rule families hit this claim (+1)');

  // Ring: one account, document, beneficiary, holder or life links enough claims.
  const ringFindings = findings.filter((f) => RING_RULES.has(f.rule) && linkSize(f) >= cfg.ring_size);
  // Same life, many policies: one insured identity on several policies held by different people.
  const sameLife = findings.some((f) => {
    if (f.rule !== 'Same insured identity paid more than once') return false;
    const policies = new Set(f.evidence_rows.map((r) => norm(r.policy_ref)).filter(Boolean)).size;
    const holders = new Set(f.evidence_rows.map((r) => norm(r.policyholder_id)).filter(Boolean)).size;
    return policies >= cfg.same_life_policies && holders >= 2;
  });
  let ring = false;
  if (ringFindings.length || sameLife) {
    const family = ringFindings.length > 0 && !sameLife && ringFindings.every((f) => looksLikeOneFamily(f, cfg));
    // An unusual amount alone does not overrule the family check: product mix explains most of them.
    const strongStack = [...families].filter((x) => x !== 'amount').length >= 2;
    if (family && !strongStack) {
      score = Math.min(Math.max(score, cfg.medium_at), cfg.high_at - 1);
      notes.push('the linked names share one surname, so this may be one family; confirm the household before raising it');
    } else {
      ring = true;
      score = Math.max(score, cfg.high_at);
      notes.push(sameLife ? 'one insured life sits on several policies held by different people' : `one value links at least ${cfg.ring_size} claims or lives`);
    }
  }

  const tier = tierFromScore(score, cfg);
  const basis = `Score ${score}: ${parts.join(' + ')}${notes.length ? '; ' + notes.join('; ') : ''}. ${cfg.high_at} or more is High, ${cfg.medium_at} to ${cfg.high_at - 1} Medium, below ${cfg.medium_at} Low. A tier sets review order only; it is a lead, not a finding of fraud.`;
  return { score, tier, basis, ring };
}

/**
 * Per-product cut-offs: a funeral book that must pay in 48 hours may want a
 * different High line from a life book. Keys are product names, compared
 * without case. A product without an entry uses the defaults.
 */
export type ProductThresholds = Record<string, { high_at: number; medium_at: number }>;

export function cleanThresholds(raw: unknown): ProductThresholds {
  const out: ProductThresholds = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [product, v] of Object.entries(raw as Record<string, unknown>).slice(0, 20)) {
    const t = v as { high_at?: unknown; medium_at?: unknown } | null;
    const high = Number(t?.high_at), medium = Number(t?.medium_at);
    const key = product.trim().toLowerCase().slice(0, 60);
    if (!key || !Number.isInteger(high) || !Number.isInteger(medium)) continue;
    if (medium < 1 || high <= medium || high > 20) continue;
    out[key] = { high_at: high, medium_at: medium };
  }
  return out;
}

export function tieringForProduct(thresholds: ProductThresholds | undefined, product: string | undefined, base: TieringConfig = DEFAULT_TIERING): TieringConfig {
  const t = thresholds?.[String(product ?? '').trim().toLowerCase()];
  return t ? { ...base, high_at: t.high_at, medium_at: t.medium_at } : base;
}

import { analyseRows, claimStatusKind, claimPaymentStatusIndex, type ClaimRow, type Finding, type PaymentStatusKind } from './leakageEngine';
import { moneyOrNull } from './claimDataChecks';
import { addSaBusinessDays } from './timers';
import type { IngestReport } from './claimsFileIngest';
import { round2 } from './num';
import { DEFAULT_RULE_WEIGHT, scoreClaim, tieringForProduct, type ProductThresholds, type RiskTier } from './riskTiering';
import { deathCause, policyAge, POLICY_AGE_BAND_LABELS, WAITING_PERIOD_MONTHS, type PolicyAgeBand } from './policyAge';
import { buildMonitoring, type Monitoring } from './monitoring';
import { emptyLightTotals, LIGHT_LABEL, LIGHT_MEANING, lightForTier, type Light, type LightTotals } from './trafficLight';

// Six-month claims intelligence review.
// Turns the claim rows and the rule findings into the five sections a claims
// manager asks for: portfolio overview, suspicious claims, investigation
// outcomes, financial position and recommendations. Everything is computed
// from the supplied file only. Where the file does not carry a field, the
// review says "not in this file" and never guesses a number. A flag is a lead
// until a person decides; nothing here is ever labelled confirmed fraud.

export type Analysis = ReturnType<typeof analyseRows>;

export type OutcomeId =
  | 'confirmed_fraud'
  | 'possible_fraud_open'
  | 'administrative_error'
  | 'duplicate_payment'
  | 'policy_administration_error'
  | 'recoverable_overpayment'
  | 'unsubstantiated';

export const OUTCOME_LABELS: Record<OutcomeId, string> = {
  confirmed_fraud: 'Confirmed fraud',
  possible_fraud_open: 'Possible fraud, still open',
  administrative_error: 'Administrative error',
  duplicate_payment: 'Duplicate payment',
  policy_administration_error: 'Incorrect policy administration',
  recoverable_overpayment: 'Recoverable overpayment',
  unsubstantiated: 'Alert not substantiated',
};

// What a person records after looking at a flagged claim. Saved by the screen.
export type Decision = {
  outcome: OutcomeId;
  action: 'accept' | 'reject' | 'escalate';
  rationale: string;
  decided_at: string;
};
export type Decisions = Record<string, Decision>;

export type { RiskTier } from './riskTiering';

// Weights, rings and the stacking bonus live in riskTiering.ts (F-4).
const RULE_WEIGHT = DEFAULT_RULE_WEIGHT;

export type SuspiciousClaim = {
  claim_ref: string;
  policy_ref: string;
  product: string;
  status: PaymentStatusKind;
  payment_status_conflict?: boolean;
  source_status_kinds?: PaymentStatusKind[];
  amount_zar: number | null;
  claim_date: string;
  rules: string[];
  finding_ids: string[];
  evidence_rows: number;
  risk_score: number;
  risk_tier: RiskTier;
  /** Front-page colour: red for High, amber otherwise. */
  light: Light;
  tier_basis: string;
  corroboration: string;
  limitation: string;
  recommended_next_step: string;
  review_status: 'Awaiting human decision' | 'Decided';
  decision?: Decision;
  policy_age_days?: number | null; // days from policy start to the claim date; null when a date is missing
  policy_age_band?: string; // POLICY_AGE_BAND_LABELS
};

type Money = { count: number; value_zar: number };
/** One policy-age band. Counts every row in the file, so the bands add up to the portfolio overview. */
export type EarlyBandRow = {
  band: PolicyAgeBand;
  label: string;
  claims: number;
  value_zar: number;
  paid: Money;
  pending: Money;
  rejected: Money;
  unknown: Money;
  natural_death: Money | null; // null when the file has no cause-of-death column
};
/** Early claims (first 12 months), split at the waiting period. Figures come from the file only; no share is assumed fraudulent. */
export type EarlyClaims = {
  waiting_period_months: number;
  rule_basis: string;
  has_inception_date: boolean;
  has_cause_of_death: boolean;
  bands: EarlyBandRow[]; // waiting, months_7_12, over_12, unknown, in that order
  first_year: { claims: number; paid_zar: number; pending_zar: number };
  note: string;
};

/** Funeral claims still open, measured against the two-business-day clock. The clock here starts at the claim date in the file. */
export type PprClock = { as_of: string; open_funeral: number; past_two_business_days: number; within_two_business_days: number; note: string };
/** One originator, funeral parlour or certifying doctor. Counts only; a high share is a lead, not a finding about a person. */
export type GroupRow = { name: string; claims: number; value_zar: number; share_of_claims: number; flagged: number; high: number; flagged_rate: number };
export type MonthRow = { month: string; claims: number; value_zar: number; flagged: number };

export type ProductSplit = { product: string; claims: number; value_zar: number; paid: number; flagged: number };

export type SourceCheck = {
  declared_rows?: number;
  declared_total_zar?: number;
};

export type Reconciliation = {
  status: 'no_source_totals' | 'matches' | 'differs' | 'incomplete';
  rows_in_file: number;
  total_in_file_zar: number;
  declared_rows: number | null;
  declared_total_zar: number | null;
  rows_difference: number | null;
  total_difference_zar: number | null;
  note: string;
};

export type SixMonthReview = {
  label: 'SYNTHETIC' | 'UPLOADED';
  overview: {
    period_start: string | null;
    period_end: string | null;
    months_covered: number | null;
    claims_received: number;
    rows_read: number | null;
    total_claim_value_zar: number;
    amount_unknown_rows: number;
    paid: { count: number; value_zar: number };
    rejected: { count: number; value_zar: number };
    pending: { count: number; value_zar: number };
    unknown: { count: number; value_zar: number };
    payment_status_conflicts?: number;
    products: ProductSplit[] | null; // null when the file has no product column
    groups: { agents: GroupRow[] | null; parlours: GroupRow[] | null; doctors: GroupRow[] | null }; // null when the file has no such column
    ppr: PprClock | null; // null when the file has no product column or no dates
    missing_documentation: number | null; // null when the file has no document column
    duplicate_records: { export_rows_removed: number; export_rows_retained?: number; repeated_claim_refs: number };
    import_exceptions: string[];
    reconciliation: Reconciliation;
    months: MonthRow[];
  };
  suspicious: SuspiciousClaim[];
  suspicious_summary: { claims: number; high: number; medium: number; low: number; by_rule: Record<string, number> };
  /** Red, amber and green across every claim in the file, with supplied claim values. */
  traffic_light: LightTotals & { meaning: Record<Light, string>; labels: Record<Light, string> };
  /** Leakage, fraud signals, data checks and possible underpayments, with rands at stake per category. */
  by_category?: Analysis['summary']['by_category'];
  outcomes: Array<{ id: OutcomeId; label: string; claims: number; value_zar: number }>;
  awaiting_decision: { claims: number; value_zar: number };
  financial: {
    potential_exposure_zar: number; // paid value on flagged claims, upper bound
    paid_on_flagged_zar: number;
    pending_flagged_zar: number; // flagged but not yet paid: payment could still be held
    duplicate_payment_surplus_zar: number; // the repeat payments only
    // Stages that need real events. They stay empty until the ledger records them.
    payment_prevented_zar: number | null;
    recovery_initiated_zar: number | null;
    cash_received_zar: number | null;
    bank_reconciled_zar: number | null;
    note: string;
  };
  early_claims?: EarlyClaims;
  /** KPIs against the 48-hour deadline, fairness by province and language, and drift by month. */
  monitoring?: Monitoring;
  recommendations: Array<{ title: string; detail: string; basis: string }>;
  limits: string[];
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym.slice(5, 7)} ${ym.slice(0, 4)}`;

function trafficTotals(rows: ClaimRow[], suspicious: SuspiciousClaim[], amountOf: (r: ClaimRow) => number): SixMonthReview['traffic_light'] {
  const totals = emptyLightTotals();
  const lightByRef = new Map(suspicious.map((s) => [s.claim_ref, s.light]));
  const valueByRef = new Map<string, number>();
  for (const r of rows) valueByRef.set(r.claim_ref, Math.max(valueByRef.get(r.claim_ref) ?? 0, amountOf(r)));
  for (const [ref, value] of valueByRef) {
    const light = lightByRef.get(ref) ?? 'green';
    totals[light].claims++;
    totals[light].value_zar = round2(totals[light].value_zar + value);
  }
  return { ...totals, meaning: LIGHT_MEANING, labels: LIGHT_LABEL };
}

export function reconcileSource(rowsInFile: number, totalInFile: number, declared: SourceCheck, amountUnknownRows = 0): Reconciliation {
  const haveDeclared = declared.declared_rows != null || declared.declared_total_zar != null;
  const rowsDiff = declared.declared_rows != null ? rowsInFile - declared.declared_rows : null;
  const totalDiff = declared.declared_total_zar != null ? round2(totalInFile - declared.declared_total_zar) : null;
  const matches = (rowsDiff === null || rowsDiff === 0) && (totalDiff === null || Math.abs(totalDiff) < 0.005);
  return {
    status: amountUnknownRows > 0 ? 'incomplete' : !haveDeclared ? 'no_source_totals' : matches ? 'matches' : 'differs',
    rows_in_file: rowsInFile,
    total_in_file_zar: round2(totalInFile),
    declared_rows: declared.declared_rows ?? null,
    declared_total_zar: declared.declared_total_zar ?? null,
    rows_difference: rowsDiff,
    total_difference_zar: totalDiff,
    note: amountUnknownRows > 0
      ? `${amountUnknownRows} row${amountUnknownRows === 1 ? ' has' : 's have'} no readable amount. The total includes only readable amounts and cannot be confirmed.`
      : !haveDeclared
      ? 'No source totals entered. Enter the row count and total from the insurer system to check this file against it.'
      : matches
        ? 'The file matches the totals you entered.'
        : 'The file does not match the totals you entered. Find out why before relying on any figure below.',
  };
}

// Overlay the decisions a person has recorded onto a review. Pure, so the
// screen can apply it again each time a decision is saved.
export function applyDecisions(review: SixMonthReview, decisions: Decisions): SixMonthReview {
  const suspicious = review.suspicious.map((s) => {
    const decision = decisions[s.claim_ref];
    return { ...s, decision, review_status: decision ? ('Decided' as const) : ('Awaiting human decision' as const) };
  });
  const buckets = new Map<OutcomeId, { claims: number; value_zar: number }>();
  for (const id of Object.keys(OUTCOME_LABELS) as OutcomeId[]) buckets.set(id, { claims: 0, value_zar: 0 });
  let awaitingClaims = 0;
  let awaitingValue = 0;
  for (const s of suspicious) {
    if (s.decision) {
      const b = buckets.get(s.decision.outcome)!;
      b.claims++;
      b.value_zar += s.amount_zar ?? 0;
    } else {
      awaitingClaims++;
      awaitingValue += s.amount_zar ?? 0;
    }
  }
  const outcomes = [...buckets.entries()].map(([id, v]) => ({ id, label: OUTCOME_LABELS[id], claims: v.claims, value_zar: round2(v.value_zar) }));
  const recommendations = review.recommendations.filter((r) => r.title !== 'Clear the review queue');
  if (awaitingClaims > 0) recommendations.push(queueRecommendation(awaitingClaims, awaitingValue));
  return { ...review, suspicious, outcomes, awaiting_decision: { claims: awaitingClaims, value_zar: round2(awaitingValue) }, recommendations };
}

function queueRecommendation(claims: number, value: number) {
  return {
    title: 'Clear the review queue',
    detail: 'Every flagged claim still needs a person to accept, reject or escalate it and record why. Start with High risk.',
    basis: `${claims} flagged claims worth R${Math.round(value).toLocaleString('en-ZA')} are awaiting a human decision.`,
  };
}

function groupBoard(rows: ClaimRow[], field: 'agent' | 'funeral_parlour' | 'doctor', suspicious: SuspiciousClaim[], amountOf: (r: ClaimRow) => number): GroupRow[] | null {
  if (!rows.some((r) => ((r[field] as string) || '').trim() !== '')) return null;
  const tierByRef = new Map(suspicious.map((s) => [s.claim_ref, s.risk_tier]));
  const seen = new Set<string>();
  const m = new Map<string, GroupRow>();
  let total = 0;
  for (const r of rows) {
    const name = ((r[field] as string) || '').trim();
    if (!name) continue;
    total++;
    const g = m.get(name) ?? { name, claims: 0, value_zar: 0, share_of_claims: 0, flagged: 0, high: 0, flagged_rate: 0 };
    g.claims++;
    g.value_zar += amountOf(r);
    const key = field + '|' + name + '|' + r.claim_ref;
    const tier = tierByRef.get(r.claim_ref);
    if (tier && !seen.has(key)) { seen.add(key); g.flagged++; if (tier === 'High') g.high++; }
    m.set(name, g);
  }
  return [...m.values()].map((g) => ({ ...g, value_zar: round2(g.value_zar), share_of_claims: Math.round((g.claims / total) * 10000) / 10000, flagged_rate: g.claims ? Math.round((g.flagged / g.claims) * 10000) / 10000 : 0 }))
    .sort((a, b) => b.flagged - a.flagged || b.high - a.high || b.claims - a.claims || a.name.localeCompare(b.name));
}

function pprClock(rows: ClaimRow[], hasProduct: boolean, asOf: string | null, kindOf: (r: ClaimRow) => PaymentStatusKind): PprClock | null {
  if (!hasProduct || !asOf) return null;
  let open = 0, past = 0;
  for (const r of rows) {
    if (!/funeral/i.test(r.product || '') || kindOf(r) !== 'pending' || !/^\d{4}-\d{2}-\d{2}$/.test(r.claim_date || '')) continue;
    open++;
    if (addSaBusinessDays(r.claim_date, 2).getTime() < new Date(asOf).getTime()) past++;
  }
  return { as_of: asOf, open_funeral: open, past_two_business_days: past, within_two_business_days: open - past, note: 'Clock starts at the claim date in the file. The real start is when every document is received, so treat this as a prompt to check.' };
}

export function buildSixMonthReview(
  rows: ClaimRow[],
  options: {
    analysis?: Analysis;
    ingest?: IngestReport | null;
    synthetic?: boolean;
    source?: SourceCheck;
    decisions?: Decisions;
    /** Per-product High and Medium cut-offs; products without an entry use the defaults. */
    thresholds?: ProductThresholds;
  } = {},
): SixMonthReview {
  const analysis = options.analysis ?? analyseRows(rows);
  const decisions = options.decisions ?? {};
  const ingest = options.ingest ?? null;
  const amountValueOf = (r: ClaimRow) => moneyOrNull(r.amount_zar);
  const amountOf = (r: ClaimRow) => amountValueOf(r) ?? 0;
  const amountUnknownRows = rows.filter((r) => amountValueOf(r) === null).length;
  const kindOf = (r: ClaimRow) => claimStatusKind(r.status || '');
  const paymentStatuses = claimPaymentStatusIndex(rows);
  const conflictCount = [...paymentStatuses.values()].filter(s => s.conflict).length;
  const actionKindOf = (r: ClaimRow): PaymentStatusKind => paymentStatuses.get(r.claim_ref)?.conflict ? 'unknown' : kindOf(r);

  // ---------- A. Portfolio overview ----------
  const dates = rows.map((r) => r.claim_date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const periodStart = ingest?.first_claim_date ?? dates[0] ?? null;
  const periodEnd = ingest?.last_claim_date ?? dates[dates.length - 1] ?? null;
  const monthsCovered =
    ingest?.months_covered ??
    (periodStart && periodEnd
      ? Math.max(1, (Number(periodEnd.slice(0, 4)) - Number(periodStart.slice(0, 4))) * 12 + (Number(periodEnd.slice(5, 7)) - Number(periodStart.slice(5, 7))) + 1)
      : null);

  const bucket = { paid: { count: 0, value_zar: 0 }, rejected: { count: 0, value_zar: 0 }, pending: { count: 0, value_zar: 0 }, unknown: { count: 0, value_zar: 0 } };
  let totalValue = 0;
  for (const r of rows) {
    const k = kindOf(r);
    const a = amountOf(r);
    bucket[k].count++;
    bucket[k].value_zar += a;
    totalValue += a;
  }

  const refCounts = new Map<string, number>();
  for (const r of rows) refCounts.set(r.claim_ref, (refCounts.get(r.claim_ref) ?? 0) + 1);
  const repeatedRefs = [...refCounts.values()].filter((c) => c > 1).length;

  const hasProduct = rows.some((r) => (r.product || '').trim() !== '');
  const hasDocument = rows.some((r) => (r.document_hash || '').trim() !== '');

  // Which claims are flagged, used by several sections.
  const flaggedByRef = new Map<string, Finding[]>();
  for (const f of analysis.findings) {
    for (const ref of f.claim_refs) {
      if (!flaggedByRef.has(ref)) flaggedByRef.set(ref, []);
      flaggedByRef.get(ref)!.push(f);
    }
  }

  const flagCounted = new Set<string>(); // each flagged claim reference counts once, even if the file repeats it
  const productMap = new Map<string, ProductSplit>();
  if (hasProduct) {
    for (const r of rows) {
      const key = (r.product || '').trim() || 'Not stated';
      if (!productMap.has(key)) productMap.set(key, { product: key, claims: 0, value_zar: 0, paid: 0, flagged: 0 });
      const p = productMap.get(key)!;
      p.claims++;
      p.value_zar += amountOf(r);
      if (kindOf(r) === 'paid') p.paid++;
      if (flaggedByRef.has(r.claim_ref) && !flagCounted.has('p' + r.claim_ref)) { flagCounted.add('p' + r.claim_ref); p.flagged++; }
    }
  }

  const monthMap = new Map<string, MonthRow>();
  for (const r of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.claim_date || '')) continue;
    const ym = r.claim_date.slice(0, 7);
    if (!monthMap.has(ym)) monthMap.set(ym, { month: ym, claims: 0, value_zar: 0, flagged: 0 });
    const m = monthMap.get(ym)!;
    m.claims++;
    m.value_zar += amountOf(r);
    if (flaggedByRef.has(r.claim_ref) && !flagCounted.has('m' + r.claim_ref)) { flagCounted.add('m' + r.claim_ref); m.flagged++; }
  }
  const months = [...monthMap.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({ ...m, month: monthLabel(m.month), value_zar: round2(m.value_zar) }));

  const reconciliation = reconcileSource(rows.length, totalValue, options.source ?? {}, amountUnknownRows);

  // ---------- B. Suspicious claims ----------
  const rowByRef = new Map<string, ClaimRow[]>();
  for (const r of rows) {
    if (!rowByRef.has(r.claim_ref)) rowByRef.set(r.claim_ref, []);
    rowByRef.get(r.claim_ref)!.push(r);
  }
  const suspicious: SuspiciousClaim[] = [];
  for (const [ref, findings] of flaggedByRef) {
    const claimRows = rowByRef.get(ref) ?? [];
    const first = claimRows[0];
    if (!first) continue;
    const rules = [...new Set(findings.map((f) => f.rule))];
    const tiering = scoreClaim(findings, claimRows, tieringForProduct(options.thresholds, first.product));
    const score = tiering.score;
    const strongest = findings.slice().sort((a, b) => (RULE_WEIGHT[b.rule] ?? 1) - (RULE_WEIGHT[a.rule] ?? 1))[0];
    const decision = decisions[ref];
    const age = policyAge(first);
    const paymentStatus = paymentStatuses.get(ref);
    // Supplied maximum, not a latest/verified payment. Status conflicts cannot
    // grant action eligibility or establish chronology from row order.
    const knownAmounts = claimRows.map(amountValueOf).filter((amount): amount is number => amount !== null);
    const amount = knownAmounts.length ? round2(Math.max(...knownAmounts)) : null;
    suspicious.push({
      claim_ref: ref,
      policy_ref: first.policy_ref || '',
      product: (first.product || '').trim() || (hasProduct ? 'Not stated' : 'Not in file'),
      status: paymentStatus?.status ?? 'unknown',
      payment_status_conflict: paymentStatus?.conflict ?? false,
      source_status_kinds: paymentStatus?.source_status_kinds ?? [],
      amount_zar: amount,
      claim_date: first.claim_date || '',
      rules,
      finding_ids: findings.map((f) => f.id),
      evidence_rows: new Set(findings.flatMap((f) => f.evidence_rows)).size,
      risk_score: score,
      risk_tier: tiering.tier,
      light: lightForTier(tiering.tier),
      tier_basis: tiering.basis,
      corroboration: `${rules.length} rule(s); related rules may share the same source and are not independent corroboration`,
      limitation: strongest.innocent_explanation + (paymentStatus?.conflict ? ' Contradictory statuses may reflect a legitimate transition, separate benefits or an export error; no chronology is inferred.' : ''),
      recommended_next_step: paymentStatus?.conflict ? 'Reconcile contradictory payment statuses against original transaction history before any prevention or recovery action.' : strongest.next_check,
      review_status: decision ? 'Decided' : 'Awaiting human decision',
      decision,
      policy_age_days: age.days,
      policy_age_band: age.label,
    });
  }
  suspicious.sort((a, b) => b.risk_score - a.risk_score || (b.amount_zar ?? 0) - (a.amount_zar ?? 0) || a.claim_ref.localeCompare(b.claim_ref));

  const by_rule: Record<string, number> = {};
  for (const s of suspicious) for (const rule of s.rules) by_rule[rule] = (by_rule[rule] ?? 0) + 1;

  // ---------- C. Investigation outcomes ----------
  const outcomeBuckets = new Map<OutcomeId, { claims: number; value_zar: number }>();
  for (const id of Object.keys(OUTCOME_LABELS) as OutcomeId[]) outcomeBuckets.set(id, { claims: 0, value_zar: 0 });
  let awaitingClaims = 0;
  let awaitingValue = 0;
  for (const s of suspicious) {
    if (s.decision) {
      const b = outcomeBuckets.get(s.decision.outcome)!;
      b.claims++;
      b.value_zar += s.amount_zar ?? 0;
    } else {
      awaitingClaims++;
      awaitingValue += s.amount_zar ?? 0;
    }
  }
  const outcomes = [...outcomeBuckets.entries()].map(([id, v]) => ({ id, label: OUTCOME_LABELS[id], claims: v.claims, value_zar: round2(v.value_zar) }));

  // ---------- D. Financial position ----------
  let paidOnFlagged = 0;
  let pendingFlagged = 0;
  for (const s of suspicious) {
    if (paymentStatuses.get(s.claim_ref)?.conflict) continue;
    const claimRows = rowByRef.get(s.claim_ref) ?? [];
    const seenSource = new Set<string>();
    for (const r of claimRows) {
      const signature = r.payment_ref ? `payment:${r.payment_ref}` : JSON.stringify(Object.entries(r).filter(([key]) => !['source_row', 'duplicate_export_row'].includes(key)).sort(([a], [b]) => a.localeCompare(b)));
      if (r.duplicate_export_row === 'true' || seenSource.has(signature)) continue;
      seenSource.add(signature);
      const k = kindOf(r);
      if (k === 'paid') paidOnFlagged += amountOf(r);
      else if (k === 'pending') pendingFlagged += amountOf(r);
    }
  }
  // Candidate repeat transactions only where distinct payment references are
  // supplied. Repeated export rows are not additional debits or recoveries.
  let dupSurplus = 0;
  for (const [reference, claimRows] of rowByRef) {
    if (claimRows.length < 2 || paymentStatuses.get(reference)?.conflict) continue;
    const payments = new Map<string, ClaimRow>();
    for (const row of claimRows) if (kindOf(row) === 'paid' && row.payment_ref && row.duplicate_export_row !== 'true' && !payments.has(row.payment_ref)) payments.set(row.payment_ref, row);
    const paidRows = [...payments.values()].sort((a, b) => (a.payment_date || a.claim_date || '').localeCompare(b.payment_date || b.claim_date || ''));
    for (const r of paidRows.slice(1)) dupSurplus += amountOf(r);
  }

  // ---------- Early claims: policy age at claim, split at the waiting period ----------
  const hasInception = rows.some((r) => (r.policy_inception_date || '').trim() !== '');
  const hasCause = rows.some((r) => (r.cause_of_death || '').trim() !== '');
  const zero = (): Money => ({ count: 0, value_zar: 0 });
  const bandRows = new Map<PolicyAgeBand, EarlyBandRow>();
  for (const band of ['waiting', 'months_7_12', 'over_12', 'unknown'] as PolicyAgeBand[]) {
    bandRows.set(band, { band, label: POLICY_AGE_BAND_LABELS[band], claims: 0, value_zar: 0, paid: zero(), pending: zero(), rejected: zero(), unknown: zero(), natural_death: hasCause ? zero() : null });
  }
  for (const r of rows) {
    const b = bandRows.get(policyAge(r).band)!;
    const a = amountOf(r);
    b.claims++;
    b.value_zar += a;
    const k = kindOf(r);
    b[k].count++;
    b[k].value_zar += a;
    if (b.natural_death && deathCause(r.cause_of_death) === 'natural') {
      b.natural_death.count++;
      b.natural_death.value_zar += a;
    }
  }
  const roundMoney = (m: Money): Money => ({ count: m.count, value_zar: round2(m.value_zar) });
  const bands = [...bandRows.values()].map((b) => ({ ...b, value_zar: round2(b.value_zar), paid: roundMoney(b.paid), pending: roundMoney(b.pending), rejected: roundMoney(b.rejected), unknown: roundMoney(b.unknown), natural_death: b.natural_death ? roundMoney(b.natural_death) : null }));
  const waitingBand = bands[0];
  const sevenTwelve = bands[1];
  const earlyClaims: EarlyClaims = {
    waiting_period_months: WAITING_PERIOD_MONTHS,
    rule_basis: `PPR Rule 2A.6 allows a funeral waiting period of at most ${WAITING_PERIOD_MONTHS} months for natural death and none for accidental death. Months 1–6 normally pay accidental death only; months 7–12 are payable but premium history is short.`,
    has_inception_date: hasInception,
    has_cause_of_death: hasCause,
    bands,
    first_year: {
      claims: waitingBand.claims + sevenTwelve.claims,
      paid_zar: round2(waitingBand.paid.value_zar + sevenTwelve.paid.value_zar),
      pending_zar: round2(waitingBand.pending.value_zar + sevenTwelve.pending.value_zar),
    },
    note: (hasInception ? 'Counts and rands come from this file only. Paid is money already out; pending could still be held. No share of these claims is assumed fraudulent: a person decides each one.' : 'No policy inception date in this file, so policy age cannot be worked out. Every claim sits in Unknown.') +
      (hasCause ? '' : ' No cause-of-death column, so natural and accidental deaths cannot be told apart in months 1–6.'),
  };

  // ---------- E. Recommendations (each one cites the count it comes from) ----------
  const recs: SixMonthReview['recommendations'] = [];
  const rc = (rule: string) => by_rule[rule] ?? 0;
  if (rc('Possible duplicate payment') + rc('Same insured, date and amount on different references') > 0) {
    recs.push({
      title: 'Check for duplicate payment before every payout',
      detail: 'Ask an authorised reviewer to reconcile repeated references and the same insured, date and amount against actual payment transactions. Export copies, instalments and legitimate multiple benefits may explain a match. No automatic payment stop or recovery is authorised.',
      basis: `${rc('Possible duplicate payment')} claims with a repeated reference and ${rc('Same insured, date and amount on different references')} with the same insured, date and amount; distinct-reference candidate repeat value totals R${Math.round(dupSurplus).toLocaleString('en-ZA')}.`,
    });
  }
  if (rc('Shared bank account across unrelated claims') + rc('Beneficiary across unrelated lives') > 0) {
    recs.push({
      title: 'Verify payout accounts and beneficiaries before release',
      detail: 'Confirm account ownership for any account or beneficiary that appears on more than one unrelated claim. Hold payment while checked.',
      basis: `${rc('Shared bank account across unrelated claims')} claims share a bank account and ${rc('Beneficiary across unrelated lives')} share a beneficiary across unrelated lives.`,
    });
  }
  if (rc('Reused document across claims') > 0) {
    recs.push({
      title: 'Compare documents against each other at intake',
      detail: 'Check document fingerprints across claims when a certificate arrives, so a reused certificate is caught before payment.',
      basis: `${rc('Reused document across claims')} claims share a document fingerprint with another claim.`,
    });
  }
  if (rc('Natural death inside the waiting period') > 0) {
    recs.push({
      title: 'Check natural deaths inside the waiting period before payment',
      detail: 'For each one, confirm the waiting period and any waiver on the policy schedule, the first premium date, and the cause of death on the death notification. A waiver or a wrong date can explain it.',
      basis: `${rc('Natural death inside the waiting period')} claims record a natural death in the first ${WAITING_PERIOD_MONTHS} months of the policy.`,
    });
  }
  if (rc('Claim soon after policy start') > 0) {
    recs.push({
      title: 'Review early claims before payment',
      detail: 'Check waiting periods and cause of death on claims made within a year of policy start. Timing alone proves nothing, so treat it as a prompt to look.',
      basis: `${rc('Claim soon after policy start')} claims were made in the first 12 months of the policy. The early-claims table counts ${waitingBand.claims} rows in months 1–6 and ${sevenTwelve.claims} in months 7–12.`,
    });
  }
  if (rc('Amount far above typical claim') > 0) {
    recs.push({
      title: 'Check unusually large payouts against the policy',
      detail: 'Compare each large payout with the policy schedule and the approval record. A big amount alone proves nothing, so treat it as a prompt to look.',
      basis: `${rc('Amount far above typical claim')} paid claims were far above the typical claim in the file.`,
    });
  }
  if (rc('Claim reported long after the event') > 0) {
    recs.push({
      title: 'Ask why late-reported claims were late',
      detail: 'Check the death registration date and when the family first made contact. Late reporting has many innocent causes, so treat it as a prompt to look.',
      basis: `${rc('Claim reported long after the event')} claims were reported more than 180 days after the event.`,
    });
  }
  if (rc("Cover held over another person's life") > 0) {
    recs.push({
      title: 'Look at policyholders who hold cover on many other lives',
      detail: 'Confirm insurable interest and the link between policyholder and insured for these policies.',
      basis: `${rc("Cover held over another person's life")} claims sit under a policyholder who holds cover over several other lives.`,
    });
  }
  const concentration = rc('Funeral parlour across many claims') + rc('Certifying doctor across many claims') + rc('Originator concentration');
  if (concentration > 0) {
    recs.push({
      title: 'Review providers and originators with a large share of claims',
      detail: 'A busy provider is often innocent. Compare their claims against the book for pricing, speed and document quality.',
      basis: `${concentration} claims sit with a funeral parlour, doctor or originator that has an unusually large share of the book.`,
    });
  }
  if (awaitingClaims > 0) recs.push(queueRecommendation(awaitingClaims, awaitingValue));
  if (recs.length === 0) {
    recs.push({ title: 'No pattern found in this file', detail: 'None of the rules fired. That does not prove the claims are clean; the rules only see what the file contains.', basis: `${rows.length} claims checked.` });
  }

  const importExceptions: string[] = [];
  if (ingest) importExceptions.push(...ingest.warnings);
  if (amountUnknownRows > 0) importExceptions.push(`${amountUnknownRows} row${amountUnknownRows === 1 ? ' has' : 's have'} no readable amount. Amount totals include only readable values; the source total cannot be confirmed.`);
  if (conflictCount) importExceptions.push(`${conflictCount} exact claim references have contradictory payment statuses. Source totals retain all rows; conflicts are excluded from inferred paid/pending financial positions until reconciled.`);
  if (bucket.unknown.count) importExceptions.push(`${bucket.unknown.count} records have unknown payment status; excluded from paid and pending financial positions. Verify original source and payment records.`);
  if (!hasProduct) importExceptions.push('No product column in this file, so life and funeral cannot be split.');
  if (!hasDocument) importExceptions.push('No document column in this file, so missing documentation cannot be counted.');

  return {
    label: options.synthetic ? 'SYNTHETIC' : 'UPLOADED',
    overview: {
      period_start: periodStart,
      period_end: periodEnd,
      months_covered: monthsCovered,
      claims_received: rows.length,
      rows_read: ingest?.rows_read ?? null,
      total_claim_value_zar: round2(totalValue),
      amount_unknown_rows: amountUnknownRows,
      paid: { count: bucket.paid.count, value_zar: round2(bucket.paid.value_zar) },
      rejected: { count: bucket.rejected.count, value_zar: round2(bucket.rejected.value_zar) },
      pending: { count: bucket.pending.count, value_zar: round2(bucket.pending.value_zar) },
      unknown: { count: bucket.unknown.count, value_zar: round2(bucket.unknown.value_zar) },
      payment_status_conflicts: conflictCount,
      products: hasProduct ? [...productMap.values()].map((p) => ({ ...p, value_zar: round2(p.value_zar) })).sort((a, b) => b.claims - a.claims) : null,
      groups: {
        agents: groupBoard(rows, 'agent', suspicious, amountOf),
        parlours: groupBoard(rows, 'funeral_parlour', suspicious, amountOf),
        doctors: groupBoard(rows, 'doctor', suspicious, amountOf),
      },
      ppr: pprClock(rows, hasProduct, periodEnd, actionKindOf),
      missing_documentation: hasDocument ? rows.filter((r) => !(r.document_hash || '').trim()).length : null,
      duplicate_records: { export_rows_removed: ingest?.duplicate_rows_removed ?? 0, export_rows_retained: ingest?.duplicate_rows_retained ?? 0, repeated_claim_refs: repeatedRefs },
      import_exceptions: importExceptions,
      reconciliation,
      months,
    },
    suspicious,
    traffic_light: trafficTotals(rows, suspicious, amountOf),
    by_category: analysis.summary.by_category,
    suspicious_summary: {
      claims: suspicious.length,
      high: suspicious.filter((s) => s.risk_tier === 'High').length,
      medium: suspicious.filter((s) => s.risk_tier === 'Medium').length,
      low: suspicious.filter((s) => s.risk_tier === 'Low').length,
      by_rule,
    },
    outcomes,
    awaiting_decision: { claims: awaitingClaims, value_zar: round2(awaitingValue) },
    financial: {
      potential_exposure_zar: round2(paidOnFlagged),
      paid_on_flagged_zar: round2(paidOnFlagged),
      pending_flagged_zar: round2(pendingFlagged),
      duplicate_payment_surplus_zar: round2(dupSurplus),
      payment_prevented_zar: null,
      recovery_initiated_zar: null,
      cash_received_zar: null,
      bank_reconciled_zar: null,
      note:
        'Source overview totals include all retained source rows, not verified distinct payments. Exposure excludes exact export copies and repeated payment references; other overlaps remain unverified. Candidate repeat value requires distinct supplied payment references, not bank-confirmed. Potential exposure is the supplied paid value on flagged claims. It is an upper bound: a flagged claim can still be genuine. Prevented, recovery, cash and bank figures stay empty until a person records them as events with evidence.',
    },
    early_claims: earlyClaims,
    monitoring: buildMonitoring(rows, suspicious),
    recommendations: recs,
    limits: [
      'Leads, not findings. A flag becomes a finding only after a person decides, and nothing here is labelled confirmed fraud automatically.',
      'Figures come from the supplied file only. Nothing is joined from outside and nothing is estimated.',
      'Only explicit paid or settled source statuses count as source-paid; unknown statuses are neither paid nor pending. Contradictory statuses for an exact claim reference do not grant prevention/recovery eligibility. No chronology, bank settlement or authority to act is inferred.',
      'Rule thresholds are illustrative and not calibrated to any insurer book.',
      'The file is analysed in memory and discarded. Decisions you record stay in this browser only.',
    ],
  };
}

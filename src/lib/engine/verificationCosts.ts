// Verification cost optimisation engine (PRD v0.2, Dec 2026).
// Pure functions only: routing, field minimisation, costing, savings tiers,
// invoice reconciliation and success metrics. No I/O, no personal data:
// callers pass HMAC-hashed ID numbers, never the ID itself.
//
// Money is integer cents (ZAR). Published Home Affairs prices (R10 real-time,
// R1 per batch field) are REFERENCE values only; a signed contract rate on the
// rate card always wins for its effective dates.

export type Tier = 'realtime' | 'batch';

export const NPR_FIELDS = [
  { id: 'id_number', label: 'ID number', chargeable: false },
  { id: 'forenames', label: 'Forenames', chargeable: true },
  { id: 'surname', label: 'Surname', chargeable: true },
  { id: 'date_of_birth', label: 'Date of birth', chargeable: true },
  { id: 'gender', label: 'Gender', chargeable: true },
  { id: 'citizenship', label: 'Citizenship', chargeable: true },
  { id: 'marital_status', label: 'Marital status', chargeable: true },
  { id: 'death_status', label: 'Alive or deceased', chargeable: true },
  { id: 'date_of_death', label: 'Date of death', chargeable: true },
  { id: 'id_issue_date', label: 'ID issue date', chargeable: true },
] as const;
export type FieldId = (typeof NPR_FIELDS)[number]['id'];
export const ALL_FIELDS: FieldId[] = NPR_FIELDS.map((f) => f.id);
export const CHARGEABLE_FIELDS: FieldId[] = NPR_FIELDS.filter((f) => f.chargeable).map((f) => f.id);
export const fieldLabel = (id: FieldId) => NPR_FIELDS.find((f) => f.id === id)?.label ?? id;

export interface Provider {
  provider_id: string;
  name: string;
  kind: 'home_affairs_direct' | 'intermediary';
  tiers: Tier[];
  fields: FieldId[];
  /** simulated = sample adapter that answers; not_connected = listed, never routed to. */
  connection: 'simulated' | 'not_connected';
  note: string;
}

export const PROVIDERS: Provider[] = [
  { provider_id: 'dha_ovs', name: 'Home Affairs OVS (insurer access)', kind: 'home_affairs_direct', tiers: ['realtime', 'batch'], fields: ALL_FIELDS, connection: 'simulated', note: 'Uses the insurer\'s own access agreement. Simulated in this sample.' },
  { provider_id: 'intermediary_a', name: 'Intermediary A (sample)', kind: 'intermediary', tiers: ['realtime', 'batch'], fields: ALL_FIELDS, connection: 'simulated', note: 'Illustrative reseller with a markup. Not a real company.' },
  { provider_id: 'intermediary_b', name: 'Intermediary B (sample)', kind: 'intermediary', tiers: ['realtime'], fields: ['id_number', 'forenames', 'surname', 'date_of_birth', 'death_status', 'date_of_death'], connection: 'simulated', note: 'Illustrative real-time-only reseller. Not a real company.' },
  { provider_id: 'experian', name: 'Experian', kind: 'intermediary', tiers: ['realtime', 'batch'], fields: ALL_FIELDS, connection: 'not_connected', note: 'Adapter needs a signed contract and credentials.' },
  { provider_id: 'verifynow', name: 'VerifyNow', kind: 'intermediary', tiers: ['realtime', 'batch'], fields: ALL_FIELDS, connection: 'not_connected', note: 'Adapter needs a signed contract and credentials.' },
  { provider_id: 'xds', name: 'XDS / TransUnion', kind: 'intermediary', tiers: ['realtime', 'batch'], fields: ALL_FIELDS, connection: 'not_connected', note: 'Adapter needs a signed contract and credentials.' },
];
export const providerName = (id: string) => PROVIDERS.find((p) => p.provider_id === id)?.name ?? id;

export interface RateEntry {
  rate_id: string;
  provider_id: string;
  tier: Tier;
  per_request_cents: number;
  per_field_cents: number;
  effective_from: string; // YYYY-MM-DD
  effective_to?: string | null;
  source: 'reference' | 'contract' | 'illustrative';
  contract_ref?: string | null;
}

/** Published reference prices (Home Affairs, from 1 July 2025) plus clearly illustrative intermediary rates. */
export const REFERENCE_RATES: RateEntry[] = [
  { rate_id: 'REF-DHA-RT', provider_id: 'dha_ovs', tier: 'realtime', per_request_cents: 1000, per_field_cents: 0, effective_from: '2025-07-01', source: 'reference' },
  { rate_id: 'REF-DHA-BATCH', provider_id: 'dha_ovs', tier: 'batch', per_request_cents: 0, per_field_cents: 100, effective_from: '2025-07-01', source: 'reference' },
  { rate_id: 'ILL-A-RT', provider_id: 'intermediary_a', tier: 'realtime', per_request_cents: 1250, per_field_cents: 0, effective_from: '2025-07-01', source: 'illustrative' },
  { rate_id: 'ILL-A-BATCH', provider_id: 'intermediary_a', tier: 'batch', per_request_cents: 30, per_field_cents: 110, effective_from: '2025-07-01', source: 'illustrative' },
  { rate_id: 'ILL-B-RT', provider_id: 'intermediary_b', tier: 'realtime', per_request_cents: 1150, per_field_cents: 0, effective_from: '2025-07-01', source: 'illustrative' },
];

export type WorkflowId = 'book_sweep' | 'claim_check' | 'onboarding' | 'beneficiary_tracing';
export interface Workflow {
  id: WorkflowId;
  label: string;
  fields: FieldId[];
  /** 'when_live' = real-time only when the request is a live claim decision. */
  realtime: 'never' | 'when_live';
  reason_code: string;
  purpose: string;
  /** Pre-pilot pattern used as the counterfactual baseline (editable per insurer later). */
  baseline: { tier: Tier; fields: FieldId[] };
}

export const WORKFLOWS: Workflow[] = [
  { id: 'book_sweep', label: 'Book sweep (alive or deceased)', fields: ['id_number', 'death_status'], realtime: 'never', reason_code: 'BOOK_SWEEP_ALIVE_STATUS', purpose: 'Find policyholders who have died so claims or beneficiaries can be traced.', baseline: { tier: 'batch', fields: ALL_FIELDS } },
  { id: 'claim_check', label: 'Death claim check', fields: ['id_number', 'forenames', 'surname', 'death_status', 'date_of_death'], realtime: 'when_live', reason_code: 'CLAIM_DEATH_CONFIRMATION', purpose: 'Confirm a death for a registered claim.', baseline: { tier: 'realtime', fields: ALL_FIELDS } },
  { id: 'onboarding', label: 'New policy identity check', fields: ['id_number', 'forenames', 'surname', 'date_of_birth', 'death_status'], realtime: 'when_live', reason_code: 'ONBOARDING_IDENTITY', purpose: 'Confirm the life insured exists and is alive at inception.', baseline: { tier: 'realtime', fields: ALL_FIELDS } },
  { id: 'beneficiary_tracing', label: 'Beneficiary tracing', fields: ['id_number', 'forenames', 'surname', 'marital_status', 'death_status'], realtime: 'never', reason_code: 'BENEFICIARY_TRACING', purpose: 'Trace a beneficiary for an unclaimed benefit.', baseline: { tier: 'realtime', fields: ALL_FIELDS } },
];
export const workflowOf = (id: string) => WORKFLOWS.find((w) => w.id === id);

export const chargeableCount = (fields: readonly FieldId[]) => fields.filter((f) => CHARGEABLE_FIELDS.includes(f)).length;
export const costOf = (rate: Pick<RateEntry, 'per_request_cents' | 'per_field_cents'>, fields: readonly FieldId[]) =>
  rate.per_request_cents + rate.per_field_cents * chargeableCount(fields);

const SOURCE_RANK: Record<RateEntry['source'], number> = { contract: 3, reference: 2, illustrative: 1 };
/** The rate in force for a provider/tier on a date. A contract rate beats a reference or illustrative one. */
export function rateFor(card: RateEntry[], providerId: string, tier: Tier, onDate: string): RateEntry | null {
  const day = onDate.slice(0, 10);
  const live = card.filter((r) => r.provider_id === providerId && r.tier === tier && r.effective_from <= day && (!r.effective_to || day <= r.effective_to));
  live.sort((a, b) => SOURCE_RANK[b.source] - SOURCE_RANK[a.source] || b.effective_from.localeCompare(a.effective_from));
  return live[0] ?? null;
}

/** Field minimiser: keep only what the workflow declares; report anything asked for beyond that. */
export function minimiseFields(workflow: Workflow, requested?: readonly string[]) {
  const declared = workflow.fields;
  if (!requested || !requested.length) return { fields: [...declared], removed: [] as string[] };
  const valid = requested.filter((f): f is FieldId => (ALL_FIELDS as string[]).includes(f));
  const kept = declared.filter((f) => f === 'id_number' || valid.includes(f));
  const removed = requested.filter((f) => !declared.includes(f as FieldId));
  return { fields: kept.includes('id_number') ? kept : (['id_number', ...kept] as FieldId[]), removed };
}

export interface RouteOption { provider_id: string; tier: Tier; cost_cents: number | null; eligible: boolean; reason: string; rate_id?: string; rate_source?: RateEntry['source'] }
export interface RouteDecision {
  workflow: WorkflowId;
  tier: Tier;
  provider_id: string | null;
  rate_id: string | null;
  rate_source: RateEntry['source'] | null;
  fields: FieldId[];
  removed_fields: string[];
  cost_cents: number;
  baseline: { provider_id: string; tier: Tier; fields: FieldId[]; cost_cents: number };
  levers: { tier_shift_cents: number; field_minimisation_cents: number };
  options: RouteOption[];
  reasons: string[];
  mode: 'active' | 'shadow';
}

export interface RouteInput {
  workflow: WorkflowId;
  live_claim?: boolean;
  requested_fields?: string[];
  on: string;
  card: RateEntry[];
  providers?: Provider[];
  baseline_provider?: string;
  mode?: 'active' | 'shadow';
}

/** Choose tier, provider and fields. Live claim decisions go real-time; everything else waits for batch. */
export function routeLookup(input: RouteInput): RouteDecision {
  const wf = workflowOf(input.workflow);
  if (!wf) throw Error('UNKNOWN_WORKFLOW');
  const providers = input.providers ?? PROVIDERS;
  const mode = input.mode ?? 'active';
  const reasons: string[] = [];
  const tier: Tier = wf.realtime === 'when_live' && input.live_claim ? 'realtime' : 'batch';
  reasons.push(tier === 'realtime' ? 'Live claim decision: real-time, so the payout promise is kept.' : 'Not a live decision: queued for off-peak batch.');
  const { fields, removed } = minimiseFields(wf, input.requested_fields);
  if (removed.length) reasons.push(`Dropped ${removed.length} field(s) this workflow does not need.`);

  const options: RouteOption[] = providers.map((p) => {
    if (p.connection !== 'simulated') return { provider_id: p.provider_id, tier, cost_cents: null, eligible: false, reason: 'Not connected' };
    if (!p.tiers.includes(tier)) return { provider_id: p.provider_id, tier, cost_cents: null, eligible: false, reason: `No ${tier === 'batch' ? 'batch' : 'real-time'} service` };
    if (!fields.every((f) => p.fields.includes(f))) return { provider_id: p.provider_id, tier, cost_cents: null, eligible: false, reason: 'Missing a required field' };
    const rate = rateFor(input.card, p.provider_id, tier, input.on);
    if (!rate) return { provider_id: p.provider_id, tier, cost_cents: null, eligible: false, reason: 'No rate on the rate card' };
    return { provider_id: p.provider_id, tier, cost_cents: costOf(rate, fields), eligible: true, reason: rate.source === 'contract' ? `Contract ${rate.contract_ref ?? rate.rate_id}` : rate.source === 'reference' ? 'Published reference price' : 'Illustrative rate', rate_id: rate.rate_id, rate_source: rate.source };
  });
  const eligible = options.filter((o) => o.eligible).sort((a, b) => (a.cost_cents! - b.cost_cents!) || (a.provider_id === 'dha_ovs' ? -1 : b.provider_id === 'dha_ovs' ? 1 : 0));
  const best = eligible[0] ?? null;

  const baseProvider = input.baseline_provider ?? 'dha_ovs';
  const baseRate = rateFor(input.card, baseProvider, wf.baseline.tier, input.on);
  const baseCost = baseRate ? costOf(baseRate, wf.baseline.fields) : 0;
  let tierShift = 0, fieldMin = 0, cost = best?.cost_cents ?? 0;
  if (best) {
    const sameProviderRate = rateFor(input.card, best.provider_id, tier, input.on)!;
    const shifted = costOf(sameProviderRate, wf.baseline.fields);
    tierShift = baseCost - shifted;
    fieldMin = shifted - best.cost_cents!;
    reasons.push(`Cheapest eligible: ${providerName(best.provider_id)}.`);
  } else reasons.push('No connected provider can serve this request.');

  if (mode === 'shadow') {
    // Shadow pilot: execute the old pattern, record what routing would have saved.
    reasons.push('Shadow mode: the old pattern runs; savings are recorded as "would have saved" only.');
    cost = baseCost;
  }
  return {
    workflow: wf.id, tier: mode === 'shadow' ? wf.baseline.tier : tier,
    provider_id: mode === 'shadow' ? baseProvider : best?.provider_id ?? null,
    rate_id: mode === 'shadow' ? baseRate?.rate_id ?? null : best?.rate_id ?? null,
    rate_source: mode === 'shadow' ? baseRate?.source ?? null : best?.rate_source ?? null,
    fields: mode === 'shadow' ? [...wf.baseline.fields] : fields, removed_fields: removed,
    cost_cents: cost,
    baseline: { provider_id: baseProvider, tier: wf.baseline.tier, fields: [...wf.baseline.fields], cost_cents: baseCost },
    levers: { tier_shift_cents: tierShift, field_minimisation_cents: fieldMin },
    options, reasons, mode,
  };
}

// ---------------------------------------------------------------- ledger & savings

export type LedgerEvent =
  | 'recorded' | 'charged' | 'uncertain' | 'status_checked' | 'not_received'
  | 'blocked_duplicate' | 'blocked_invalid_id' | 'result_reused' | 'idempotent_replay' | 'retry_refused'
  | 'invoice_matched' | 'invoice_variance';

export interface LedgerRow {
  seq: number;
  at: string;
  tenant: string;
  event: LedgerEvent;
  request_key: string;
  hashed_id: string;
  workflow: WorkflowId | '';
  fields: FieldId[];
  tier: Tier | '';
  provider_id: string;
  fee_cents: number;
  baseline_cents: number;
  tier_shift_cents: number;
  field_min_cents: number;
  dedupe_cents: number;
  invalid_cents: number;
  mode: 'active' | 'shadow';
  batch_ref: string;
  claim_ref: string;
  reason_code: string;
  invoice_ref: string;
  actor: string;
  prev_hash: string;
  hash: string;
}

export type Lever = 'tier_shift' | 'field_minimisation' | 'dedupe' | 'invalid_id';
export const LEVER_LABELS: Record<Lever, string> = {
  tier_shift: 'Tier and provider routing',
  field_minimisation: 'Field minimisation',
  dedupe: 'Duplicates blocked',
  invalid_id: 'Invalid IDs stopped',
};

export interface CostSettings { gain_share_pct: number; min_platform_fee_cents: number; monthly_operating_cents: number }
export const DEFAULT_COST_SETTINGS: CostSettings = { gain_share_pct: 20, min_platform_fee_cents: 500000, monthly_operating_cents: 150000 };

export interface InvoiceMatch {
  invoice_ref: string; provider_id: string; batch_ref: string;
  inputs_billed: number; amount_cents: number; paid: boolean;
  ledger_inputs: number; ledger_cents: number; baseline_cents: number;
  variance_cents: number; variance_pct: number;
  status: 'matched' | 'variance' | 'possible_double_billing' | 'not_in_ledger';
}

/** Ledger charges grouped the way providers invoice: one batch per ref, real-time per provider per month. */
export function invoiceGroups(rows: LedgerRow[]) {
  const groups = new Map<string, { provider_id: string; batch_ref: string; inputs: number; cents: number; baseline_cents: number; estimated_saving_cents: number }>();
  for (const r of rows) {
    if (r.event !== 'charged' || r.mode !== 'active') continue;
    const key = `${r.provider_id}|${r.batch_ref}`;
    const g = groups.get(key) ?? { provider_id: r.provider_id, batch_ref: r.batch_ref, inputs: 0, cents: 0, baseline_cents: 0, estimated_saving_cents: 0 };
    g.inputs += 1; g.cents += r.fee_cents; g.baseline_cents += r.baseline_cents; g.estimated_saving_cents += r.tier_shift_cents + r.field_min_cents;
    groups.set(key, g);
  }
  return groups;
}

export interface InvoiceLine { invoice_ref: string; provider_id: string; batch_ref: string; inputs_billed: number; amount_cents: number; paid: boolean }

/** Parse a provider invoice CSV: invoice_ref,provider_id,batch_ref,inputs_billed,amount_rands,payment_ref */
export function parseInvoiceCsv(text: string): { lines: InvoiceLine[]; errors: string[] } {
  const lines: InvoiceLine[] = []; const errors: string[] = [];
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!rows.length) return { lines, errors: ['The file is empty.'] };
  const head = rows[0].toLowerCase().split(',').map((h) => h.trim());
  const need = ['invoice_ref', 'provider_id', 'batch_ref', 'inputs_billed', 'amount_rands'];
  const missing = need.filter((n) => !head.includes(n));
  if (missing.length) return { lines, errors: [`Missing column(s): ${missing.join(', ')}.`] };
  const ix = (n: string) => head.indexOf(n);
  rows.slice(1).forEach((row, i) => {
    const c = row.split(',').map((x) => x.trim());
    const inputs = Number(c[ix('inputs_billed')]); const rands = Number(c[ix('amount_rands')]);
    if (!c[ix('invoice_ref')] || !c[ix('provider_id')] || !c[ix('batch_ref')] || !Number.isInteger(inputs) || inputs < 0 || !Number.isFinite(rands) || rands < 0) { errors.push(`Line ${i + 2}: check the values.`); return; }
    const pay = ix('payment_ref') >= 0 ? c[ix('payment_ref')] ?? '' : '';
    lines.push({ invoice_ref: c[ix('invoice_ref')], provider_id: c[ix('provider_id')], batch_ref: c[ix('batch_ref')], inputs_billed: inputs, amount_cents: Math.round(rands * 100), paid: pay.length > 0 });
  });
  if (lines.length > 5000) return { lines: [], errors: ['More than 5,000 lines; split the file.'] };
  return { lines, errors };
}

export const VARIANCE_TOLERANCE_PCT = 2;

/** Match invoice lines to ledger groups. Batch fees follow inputs received, so extra inputs flag double billing. */
export function reconcileInvoice(lines: InvoiceLine[], rows: LedgerRow[]): { matches: InvoiceMatch[]; not_invoiced: { provider_id: string; batch_ref: string; inputs: number; cents: number }[] } {
  const groups = invoiceGroups(rows);
  const seen = new Set<string>();
  const matches = lines.map((l): InvoiceMatch => {
    const key = `${l.provider_id}|${l.batch_ref}`; const g = groups.get(key); seen.add(key);
    if (!g) return { ...l, ledger_inputs: 0, ledger_cents: 0, baseline_cents: 0, variance_cents: l.amount_cents, variance_pct: 100, status: 'not_in_ledger' };
    const variance = l.amount_cents - g.cents;
    const pct = g.cents ? Math.round((Math.abs(variance) / g.cents) * 10000) / 100 : (l.amount_cents ? 100 : 0);
    const status: InvoiceMatch['status'] = l.inputs_billed > g.inputs ? 'possible_double_billing' : pct <= VARIANCE_TOLERANCE_PCT ? 'matched' : 'variance';
    return { ...l, ledger_inputs: g.inputs, ledger_cents: g.cents, baseline_cents: g.baseline_cents, variance_cents: variance, variance_pct: pct, status };
  });
  const not_invoiced = [...groups.entries()].filter(([k]) => !seen.has(k)).map(([, g]) => ({ provider_id: g.provider_id, batch_ref: g.batch_ref, inputs: g.inputs, cents: g.cents }));
  return { matches, not_invoiced };
}

export interface SavingsSummary {
  estimated_cents: number;
  verified_cents: number;
  net_cents: number;
  shadow_would_save_cents: number;
  by_lever: Record<Lever, number>;
  fees: { claimtrace_cents: number; operating_cents: number };
  verified_ratio_pct: number | null;
  baseline_cents: number;
  actual_cents: number;
}

/**
 * Three tiers. Estimated: baseline minus ledger cost, before invoices.
 * Verified: only invoice lines that matched within tolerance AND are paid; uses the invoiced amount.
 * Net: verified minus ClaimTrace fee (gain-share with a minimum) and operating costs.
 */
export function summariseSavings(rows: LedgerRow[], matches: InvoiceMatch[], settings: CostSettings = DEFAULT_COST_SETTINGS): SavingsSummary {
  const by_lever: Record<Lever, number> = { tier_shift: 0, field_minimisation: 0, dedupe: 0, invalid_id: 0 };
  let shadow = 0, baseline = 0, actual = 0;
  for (const r of rows) {
    if (r.mode === 'shadow') { if (r.event === 'charged') shadow += r.tier_shift_cents + r.field_min_cents; continue; }
    if (r.event === 'charged') { by_lever.tier_shift += r.tier_shift_cents; by_lever.field_minimisation += r.field_min_cents; baseline += r.baseline_cents; actual += r.fee_cents; }
    by_lever.dedupe += r.dedupe_cents; by_lever.invalid_id += r.invalid_cents;
  }
  const estimated = by_lever.tier_shift + by_lever.field_minimisation + by_lever.dedupe + by_lever.invalid_id;
  const verified = matches.filter((m) => m.status === 'matched' && m.paid).reduce((s, m) => s + Math.max(0, m.baseline_cents - m.amount_cents), 0);
  const claimtrace = verified > 0 ? Math.max(settings.min_platform_fee_cents, Math.round((verified * settings.gain_share_pct) / 100)) : settings.min_platform_fee_cents;
  const net = verified - claimtrace - settings.monthly_operating_cents;
  return {
    estimated_cents: estimated, verified_cents: verified, net_cents: net, shadow_would_save_cents: shadow, by_lever,
    fees: { claimtrace_cents: claimtrace, operating_cents: settings.monthly_operating_cents },
    // No ratio until an invoice exists: 0% before any invoice would read as a failure, not as "not yet measured".
    verified_ratio_pct: estimated > 0 && matches.length > 0 ? Math.round((verified / estimated) * 1000) / 10 : null,
    baseline_cents: baseline, actual_cents: actual,
  };
}

export interface SuccessMetrics {
  lookups_charged: number;
  cost_per_verification_cents: number | null;
  baseline_per_verification_cents: number | null;
  batch_share_pct: number | null;
  duplicates_avoided: number;
  invalid_ids_stopped: number;
  duplicate_submissions_prevented: number;
  reconciliation_variance_pct: number | null;
  verified_ratio_pct: number | null;
}

export function successMetrics(rows: LedgerRow[], matches: InvoiceMatch[], savings: SavingsSummary): SuccessMetrics {
  const charged = rows.filter((r) => r.event === 'charged' && r.mode === 'active');
  const batch = charged.filter((r) => r.tier === 'batch').length;
  const invoiced = matches.filter((m) => m.status !== 'not_in_ledger');
  const ledgerSum = invoiced.reduce((s, m) => s + m.ledger_cents, 0);
  const varSum = invoiced.reduce((s, m) => s + Math.abs(m.variance_cents), 0);
  return {
    lookups_charged: charged.length,
    cost_per_verification_cents: charged.length ? Math.round(savings.actual_cents / charged.length) : null,
    baseline_per_verification_cents: charged.length ? Math.round(savings.baseline_cents / charged.length) : null,
    batch_share_pct: charged.length ? Math.round((batch / charged.length) * 1000) / 10 : null,
    duplicates_avoided: rows.filter((r) => r.event === 'blocked_duplicate' || r.event === 'result_reused').length,
    invalid_ids_stopped: rows.filter((r) => r.event === 'blocked_invalid_id').length,
    duplicate_submissions_prevented: rows.filter((r) => r.event === 'idempotent_replay' || r.event === 'retry_refused').length,
    reconciliation_variance_pct: ledgerSum ? Math.round((varSum / ledgerSum) * 10000) / 100 : null,
    verified_ratio_pct: savings.verified_ratio_pct,
  };
}

/** Recompute the hash chain. Any edited, removed or reordered row breaks it. */
export function verifyLedgerChain(rows: LedgerRow[], hash: (s: string) => string): { ok: boolean; broken_at: number | null; head: string } {
  let prev = '0'.repeat(64);
  for (const r of rows) {
    const { hash: h, prev_hash, ...rest } = r;
    if (prev_hash !== prev || hash(prev + JSON.stringify(rest)) !== h) return { ok: false, broken_at: r.seq, head: prev };
    prev = h;
  }
  return { ok: true, broken_at: null, head: prev };
}

/** R 1 234.56 with plain spaces, the same on every runtime (no locale tables). */
export const formatRand = (cents: number) => {
  const neg = cents < 0; const abs = Math.abs(Math.round(cents));
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const part = abs % 100;
  return `${neg ? '-' : ''}R ${whole}${part ? '.' + String(part).padStart(2, '0') : ''}`;
};

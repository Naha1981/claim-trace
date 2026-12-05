// Bounded in-memory fixture diagnostic, NOT an insurer import contract, source
// authenticator, fraud detector, canonical data model or live-data gate.
export const PREFLIGHT_SCENARIOS = [
  { id: 'balanced', label: 'Balanced payments and reversal' },
  { id: 'missing_field', label: 'Missing payment amount' },
  { id: 'duplicate_transaction', label: 'Duplicate transaction reference' },
  { id: 'mismatched_totals', label: 'Declared totals do not match' },
  { id: 'foreign_scope', label: 'Different synthetic plane' },
  { id: 'broken_reversal', label: 'Reversal target is missing' },
] as const;
export type PreflightScenario = typeof PREFLIGHT_SCENARIOS[number]['id'];
type Row = { scope: string; transaction_ref: string; claim_ref: string; kind: 'payment' | 'reversal'; currency: string; amount_minor: number; paid_at: string; reverses_ref?: string };
type Totals = { row_count: number; unique_claims: number; gross_paid_minor: number; reversed_minor: number; net_paid_minor: number };
type Fixture = { fixture_contract_version: 1; synthetic_only: true; scope: string; currency: string; window_start: string; window_end: string; control_totals: Record<string, number>; rows: Row[] };
const SCOPE = 'SYN-PLANE-A';
const TOTAL_FIELDS = ['row_count', 'unique_claims', 'gross_paid_minor', 'reversed_minor', 'net_paid_minor'] as const;
const MESSAGES = {
  INVALID_ENVELOPE: 'Use the bounded synthetic fixture envelope only.',
  UNKNOWN_FIELDS: 'Unexpected fields are not supported by this fixture contract.',
  INVALID_WINDOW: 'Use an ordered pair of canonical UTC instants for the fixture window.',
  INVALID_CONTROLS: 'Supply every non-negative safe-integer fixture control total.',
  INVALID_ROW: 'A fixture transaction must be a plain record.',
  INVALID_SCOPE: 'The transaction belongs to a different or missing synthetic plane.',
  INVALID_TRANSACTION_REF: 'Use a synthetic transaction reference in the fixture format.',
  INVALID_CLAIM_REF: 'Use a synthetic claim reference in the fixture format.',
  INVALID_KIND: 'Use payment or reversal in this exercise.',
  INVALID_CURRENCY: 'This exercise supports ZAR only; currencies must not be mixed.',
  INVALID_AMOUNT: 'Use a positive safe integer in minor currency units.',
  INVALID_PAID_AT: 'Use a canonical UTC instant within the half-open fixture window.',
  DUPLICATE_TRANSACTION: 'Transaction references must be unique; repeated claim references may be installments.',
  INVALID_REVERSAL_LINK: 'A reversal needs a synthetic payment target reference.',
  UNEXPECTED_REVERSAL_LINK: 'A payment must not contain a reversal target.',
  MISSING_REVERSAL_TARGET: 'The reversal must reference a payment present in this closed fixture.',
  REVERSAL_CLAIM_MISMATCH: 'The reversal and target payment must refer to the same claim.',
  REVERSAL_BEFORE_PAYMENT: 'A reversal cannot precede its target payment.',
  EXCESS_REVERSAL: 'Cumulative reversals exceed the target payment amount.',
  TOTAL_OVERFLOW: 'Fixture totals exceed safe integer output capacity.',
  CONTROL_TOTAL_MISMATCH: 'The declared control total differs from the computed fixture total.',
} as const;
export type PreflightIssue = { code: keyof typeof MESSAGES; field: string; message: string };
export type SyntheticPreflightReport = {
  mode: 'synthetic_fixture_diagnostic'; status: 'fixture_controls_match' | 'fixture_issues_found';
  production_import_authorised: false; source_verified: false; fraud_determined: false;
  issue_count: number; issues: PreflightIssue[]; issues_truncated: boolean; computed_totals: Totals | null; limitations: string[];
};
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const only = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every(k => keys.includes(k));
const instant = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const ref = (v: unknown, kind: 'TX' | 'CLM') => typeof v === 'string' && new RegExp(`^SYN-${kind}-[A-Z0-9-]{1,48}$`).test(v);

export function preflightSyntheticExtract(value: unknown): SyntheticPreflightReport {
  const issues: PreflightIssue[] = []; let count = 0;
  function add(code: keyof typeof MESSAGES, field: string) { count++; if (issues.length < 64) issues.push({ code, field, message: MESSAGES[code] }); }
  function result(totals: Totals | null = null): SyntheticPreflightReport {
    return { mode: 'synthetic_fixture_diagnostic', status: count ? 'fixture_issues_found' : 'fixture_controls_match',
      production_import_authorised: false, source_verified: false, fraud_determined: false,
      issue_count: count, issues, issues_truncated: count > issues.length, computed_totals: totals,
      limitations: [
        'Synthetic exercise only. Fixture markers and SYN references are not proof of anonymisation or permission to process real data.',
        'Matching supplied totals does not authenticate the source, prove completeness or determine fraud.',
        'No import, storage, report approval, payment, recovery or claim decision is performed.',
        'One fixed synthetic plane, ZAR and at most 256 rows are demonstration bounds, not insurer policy or an approved production schema.',
        'Reversal targets must be present in this closed fixture; cross-period carry-in, other currencies and other payment types need separately reviewed designs.',
        'All insurer legal, processing-authority, security, data-design and release gates remain unaccepted.',
      ] };
  }
  if (!plain(value) || value.fixture_contract_version !== 1 || value.synthetic_only !== true || value.scope !== SCOPE || value.currency !== 'ZAR'
    || !Array.isArray(value.rows) || value.rows.length < 1 || value.rows.length > 256) { add('INVALID_ENVELOPE', 'envelope'); return result(); }
  if (!only(value, ['fixture_contract_version', 'synthetic_only', 'scope', 'currency', 'window_start', 'window_end', 'control_totals', 'rows'])) add('UNKNOWN_FIELDS', 'envelope');
  if (!instant(value.window_start) || !instant(value.window_end) || value.window_start >= value.window_end) add('INVALID_WINDOW', 'window');
  const controls = value.control_totals;
  if (!plain(controls) || !only(controls, TOTAL_FIELDS) || TOTAL_FIELDS.some(k => !integer(controls[k]))) { add('INVALID_CONTROLS', 'control_totals'); return result(); }
  if (count) return result();
  // Materialise holes so sparse arrays cannot silently bypass row validation.
  const rows = Array.from(value.rows); const seen = new Set<string>();
  rows.forEach((r: unknown, index: number) => {
    const field = `rows[${index + 1}]`;
    if (!plain(r)) { add('INVALID_ROW', field); return; }
    if (!only(r, ['scope', 'transaction_ref', 'claim_ref', 'kind', 'currency', 'amount_minor', 'paid_at', 'reverses_ref'])) add('UNKNOWN_FIELDS', field);
    if (r.scope !== SCOPE) add('INVALID_SCOPE', `${field}.scope`);
    if (!ref(r.transaction_ref, 'TX')) add('INVALID_TRANSACTION_REF', `${field}.transaction_ref`);
    else if (seen.has(r.transaction_ref as string)) add('DUPLICATE_TRANSACTION', `${field}.transaction_ref`);
    else seen.add(r.transaction_ref as string);
    if (!ref(r.claim_ref, 'CLM')) add('INVALID_CLAIM_REF', `${field}.claim_ref`);
    if (r.kind !== 'payment' && r.kind !== 'reversal') add('INVALID_KIND', `${field}.kind`);
    if (r.currency !== 'ZAR') add('INVALID_CURRENCY', `${field}.currency`);
    if (!integer(r.amount_minor) || r.amount_minor === 0) add('INVALID_AMOUNT', `${field}.amount_minor`);
    if (!instant(r.paid_at) || r.paid_at < (value.window_start as string) || r.paid_at >= (value.window_end as string)) add('INVALID_PAID_AT', `${field}.paid_at`);
    if (r.kind === 'reversal' && !ref(r.reverses_ref, 'TX')) add('INVALID_REVERSAL_LINK', `${field}.reverses_ref`);
    if (r.kind === 'payment' && Object.hasOwn(r, 'reverses_ref')) add('UNEXPECTED_REVERSAL_LINK', `${field}.reverses_ref`);
  });
  if (count) return result(); // No partial totals from malformed or mixed-scope rows.
  const checked = rows as Row[];
  const payments = new Map(checked.filter(r => r.kind === 'payment').map(r => [r.transaction_ref, r]));
  const reversed = new Map<string, bigint>();
  checked.forEach((r, i) => {
    if (r.kind !== 'reversal') return;
    const payment = payments.get(r.reverses_ref!); const field = `rows[${i + 1}].reverses_ref`;
    if (!payment) { add('MISSING_REVERSAL_TARGET', field); return; }
    if (payment.claim_ref !== r.claim_ref) add('REVERSAL_CLAIM_MISMATCH', field);
    if (r.paid_at < payment.paid_at) add('REVERSAL_BEFORE_PAYMENT', field);
    const total = (reversed.get(payment.transaction_ref) ?? 0n) + BigInt(r.amount_minor); reversed.set(payment.transaction_ref, total);
    if (total > BigInt(payment.amount_minor)) add('EXCESS_REVERSAL', field);
  });
  if (count) return result();
  const gross = checked.filter(r => r.kind === 'payment').reduce((n, r) => n + BigInt(r.amount_minor), 0n);
  const refunds = checked.filter(r => r.kind === 'reversal').reduce((n, r) => n + BigInt(r.amount_minor), 0n);
  if (gross > BigInt(Number.MAX_SAFE_INTEGER) || refunds > BigInt(Number.MAX_SAFE_INTEGER)) { add('TOTAL_OVERFLOW', 'totals'); return result(); }
  const totals: Totals = { row_count: checked.length, unique_claims: new Set(checked.map(r => r.claim_ref)).size,
    gross_paid_minor: Number(gross), reversed_minor: Number(refunds), net_paid_minor: Number(gross - refunds) };
  for (const key of TOTAL_FIELDS) if (controls[key] !== totals[key]) add('CONTROL_TOTAL_MISMATCH', `control_totals.${key}`);
  return result(totals);
}

// No user input/file/URL/provider connection. Every call produces a fresh,
// fabricated record set; the UI never passes signed workspace records here.
export function syntheticExtractFixture(scenario: PreflightScenario): Fixture {
  if (!PREFLIGHT_SCENARIOS.some(s => s.id === scenario)) throw Error('Unknown synthetic preflight scenario.');
  const row = (transaction_ref: string, claim_ref: string, amount_minor: number): Row => ({ scope: SCOPE, transaction_ref, claim_ref, kind: 'payment', currency: 'ZAR', amount_minor, paid_at: '2026-07-01T00:00:00.000Z' });
  const fixture: Fixture = { fixture_contract_version: 1, synthetic_only: true, scope: SCOPE, currency: 'ZAR',
    window_start: '2026-05-01T00:00:00.000Z', window_end: '2026-11-01T00:00:00.000Z',
    control_totals: { row_count: 4, unique_claims: 2, gross_paid_minor: 18000, reversed_minor: 2000, net_paid_minor: 16000 },
    rows: [row('SYN-TX-001', 'SYN-CLM-001', 10000), row('SYN-TX-002', 'SYN-CLM-002', 5000), row('SYN-TX-003', 'SYN-CLM-001', 3000),
      { ...row('SYN-TX-004', 'SYN-CLM-001', 2000), kind: 'reversal', reverses_ref: 'SYN-TX-001', paid_at: '2026-08-01T00:00:00.000Z' }] };
  if (scenario === 'missing_field') Reflect.deleteProperty(fixture.rows[0], 'amount_minor');
  if (scenario === 'duplicate_transaction') fixture.rows[1].transaction_ref = fixture.rows[0].transaction_ref;
  if (scenario === 'mismatched_totals') fixture.control_totals.net_paid_minor++;
  if (scenario === 'foreign_scope') fixture.rows[0].scope = 'SYN-PLANE-B';
  if (scenario === 'broken_reversal') fixture.rows[3].reverses_ref = 'SYN-TX-MISSING';
  return fixture;
}

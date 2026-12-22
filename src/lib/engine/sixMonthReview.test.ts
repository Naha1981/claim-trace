import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseRows, parseCsv, claimStatusKind } from './leakageEngine';
import { ingestCsvText } from './claimsFileIngest';
import { syntheticSixMonthCsv, syntheticSixMonthRows } from './syntheticSixMonth';
import { applyDecisions, buildSixMonthReview, OUTCOME_LABELS } from './sixMonthReview';

const { rows: synRows, truth } = syntheticSixMonthRows();

test('status words: pending and rejected are not paid', () => {
  assert.equal(claimStatusKind('Paid'), 'paid');
  assert.equal(claimStatusKind(''), 'unknown');
  assert.equal(claimStatusKind('Declined'), 'rejected');
  assert.equal(claimStatusKind('Repudiated'), 'rejected');
  assert.equal(claimStatusKind('Pending'), 'pending');
  assert.equal(claimStatusKind('In progress'), 'pending');
});

test('synthetic six-month file is large, dated May to Oct 2026 and labelled synthetic', () => {
  assert(synRows.length > 1900);
  assert(synRows.every((r) => r.claim_ref.startsWith('SYN-')));
  const dates = synRows.map((r) => r.claim_date).sort();
  assert(dates[0] >= '2026-05-01' && dates[dates.length - 1] <= '2026-11-30');
  assert(synRows.some((r) => r.product === 'Funeral') && synRows.some((r) => r.product === 'Life'));
});

test('the engine finds every planted pattern and nothing else', () => {
  const { findings } = analyseRows(synRows);
  const flagged = new Set(findings.flatMap((f) => f.claim_refs));
  const planted = new Set(truth.all_planted_refs);
  const missed = [...planted].filter((r) => !flagged.has(r));
  const falsePositives = [...flagged].filter((r) => !planted.has(r));
  assert.deepEqual(missed, [], 'planted claims not flagged');
  assert.deepEqual(falsePositives, [], 'clean claims flagged');
  const byRule = (rule: string) => findings.filter((f) => f.rule === rule).length;
  assert.equal(byRule('Possible duplicate payment'), 14);
  assert.equal(byRule('Shared bank account across unrelated claims'), 6);
  assert.equal(byRule('Beneficiary across unrelated lives'), 5);
  assert.equal(byRule('Reused document across claims'), 8);
  assert.equal(byRule("Cover held over another person's life"), 4);
  assert.equal(byRule('Claim soon after policy start'), 25);
  assert.equal(byRule('Natural death inside the waiting period'), truth.waiting_natural_refs.length);
  assert.ok(truth.waiting_natural_refs.length > 0);
});

test('review totals match hand-computed totals from the rows', () => {
  const { rows: ingested, report } = ingestCsvText(syntheticSixMonthCsv(), 'syn.csv', parseCsv);
  const review = buildSixMonthReview(ingested, { ingest: report, synthetic: true });
  const o = review.overview;
  // Hand computation straight from the generated rows.
  const toNum = (s: string) => Number(s);
  const total = synRows.reduce((t, r) => t + toNum(r.amount_zar), 0);
  assert.equal(review.label, 'SYNTHETIC');
  assert.equal(o.claims_received, synRows.length);
  assert.equal(o.total_claim_value_zar, total);
  const sum = (st: string) => synRows.filter((r) => r.status === st).reduce((t, r) => t + toNum(r.amount_zar), 0);
  assert.equal(o.paid.value_zar, sum('Paid'));
  assert.equal(o.rejected.value_zar, sum('Declined'));
  assert.equal(o.pending.value_zar, sum('Pending'));
  assert.equal(o.paid.count + o.rejected.count + o.pending.count, synRows.length);
  assert.equal(o.paid.value_zar + o.rejected.value_zar + o.pending.value_zar, o.total_claim_value_zar);
  assert.equal(o.period_start! >= '2026-05-01', true);
  assert.equal(o.months_covered, 6);
  assert.equal(o.months.length, 6);
  assert.equal(o.months.reduce((t, m) => t + m.claims, 0), synRows.length);
  assert.equal(o.products!.reduce((t, p) => t + p.claims, 0), synRows.length);
  assert.equal(o.missing_documentation, 0);
  assert.equal(o.duplicate_records.repeated_claim_refs, 14);
});

test('suspicious list is sorted, explained, and never says confirmed', () => {
  const review = buildSixMonthReview(synRows, { synthetic: true });
  const s = review.suspicious;
  assert.equal(s.length, new Set(truth.all_planted_refs).size);
  for (let i = 1; i < s.length; i++) assert(s[i - 1].risk_score >= s[i].risk_score);
  for (const c of s) {
    assert(c.rules.length >= 1 && c.tier_basis.includes('Score'));
    assert(c.limitation.length > 5 && c.recommended_next_step.length > 5);
    assert.equal(c.review_status, 'Awaiting human decision');
  }
  assert.equal(review.suspicious_summary.high + review.suspicious_summary.medium + review.suspicious_summary.low, s.length);
  assert(!JSON.stringify(review).toLowerCase().includes('"confirmed fraud","claims":1'));
  assert.equal(review.outcomes.find((x) => x.id === 'confirmed_fraud')!.claims, 0);
  assert.equal(review.awaiting_decision.claims, s.length);
});

test('human decisions move claims out of the queue into named outcomes', () => {
  const base = buildSixMonthReview(synRows, { synthetic: true });
  const top = base.suspicious[0];
  const decided = buildSixMonthReview(synRows, {
    synthetic: true,
    decisions: { [top.claim_ref]: { outcome: 'duplicate_payment', action: 'escalate', rationale: 'Same payment twice', decided_at: '2026-11-30T15:30:00Z' } },
  });
  assert.equal(decided.awaiting_decision.claims, base.awaiting_decision.claims - 1);
  assert.equal(decided.outcomes.find((x) => x.id === 'duplicate_payment')!.claims, 1);
  assert.equal(decided.suspicious[0].review_status === 'Decided' || decided.suspicious.some((c) => c.claim_ref === top.claim_ref && c.review_status === 'Decided'), true);
  assert.equal(Object.keys(OUTCOME_LABELS).length, 7);
});

test('financial stages: exposure is computed, later stages stay empty', () => {
  const review = buildSixMonthReview(synRows, { synthetic: true });
  const f = review.financial;
  const paidFlagged = [...new Map(synRows.map(row => [JSON.stringify(row), row])).values()]
    .filter((r) => truth.all_planted_refs.includes(r.claim_ref) && r.status === 'Paid')
    .reduce((t, r) => t + Number(r.amount_zar), 0);
  assert.equal(f.paid_on_flagged_zar, paidFlagged);
  assert.equal(f.duplicate_payment_surplus_zar, 0, 'repeated exports without transaction references are not repeat bank payments');
  assert(f.duplicate_payment_surplus_zar < f.paid_on_flagged_zar);
  assert.equal(f.payment_prevented_zar, null);
  assert.equal(f.recovery_initiated_zar, null);
  assert.equal(f.cash_received_zar, null);
  assert.equal(f.bank_reconciled_zar, null);
});

test('reconciliation to source totals: none, match, mismatch', () => {
  const none = buildSixMonthReview(synRows, {});
  assert.equal(none.overview.reconciliation.status, 'no_source_totals');
  const total = synRows.reduce((t, r) => t + Number(r.amount_zar), 0);
  const ok = buildSixMonthReview(synRows, { source: { declared_rows: synRows.length, declared_total_zar: total } });
  assert.equal(ok.overview.reconciliation.status, 'matches');
  const bad = buildSixMonthReview(synRows, { source: { declared_rows: synRows.length - 3, declared_total_zar: total + 500 } });
  assert.equal(bad.overview.reconciliation.status, 'differs');
  assert.equal(bad.overview.reconciliation.rows_difference, 3);
  assert.equal(bad.overview.reconciliation.total_difference_zar, -500);
});

test('missing amounts remain unknown and prevent a source-total match', () => {
  const rows = [{ claim_ref: 'SYN-MISSING-AMOUNT', insured_id: '0000000000001', amount_zar: '', status: 'Paid', claim_date: '2026-05-02' }];
  const review = buildSixMonthReview(rows, { source: { declared_rows: 1, declared_total_zar: 0 } });
  assert.equal(review.overview.amount_unknown_rows, 1);
  assert.equal(review.overview.total_claim_value_zar, 0);
  assert.equal(review.overview.reconciliation.status, 'incomplete');
  assert.match(review.overview.reconciliation.note, /cannot be confirmed/);
  assert.equal(review.suspicious.find((claim) => claim.claim_ref === 'SYN-MISSING-AMOUNT')?.amount_zar, null);
  assert(review.overview.import_exceptions.some((message) => message.includes('no readable amount')));
});

test('a file without product or document columns says so instead of guessing', () => {
  const csv = 'claim_ref,amount_zar,claim_date,status\nC1,1000,2026-05-02,Paid\nC2,2000,2026-06-02,Pending\nC3,500,2026-07-02,Declined\n';
  const { rows, report } = ingestCsvText(csv, 'tiny.csv', parseCsv);
  const review = buildSixMonthReview(rows, { ingest: report });
  assert.equal(review.label, 'UPLOADED');
  assert.equal(review.overview.products, null);
  assert.equal(review.overview.missing_documentation, null);
  assert(review.overview.import_exceptions.some((e) => e.includes('No product column')));
  assert.equal(review.overview.paid.value_zar, 1000);
  assert.equal(review.overview.pending.value_zar, 2000);
  assert.equal(review.overview.rejected.value_zar, 500);
  assert.equal(review.suspicious.length, 0);
  assert(review.recommendations[0].title.startsWith('No pattern'));
});

test('every recommendation cites the count it comes from', () => {
  const review = buildSixMonthReview(synRows, { synthetic: true });
  assert(review.recommendations.length >= 5);
  for (const r of review.recommendations) assert(/\d/.test(r.basis), r.title);
});

test('applyDecisions on a review equals building it with the same decisions', () => {
  const base = buildSixMonthReview(synRows, { synthetic: true });
  const d = {
    [base.suspicious[0].claim_ref]: { outcome: 'confirmed_fraud' as const, action: 'reject' as const, rationale: 'Documents forged', decided_at: 't' },
    [base.suspicious[5].claim_ref]: { outcome: 'unsubstantiated' as const, action: 'accept' as const, rationale: 'Explained', decided_at: 't' },
  };
  const a = applyDecisions(base, d);
  const b = buildSixMonthReview(synRows, { synthetic: true, decisions: d });
  assert.deepEqual(a.outcomes, b.outcomes);
  assert.deepEqual(a.awaiting_decision, b.awaiting_decision);
  assert.equal(a.outcomes.find((x) => x.id === 'confirmed_fraud')!.claims, 1);
  assert.equal(a.suspicious.filter((s) => s.review_status === 'Decided').length, 2);
  assert.deepEqual(applyDecisions(a, {}).outcomes.map((o) => o.claims), new Array(7).fill(0));
});

test('funeral two-business-day clock counts open funeral claims past the window', () => {
  const ppr = buildSixMonthReview(synRows as never, { synthetic: true } as never).overview.ppr;
  assert.ok(ppr);
  assert.equal(ppr!.open_funeral, ppr!.past_two_business_days + ppr!.within_two_business_days);
  assert.ok(ppr!.open_funeral > 0);
});

test('agent, parlour and doctor boards add up and are null without the column', () => {
  const g = buildSixMonthReview(synRows, { synthetic: true }).overview.groups;
  for (const board of [g.agents, g.parlours, g.doctors]) {
    assert.ok(board && board.length > 0);
    assert.equal(board!.reduce((t, x) => t + x.claims, 0), synRows.length);
    for (const x of board!) assert.ok(x.high <= x.flagged && x.flagged <= x.claims);
  }
  const stripped = synRows.map((r) => { const c = { ...r }; (c as Record<string, string>).agent = ''; return c; });
  assert.equal(buildSixMonthReview(stripped, { synthetic: true }).overview.groups.agents, null);
});

test('retained export copies never create candidate repeat debits; distinct payment references remain unverified candidates', () => {
  const row = { claim_ref: 'SYN-PAY', insured_id: 'SYN-LIFE', amount_zar: '100.01', status: 'paid', claim_date: '2026-01-05', payment_ref: 'SYN-P1' };
  const copies = buildSixMonthReview([row, { ...row, source_row: '3', duplicate_export_row: 'true' }], { synthetic: true });
  assert.equal(copies.overview.total_claim_value_zar, 200.02, 'source row totals retain the original accounting');
  assert.equal(copies.financial.paid_on_flagged_zar, 100.01);
  assert.equal(copies.financial.duplicate_payment_surplus_zar, 0);
  const payments = buildSixMonthReview([row, { ...row, payment_ref: 'SYN-P2' }], { synthetic: true });
  assert.equal(payments.financial.duplicate_payment_surplus_zar, 100.01);
  assert.equal(payments.financial.bank_reconciled_zar, null);
});

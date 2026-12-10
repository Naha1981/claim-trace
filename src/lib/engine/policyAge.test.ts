import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completedMonths, deathCause, policyAge, WAITING_PERIOD_MONTHS, waitingRuleApplies } from './policyAge';
import { analyseRows } from './leakageEngine';
import { buildSixMonthReview } from './sixMonthReview';
import { scoreClaim } from './riskTiering';
import { mapHeaders } from './claimsFileIngest';

// Early-claims band: policy age at claim, split at the waiting period
// (PPR Rule 2A.6: at most 6 months for natural death, none for accidental).

const row = (o: Record<string, string>) => ({
  claim_ref: 'SYN-1', policy_ref: 'SYN-P1', insured_id: 'SYN-I1', insured_name: 'SYN Ann Nel', policyholder_id: 'SYN-I1',
  claimant_name: 'SYN Bo Nel', beneficiary_name: '', bank_account: '', phone: '', document_hash: '', funeral_parlour: '',
  doctor: '', agent: '', amount_zar: '20000', claim_date: '2026-07-15', policy_inception_date: '2026-01-15', status: 'Paid',
  household: '', product: 'Funeral', cause_of_death: '', ...o,
});

test('completed months count whole calendar months only', () => {
  assert.equal(completedMonths('2026-01-15', '2026-07-14'), 5);
  assert.equal(completedMonths('2026-01-15', '2026-07-15'), 6);
  assert.equal(completedMonths('2025-07-15', '2026-07-14'), 11);
  assert.equal(completedMonths('2025-07-15', '2026-07-15'), 12);
  assert.equal(completedMonths('', '2026-07-15'), null);
});

test('bands: months 1-6, months 7-12, over 12 months, unknown', () => {
  assert.equal(WAITING_PERIOD_MONTHS, 6);
  assert.equal(policyAge(row({ claim_date: '2026-07-14' })).band, 'waiting');
  assert.equal(policyAge(row({ claim_date: '2026-07-14' })).label, 'Months 1–6 (inside waiting period)');
  assert.equal(policyAge(row({ claim_date: '2026-07-15' })).band, 'months_7_12');
  assert.equal(policyAge(row({ claim_date: '2027-01-14' })).band, 'months_7_12');
  assert.equal(policyAge(row({ claim_date: '2027-01-15' })).band, 'over_12');
  assert.equal(policyAge(row({ policy_inception_date: '' })).band, 'unknown');
  assert.equal(policyAge(row({ policy_inception_date: '2026-08-01' })).band, 'unknown', 'a claim before the policy start is a data question');
  assert.equal(policyAge(row({ claim_date: '2026-07-14' })).days, 180);
});

test('cause of death: unnatural is never read as natural', () => {
  assert.equal(deathCause('Natural causes'), 'natural');
  assert.equal(deathCause('NATURAL'), 'natural');
  assert.equal(deathCause('Illness - TB'), 'natural');
  assert.equal(deathCause('Unnatural - road accident'), 'accidental');
  assert.equal(deathCause('Non-natural'), 'accidental');
  assert.equal(deathCause('Accidental'), 'accidental');
  assert.equal(deathCause('Under investigation'), 'not_stated');
  assert.equal(deathCause(''), 'not_stated');
});

test('a natural death inside the waiting period is a strong lead; an accidental one is not', () => {
  const natural = row({ claim_ref: 'SYN-N', policy_ref: 'SYN-PN', claim_date: '2026-04-20', cause_of_death: 'Natural causes' });
  const accident = row({ claim_ref: 'SYN-A', policy_ref: 'SYN-PA', insured_id: 'SYN-IA', claim_date: '2026-04-20', cause_of_death: 'Unnatural - road accident' });
  const { findings } = analyseRows([natural, accident]);
  const rulesFor = (ref: string) => findings.filter((f) => f.claim_refs.includes(ref)).map((f) => f.rule).sort();
  assert.deepEqual(rulesFor('SYN-N'), ['Claim soon after policy start', 'Natural death inside the waiting period']);
  assert.deepEqual(rulesFor('SYN-A'), ['Claim soon after policy start']);
  const tier = scoreClaim(findings.filter((f) => f.claim_refs.includes('SYN-N')), [natural]);
  assert.equal(tier.tier, 'High');
  assert.match(tier.basis, /inside waiting period/);
  assert.equal(scoreClaim(findings.filter((f) => f.claim_refs.includes('SYN-A')), [accident]).tier, 'Medium');
});

test('months 7-12 are no longer Low by default; over 12 months is not flagged', () => {
  const later = row({ claim_date: '2026-10-01', policy_inception_date: '2026-01-15' });
  const old = row({ claim_ref: 'SYN-O', policy_ref: 'SYN-PO', insured_id: 'SYN-IO', claim_date: '2026-10-01', policy_inception_date: '2024-01-15' });
  const { findings } = analyseRows([later, old]);
  assert.equal(scoreClaim(findings.filter((f) => f.claim_refs.includes('SYN-1')), [later]).tier, 'Medium');
  assert.equal(findings.some((f) => f.claim_refs.includes('SYN-O')), false);
});

test('the review carries its own early-claims line with paid and pending rands per band', () => {
  const rows = [
    row({ claim_ref: 'SYN-W1', policy_ref: 'SYN-W1', insured_id: 'SYN-W1', claim_date: '2026-03-01', amount_zar: '10000', status: 'Paid', cause_of_death: 'Natural causes' }),
    row({ claim_ref: 'SYN-W2', policy_ref: 'SYN-W2', insured_id: 'SYN-W2', claim_date: '2026-03-02', amount_zar: '15000', status: 'Pending', cause_of_death: 'Accident' }),
    row({ claim_ref: 'SYN-L1', policy_ref: 'SYN-L1', insured_id: 'SYN-L1', claim_date: '2026-09-01', amount_zar: '20000', status: 'Pending', cause_of_death: 'Natural causes' }),
    row({ claim_ref: 'SYN-O1', policy_ref: 'SYN-O1', insured_id: 'SYN-O1', claim_date: '2026-09-01', policy_inception_date: '2020-01-01', amount_zar: '30000', status: 'Paid' }),
    row({ claim_ref: 'SYN-U1', policy_ref: 'SYN-U1', insured_id: 'SYN-U1', policy_inception_date: '', amount_zar: '40000', status: 'Declined' }),
  ];
  const review = buildSixMonthReview(rows);
  const e = review.early_claims!;
  const [waiting, later, over, unknown] = e.bands;
  assert.deepEqual([waiting.band, later.band, over.band, unknown.band], ['waiting', 'months_7_12', 'over_12', 'unknown']);
  assert.deepEqual([waiting.claims, later.claims, over.claims, unknown.claims], [2, 1, 1, 1]);
  assert.deepEqual(waiting.paid, { count: 1, value_zar: 10000 });
  assert.deepEqual(waiting.pending, { count: 1, value_zar: 15000 });
  assert.deepEqual(waiting.natural_death, { count: 1, value_zar: 10000 });
  assert.deepEqual(later.pending, { count: 1, value_zar: 20000 });
  assert.deepEqual(e.first_year, { claims: 3, paid_zar: 10000, pending_zar: 35000 });
  // Bands add up to the portfolio overview.
  assert.equal(e.bands.reduce((t, b) => t + b.claims, 0), review.overview.claims_received);
  assert.equal(e.bands.reduce((t, b) => t + b.value_zar, 0), review.overview.total_claim_value_zar);
  // Every flagged claim carries its policy age.
  const w1 = review.suspicious.find((s) => s.claim_ref === 'SYN-W1')!;
  assert.equal(w1.policy_age_band, 'Months 1–6 (inside waiting period)');
  assert.equal(w1.policy_age_days, 45);
  assert.equal(w1.risk_tier, 'High');
  assert.ok(review.recommendations.some((r) => r.title.startsWith('Check natural deaths inside the waiting period')));
  // No estimate: the section never carries a fraud share or a projected rand.
  assert.doesNotMatch(JSON.stringify(e), /estimate|likely fraud|% fraud|projected/i);
});

test('without a cause-of-death or inception column the review says so and guesses nothing', () => {
  const rows = [row({ cause_of_death: '' })];
  const e = buildSixMonthReview(rows).early_claims!;
  assert.equal(e.has_cause_of_death, false);
  assert.equal(e.bands[0].natural_death, null);
  assert.match(e.note, /No cause-of-death column/);
  const noDates = buildSixMonthReview([row({ policy_inception_date: '' })]).early_claims!;
  assert.equal(noDates.bands[3].claims, 1);
  assert.match(noDates.note, /No policy inception date/);
});

test('the waiting-period rule is for funeral cover: plain life cover is left out', () => {
  assert.equal(waitingRuleApplies('Funeral'), true);
  assert.equal(waitingRuleApplies(''), true);
  assert.equal(waitingRuleApplies('Family funeral plan'), true);
  assert.equal(waitingRuleApplies('Life'), false);
  const life = row({ claim_ref: 'SYN-L', product: 'Life', claim_date: '2026-04-20', cause_of_death: 'Natural causes' });
  const rules = analyseRows([life]).findings.map((f) => f.rule);
  assert.deepEqual(rules, ['Claim soon after policy start']);
});

test('insurer cause-of-death headers map onto cause_of_death', () => {
  for (const h of ['Cause of Death', 'Manner of death', 'Death Type', 'Natural/Unnatural']) {
    assert.equal(mapHeaders(['Claim No', h]).matched.cause_of_death, h, h);
  }
  assert.equal(mapHeaders(['Claim No', 'Date of Death']).matched.cause_of_death, undefined);
});

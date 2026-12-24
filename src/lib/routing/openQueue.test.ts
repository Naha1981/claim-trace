// Step 2 (F5 / decision D4): ONE queue of claims waiting for a person — open human reviews,
// held (red) first, then nearest deadline, then highest amount — and one count for every surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openReviewQueue, openReviewCount } from './openQueue';
import type { RoutingOverview, RoutingReview } from './useClaimRouting';

const review = (over: Partial<RoutingReview> & Pick<RoutingReview, 'review_id' | 'claim_ref' | 'kind'>): RoutingReview =>
  ({
    status: 'awaiting',
    deadline_at: '2026-12-30T09:00:00.000Z',
    payment: null,
    amount_cents: 100_000,
    owner: 'Desk',
    reasons: [],
    rules: [],
    evidence: [],
    required_verification: [],
    created_at: '2026-12-20T09:00:00.000Z',
    updated_at: '2026-12-20T09:00:00.000Z',
    outcome: null,
    assessment_changed: null,
    inputs_sha256: 'sha',
    catalogue_version: 1,
    ...over,
  }) as RoutingReview;

const overview = (reviews: RoutingReview[]): RoutingOverview =>
  ({ claims: [], reviews } as unknown as RoutingOverview);

test('red before amber, then nearest deadline, then highest amount; closed reviews leave the queue', () => {
  const q = openReviewQueue(overview([
    review({ review_id: 'a', claim_ref: 'SYN-CLM-001', kind: 'amber_post_payment', deadline_at: '2026-12-24T09:00:00.000Z', amount_cents: 900_000 }),
    review({ review_id: 'b', claim_ref: 'SYN-CLM-002', kind: 'red_pre_payout', deadline_at: '2026-12-30T09:00:00.000Z', amount_cents: 100_000 }),
    review({ review_id: 'c', claim_ref: 'SYN-TL-04', kind: 'red_pre_payout', deadline_at: '2026-12-28T09:00:00.000Z', amount_cents: 500_000 }),
    review({ review_id: 'd', claim_ref: 'SYN-TL-05', kind: 'red_pre_payout', deadline_at: '2026-12-28T09:00:00.000Z', amount_cents: 700_000 }),
    review({ review_id: 'e', claim_ref: 'SYN-TL-09', kind: 'red_pre_payout', status: 'disposed' }),
    review({ review_id: 'f', claim_ref: 'SYN-TL-10', kind: 'amber_post_payment', status: 'closed' }),
  ]));
  assert.deepEqual(q.map((e) => e.review.review_id), ['d', 'c', 'b', 'a'], 'held first, then deadline, then rands; closed out');
  assert.equal(openReviewCount(overview([
    review({ review_id: 'a', claim_ref: 'SYN-CLM-001', kind: 'amber_post_payment' }),
    review({ review_id: 'b', claim_ref: 'SYN-CLM-002', kind: 'red_pre_payout' }),
    review({ review_id: 'e', claim_ref: 'SYN-TL-09', kind: 'red_pre_payout', status: 'disposed' }),
  ])), 2, 'the count matches the queue');
  assert.equal(openReviewCount(null), 0, 'no overview, no count — never a made-up number');
});

test('the queue carries the claim row for the surfaces that show its light and amount', () => {
  const o = {
    claims: [{ claim_ref: 'SYN-CLM-002', light: 'red', amount_cents: 95_000 }],
    reviews: [review({ review_id: 'b', claim_ref: 'SYN-CLM-002', kind: 'red_pre_payout', amount_cents: 95_000 })],
  } as unknown as RoutingOverview;
  const [entry] = openReviewQueue(o);
  assert.equal(entry!.row?.light, 'red');
  assert.equal(entry!.light, 'red');
});

// Step 2 (F10): every event time renders in ONE time zone — Africa/Johannesburg (SAST) — with
// date and time together and the zone LABELLED "SAST", whatever the viewer's browser zone says.
import { formatEventWhen, timeRemainingLabel } from '../../utils/format';

test('event times are the moment they happened, always in SAST and labelled SAST, never the browser zone', () => {
  // 2026-12-21T09:12:00Z = 11:12 in Johannesburg (UTC+2, no DST).
  const s = formatEventWhen('2026-12-21T09:12:00.000Z');
  assert.equal(s, '21 Dec 2026, 11:12 SAST', `got ${s}`);
  assert.ok(s.endsWith('SAST'), 'the zone is displayed, not implied');
  // A local-zone browser must not change the answer: the zone is fixed in the formatter.
  assert.equal(formatEventWhen('2026-12-24T14:00:00.000Z'), '24 Dec 2026, 16:00 SAST');
  // Not a date → honest words; no date → "Never".
  assert.equal(formatEventWhen('not-a-date'), 'Unknown date');
  assert.equal(formatEventWhen(null), 'Never');
  assert.equal(formatEventWhen(undefined), 'Never');
  assert.equal(formatEventWhen(''), 'Never');
  // Date objects work too.
  assert.equal(formatEventWhen(new Date('2026-12-21T09:12:00.000Z')), '21 Dec 2026, 11:12 SAST');
});

// Step 4: the deadline badge shows the ACTUAL remaining time; "Overdue" only after it passes.
test('time remaining is exact, and overdue starts only once the deadline has passed', () => {
  const deadline = '2026-12-21T09:12:00.000Z';
  // 28 hours before → days and hours.
  assert.equal(timeRemainingLabel(deadline, '2026-12-20T05:12:00.000Z'), 'Due in 1d 4h');
  // 5h 12m before → hours and minutes.
  assert.equal(timeRemainingLabel(deadline, '2026-12-21T04:00:00.000Z'), 'Due in 5h 12m');
  // 30 seconds before → due now-ish, NOT overdue.
  assert.equal(timeRemainingLabel(deadline, '2026-12-21T09:11:30.000Z'), 'Due in <1m');
  // Exactly at the deadline → still due, not overdue.
  assert.equal(timeRemainingLabel(deadline, deadline), 'Due in <1m');
  // One minute past → overdue begins.
  assert.equal(timeRemainingLabel(deadline, '2026-12-21T09:13:00.000Z'), 'Overdue by 1m');
  // 2d 3h past.
  assert.equal(timeRemainingLabel(deadline, '2026-12-23T12:12:00.000Z'), 'Overdue by 2d 3h');
  // Epoch numbers and Date objects work too.
  assert.equal(timeRemainingLabel(Date.parse(deadline), new Date('2026-12-20T05:12:00.000Z')), 'Due in 1d 4h');
  // Missing/unreadable deadline is said plainly, never invented.
  assert.equal(timeRemainingLabel(null, deadline), 'No deadline on record');
  assert.equal(timeRemainingLabel('not-a-date', deadline), 'No deadline on record');
  assert.equal(timeRemainingLabel(undefined, deadline), 'No deadline on record');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  businessHoursBetween,
  documentSetComplete,
  evaluateClock,
  extendDeadlineBusinessDays,
  MAX_PAUSE_BUSINESS_DAYS,
  pprDeadline,
  requiredDocumentsFor,
} from './pprClock';

// P0-1: the PPR decision clock runs on SA business days, starts only when the
// required document set is complete, never auto-resets, and pauses are capped.

test('deadline skips a weekend: Friday start lands Tuesday 17:00 SAST', () => {
  // 2026-11-27 is a Friday; business days after it are Mon 30 Nov and Tue 1 Dec.
  assert.equal(pprDeadline('2026-11-27T10:00:00Z').toISOString(), '2026-12-01T15:00:00.000Z');
});

test('deadline honours a public holiday observed on Monday when it falls on Sunday', () => {
  // National Women's Day 2026-08-09 is a Sunday, so Monday 2026-08-10 is a holiday.
  // Start Friday 2026-08-07: business days are Tue 11 and Wed 12.
  assert.equal(pprDeadline('2026-08-07T10:00:00Z').toISOString(), '2026-08-12T15:00:00.000Z');
});

test('deadline honours Good Friday and Family Day', () => {
  // Easter Sunday 2026-04-05; Good Friday 2026-04-03, Family Day 2026-04-06.
  // Start Thursday 2026-04-02: business days are Tue 7 and Wed 8.
  assert.equal(pprDeadline('2026-04-02T10:00:00Z').toISOString(), '2026-04-08T15:00:00.000Z');
});

test('businessHoursBetween counts only 08:00-17:00 SAST on business days', () => {
  assert.equal(businessHoursBetween('2026-11-30T06:00:00Z', '2026-12-01T15:00:00Z'), 18); // Mon + Tue, 9h each
  assert.equal(businessHoursBetween('2026-11-30T10:00:00Z', '2026-11-30T12:30:00Z'), 2.5);
  assert.equal(businessHoursBetween('2026-11-28T06:00:00Z', '2026-11-30T15:00:00Z'), 9); // weekend skipped
  assert.equal(businessHoursBetween('2026-12-01T15:00:00Z', '2026-11-30T06:00:00Z'), 0); // reversed
});

test('required documents and set completeness', () => {
  assert.deepEqual(requiredDocumentsFor('funeral'), ['death_certificate', 'claimant_id']);
  assert.deepEqual(requiredDocumentsFor('something_new'), ['claim_form']);
  assert.equal(documentSetComplete(['a', 'b'], ['b', 'a', 'c']), true);
  assert.equal(documentSetComplete(['a', 'b'], ['a']), false);
});

test('extendDeadlineBusinessDays moves the deadline by whole business days', () => {
  assert.equal(extendDeadlineBusinessDays('2026-12-01T15:00:00.000Z', MAX_PAUSE_BUSINESS_DAYS).toISOString(), '2026-12-03T15:00:00.000Z');
});

const baseClock = {
  clock_status: 'running',
  clock_started_at: '2026-11-27T10:00:00Z',
  clock_due_at: '2026-12-01T15:00:00.000Z',
  escalations_sent: [] as string[],
};

test('clock states: waiting, running, due_soon at 75%, overdue at breach', () => {
  assert.equal(evaluateClock({ ...baseClock, clock_started_at: null, clock_due_at: null }, '2026-11-30T08:00:00Z').status, 'waiting_documents');
  assert.deepEqual(evaluateClock(baseClock, '2026-11-30T08:00:00Z'), { status: 'running', newEscalations: [] });
  const at75 = evaluateClock(baseClock, '2026-12-01T10:30:00Z');
  assert.equal(at75.status, 'due_soon');
  assert.deepEqual(at75.newEscalations, ['elapsed_75pct']);
  const at4h = evaluateClock({ ...baseClock, escalations_sent: ['elapsed_75pct'] }, '2026-12-01T11:00:00Z');
  assert.equal(at4h.status, 'due_soon');
  assert.deepEqual(at4h.newEscalations, ['four_hours_before_breach']);
  const past = evaluateClock({ ...baseClock, escalations_sent: ['elapsed_75pct', 'four_hours_before_breach'] }, '2026-12-01T15:00:00Z');
  assert.equal(past.status, 'overdue');
  assert.deepEqual(past.newEscalations, ['breached']);
});

test('escalations never fire twice and a paused clock stays paused', () => {
  const already = { ...baseClock, escalations_sent: ['elapsed_75pct', 'four_hours_before_breach', 'breached'] };
  assert.deepEqual(evaluateClock(already, '2026-12-02T09:00:00Z').newEscalations, []);
  const paused = { ...baseClock, clock_status: 'paused', clock_paused_at: '2026-11-30T09:00:00Z' };
  assert.deepEqual(evaluateClock(paused, '2026-12-05T09:00:00Z'), { status: 'paused', newEscalations: [] });
});

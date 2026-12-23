// Business-day clocks: same answers as the original day-by-day method, fast enough for a large book, and
// the two screens that rank every claim do it without recomputing clocks inside the sort
// (17 Dec 2026 load test: Home and "Needs your OK" froze the browser for 4.5 s on a 7,000-claim book).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addSaBusinessDays, countSaBusinessDaysBetween, evaluateClaimTimers, getSaPublicHolidays, isSaBusinessDay } from './timers';
import { rankByDeadline } from './deadlineQueue';

// The original implementation, kept here as the reference.
const ref = (() => {
  const key = (d: Date) => d.toISOString().slice(0, 10);
  const add = (d: Date, n: number) => { const c = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); c.setUTCDate(c.getUTCDate() + n); return c; };
  const isBiz = (d: Date) => { const w = d.getUTCDay(); return w !== 0 && w !== 6 && !getSaPublicHolidays(d.getUTCFullYear()).has(key(d)); };
  const addBiz = (iso: string, n: number) => { const s = new Date(iso); let c = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate())); let r = n; while (r > 0) { c = add(c, 1); if (isBiz(c)) r -= 1; } return c; };
  const count = (a: string, b: string) => { const s = new Date(a); const e = new Date(b); let c = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate())); const end = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate())); if (end <= c) return 0; let n = 0; while (c < end) { c = add(c, 1); if (isBiz(c)) n += 1; } return n; };
  return { isBiz, addBiz, count };
})();

test('every day from 2019 to 2031: business day answer unchanged (weekends, holidays, Sunday holidays moved to Monday, Easter)', () => {
  for (let t = Date.UTC(2019, 0, 1); t < Date.UTC(2032, 0, 1); t += 86_400_000) {
    const d = new Date(t + 13 * 3_600_000); // mid-day, so the time of day must not matter
    assert.equal(isSaBusinessDay(d), ref.isBiz(d), d.toISOString());
  }
});

test('adding and counting business days: unchanged, including across year ends and holidays', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const a = new Date(Date.UTC(2019, 0, 1) + rnd() * 12 * 365 * 86_400_000).toISOString();
    const b = new Date(Date.parse(a) + (rnd() * 900 - 100) * 86_400_000).toISOString();
    const n = Math.floor(rnd() * 20);
    assert.equal(addSaBusinessDays(a, n).toISOString(), ref.addBiz(a, n).toISOString(), `${a} + ${n}`);
    assert.equal(countSaBusinessDaysBetween(a, b), ref.count(a, b), `${a} .. ${b}`);
  }
  for (const [a, n] of [['2025-12-24T10:00:00Z', 3], ['2026-04-02T08:00:00Z', 2], ['2027-12-24T23:59:59Z', 5], ['2023-04-27T00:00:00Z', 1]] as const) {
    assert.equal(addSaBusinessDays(a, n).toISOString(), ref.addBiz(a, n).toISOString(), `${a} + ${n}`);
  }
});

const now = '2026-12-17T05:00:00.000Z';
const book = (n: number) => Array.from({ length: n }, (_, i) => ({
  claim_id: `C${i}`, claim_amount: (i * 7919) % 100_000,
  submitted_at: new Date(Date.parse(now) - ((i * 104_729) % (730 * 86_400_000))).toISOString(),
  has_dispute_notice: i % 5 === 0,
  dispute_opened_at: i % 5 === 0 ? new Date(Date.parse(now) - ((i * 15_485_863) % (400 * 86_400_000))).toISOString() : null,
}));

test('ranking matches the plain sort it replaced', () => {
  const claims = book(600);
  const left = (c: (typeof claims)[number]) => { const t = evaluateClaimTimers(c, now); return t.dispute_business_days_remaining ?? t.initial_business_days_remaining ?? 99; };
  const plain = [...claims].sort((a, b) => (left(a) - left(b)) || (b.claim_amount - a.claim_amount)).map((c) => c.claim_id);
  assert.deepEqual(rankByDeadline(claims, now).map((r) => r.claim.claim_id), plain);
});

test('a 7,000-claim book is ranked in well under a second (was about 1.9 s for the clocks alone, 42 s for the old sort)', () => {
  const claims = book(7000);
  rankByDeadline(claims.slice(0, 50), now);
  const t0 = performance.now();
  const ranked = rankByDeadline(claims, now);
  const ms = performance.now() - t0;
  assert.equal(ranked.length, 7000);
  assert.ok(ms < 600, `ranked in ${Math.round(ms)} ms`);
});

test('Home and "Needs your OK" rank once and do not draw the whole book', () => {
  for (const f of ['src/components/HomeView.tsx', 'src/components/NeedsOkView.tsx']) {
    const src = fs.readFileSync(f, 'utf8');
    // Step 2 (F5): both screens read the one queue the server already sorted (red, deadline, rands).
    assert.match(src, /React\.useMemo\(\(\) => openReviewQueue\(routing\.data\)/, `${f} ranks once with openReviewQueue`);
    for (const line of src.split('\n').filter((l) => l.includes('.sort('))) assert.doesNotMatch(line, /evaluateClaimTimers|daysLeft\(/, `${f}: no clock inside a sort: ${line.trim()}`);
  }
  const needs = fs.readFileSync('src/components/NeedsOkView.tsx', 'utf8');
  assert.match(needs, /queue\.slice\(0, shown\)\.map/, 'the review queue is drawn a page at a time');
  assert.doesNotMatch(needs, /\{queue\.map\(/, 'never every claim at once');
});

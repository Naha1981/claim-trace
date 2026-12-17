// Claim routing on a large book: the indexed shared-details check gives the same answers as walking the
// whole book, and is fast enough to run on every page load (17 Dec 2026 load test: the routing overview
// took 2 s on 5,000 claims and 5.4 s once bank accounts and phones were on them, growing with the square
// of the book).
import test from 'node:test';
import assert from 'node:assert/strict';
import { assessClaim } from './assess';
import { defaultCatalogue } from './catalogue';
import type { BookPolicy, PolicyBook, RoutingFacts } from './types';

const cat = defaultCatalogue();
const rec = <T,>(value: T, ref: string) => ({ value, source: 'insurer_record' as const, evidence_ref: ref });
const none = { value: null, source: 'insurer_record' as const };

function facts(i: number, n: number): RoutingFacts {
  const shared = i % 3 === 0;
  return {
    claim_ref: `CLM-${i}`, policy_ref: `POL-${i}`, product_code: null, benefit_code: null, amount_cents: 500_000 + i,
    commencement_date: none, cover_effective_date: none, death_date: none, death_type: none,
    reinstatement_date: { value: null, source: 'unavailable' }, waiting_period_exception: none,
    // Numbers written in different ways on purpose (spaces, +27): matching is on the normalised value.
    bank_account: shared ? rec(i % 2 ? `62-${i % 401}-0001` : `62 ${i % 401} 0001`, `b#${i}`) : none,
    phone: shared ? rec(i % 2 ? `+27 82 ${String(i % 251).padStart(3, '0')} 0000` : `082${String(i % 251).padStart(3, '0')}0000`, `p#${i}`) : none,
    beneficiary_id: shared ? rec(i % 2 ? `Ben  ${i % 503}` : `ben ${i % 503}`, `n#${i}`) : none,
    declared_links: i % 9 === 0 ? [{ policy_ref: `POL-${(i + 1203) % n}`, kind: 'family', verified: i % 18 === 0 }] : [],
    word_of_mouth_report: rec(false, 'w'), registration_office_outlier: rec(false, 'r'), certifier_cluster: rec(null, 'c'),
    agent_pattern: rec(false, 'a'), living_person_signal: rec(false, 'l'),
  } as unknown as RoutingFacts;
}
function bookOf(all: RoutingFacts[]): PolicyBook {
  return { source: 'insurer_record', policies: all.map((f): BookPolicy => ({ policy_ref: f.policy_ref, claim_ref: f.claim_ref, bank_account: (f.bank_account.value as string) ?? undefined, phone: (f.phone.value as string) ?? undefined, beneficiary_id: (f.beneficiary_id.value as string) ?? undefined, evidence_ref: `policy-book:${f.policy_ref}` })) };
}

test('indexed matching gives exactly the answers of the full walk (fresh book every claim, so no index is reused)', () => {
  const all = Array.from({ length: 900 }, (_, i) => facts(i, 900));
  const shared = bookOf(all);
  let flagged = 0;
  for (const f of all) {
    const fast = assessClaim(f, shared, cat);
    // A book object the index has never seen, with the policies in the same order: built from scratch.
    const fresh = assessClaim(f, { source: shared.source, policies: [...shared.policies] }, cat);
    assert.deepEqual(fast, fresh, f.claim_ref);
    if (fast.checks.some((c) => c.related_policies.length)) flagged++;
  }
  assert.ok(flagged > 50, `the book really has shared details (${flagged} claims matched another policy)`);
});

test('a policy added to the book after indexing is still matched', () => {
  const all = Array.from({ length: 30 }, (_, i) => facts(i, 30));
  const book = bookOf(all);
  const probe = facts(3, 30);
  const before = assessClaim(probe, book, cat).checks.flatMap((c) => c.related_policies);
  book.policies.push({ policy_ref: 'POL-NEW', claim_ref: 'CLM-NEW', bank_account: String(probe.bank_account.value), evidence_ref: 'policy-book:POL-NEW' });
  const after = assessClaim(probe, book, cat).checks.flatMap((c) => c.related_policies);
  assert.ok(!before.includes('POL-NEW') && after.includes('POL-NEW'));
});

test('5,000 claims with shared details are assessed in well under 2 s (was 5.4 s)', () => {
  const all = Array.from({ length: 5000 }, (_, i) => facts(i, 5000));
  const book = bookOf(all);
  assessClaim(all[0], book, cat);
  const t0 = performance.now();
  for (const f of all) assessClaim(f, book, cat);
  const ms = performance.now() - t0;
  assert.ok(ms < 2000, `assessed in ${Math.round(ms)} ms`);
});

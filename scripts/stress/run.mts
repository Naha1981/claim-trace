// Stress runner (Success Definition Part 7). Prints recall by pattern, tier
// shares, control false positives and timings for each book and variant.
// Usage: tsx scripts/stress/run.mts [claims ...]   (default 15000 30000)
import { buildStressBook, scoreStressBook, THIN_FILE_BLIND } from '../../src/lib/engine/stressBook';
import { analyseRows } from '../../src/lib/engine/leakageEngine';
import { buildSixMonthReview } from '../../src/lib/engine/sixMonthReview';

const sizes = process.argv.slice(2).map(Number).filter((x) => x > 0);
const variants = [
  { name: 'full columns', opts: {} },
  { name: 'no household', opts: { household: false } },
  { name: 'thin file (S6)', opts: { thin: true } },
] as const;
let failed = false;
for (const claims of sizes.length ? sizes : [15000, 30000]) {
  for (const v of variants) {
    const t0 = performance.now();
    const book = buildStressBook({ claims, ...v.opts });
    const t1 = performance.now();
    const analysis = analyseRows(book.rows);
    const t2 = performance.now();
    const review = buildSixMonthReview(book.rows, { analysis, synthetic: true });
    const t3 = performance.now();
    // The thin file has no policyholder, document, agent or parlour column, so those patterns are scored on the other books.
    const s = scoreStressBook(book, review.suspicious, 'thin' in v.opts ? THIN_FILE_BLIND : new Set());
    const heap = Math.round(process.memoryUsage().heapUsed / 1048576);
    const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
    console.log(`\n== ${claims} claims, ${v.name}: ${s.rows} rows ==`);
    console.log(`S2 planted in High/Medium ${s.high_or_medium}/${s.planted} = ${pct(s.recall_high_or_medium)} (target 95%)`);
    console.log(`S2 ring claims in High    ${s.ring_high}/${s.ring_claims} = ${pct(s.ring_recall_high)} (target 70%)`);
    console.log(`S3 controls in High       ${s.controls_high}/${s.controls} = ${pct(s.control_high_rate)} (target <= 2%); flagged at any tier ${s.controls_flagged}`);
    console.log(`Tiers High ${s.tiers.High} / Medium ${s.tiers.Medium} / Low ${s.tiers.Low}`);
    for (const [p, b] of Object.entries(s.by_pattern)) console.log(`  ${p.padEnd(26)} found ${b.found}/${b.planted}  High/Medium ${b.high_or_medium}  High ${b.high}`);
    for (const [c, b] of Object.entries(s.by_control)) console.log(`  control ${c.padEnd(24)} flagged ${b.flagged}/${b.claims}  High ${b.high}`);
    console.log(`ms: build ${Math.round(t1 - t0)} analyse ${Math.round(t2 - t1)} review ${Math.round(t3 - t2)}; heap ${heap} MB`);
    if (s.recall_high_or_medium < 0.95 || s.ring_recall_high < 0.7) failed = true;
    if (s.control_high_rate > 0.02) failed = true;
  }
}
process.exitCode = failed ? 1 : 0;
console.log(failed ? '\nSTRESS: FAIL' : '\nSTRESS: PASS');

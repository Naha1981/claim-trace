// P2-3 performance proof. Honest in-process timing over synthetic data only.
// Measures: (1) 100k-row CSV ingest through the real ingestClaimRows path,
// (2) batch scoring: per-claim duplicate checks over the 100k corpus.
// Records real numbers to docs/perf/PERF_PROOF.md. No invented figures.
// Run: npx tsx scripts/perf-proof.mts
import { ingestCsvText } from '../src/lib/engine/claimsFileIngest';
import { runDuplicateCheck, classifyScore, type ClaimFacts } from '../src/lib/engine/crossClaimMatching';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';

const ROWS = 100_000;
const sha = (s: string) => 'sha256:' + createHash('sha256').update(s).digest('hex');
const pad = (n: number) => String(n).padStart(6, '0');

// Tiny CSV splitter adequate for the synthetic file (no embedded commas/newlines).
const parseCsv = (t: string): string[][] => t.split('\n').filter((l) => l.length).map((l) => l.split(','));

function makeCsv(n: number): string {
  const lines: string[] = ['Claim Ref,Policy Ref,Insured ID,Claimant Name,Amount,Claim Date,Status,Agent,Funeral Parlour'];
  for (let i = 0; i < n; i++) {
    lines.push([
      `CLM-${pad(i)}`, `POL-${pad(i % 60_000)}`, sha(`id-${i}`).slice(0, 20), `Person ${i % 50_000}`,
      String(1_000 + (i % 75_000)), `2026-0${(i % 9) + 1}-${(i % 27) + 1}`, i % 11 === 0 ? 'flagged' : 'paid',
      `agt_${i % 400}`, `fp_${i % 60}`,
    ].join(','));
  }
  return lines.join('\n');
}

function toFacts(i: number): ClaimFacts {
  return {
    tenant_id: 'ten_perf', claim_id: `clm_perf_${pad(i)}`, policy_id: `pol_${pad(i % 60_000)}`,
    status: i % 11 === 0 ? 'flagged' : 'paid',
    insured_person: { id_number_hash: sha(`id-${i}`) },
    claimant: { id_number_hash: sha(`claimant-${i}`), phone_hash: sha(`phone-${i % 30_000}`) },
    bank_account_token: `tok_${i % 45_000}`,
    agent_id: `agt_${i % 400}`, funeral_parlour_id: `fp_${i % 60}`,
    claim_submitted_at: '2026-06-01T08:00:00Z', policy_issued_at: '2024-01-01T00:00:00Z',
    consent_id: `cns_${i}`, language: 'en',
  };
}

const t0 = performance.now();
const csv = makeCsv(ROWS);
const csvBytes = Buffer.byteLength(csv);
const result = ingestCsvText(csv, 'synthetic-100k.csv', parseCsv);
const ingestMs = performance.now() - t0;

const corpus: ClaimFacts[] = [];
for (let i = 0; i < ROWS; i++) corpus.push(toFacts(i));
// Inject a planted cluster so the scoring run exercises matches.
for (let j = 1; j <= 10; j++) corpus[j].claimant = { id_number_hash: sha('claimant-0'), phone_hash: sha('phone-0') };

const PROBES = 50;
const scoreT0 = performance.now();
let classified = 0;
let maxProbeMs = 0;
for (let p = 0; p < PROBES; p++) {
  const pT0 = performance.now();
  const r = runDuplicateCheck(toFacts(p), corpus);
  const ms = performance.now() - pT0;
  if (ms > maxProbeMs) maxProbeMs = ms;
  classifyScore(r.duplicate_risk_score);
  classified++;
}
const scoreMs = performance.now() - scoreT0;

const rowsPerSec = Math.round(ROWS / (ingestMs / 1000));
const avgProbeMs = Math.round((scoreMs / PROBES) * 100) / 100;
const node = process.version;
const platform = `${process.platform} ${process.arch}, ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB RSS at end`;
const when = new Date().toISOString();

const md = `# Performance proof (sample data)

Measured ${when} with \`npx tsx scripts/perf-proof.mts\` (${node}, ${platform}).
Synthetic data only; every number below is from a real timed run, not a target.

## 1. 100k-row ingest
- Rows: ${ROWS.toLocaleString()} (${(csvBytes / 1048576).toFixed(1)} MB synthetic CSV)
- Path: \`ingestCsvText\` (header mapping, canonicalisation, duplicate-row removal, date parsing) in \`src/lib/engine/claimsFileIngest.ts\`
- Wall time: ${Math.round(ingestMs).toLocaleString()} ms (${rowsPerSec.toLocaleString()} rows/s)

## 2. Batch scoring
- Corpus: ${ROWS.toLocaleString()} claims as in-memory facts
- Checks: ${PROBES} full duplicate checks through \`runDuplicateCheck\` (identifier matching + trigram similarity + \`classifyScore\` banding)
- Total: ${Math.round(scoreMs).toLocaleString()} ms; average ${avgProbeMs} ms per check; worst ${Math.round(maxProbeMs)} ms

## Reading these numbers
- Ingest throughput shows a one-off 100k-row book loads in seconds, not minutes.
- Duplicate checks are O(corpus) per probe in the current build; the per-check
  figure is the number an assessor waits on one claim screen. A production
  deployment would index identifiers (hash lookups) before scoring, which is
  build-out work, not a correctness gap.
- Reproduce: \`npx tsx scripts/perf-proof.mts\` overwrites this file.
`;
mkdirSync('docs/perf', { recursive: true });
writeFileSync('docs/perf/PERF_PROOF.md', md);
console.log(`ingest: ${Math.round(ingestMs)}ms (${rowsPerSec} rows/s); scoring: ${PROBES} checks in ${Math.round(scoreMs)}ms (avg ${avgProbeMs}ms, max ${Math.round(maxProbeMs)}ms)`);

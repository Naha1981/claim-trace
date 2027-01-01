# Performance proof (sample data)

Measured 2027-01-01T10:07:16.245Z with `npx tsx scripts/perf-proof.mts` (v22.22.3, linux x64, 622 MB RSS at end).
Synthetic data only; every number below is from a real timed run, not a target.

## 1. 100k-row ingest
- Rows: 100,000 (8.7 MB synthetic CSV)
- Path: `ingestCsvText` (header mapping, canonicalisation, duplicate-row removal, date parsing) in `src/lib/engine/claimsFileIngest.ts`
- Wall time: 3,665 ms (27,282 rows/s)

## 2. Batch scoring
- Corpus: 100,000 claims as in-memory facts
- Checks: 50 full duplicate checks through `runDuplicateCheck` (identifier matching + trigram similarity + `classifyScore` banding)
- Total: 1,801 ms; average 36.02 ms per check; worst 314 ms

## Reading these numbers
- Ingest throughput shows a one-off 100k-row book loads in seconds, not minutes.
- Duplicate checks are O(corpus) per probe in the current build; the per-check
  figure is the number an assessor waits on one claim screen. A production
  deployment would index identifiers (hash lookups) before scoring, which is
  build-out work, not a correctness gap.
- Reproduce: `npx tsx scripts/perf-proof.mts` overwrites this file.

# Performance baseline (TC-028)

**Environment:** one disposable local server (port 3320) on the test sandbox, with local Postgres (`ct_phase2`). Seeded data: 2 tenants, about 24 queue claims and about 25 v1 claims per tenant. **It is not production-sized and not production hardware. These numbers are a floor for comparison, not a capacity claim.**

**Tool:** k6 is not installed and was not added, because the brief rules out new tooling where it does not fit. `qa/phase2/perf.mjs` is a node loop with the same shape as a k6 script:
- Each virtual user (VU) signs in as a real synthetic user and loops over 8 read calls a claims worker makes.
- After each loop it **pauses 1 s** ("think time").
- It runs 60 s at **1 VU**, then 60 s at **2 VUs**. The brief's limit is 1–2 VUs.
- It is **not a stress test**.

Calls: `/api/state`, `/api/v1/claims`, `/api/v1/claims/:id`, `/api/v1/claims/:id/audit`, `/api/v1/claim-routing/overview`, `/api/network/leads`, `/api/parties/claims/:ref`, `/api/claims/:ref/agent-context`.

## Results (with think time): `qa/phase2/evidence/perf.json`

| Endpoint | 1 VU p50 / p95 / max (ms) | 2 VU p50 / p95 / max (ms) | Errors |
|---|---|---|---|
| GET /api/state | 4 / 5 / 8 | 3 / 5 / 14 | 0 |
| GET /api/v1/claims | 2 / 3 / 7 | 2 / 5 / 11 | 0 |
| GET /api/v1/claims/:id | 1 / 2 / 4 | 1 / 4 / 23 | 0 |
| GET /api/v1/claims/:id/audit | 1 / 2 / 3 | 1 / 5 / 23 | 0 |
| GET /api/v1/claim-routing/overview | 6 / 7 / 8 | 6 / 10 / 28 | 0 |
| GET /api/network/leads | 3 / 5 / 6 | 4 / 12 / 27 | 0 |
| GET /api/parties/claims/:ref | 6 / 7 / 8 | 6 / 11 / 15 | 0 |
| GET /api/claims/:ref/agent-context | 2 / 3 / 3 | 2 / 5 / 13 | 0 |
| **Total** | 472 requests, 7.9/s | 944 requests, 15.7/s | **0%** |

**Page loads** (UI run, domcontentloaded plus settle, 400 visits): median 2.24 s, slowest 2.86 s.

## Unplanned first run (no think time): `qa/phase2/evidence/perf-nothink.json`

The first run had no pause between loops, so each "VU" sent requests back to back. It is kept, not hidden, because it showed two things:
- **Throttling on some routes.** `claim-routing/overview`, `network/leads` and `parties/claims/:ref` correctly sent 429 to most of the burst.
- **No throttle on others (F-25, P3).** `/api/state`, `/api/v1/claims`, claim detail and claim audit served about 680 requests/s to one user for 60 s with no 429.

p95 stayed under 6 ms even then, with 0 server errors. The server stayed healthy, and the UI run continued normally.

## Proposed thresholds (to agree before any higher concurrency)

| Measure | Proposed gate |
|---|---|
| API p95 at 2 VUs | < 200 ms (measured: ≤ 12 ms) |
| Error rate (non-429) | < 0.5% (measured: 0%) |
| Page load p95 | < 4 s (measured median 2.24 s, max 2.86 s) |

**Not tested:**
- write-heavy flows (uploads, rule runs);
- more than 2 VUs;
- production-size books (tens of thousands of claims);
- a cold start.

These need a staging environment and written authorisation.

---

## Addendum — Prompt 3, 2026-12-26 (TC-028 baseline)

k6 is not installed in the sandbox, so the scripted load test is BLOCKED and no concurrency claim is made. Substitute executed measurement (sequential loopback against the in-process server, synthetic data, evidence `reports/p3_probe_results.json`):

| Operation | n | p50 | p95 | max | errors |
|---|---|---|---|---|---|
| GET claims list | 200 | 1.0 ms | 1.7 ms | 4.4 ms | 0 |
| POST claim checks | 60 | 1.2 ms | 1.4 ms | 1.7 ms | 0 |

Interpretation: single-request latency headroom is large; this is a **baseline only**, not a load result. TC-028 remains open for a k6 run at the pack's concurrency on staging.

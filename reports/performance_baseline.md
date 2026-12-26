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

# Phase-3 SRE/DevOps retest — 2026-12-25 (same code, heavier book)

**Scope of this section:** this phase re-measured on the disposable rig with the perf-phase synthetic imports still in place — Alpha now holds **24,520 claims** (20-claim fixture + ~24,500 imported rows), which is the largest local book available and the closest proxy to a real organisation this assessment may lawfully use. Still not production hardware; still 1–2 VU only. Code unchanged: `421ae5a2`. Evidence: `.held/security-review/evidence/{perf-imports,perf-audit-jobs,perf-leak,chaos,wedge,ux-sweep}.json`, CPU profile `/tmp/ct-perf/claim-routing-cpu-profile.json` (summarised in `wedge.json`).

**Runtime honesty (unchanged):** Node 22.22.3 sandbox vs the Node-24 the repo targets; dev server (`node --import tsx server.ts`, no heap cap). Production `start` caps the heap at 320MB.

## 1. Memory vs the 512MB / 1GB limits

| Measure | Observed | vs 512MB | vs 1GB |
|---|---|---|---|
| Startup RSS (after 5 restarts this phase) | 137–141MB | 27% | 14% |
| Steady idle RSS (15min, zero traffic) | 116–119MB, flat | 23% | 12% |
| Peak during benchmark suite | **643.7MB** | **129% — over the limit** | 64% |
| Peak during chaos suite (S9 restore + concurrent page loads) | **873MB** | **170% — over the limit** | 87% |
| Retained per 2k-row import (perf-leak) | ~18MB, no rebound after exports | — | — |

The 643.7MB peak is a real exceedance of the documented 512MB environment on this Node runtime without the production heap cap. Under the production 320MB heap cap the import suite was not re-run (would require a dedicated run); **BLOCKED — heap-capped run not performed this phase**. Recovery across all five restarts was clean (3s to healthy each time; no data loss observed).

## 2. Import throughput (1–2 VU, real files through the real endpoints)

| Workload | Result | Latency |
|---|---|---|
| 2,000-row CSV → `/api/intake/store-file` | 200 OK | **p50 3,843ms / p95 4,074ms** (2 runs) |
| 2,000-row XLSX | 200 OK | ~1.2s |
| 10,000 / 20,000-row store-file | **413 `TOO_MANY_ROWS` by design** (cap 2,000, honest split-file guidance + RateLimit headers) | immediate |
| 20,000-row CSV via chunked historical-audit jobs (10k + 10k) | 200, processed | **10k: 3.0–3.1s; 20k total: 6.5–7.1s** |
| 2 VU parallel 2k imports | 200/200, zero errors | wall 1.8s (serial) → 7.2s (parallel) |
| Error rate across all import runs | **0%** (413s are the designed boundary, not failures) | — |

Store-file and chunk PUT require the `origin` header; historical-audit jobs run on a **single worker** (second concurrent run → 429), with a 120s watchdog; a mid-run `kill -9` marks the job `interrupted`, retains every uploaded chunk (2,846,814/2,846,814 verified byte counts), and a retry completes once with zero duplicate runs — the best chaos result of the phase.

## 3. Event-loop lag and the `/api/state` weight

- Health-proxy stall under import load: p95 **84ms idle → 1,209–1,458ms** while a 2k import runs — the single-threaded event loop is the bottleneck at even 1 VU of writes.
- `GET /api/state` on the 24,520-claim book: **18.5MB on the wire (19.7MB serialized), 99% of it `claims_preview` (24,520 rows)**; 0.27–0.79s to serialize warm — and every browser page load fetches it. First paint on every navigation shows the “Loading your workspace…” splash while the 18.5MB download + render completes (measured: 0 buttons mounted at 400ms; 71 buttons at 1,200ms).
- Slow-query instrumentation was **not** available (`pg_stat_statements` not loaded into the embedded Postgres) — **BLOCKED**; the slow operations this phase measured are the import transactions and the state serialization above.

## 4. CT-PERF-01 (P1): one `GET /api/v1/claim-routing/overview` request wedges the entire app for 8+ minutes

The single most serious finding of the phase. Measured on the 24,520-claim Alpha book:

| Step | Observation |
|---|---|
| One authenticated curl to `/api/v1/claim-routing/overview` (no concurrency) | Response never completes within 40s |
| Same request left running, health probed every 10s for 8.2min | `/api/health` **TIMEOUT at every probe — the app is down the whole time**; RSS climbs 333MB → 607MB |
| Recovery | only `kill -9` + restart (3s to healthy); no request ever completed |
| Isolation | `state` + `workspace` in parallel: fine. **Any pair including `/overview` (with `workspace`, or with `state`): wedge.** The endpoint alone is the trigger — concurrency is not required |
| CPU profile (inspector, 2,774 samples over 6s of the spin) | **`sha256Hex` (`src/lib/engine/vault.ts:38` — pure-JS SHA-256) 67.6% self-time; `assessClaim` (`src/lib/engine/routing/assess.ts`) 12.4%**; remainder GC/clone/scenario-facts |
| Code chain | `src/lib/routing/useClaimRouting.ts:130,210` — the SPA fetches `/overview` on every routing screen (20s client abort that does **not** stop the server); `server/claimRouting.ts:818,822` — the handler calls `ensureAssessed(...)` **synchronously in the request path**; `claimRouting.ts:490–497` — `ensureAssessed` loops the entire claim universe calling `assessClaim` per claim; its idempotency check (`prev.inputs_sha256 === a.inputs_sha256`) still **recomputes** the per-claim hash (`assess.ts:404`) every request; `claimRouting.ts:863,905,938,949,1029,1112` — six more handlers do the same |
| Dataset sensitivity | Phase-2 measured this endpoint at 6–10ms — on a ~50-claim book. The cost is O(book): 24,520 claims ≈ ≥8min at 100% CPU. At 10× the book it never returns |
| Blast radius | ADR-006 single instance ⇒ **one user opening the app takes the whole organisation offline until someone restarts the process.** The “post-restore wedge” logged in the chaos suite (873MB, unresponsive after ~100 concurrent page loads) is this same defect — the restore was incidental; a single browser load suffices |

This also retro-explains every unexplained wedge in this assessment. The endpoint needs an async/cached assessment path (e.g., incremental re-assessment on write, or a worker) — **reported, not fixed, per the brief.**

## 5. Front-end weight (dist/ = 57MB)

Largest chunks: `maplibre-gl` 1.07MB, `workforceImports` 930KB, `StakeholderApprovalWorkflow` 595KB, `pdf` 500KB, `react-vendor` 420KB. The pre-React splash logo `public/brand/claimtrace-logo.png` is **633KB** served before anything interactive mounts. No CDN/cache-header story exists on the local rig; docs/INSURER_READINESS already lists monitoring/RPO-RTO as outstanding.

## 6. Single points of failure and 10×/100× scaling (code-grounded)

| SPOF (all verified this phase or in the chaos suite) | Effect today |
|---|---|
| One app instance (ADR-006 lease + PG advisory lock, `server/singleInstance.ts:35`) | Any wedge/OOM = org-wide outage; restart-only recovery, no supervisor/auto-restart observed |
| CT-PERF-01 synchronous full-book assessment on 7 routes | Any user can freeze the app for 8+ minutes (above) |
| `/api/state` O(book) payload | 18.5MB × every page load; serialize stall on the shared event loop |
| One audit worker + 120s watchdog | Second job 429; restart marks running→`interrupted` (recoverable, verified) |
| In-memory scheduler `runs[]` | Restart loses the schedule → structural duplicate-cadence risk (code-read; `NAHASHIELD_SCHEDULER=off` on the rig) |
| In-memory sessions | Any restart logs every user out (re-verified 4× this phase) |
| SQLite sidecars under `NAHASHIELD_DATA_DIR` (7 files) | Local-only: die with the container; S5 showed ENOSPC handling is honest but the data is not durable |

**10× (≈250k claims):** `claims_preview` ≈ 190MB/call — `/api/state` as an architecture stops working; CT-PERF-01 assessment would take hours; SQLite sidecars need to become real DB tables (already PostgreSQL underneath — the migration path exists); chunked audit jobs scale linearly (~80s per 20k) but the single worker becomes the queue.
**100× (≈2.5M claims):** per-entity paginated reads + server-side filtering are mandatory (the API surface mostly exists; the SPA's single-state fetch does not fit); out-of-process job queue; CDN + immutable cache headers for the 57MB dist; the single instance must become ≥2 behind a real lease handover — today a dead instance requires manual restart.
**Costs:** the compute shape stays O(book) until the assessment and state paths are paginated/cached; storage moves from sidecars to PG volumes; the 512MB container limit is already exceeded by this suite at 24.5k claims — 100× needs a vertical resize plus the architectural changes above, not just bigger boxes.

## 7. Honest gaps

- k6: **not installed** (per brief); harnesses were node loops + Playwright.
- Heap-capped (320MB) production-shape run: **BLOCKED** (not performed).
- >2 VU / soak / production-size books: **BLOCKED** (brief limit; no production access).
- `pg_stat_statements` slow-query table: **BLOCKED** (not loadable in embedded PG).
- Double-submission is covered by the Phase-2 idempotency suite (TC-011) and was not re-run this phase.

---

# Addendum — Parallel Prompt re-run (2026-12-26, merged from origin/main #151)

## Addendum — Prompt 3, 2026-12-26 (TC-028 baseline)

k6 is not installed in the sandbox, so the scripted load test is BLOCKED and no concurrency claim is made. Substitute executed measurement (sequential loopback against the in-process server, synthetic data, evidence `reports/p3_probe_results.json`):

| Operation | n | p50 | p95 | max | errors |
|---|---|---|---|---|---|
| GET claims list | 200 | 1.0 ms | 1.7 ms | 4.4 ms | 0 |
| POST claim checks | 60 | 1.2 ms | 1.4 ms | 1.7 ms | 0 |

Interpretation: single-request latency headroom is large; this is a **baseline only**, not a load result. TC-028 remains open for a k6 run at the pack's concurrency on staging.

# Architecture review: 8 stages, 64 questions

Reviewed 11 Dec 2026 against branch `arena/d4ca1e25-claim-trace`. Every answer comes from the code or the docs in this repository.

Each answer carries one label:

- **Confirmed**: the cited file shows it.
- **Assumption**: inferred from the code; a person should check it.
- **Not found**: nothing in the repo answers it. The owner needs to decide.

This is a review, not a plan. It changes no code. Proposals already on file are linked, not repeated: [ADR-001 hosting and residency](adr/ADR-001-hosting-and-residency.md), [ADR-002 single-tenant isolation](adr/ADR-002-single-tenant-isolation.md), [ADR-003 modular monolith](adr/ADR-003-production-modular-monolith.md), [ADR-004 insurer data planes](adr/ADR-004-dedicated-insurer-data-planes.md), [target architecture](delivery/TARGET_ARCHITECTURE.md), [threat model](delivery/THREAT_MODEL.md).

## Summary

ClaimTrace runs as one Node process: Express API and the built React app. Heavy or risky work runs in separate workers. With `DATABASE_URL` set, users, sessions, organisations, tenant and visitor workspaces, the core original workspace and the intake reconciliation tables are in PostgreSQL. Identity and workspace tables use forced row-level security. Several modules still persist to SQLite files beside the process. Limits, schedules and rate counters live in process memory. Without a database the app runs only in synthetic mode, on local files. That is fine for a pilot on one instance. It is the first thing to change before a second instance or real insurer data.

```text
Browser (React, same origin)
   │  HTTPS, bearer token, same-origin check on writes
   ▼
server.ts  ── Express, one process ───────────────────────────────┐
   │  scheduler (in memory)                                        │
   │  module stores (*.sqlite, some encrypted)                     │
   │  local OCR, media check, local text model (loopback only)     │
   ├── PostgreSQL: users and sessions, all workspaces,             │
   │   intake reconciliation (row-level security)                  │
   └───────────────────────────────────────────────────────────────┘
        │ approved jobs only (four-eyes)
        ▼
osint-worker/   external-research/   portal-runner/   (own hosts)
```

## Stage 1: Define the problem

| # | Question | Answer | Label | Source |
|---|---|---|---|---|
| 1 | Users | Assessors, claims managers, investigators, senior investigators, head of recoveries, finance, compliance, legal, executives and insurer admins. Policyholder, beneficiary and agent roles exist with narrow access. | Confirmed | `server/identity.ts` (`ASSIGNABLE_ROLES`) |
| 2 | Use cases | Intake and frozen snapshot, claim checks and duplicate matching, document checks, reviewer findings, outcome reconciliation, recovery, look-back audit, reports. | Confirmed | `src/navigation.ts`, [feature inventory](delivery/FEATURE_INVENTORY.md) |
| 3 | Functional requirements | Leads for a person to review; human decision on every outcome; evidence pack per claim; tenant-scoped data. | Confirmed | [product requirements](delivery/PRODUCT_REQUIREMENTS.md) |
| 4 | Non-functional requirements | p95 duplicate check under 1.5 s in the load test; tamper-evident hash chains; POPIA controls; WCAG AA. | Confirmed | `load/k6/load.js`, [privacy controls](delivery/PRIVACY_CONTROLS.md) |
| 5 | Constraints | Free and open-source tools only. Render starter web service with a free Postgres in the demo. South African residency for real data. | Confirmed | `render.yaml`, ADR-001 |
| 6 | Assumptions | This build accepts synthetic data only. Any other `CLAIMTRACE_DATA_MODE` blocks the local model and closes the signed-out sample routes. | Confirmed | `server/releasePolicy.ts`, `server.ts` |
| 7 | Scope now | Pilot on one instance with sample and uploaded files. One server per data store is enforced at start (data-folder lease and PostgreSQL advisory lock). A dedicated insurer data plane is proposed, not built. | Confirmed | ADR-004, [ADR-006](adr/ADR-006-one-server-per-data-store.md), `server/singleInstance.ts` |
| 8 | Success criteria | Override rate on low-confidence fields, share checked before assessment, rand found and protected. No target figures are set. | Confirmed / Not found | Proposed internal controls screen; no targets in repo |

## Stage 2: Estimate the scale

| # | Question | Answer | Label | Source |
|---|---|---|---|---|
| 9 | Daily active users | No figure in the repo. | Not found | Owner to supply per insurer |
| 10 | Requests per second | The load test ramps to 25 virtual users on duplicate checks. No production figure. | Confirmed / Not found | `load/k6/load.js` |
| 11 | Peak traffic | Month-end batch uploads are the likely peak. The stress and soak scripts exist; no recorded result in the repo. | Assumption | `load/k6/stress.js`, `load/k6/soak.js` |
| 12 | Read/write ratio | Screens are mostly reads. Writes are reviews, outcomes and uploads. Not measured. | Assumption | — |
| 13 | Data size | JSON bodies are capped at 8 MB. Look-back audits allow 20 jobs or 500 MB per scope. Document size per claim not measured. | Confirmed | `server.ts`, `server/historicalAuditJobs.ts` |
| 14 | Growth rate | No figure. | Not found | Owner |
| 15 | Bandwidth | Not measured. Uploads and evidence originals dominate. | Assumption | — |
| 16 | Rough estimates | 100 000-row ingest in 584 ms; a duplicate check averages 10.7 ms against 100 000 claims and scans the whole set. | Confirmed | [performance proof](perf/PERF_PROOF.md) |

## Stage 3: Map the system

| # | Question | Answer | Label | Source |
|---|---|---|---|---|
| 17 | Client | Vite + React app served by the same Express process. Relative API URLs. | Confirmed | `server.ts` (static `dist`), `vite.config.ts` |
| 18 | API | About 45 routers under `/api`, mounted in `server.ts`. Sign-in, tenant scope and same-origin checks run before them. | Confirmed | `server.ts` lines ~200–320 |
| 19 | Services | One process for the API. OSINT, external research and portal checks run as separate workers on their own hosts. | Confirmed | [OSINT worker deployment](delivery/OSINT-WORKER-DEPLOYMENT.md), [research host](delivery/EXTERNAL-RESEARCH-FREE-HOST.md) |
| 20 | Database | PostgreSQL for users, sessions, organisations, all workspaces and the reconciliation tables. Existing `identity.json` and `workspaces/<id>.json` files are imported once on first start, then renamed and never read. Visitor files older than the 24-hour visitor cookie are left in place, not imported. Seven module stores in SQLite. Without `DATABASE_URL`, local files are allowed in synthetic mode only. | Confirmed | `db/migrations/004_identity_workspaces.sql`, `server/identityDb.ts`, `server/workspaceDb.ts`, `server/coreStorage.ts`, `server.ts` |
| 21 | Cache | No shared cache. Static vendor and voice-model files are browser-cached; HTML and API answers are `no-store`. | Confirmed | `server.ts` |
| 22 | Queue | No queue service. Workers hold small in-process queues (OSINT: 20 queued jobs, 20 per scope per hour). | Confirmed | `osint-worker/jobs.mjs` |
| 23 | Worker | Workers pick jobs from their own encrypted store, one at a time, with a 5-minute timeout. | Confirmed | `osint-worker/jobs.mjs` |
| 24 | Personal data flow | Upload → workspace JSON → frozen intake (personal values as hash references; raw values in a separate table) → review → outcome → masked PDF. | Confirmed | `server/uploadStore.ts`, `server/reconciliation.ts` |

## Stage 4: Store and retrieve data

| # | Question | Answer | Label | Source |
|---|---|---|---|---|
| 25 | Schema | Core tables in `001`, evidence originals in `002`, reconciliation events, personal values and views in `003`, identity and workspace state in `004`. | Confirmed | `db/migrations/` |
| 26 | Relational fit | Yes. Ledgers, events and reviews are relational and append-only. | Confirmed | `003_reconciliation.sql` |
| 27 | Document store | Not used for new work. Firebase files are leftovers from the starter template. | Confirmed | `src/lib/firebase.ts` (one screen imports it) |
| 28 | Indexes | Reconciliation has indexes on tenant and claim, and unique indexes allow one intake and one outcome per claim. Duplicate matching has no identifier index yet. | Confirmed | `003_reconciliation.sql`, [performance proof](perf/PERF_PROOF.md) |
| 29 | Common queries | Claims by tenant; fields and reviews per claim; outcomes by month; duplicate probes across all claims. | Confirmed | `server/reconciliation.ts`, duplicate engine |
| 30 | Partitioning | Data is split by tenant in code. Production plan: one isolated instance per insurer. | Confirmed | `server/workspaceIsolation.ts`, ADR-002 |
| 31 | Replication and backups | Only an offline backup script for synthetic evaluation, unencrypted. No replica or remote recovery copy. | Confirmed | `scripts/evaluation-backup.mjs` |
| 32 | Retention | Reconciliation personal values: 5 years after closure, then erased. OSINT jobs: purged after 7 days. Other stores: retention shown in the POPIA view; enforcement varies. | Confirmed / Assumption | `server/reconciliation.ts`, `osint-worker/jobs.mjs`, POPIA routes |

## Stage 5: Handle traffic

| # | Question | Answer | Label | Source |
|---|---|---|---|---|
| 33 | Load balancer | Render's front end, one web instance. `trust proxy` is set to 1. | Confirmed | `render.yaml`, `server.ts` |
| 34 | Horizontal scaling | Not safe today. Each process loads users and sessions at start and holds them in memory, so a second instance would not see sign-ins made on the first. Workspace saves carry a version check, so a stale instance stops instead of overwriting. Limits are per process. Workers can scale on their own. | Assumption | `server/identity.ts`, `server/workspaceDb.ts` |
| 35 | Vertical scaling | OCR, media checks and the local model run in the API process, one at a time each. More CPU helps directly. | Confirmed | `server/documentClaimsParse.ts`, `server/mediaCheck.ts`, `server/localIntelligence.ts` |
| 36 | CDN | Static files from Express. A CDN outside South Africa may serve static assets only. | Confirmed | ADR-001 |
| 37 | Caching | None for API data, which avoids cross-tenant leaks. | Confirmed | `server.ts` |
| 38 | Rate limiting | Per-route counters in memory: sample address checks, rooms, Slack relay, public-source searches, look-back audits. They reset on restart and are per instance. | Confirmed | `server.ts`, `server/forensicDesk.ts`, `server/teamRooms.ts`, `server/slackRelay.ts` |
| 39 | Backpressure | Busy work answers 429 with a plain "try again" message rather than queueing: one document, one audit worker, one model call at a time. | Confirmed | same files |
| 40 | Autoscaling | None. | Not found | — |

## Stage 6: Coordinate work

| # | Question | Answer | Label | Source |
|---|---|---|---|---|
| 41 | Synchronous | File parsing, field confidence, intake freeze, duplicate checks, reviews and outcome sealing. | Confirmed | `server/uploadStore.ts`, `server/reconciliation.ts` |
| 42 | Asynchronous | OSINT, external research, look-back audits and scheduled jobs. | Confirmed | workers, `server/historicalAuditJobs.ts`, `server/scheduler.ts` |
| 43 | Message queue | None. Jobs wait in each worker's own store. | Confirmed | `osint-worker/jobs.mjs`, `external-research/jobs.mjs` |
| 44 | Events | The client polls job status. Rooms use a stream. No event bus. | Confirmed | `server/teamRooms.ts` |
| 45 | Retry | No automatic retry for model calls. Worker failures record whether a retry makes sense. | Confirmed | `server/localIntelligence.ts`, `external-research/jobs.mjs` |
| 46 | Idempotency | OSINT jobs carry a request id; a different request under the same id is refused. A unique index allows one sealed outcome per claim. | Confirmed | `osint-worker/jobs.mjs`, `003_reconciliation.sql` |
| 47 | Ordering | An intake freeze must exist before a review or outcome. Only four-eyes-approved identifiers reach OSINT. | Confirmed | `server/reconciliation.ts`, OSINT deployment guide |
| 48 | Dead letters | Failed jobs stay in the store with an error code for a person to inspect. No separate dead-letter queue. | Confirmed | `external-research/jobs.mjs` |

## Stage 7: Build reliability

| # | Question | Answer | Label | Source |
|---|---|---|---|---|
| 49 | Availability target | No target set. | Not found | Owner and insurers |
| 50 | Latency | Duplicate check p95 under 1.5 s in the load test. Other screens not measured. | Confirmed | `load/k6/load.js` |
| 51 | Throughput | Not measured beyond the load test. | Not found | — |
| 52 | Consistency | Sealed records are append-only, with triggers that block changes. Writes to JSON files are flushed on shutdown. | Confirmed | `003_reconciliation.sql`, `server.ts` (SIGTERM flush) |
| 53 | Fault tolerance | A failed reconciliation migration leaves the server up with 503 on those routes. Worker outages do not stop the app. | Confirmed | `server/reconciliation.ts` (`startReconciliation`) |
| 54 | Worker crash | Interrupted jobs are marked as interrupted, not retried. | Confirmed | `external-research/jobs.mjs` |
| 55 | Failover | One instance; Render restarts it. Database failover depends on the host plan. | Assumption | `render.yaml` |
| 56 | Disaster recovery | No tested recovery of production data. | Not found | — |

## Stage 8: Operate and protect

| # | Question | Answer | Label | Source |
|---|---|---|---|---|
| 57 | Authentication | Email and password (scrypt), 1-hour access tokens with refresh rotation, optional TOTP MFA, 30-minute reset links. | Confirmed | `server/identity.ts`, `server/auth.ts` |
| 58 | Authorisation | Role sets per route; tenant scope on every request; writes must be same-origin. Row-level security is on in `001`, not on `002` or `003`. | Confirmed | `server/workspaceIsolation.ts`, `db/migrations/` |
| 59 | Encryption | PostgreSQL only over verified TLS. Three SQLite stores (external research, claim intelligence, forensic desk) and the OSINT worker store are encrypted with a 32-byte key file. The other SQLite stores and the workspace and identity JSON files are not. | Confirmed | `server/postgresTransport.ts`, `server/forensicStore.ts` |
| 60 | Observability | Health endpoint, an error and bug-report API, one Grafana dashboard for duplicate matching. | Confirmed | `server/observabilityApi.ts`, `docs/ops/grafana/` |
| 61 | Logging | Console logs with plain reasons. Personal values are kept out of audit entries for the local model. No central log store. | Confirmed | `server/localIntelligence.ts`, `server/reconciliation.ts` |
| 62 | Metrics | Load-test thresholds only. No live latency or error-rate metrics. | Confirmed | `load/k6/` |
| 63 | Tracing | Request ids on local model calls only. No end-to-end trace. | Confirmed | `server/localIntelligence.ts` |
| 64 | Trade-offs | One process and file stores keep the pilot simple and free to run, but rule out a second instance and real-data hosting. | Assumption | this review |

## What breaks first at 10 times the volume

1. **Whole-workspace writes.** Each workspace is one JSON row, rewritten whole on change. Large books slow every write.
2. **Duplicate checks.** Each probe scans every claim. At 10 times the claims, each check is about 10 times slower.
3. **One-at-a-time heavy work.** OCR, media checks, the local model and look-back audits each allow one job per process. Users see more "try again" answers.
4. **In-memory limits and sessions.** These reset on restart and don't hold across instances.
5. **No tested recovery.** Database backups and restore are not yet tested.

## Suggested order of work (for the owner to approve)

1. Done: tenant workspaces and users are in PostgreSQL with forced row-level security (`004`).
2. Turn on row-level security for `002` and `003` tables, as ADR-002 requires.
3. Index identifiers for duplicate matching.
4. Set an availability target, then add backups with a tested restore.
5. Move rate limits and sessions to the database before running a second instance.

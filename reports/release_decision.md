# Release decision — Phase-4 independent release gate (Prompt 4)

**Date:** 2026-12-26 · **Code:** `arena/2023e6a5-claim-trace` at the Phase-4 fix commit, with `origin/main` (PRs #150–#152) merged in. **Mode:** fixes for the five verified P1 defects + full re-gate. Every claim below is backed by an executed command and an evidence file; nothing rests on prior AI claims.

**Method note:** before any fix, the branch was synced against `origin/main` (merging #150 hardening, #151 evidence, #152 hygiene) and all five P1s were **live-reproduced on the merged tree** (`.held/security-review/evidence/p1-repro-latest-main.json`). All five reproduced; all five were then fixed with regression tests and re-verified live after the fix (`.held/security-review/evidence/phase4-fix-verification.json`).

## 1. Executive release assessment (plain English)

ClaimTrace passed every automated gate in this repository with the five P1 fixes in place: **3,093 unit/integration tests pass (0 fail, 12 skipped), the locked browser e2e battery passes 51/51, TypeScript is clean, the build is clean, the wording gate is clean, and the delivery hashes are refreshed.** The five P1 defects that existed on `main` — three authorisation holes (read-only executive could alter evidence and change fee settings; a beneficiary could read another person's claim), one SSRF (the connector could be pointed at loopback/metadata), and one performance defect that let a single user freeze the whole app for 8+ minutes — are fixed and each has a regression test. Live probes on the disposable rig confirm each denial now happens exactly as specified.

What is still true: the app is a **single-instance** design (ADR-006) with no automatic supervisor restart, sessions are in-memory, `/api/state` still ships the whole book to every page load (CT-PERF-02, P2), and the first routing pass on a very large book is still O(book) once (steady state skips it). These are P2/P3 items with named IDs in the register — per the standing rule they do not block a pilot, but they are the first work after it.

**Permanently BLOCKED in this sandbox (never marked PASS):** k6 load testing, Pa11y/Unlighthouse, Nuclei/JWT-tool/Schemathesis, the heap-capped (320MB) production-shape performance run, >2-VU runs, production-size books, external pen test, POPIA legal sign-off, SA-hosting attestation, PI/cyber-insurance. `pg_stat_statements` slow-query capture was not loadable in the embedded Postgres.

## 2. What was fixed in this PR (all P1s, verified reproduce → fixed → re-verified)

| Defect | Fix (files) | Regression test | Live after-fix result |
|---|---|---|---|
| CT-LOCAL-01 read-only executive altered evidence via vault simulators | Gate on both `/api/vault/simulate-tamper` + `/api/vault/restore`: signed-in accounts must be `insurer_admin`; demo host without accounts keeps demo behaviour (`server/vaultSimulatorAuth.ts`, `server.ts`) | unit gate matrix + live: exec 403/403, admin 200/200 | PASS |
| CT-LOCAL-02 unmapped accounts inherited the `finance_cfo` desk | Desk mapping moved to `server/deskMapping.ts`; executive explicitly → `compliance_dpo`; every fallback → least-power desk; insurer-mode signed-out fallback corrected too (`server.ts`) | mapping unit tests + router 403 test | executive settings write → 403; fees unchanged |
| CT-LOCAL-03 own-claim capability ignored ownership | Own-only roles (policyholder/beneficiary/agent) may READ only claims linked to them (owner, or agent of record); denial is byte-identical to an absent claim; list filtered; write endpoints keep the 403 convention (`server/workspaceApi.ts`) | in-process API tests (own / unowned / absent / foreign / staff) | beneficiary GET unowned claim → 404 (was 200 + owner metadata) |
| CT-LOCAL-04 connector reached loopback/private hosts | `server/connectorSsrfGuard.ts`: resolves the host, refuses loopback/private/link-local/CGNAT/reserved/IPv6-ULA + IPv4-mapped; same-origin mock-feed exemption; explicit env escape hatch for local dev (`CLAIMTRACE_CONNECTOR_ALLOW_PRIVATE_HOSTS`) | guard unit tests + live: loopback probe refused `ok=false` | PASS |
| CT-PERF-01 one `/overview` request froze the app 8+ min | `ensureAssessed` fingerprints its inputs cheaply and skips the per-claim re-assessment loop when nothing changed; watermark persisted with the workspace (`server/claimRouting.ts`) | skip-path + single-claim-reassessment + scenario-flag tests | beta book: first pass 640ms → steady 33–40ms, health 200 throughout |

Two existing test files were updated **without weakening what they verify**: `server/insurerConnector.test.ts` (fictional hostnames → public literal IP so the new guard's DNS step works offline; mock-feed calls now pass the same-origin value the app itself sends) and the S1 source-pattern test in `server/serverHardening.test.ts` (it asserted the incidental `finance_cfo` fallback value — the defect itself; its real intent, that the role header can never choose a desk on non-synthetic data, is still asserted, now against `compliance_dpo`).

## 3. Evidence table (gate → command → result → file)

| Gate | Command | Result |
|---|---|---|
| Types | `npx tsc --noEmit` | clean |
| ESLint (changed files) | `npx eslint <12 changed files>` | clean |
| Build | `npm run build` | clean (vite + server bundles; browser/model steps skip off-Render) |
| Unit/integration | `npm test` | **3093 pass / 0 fail / 12 skipped** (3105 tests) |
| Locked browser e2e | `CT_CHROME=/tmp/spc/out/chromium LD_LIBRARY_PATH=/tmp/spc/out/lib npm run gate:lock` | **51 passed / 0 failed / 1 skipped** (sandbox browser shim documented; the launcher needs the shim's library path) |
| Wording | `npm run check:wording` | clean (228 files) |
| Delivery hashes | `node scripts/refresh-delivery-hashes.mjs` → `shipment-readiness.mjs` (exit 2 expected) → `ai-call-inventory.mjs` last | refreshed; both hash-gated specs now pass (13/13) |
| P1 repro on latest main | live HTTP battery | `p1-repro-latest-main.json` — 5/5 reproduced |
| P1 fixes verified | live HTTP battery post-fix | `phase4-fix-verification.json` — 5/5 denial/skip confirmed |
| Regression tests | `npx tsx --test server/phase4P1Fixes.test.ts` | 9/9 pass |

Prior decisions in this file (Prompt-1 and Prompt-3 addenda from the parallel run) are preserved below; they are superseded by this section where they conflict.

## 4. Remaining open defects (register `reports/defect_register.csv`, 82 rows)

- **Open P0/P1: none.** (5 P1s fixed in this PR; 0 P0s ever recorded.)
- **Open P2 (8):** CT-LOCAL-05 workspace JSON audit history mutable · CT-LOCAL-06 localStorage tokens · CT-LOCAL-07 vault active-PDF handling · CT-PERF-02 `/api/state` whole-book payload · CT-PERF-03 peak RSS vs 512MB · CT-BL-01 savings screen vs API contradiction · CT-BL-02 fixture-LOW renders RED (H-01) · CT-BL-03 single-finance-seat maker-checker deadlock · NEW-P2-01 formatZar whole-rand display.
- **Open P3/P4 (10):** CT-BL-04..08, CT-OPS-01/02, CT-UX-01/02, CT-A11Y-01, NEW-P2-02/03, and the parallel-run P3/P4 tail.

## 5. Scores /100 (grounded, not vibes)

| Area | Score | Basis |
|---|---|---|
| Security | **78** | all P1 authz/SSRF fixed + live-verified; 3,093 tests; tenant wall + RLS verified live in S9; minus: external pen test absent, localStorage tokens + audit-history mutability open (P2), SSRF guard has no DNS-rebinding pinning |
| Functionality | **82** | TC-001 journey, idempotency, RBAC, exports, connector flows all pass; minus unreachable single-seat maker-checker edge (CT-BL-03) |
| Business Logic | **74** | money exact-cents everywhere measured; promise table mostly Implemented; minus CT-BL-01/02 visibility contradictions open (P2) |
| Performance | **62** | startup 27% of limit, imports 0% errors, CT-PERF-01 fixed; minus whole-book state payload (P2), 512MB suite exceedance (P2), O(book) first pass, k6 BLOCKED |
| Reliability | **70** | chaos S1–S10: honest 503 fail-closed, auto-reconnect, zero-duplicate job recovery, physical restore w/ RLS verified; minus no supervisor (CT-OPS-01), in-memory scheduler/sessions (CT-OPS-02) |
| UX/Accessibility | **80** | 48/48 clean loads, 0 unnamed buttons, 100% visible focus, honest empty states; minus CT-A11Y-01 contrast (P3), splash weight (P3), Pa11y/axe runtime BLOCKED this phase |
| Privacy / POPIA | **68** | RLS forced 30/30, sealed-hash PII, retention/erasure boundaries in code; minus legal sign-off, pen test, and the five-year review boundary not being certification |
| Deployment / Ops | **60** | ADR-006 single instance, rollback-by-tag, health fail-closed; minus no supervisor/auto-recovery, no CDN for 57MB dist, 512MB limit exceeded by suite shape |
| Documentation / Handover | **78** | AGENTS.md gates + hash order, fixture mapping, honest INSURER_READINESS gaps list, register with repro steps; minus docs-count contradictions (CT-BL-08) |
| **Overall** | **72 / 100** | honest floor for a pilot decision, not a marketing number |

## 6. Three-tier verdict

| Tier | Verdict | Conditions |
|---|---|---|
| 1. Synthetic Executive Demo (`claimtrace.nahalabs.co.za`) | **GO FOR CONTROLLED PILOT** (synthetic data only) | deploy this branch (merge the PR); keep `NAHASHIELD_SCHEDULER` documented; the demo host must stay on synthetic mode (`LOGIN` off contract) |
| 2. Controlled 6-month closed-claims pilot (pseudonymised) | **CONDITIONAL GO** | (a) merge + deploy this PR first; (b) re-run the BLOCKED runtime items on staging: live insurer-mode Postgres two-tenant battery (RLS/DB-role tamper), browser-based TC-026/027 re-run, one k6-shape baseline; (c) written POPIA processing agreement + pilot contract; (d) monitoring + the CT-OPS-01 supervisor fix scheduled; (e) pseudonymisation confirmed before any real claim enters |
| 3. Live daily production (real PII + live bureaus) | **NO-GO** | cannot be GO without: external pen test, POPIA legal sign-off, SA-hosting attestation, PI/cyber insurance (hard external gates); plus the open P2s (localStorage tokens, audit mutability, `/api/state` scale) and a multi-instance/lease story for availability |

## 7. Insurer IT & CISO tough-questions FAQ (10 hardest, code-backed)

1. **"Can one insurer's user ever see another insurer's claims?"** Every object read checks tenant equality first (`server/rbacMatrix.ts` `canAccessObject`), every claim query filters `tenant_id`, RLS is forced on all 30 tenant tables at startup and was re-verified after a physical restore (30/30, 33 policies, `chaos.json` S9). The deliberate `SYNTHETIC_COLLISION_MARKER…` was probed from both tenants in the security phase: neither sees the other, neither learns a global match exists.
2. **"What stops an insider reading claims they aren't assigned?"** Staff roles need explicit capabilities; own-only roles (policyholder/beneficiary/agent) now get only claims linked to them — unowned reads answer the exact same 404 as an absent claim (CT-LOCAL-03 fix, `workspaceApi.ts`).
3. **"Can a read-only executive change money settings?"** No. Unmapped accounts map to the oversight desk, never finance (CT-LOCAL-02 fix, `server/deskMapping.ts`); vault simulators are insurer-admin-only (CT-LOCAL-01 fix).
4. **"Can your connector be used to attack our internal network?"** The guard resolves the host and refuses loopback/private/link-local/metadata addresses before any fetch, with no redirect-following (`server/connectorSsrfGuard.ts`). Residual honestly: no DNS-rebinding pinning yet — schedule it, or run connectors with egress allow-listing.
5. **"What happens when a claim record is tampered with?"** Evidence chain verification detects alteration and fails closed; the vault simulators are admin-only demo tools that back up and restore. Audit trails are append-only at the API and DB-trigger layers (trigger-immutable audit verified in the security phase).
6. **"If the process dies mid-write, do we lose or duplicate work?"** Historical audit jobs mark interrupted, retain every chunk byte-for-byte, and a retry completes once with zero duplicate runs (chaos S6, measured). Health answers 503 fail-closed when the store is down, and reconnects without a restart (S1).
7. **"What's your backup/restore story?"** Tag-based rollback by redeploy (docs/PROMOTE.md) plus a physically-restored PG backup proven live: counts identical across 30 tables, RLS forced after restore (chaos S9). `pg_dump` is absent from the embedded local PG — production restore runbooks must use the managed-PG tooling.
8. **"What can one user do to take the whole system down?"** Before this PR: one request (`/claim-routing/overview`) could freeze the app for 8+ minutes (CT-PERF-01) — now fixed and regression-tested; steady-state routing reads skip re-assessment entirely. The honest residual: it is still a single instance; a wedged process needs a restart (supervisor fix scheduled, CT-OPS-01).
9. **"Is our data used to train anything / leave the country?"** No external model calls on insurer data; AI runs on a gated path that refuses without explicit configuration (live webhook/adapter probes return honest refusals), and the repository contains no third-party AI SDK calls (ai-call-inventory.json refreshed this PR). Five-year FAIS/POPIA review boundary is documented, not certification.
10. **"Why should we trust your test claims?"** Every number in the reports reconciles to executed evidence files with SHA-256 hashes (`.held/security-review/evidence/`, manifest 41 files), the fixture pack is synthetic with collision markers, and the register lists every limitation per finding — including the tools we could not run and marked BLOCKED rather than PASS.

## Prior partial decisions (preserved from the parallel runs)

*The two decision blocks that previously occupied this file (Prompt-1 decision, `main@7ba80b9`, and the Prompt-3 addendum, 2026-12-26) were written by the parallel report-only runs before the merge of #150–#152 and before the Phase-4 fix set. Their findings and conditions are preserved in git history and in their committed addenda inside the individual result reports; where they conflict with this document, this document governs, because it is the only one executed against the merged tree with the P1 fixes in place.*

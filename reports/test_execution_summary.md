# Test execution summary: Prompt 1

**Date:** 2026-12-26 · **Code:** `main` `7ba80b9` · **Mode:** report-only, disposable data only.

## What ran

| Batch | What | Where | Result |
|---|---|---|---|
| Existing suites | `incidentControl`, `idempotencyScope`, `collisionRules`, `savingsLedger`, `storeReadIsolation`, `stateVisitor` | `npx tsx --test` on current source | **45 pass / 0 fail / 0 skipped** |
| In-process harness (30 probes) | Claims tenant wall + RBAC + mass assignment + existence oracle; savings maker-checker (F-06/F-07) + dup; concurrent PATCH (F-14); audit API edit/delete; kill switch F-01/F-02/F-02b/F-03/F-04 + SEC-KS-04 + guarded-mount auth (SEC-KS-03c) + bare-factory demo (NEW-01); collision engine marker isolation + 2 within-tenant controls + duplicate invoice (F-18/TC-029) | Real route factories with signed tokens for `ten_A`/`ten_B`; scratch file deleted after run | 27 PASS, 2 REVIEW (F-14, NEW-01), 1 fixture FAIL corrected to PASS (CTL-B; lacked claimant parties — see `tenant_isolation_results.md`) |
| Live battery 1 (20 probes) | Headers, signed-out shell, CSRF-01, INJ-01, login behaviour, read rate, vault refs | Disposable synthetic server `127.0.0.1:3320` | PASS except HDR-01 (F-16 partial), AUTH-LIVE-01/RL-01/SEC-KS-03b-live REVIEW (sample-mode design) |
| Live battery 2 | Workspace refs; kill-switch live in synthetic mode; login throttling AUTH-RL-01 | Same server | Refs PASS; KS demo-tenant-by-design REVIEW; throttle PASS (429 after 7 failures) |
| Live battery 3 | Cookie-scoped ingest battery | Same server | **DISCARDED** — undici `fetch` strips manual `Cookie` headers; all-404 artifact, not app behaviour |
| Live battery 4 (authoritative, `node:http`) | Two workspaces; ingest: valid PNG, 6 MB oversize, traversal filename, double extension, MIME spoof, `.exe`, PDF-with-JavaScript, prompt-injection doc; cross-workspace refs; CSRF-02 | Same server | 10 PASS, 2 REVIEW (NEW-02 double extension, NEW-03 active PDF) |
| Static | `npm audit`; secret-pattern grep; `dangerouslySetInnerHTML` grep (0 sinks); code verification of F-08/F-17/F-19/F-23/F-24/F-25/F-26; file-permission and AES-GCM checks | Repo at `7ba80b9` | Audit: 4 high (jsdom chain), 0 critical. Secrets: none found. Code items as tabled in `security_findings.md` |
| CI (context) | PR #147 checks: `postgres-integration (16)`, `(17)` pass; `mock-data-generator` pass; `test` pending at merge time | GitHub Actions | Supporting evidence for Postgres path only |

## Coverage map against the brief

- **SEC-TENANT-01…08:** execution split between the in-process harness (01–05, header/body spoofing, savings, collision marker) and live battery 4 (09-series workspace confinement). Live insurer-mode Postgres legs: BLOCKED.
- **TC-002…010, 018–024 (repo `qa/phase2` equivalents):** covered by harness + live batteries + the 45/45 suites. Money-format edge (`R 300 000`) verified against `parseZarAmount` directly.
- **OWASP areas:** broken access control (PASS), crypto failures (PASS — AES-256-GCM, `0o600` originals), injection (PASS), insecure design (F-14 REVIEW), security misconfiguration (F-16 partial), vulnerable components (P3-4), auth failures (PASS throttling), software/data integrity (audit chain valid, hash-verified originals), logging/monitoring (tenant-scoped incident audit PASS; DB-role tamper F-15 NOT RETESTED), SSRF (BLOCKED live, inspection REVIEW).

## Environment caveats (recorded, not hidden)

1. Attached `claimtrace_phase2_synthetic_test_pack/` absent from workspace → repo `qa/phase2/` pack used.
2. No Postgres in sandbox → insurer-mode live/RLS legs BLOCKED; substitutes listed above.
3. Live server ran pre-built `server/app.built.mjs` (no git history for the bundle). Tested behaviour matched current source; source-level harness is authoritative.
4. gitleaks unavailable → secret scan is pattern-grep only.
5. Live3 batch discarded (client cookie-stripping artifact) and replaced by live4 (`node:http`).
6. Disposable server stopped after the run; throwaway data under `/tmp` only. Scratch harness `.p1-probe.ts` deleted from repo root; no application code was edited.

---

## Addendum — Prompt 3 (Phase 2 uncovered remainder), 2026-12-26

Scope: the cases Prompts 1–2 left open — TC-001, TC-008, TC-009, TC-025, TC-026, TC-027, TC-028, SEC-TENANT-06/07/08 — executed report-only against disposable in-process instances of the current branch (`711ed07`, PR #150 tree) with synthetic tenants only. No application code was changed. Raw evidence: `reports/p3_probe_results.json`, `reports/p3b_probe_results.json`.

| Case | Method | Result | Evidence |
|---|---|---|---|
| TC-001 happy-path journey (create → note → documents/clock → pause → audit) | Live API journey, 3 synthetic roles | PASS with P4 (note not audited, NEW-P3-01) | p3 probe TC-001-a…e |
| TC-008 expired/replayed tokens | Refresh replay after logout; replay after rotation; JWT tamper battery (expired, alg-none, wrong-secret, role-escalated payload, future-iat) | PASS (all 401 / REFRESH_INVALID) | p3 probe TC-008/008b, JWT-* |
| TC-009 logout revocation | Logout then replay access + refresh tokens | PASS (401 / REFRESH_INVALID) | p3 probe TC-009 |
| TC-025 AI evidence grounding | Duplicate-check fixture producing a real indicator | PASS (`rule_id DUP-01` + summary on the indicator) | p3dbg run quoted in business_logic addendum |
| TC-026 mobile/tablet | Static CSS/viewport audit; browser rendering BLOCKED (no Chromium) | PARTIAL — static PASS, runtime NOT EXECUTED | ux_audit addendum |
| TC-027 accessibility | Static ARIA/focus audit; axe/Pa11y/keyboard walk BLOCKED (no Chromium) | PARTIAL — static PASS, runtime NOT EXECUTED | accessibility_results addendum |
| TC-028 performance | Sequential loopback timing (k6 not installed = BLOCKED for concurrency) | BASELINE RECORDED — claims list p95 1.7 ms, checks p95 1.4 ms, 0 errors; load/concurrency NOT claimed | performance_baseline addendum |
| SEC-TENANT-06 scheduler substitution | POST job run with spoofed `tenant_id` in body | PASS (run scoped to caller tenant) | p3 probe SEC-TENANT-06 |
| SEC-TENANT-07 AI retrieval scoping | Assistant gateway with token tenant A + forged `x-tenant-id: B` header (and reverse) | PASS in shipped wiring (header overwritten from verified token); defence-in-depth P4 NEW-P3-02 | p3b probe SEC-TENANT-07a/b/c |
| SEC-TENANT-08 cache keys | Cross-tenant GET + response-header inspection | PARTIAL — no cross-tenant service (404), but claim GET lacks `Cache-Control` (NEW-P3-03) | p3b probe SEC-TENANT-08 |
| Identity journeys (signup → roles → approval) | Live identity routes, second-admin approval flow | PASS (self-approval 409; second-admin approval 200; investigator direct login 200) | p3 probe ID-J-01…04, ID-J-02b |

Nothing in this pass was marked PASS without executed evidence. BLOCKED items (browser, k6, live Postgres) remain open for a staging run and are listed as conditions in `release_decision.md`.

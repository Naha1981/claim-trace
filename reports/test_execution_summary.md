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

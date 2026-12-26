# Prompt 1 — Cross-Tenant Security & OWASP Torture Test: executive summary

**Date:** 2026-12-26 · **Code tested:** `main` at `7ba80b9` (Step 13, PR #147, merged 2026-12-26) ·
**Mode:** report-only — no application code was changed by this test.
**Where it ran:** disposable local test server (synthetic sample mode, port 3320, throwaway data dir) plus an in-process harness against the real route factories. Production (Render / claimtrace.nahalabs.co.za) and real data were never touched. No external services were called.

## Bottom line

**No P0 and no P1 findings on the current code.** Every Phase 2 P1 (F-01 to F-07) passed its retest. The tenant walls held in every live and in-process probe: a second tenant could not read, edit, delete, or enumerate the first tenant's claims, savings, kill switches, or incident audit, and tampering with tenant headers, body fields, or roles made no difference.

One P2 remains open (F-14, concurrent edits silently overwrite each other). Four P3 hardening items and two explicitly **BLOCKED** areas are listed below. Nothing was fixed in this run, per the brief — stopping before fixes.

## Counts

| Area | Result |
|---|---|
| Existing security suites (incident control, idempotency, collision rules, savings ledger, store isolation, signed-out state) | **45 / 45 pass** |
| In-process tenant/RBAC harness (30 probes: claims, savings maker-checker, kill switch, collision engine) | **27 PASS, 2 REVIEW, 1 fixture error corrected to PASS** |
| Live battery against the disposable server (headers, session shell, uploads, injection, CSRF, rate limits) | **PASS except the REVIEW items below** |
| `npm audit` | 0 critical, **4 high** (all in jsdom/parse5 tooling chain — see P3-4) |
| Secret scan (pattern grep; gitleaks not installed in sandbox) | **clean** |

## Open findings

| ID | Sev | Finding | One-line evidence |
|---|---|---|---|
| F-14 | P2 | Two people editing the same claim at once: the later save silently wins, both are told "saved" | In-process probe: two concurrent PATCHes both 200; audit trail holds both values, no conflict warning |
| NEW-01 | P3 | The kill-switch route factory, used bare, trusts demo headers (`x-nahashield-demo-role`, `x-tenant-id`) without a sign-in | Probe: bare factory answered 200 to demo headers only. The real server mounts a sign-in guard in front (401), so this is defence-in-depth, not a live hole |
| NEW-02 | P3 | Upload accepts a double extension (`evil.png.exe` stored with that title) | Live ingest: 201. Bytes are magic-number verified and downloads are forced `attachment`, so it is inert — but the name should be cleaned |
| NEW-03 | P3 | Upload accepts a PDF containing `/JavaScript` | Live ingest: 201. Stored only; originals download as `application/octet-stream` attachments, never rendered inline |
| F-16 (partial) | P3 | The sample/dev server sends only a frame-guard CSP and no HSTS | Live headers. Production code (`server/httpHardening.ts:72`) sends a full CSP with script hashes and HSTS over HTTPS — verify at deploy, behind TLS |
| P3-4 | P3 | 4 high-severity advisories in the jsdom → parse5 chain | `npm audit`: parse5 denial-of-service advisory. `fabric` is a production dep (EvidenceAnnotator canvas) that pulls jsdom→parse5 into the install tree; `jsdom`/`@types/jsdom` themselves are dev-only and no attacker HTML reaches parse5 in production |

## BLOCKED (not passed — could not be run here)

- **Live insurer-mode tests on Postgres with forced row-level security.** This sandbox has no Postgres, so the earlier live proof (two seeded tenants against a real database) could not be re-run. Substitute evidence: the in-process harness above, the 45/45 unit suites, and GitHub Actions `postgres-integration` jobs, which passed on the PR #147 merge run. The live retest still needs one run in an environment with Postgres before real tenant data.
- **SSRF live probes.** No disposable target was reachable from the sandbox, and the safety rule forbids external calls. Code review found outbound calls go to operator-configured connector/provider URLs (server-side config, not attacker-supplied per request); there is no per-request URL parameter found. Recorded as REVIEW-by-inspection, live probe BLOCKED.

## Limitations the owner should know

- The attached `claimtrace_phase2_synthetic_test_pack/` was not present in this workspace; the repository's own equivalent pack (`qa/phase2/` fixtures + harness) was used instead. The shared marker `SYNTHETIC_COLLISION_MARKER_DO_NOT_LINK_ACROSS_TENANTS` was included: it linked claims **within** a tenant (control PASS) and **never across** tenants (PASS).
- The live server ran the pre-built `server/app.built.mjs` bundle in synthetic sample mode. Behaviour matched current source in every tested path, but the bundle has no git history, so the in-process harness (run against source) is the authoritative evidence for tenant logic.
- One early live batch (`live3`) was discarded: the test client's HTTP library silently strips manually-set cookies, which produced fake 404s. Those results are excluded; the corrected batch used raw HTTP.

## Retest verdicts on the historical register (detail in `security_findings.md`)

- **FIXED confirmed:** F-01, F-02, F-03, F-04, F-05, F-06, F-07 (all P1), F-08 intake log, F-09 existence oracle, F-10/F-12 RBAC reads/writes, F-17 vendor role, F-18 duplicate invoice, F-19 Firestore (behind an off-by-default switch), F-23 CSV formula guard, F-24 webhook timing-safe secret, F-25 per-person rate limit, F-26 access code refused on insurer servers.
- **Still open:** F-14 (P2), F-16 (partial, P3), F-20 savings screen/ledger mismatch (not retested this run), F-34 database-drop behaviour (needs Postgres — BLOCKED).
- **Uploads:** size cap, traversal sanitisation, MIME magic-bytes, prompt-injection documents all behaved correctly; two P3 storage-hygiene items above.

Full detail: `security_findings.md` · tenant evidence: `tenant_isolation_results.md` · execution record: `test_execution_summary.md` · decision: `release_decision.md` · register updated in `defect_register.csv`.

---

## Prompt 2 addendum (2026-12-26, same day)

Business Logic, Financial Integrity & Contradictions run report-only against the same code (`7ba80b9`): **idempotency/double-click/webhook replay all PASS; statutory & date edges all PASS** (SA ID Luhn/DOB/gender, future death rejected at ingest, SAST holidays/leap/month-end/midnight, 12-month suicide cap vs 24m life, 31-day continuity boundaries, employer G/H retail N/A, beneficiary ≠ executorship); money counts once in the cents ledger. **F-13 and F-22 retest FIXED.** Still open: **F-14 reproduced exactly** (version tracked and audited but never checked — `409` spec written), F-20 screen/ledger split unverified live, and two new P3s (whole-rand `formatZar` display vs cents ledger — R118,462.50 shows as R118,463; rule-d payment hold can fire on legitimate parlour cessions). Top-5 pre-pilot fix list in `business_logic_results.md`. Nothing was fixed.

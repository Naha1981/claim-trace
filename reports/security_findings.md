# Security findings: Prompt 1 (Cross-Tenant Security & OWASP Torture Test)

**Environment.** Disposable local server on port 3320 (`CLAIMTRACE_DATA_MODE=synthetic`, throwaway data dir `/tmp/ct-p1-data`), plus an in-process harness driving the real route factories (`server/workspaceApi.ts`, guarded `server/incidentControl.ts`, `src/lib/engine/collisionRules.ts`) with signed tokens for two tenants, TENANT_ALPHA (`ten_A`) and TENANT_BETA (`ten_B`). Code: `main` at `7ba80b9`.
**Method.** Repo harnesses reused (`qa/phase2/` equivalents of the attached pack, which was absent from the workspace). Every historical finding F-01…F-34 was retested where the sandbox allows; unavailable areas are marked BLOCKED, never PASS. **No application code was changed.** Prior baseline (commit `79230e0`) preserved in `reports/prior-79230e0/`.

Severity: **P0** stop-ship · **P1** fix before pilot · **P2** fix before production or accept in writing · **P3** fix soon · **P4** minor.

## Summary

| Severity | Open now | IDs |
|---|---|---|
| P0 | 0 | none |
| P1 | 0 | F-01…F-07 all retest PASS (below) |
| P2 | 1 | F-14 |
| P3 | 4 | NEW-01, NEW-02, NEW-03, F-16 (partial); + P3-4 npm audit chain |
| BLOCKED | 2 areas | Postgres forced-RLS live retest; SSRF live probes |

## Retest of historical findings

| ID | Verdict | Evidence this run |
|---|---|---|
| F-01 kill-switch list tenant-scoped | **FIXED — PASS** | Harness: Alpha list excludes Beta's switch (`seesBeta=false`, 0 items). Suite `incidentControl.test.ts` green |
| F-02 cross-tenant enable/disable | **FIXED — PASS** | Harness: Alpha enabling Beta's switch → 404, Beta switch unchanged |
| F-02b incident_id tenant check | **FIXED — PASS** | Harness: Alpha disable citing a Beta incident → 404 |
| F-03 incident audit tenant-scoped | **FIXED — PASS** | Harness: Alpha audit excludes Beta entries, `chain_valid=true` |
| F-04 kill switch consulted per tenant | **FIXED — PASS** | Harness: `isDisabled` per tenant — A false/B true for Beta's rule; collision rule letters enforce per tenant |
| F-05 idempotency scoping | **FIXED — PASS (unit)** | `server/idempotencyScope.test.ts` in the 45/45 batch. Live replay not repeated (needs insurer-mode server) |
| F-06 savings maker-checker | **FIXED — PASS** | Harness: proposer confirming own saving → 409 `SECOND_PERSON_REQUIRED` |
| F-07 savings dedupe excl. description | **FIXED — PASS** | Harness: reworded duplicate → 409 `DUPLICATE_SAVING` |
| F-08 intake log shared | **FIXED (code-verified)** | `server/insurerIntake.ts:75-77` `getIntakeLog(tenantId)` filters by `tenant_id`; webhook events (tenant null) shown to no one |
| F-09 existence oracle + sequential IDs | **FIXED — PASS** | Harness: foreign id and made-up id both `404 NOT_FOUND`, indistinguishable |
| F-10 exec reads audit trail | **FIXED — PASS** | Harness: executive → 403 on claim audit read |
| F-11/F-12 RBAC mutations | **FIXED — PASS** | Harness: executive create claim → 403 `FORBIDDEN`; run-checks → 403 |
| F-14 concurrent edit last-write-wins | **STILL OPEN (P2)** | Harness: two concurrent PATCHes both 200; final owner = second writer; audit records both values; no conflict signal to either user |
| F-15 DB-role audit tamper capability | NOT RETESTED | Needs Postgres — BLOCKED this run. Historical note stands |
| F-16 weak CSP (no HSTS) | **PARTIAL (P3)** | Live sample server: CSP is frame-guard only (`frame-ancestors 'self'; object-src 'none'; base-uri 'self'`), no HSTS (plain HTTP). Production path `server/httpHardening.ts:72` sends full CSP with inline-script hashes + GSI origins; `hsts()` applies in production over HTTPS. Verify at deploy behind TLS |
| F-17 support-account creation | **FIXED (code-verified)** | `server/identity.ts:29-30`: `nahalabs_support` is vendor-only and excluded from `ASSIGNABLE_ROLES` |
| F-18 duplicate invoice not surfaced | **FIXED — PASS** | Harness: same parlour invoice on A001+A009 → lead, rule `m`, no fraud wording |
| F-19 Firestore sync | **FIXED by gate (code-verified)** | `src/lib/firestorePolicy.test.ts` pins: one `getFirestore(` call site, first line refuses when sync off; `testConnection` has no callers. Approval sync exists but only through the off-by-default switch |
| F-20 savings screen/ledger mismatch | NOT RETESTED | UI-level check; not in this run's scope. Historical P2 stands until retested |
| F-23 CSV formula injection | **FIXED (code-verified)** | `src/lib/csvCell.ts:11-14`: cells starting `= + - @` (incl. full-width/after spaces/controls) get a leading apostrophe; used by `lookbackReport.ts:78` |
| F-24 webhook secret timing | **FIXED (code-verified)** | `server/insurerIntake.ts:341-349`: 503 when no secret configured; constant-time compare; rejection logged |
| F-25 unlimited signed-in reads | **FIXED (code-verified)** | `server/userRateLimit.ts:12`: 1,200/min per person (org+user from verified sign-in), env-tunable 60–100,000. Live: 40 rapid signed-out sample reads all 200 (sample mode by design) |
| F-26 shared access code on insurer server | **FIXED (code-verified)** | `server/auth.ts:208-216`: access code never accepted when `insurerData(env)` |
| F-34 DB-drop stops server | NOT RETESTED | Needs Postgres — BLOCKED |
| F-21…F-33 (P3/P4 tail) | NOT RETESTED | Out of this run's executed scope; historical severities stand |

## New findings

### NEW-01 (P3) — Kill-switch factory trusts demo headers when mounted bare
- **Where:** `server/incidentControl.ts` `subjectOf` — unauthenticated requests fall back to `x-nahashield-demo-role` / `x-tenant-id` headers (default tenant `ten_demo`, role `compliance`).
- **Repro:** mount `incidentControlRoutes` without the sign-in guard; `GET /api/ops/kill-switch` with only demo headers → 200.
- **Why only P3:** every real mount is guarded (`server.ts:422` `attachSignedInScope`, `:425` `enforceIdentitySession`, `:429` tenant isolation; visitors get tenant/role headers deleted; insurer mode requires a token). Harness SEC-KS-03c: guarded mount → 401 with no token and 401 with demo headers only. Live synthetic server answered demo-tenant kill-switch calls in **sample mode by design**.
- **Fix direction (not applied):** fail closed in the factory itself (require an authenticated context; make demo mode an explicit opt-in flag), so a future mount cannot silently inherit demo trust.

### NEW-02 (P3) — Double-extension filename stored verbatim
- **Where:** ingest path `server.ts` vault ingest → `processEvidencePayload` (`src/lib/engine/evidenceIngestion.ts:319`).
- **Repro (live4 UP-03d):** PNG bytes named `evil.png.exe` → 201, title retained as `evil.png.exe`.
- **Impact:** low. Content is magic-byte verified; originals are served `Content-Disposition: attachment` + `application/octet-stream` (`server/evidenceOriginals.ts:89-95`), so nothing executes. Hygiene risk only (user confusion, downstream tools that trust extensions).
- **Fix direction:** strip or reject names whose final extension disagrees with the verified type.

### NEW-03 (P3) — PDF with embedded JavaScript accepted for storage
- **Repro (live4 UP-05d):** PDF containing `/JavaScript` → 201 stored.
- **Impact:** low for the same reason as NEW-02 (attachment download, never inline-rendered). Relevant only if originals are ever opened by other tooling. Consider flagging active-content PDFs at ingest.

### P3-4 — `npm audit`: 4 high advisories in jsdom chain
- **Evidence:** `npm audit --json` → 4 high / 0 critical (893 deps): `parse5` denial-of-service via incorrect low-surrogate pairs, reached through `jsdom@26.1.0`, `@types/jsdom@21.1.7`, `fabric@7.4.0`.
- **Assessment (corrected 2026-12-26):** `jsdom` and `@types/jsdom` are devDependencies only, but `fabric` is a **production** dependency — imported by `src/components/EvidenceAnnotator.tsx:6` (browser canvas evidence annotator) — and fabric itself depends on jsdom, so jsdom→parse5 is present in the production install tree. However, no production path feeds attacker-controlled HTML into parse5 (the annotator runs in the browser; jsdom is a Node-side canvas shim). Upgrade the chain when convenient; do not treat as a pilot blocker. *(Initial wording "test/design tooling" understated fabric's production status — corrected before this evidence was committed.)*

## Areas that behaved correctly (live battery, disposable synthetic server)

- **Signed-out shell:** `GET /api/state` returns an empty shell (`signed_out:true`, zero claims/evidence/audit, no `users` key). Foreign ETag replay does not yield another workspace's body (SEC-CACHE-01 PASS).
- **Session/workspace cookie:** `HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`; `Secure` added when the request is HTTPS (`server/workspaceIsolation.ts:44`).
- **CSRF:** cross-origin POST → 403 `Same-origin required` (two independent probes PASS).
- **Injection:** SQLi/script payloads in query input → no echo, no stack leak, clean 4xx (INJ-01 PASS). UI has zero `dangerouslySetInnerHTML` sinks (grep).
- **Auth throttling:** failed logins → 401 `INVALID_CREDENTIALS` ×7 then 429 (AUTH-RL-01 PASS).
- **Uploads (live4, raw HTTP):** valid PNG 201; 6 MB → 413 (5 MB cap); traversal name `../../evil-p1.png` → stored sanitised; MIME spoof → 400 "PNG file header signature verification failed"; `.exe` → 400 unsupported; prompt-injection document stored inert in its own workspace only, marker never surfaced cross-tenant (SEC-TENANT-09d PASS).
- **Tenant header spoofing:** `x-tenant-id`/role headers ignored on guarded routes (SEC-TENANT-04, SEC-HDR-01 PASS). Mass assignment (`role`/`is_admin`/`tenant_id` in claim create) does not escalate (SEC-RBAC-01 PASS).
- **Crypto at rest:** forensic store uses AES-256-GCM with per-scope AAD (`server/forensicStore.ts:30-34`); evidence originals stored `0o600` under `0o700` dirs (`server/evidenceOriginals.ts:23-31`).
- **Money parsing:** `parseZarAmount` (`src/lib/engine/zarAmount.ts`) handles SA space-thousands (`R 300 000` → 300000) and rejects ambiguous formats with null instead of guessing.
- **Secret scan:** pattern grep over `src server scripts tests db .github` — no private keys, cloud keys, or tokens found. (gitleaks not installed in sandbox; grep-based, so treat as partial.)

## BLOCKED

1. **Postgres forced-RLS live tenant retest** (insurer mode, two seeded tenants against a real database): no Postgres in this sandbox. Evidence substituted: in-process harness + 45/45 suites + green CI `postgres-integration` jobs on the PR #147 run. Must be re-run live before real tenant data.
2. **SSRF live probes:** sandbox has no disposable egress target and policy forbids external calls. Inspection: outbound fetches (`server/insurerConnector.ts`, `providerHub.ts`, `toolsConnect.ts`, `mapsApi.ts`) use operator-configured URLs from server config/env, not per-request attacker input; no URL allowlist/blocklist for private ranges was found because none is needed for config-supplied URLs — but if a future feature accepts a URL from a user, it must add private-range blocking. Live probe BLOCKED.

## Discarded evidence

`/tmp/p1/live3-results.json` (all-404 batch) was discarded: the undici `fetch` client silently strips manually-set `Cookie` headers, so workspace-scoped probes ran unauthenticated. Superseded by the `node:http` batch (`live4`). No app behaviour was involved.

---

## Addendum — Prompt 3, 2026-12-26 (remainder pass; report-only, nothing fixed)

No P0/P1/P2 findings. Three P4s, all reproduced live (evidence: `reports/p3_probe_results.json`, `reports/p3b_probe_results.json`):

### NEW-P3-01 (P4) — Claim notes are not written to the audit trail
- Route/file: `POST /api/v1/claims/:claimId/notes` (`server/workspaceApi.ts`, notes handler).
- Actor: `claims_manager` (any `raise_indicator` holder).
- Repro: run TC-001 journey; add a note (201); fetch `GET /claims/:id/audit` — entries exist for create/documents/clock/pause, none for the note.
- Expected vs observed: pack TC-001 requires a full audit trail with actor + timestamps for journey actions; observed trail omits the note.
- Impact: accountability gap only — the note is stored and visible on the claim; no data loss, no cross-tenant effect.
- Root cause: notes handler stores without calling `audit()` (sibling handlers do).
- Recommended fix: emit `claim.note_added` audit entry (actor, note_id, timestamps) in the handler; add a regression asserting the entry exists.
- Retest: OPEN (report-only pass).

### NEW-P3-02 (P4) — Assistant gateway tenant binding depends on upstream header hygiene
- Route/file: `server/assistant/gateway.ts` `scope()` (tenant read from `x-tenant-id` header).
- Actor: any signed-in user.
- Repro: token tenant A + `x-tenant-id: ten_p3bbbb` → gateway served tenant A's ledger (upstream `attachSignedInScope` overwrote the header, `server/auth.ts`); token B served B's. Shipped wiring is safe.
- Expected vs observed: SEC-TENANT-07 expects tenant derived from verified sign-in; observed derivation is one middleware-removal away from trusting a client header.
- Impact: none in current wiring; latent cross-tenant risk if the gateway is ever mounted without `attachSignedInScope`.
- Root cause: tenant taken from header in `scope()` instead of `authUserOf(req)`.
- Recommended fix: bind `scope()` tenant to the verified token tenant; ignore/delete the header when signed in; add a regression mounting the gateway without the overwriting middleware.
- Retest: OPEN (report-only pass).

### NEW-P3-03 (P4) — Claim GET responses send no Cache-Control
- Route/file: `GET /api/v1/claims/:claimId` (`server/workspaceApi.ts`); five other workspace routes send `Cache-Control: no-store`.
- Actor: any signed-in user / shared cache on the path.
- Repro: GET a claim → headers show `ETag` but no `Cache-Control` (probe SEC-TENANT-08); cross-tenant GET still 404, so no live disclosure.
- Expected vs observed: SEC-TENANT-08 expects tenant-safe caching directives on sensitive responses; observed absent directive (heuristic caching not excluded by headers).
- Impact: low — authenticated responses are not shared-cacheable by default, but the inconsistency invites a future cache-path mistake.
- Root cause: no-store set per-route on some handlers only; no router-level default.
- Recommended fix: router-level `Cache-Control: no-store` default in `workspaceApiRoutes()`; regression asserting the header on claim GET.
- Retest: OPEN (report-only pass).

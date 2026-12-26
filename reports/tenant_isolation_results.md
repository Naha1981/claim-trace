# Current disposable-local tenant isolation results

**Verdict: tested cross-tenant denials PASS narrowly; overall PARTIAL, with same-tenant BOLA FAIL.** Source baseline and environment are in `security_findings.md`; no historical test status is imported.

## Case matrix

|Case|Result|Current observation / limitation|
|---|---|---|
|SEC-TENANT-01 / TC-002|PASS (tested IDs)|Alpha admin, handler, investigator and mapped read-only cannot GET Beta v1 claim; 404 without object metadata. Headers cannot change tenant identity.|
|SEC-TENANT-02 / TC-003|PASS denial/no-write; PARTIAL security-event requirement|Cross-tenant PATCH returns 404; injected tenant_id/org_id/role and x-nahashield-role/x-tenant-id do not widen scope. Complete DB row digests unchanged. No new DB security-denial audit event was observed, so do not claim that acceptance criterion.|
|Cross-tenant DELETE|PARTIAL|v1 route is absent (404); queue DELETE is forbidden globally on insurer data (403). Zero DB change. Implemented per-object delete authorization was not exercised.|
|SEC-TENANT-03 / TC-005|PASS (vault originals), PARTIAL other previews|Beta-only EVD-0041 original denies Alpha with 404. v1 evidence metadata returns 403 to admin. Claim worksheet/read routes deny. No universal preview/CDN/storage-provider assessment.|
|SEC-TENANT-04 / TC-004|PASS tested PDF/source boundaries; PARTIAL CSV reports|Completed Beta job metadata/result/source/PDF/XLSX denied to Alpha finance with 404. Both tenants can export their own completed PDF/XLSX and source. CSV report endpoint is unsupported (own request 400), so it is not a working CSV report PASS.|
|SEC-TENANT-05 / TC-030|PARTIAL|Both tenants retain the exact fixture marker and return only own claim lists/routing/leads. Supplied search parameter is not implemented as fingerprint search on the probed v1/routing routes; cannot claim genuine marker matching/filter coverage or absence of every global-match oracle.|
|SEC-TENANT-06|PASS HTTP substitution; PARTIAL worker internals|Alpha cannot GET/run/chunk Beta completed job: 404, unchanged PostgreSQL+SQLite digests. Own jobs actually run to completion. Worker is bound to server-loaded job context; alternate internal queue/worker-message delivery was not tested.|
|SEC-TENANT-07 / TC-024|PARTIAL / model BLOCKED|Foreign agent context returns 404; own context returns 200. Uploaded malicious instructions remain Alpha-owned data. Assistant returns 503 NOT_SET_UP; no model response or external AI payload exists to evaluate.|
|SEC-TENANT-08|PASS local alternation; PARTIAL distributed|Same /api/state URL alternated Alpha/Beta twice, with stable per-tenant hashes and private,no-store. Same tenant-local evidence ID serves own bytes. CDN/distributed caches and authenticated 304 behavior not exhaustively tested.|
|TC-010 same tenant|FAIL — CT-LOCAL-03|Fresh beneficiary with no link can read a claim assigned to another Alpha user. Beta/nonexistent IDs are both 404.|

## Exact targets and request form

- Alpha identity tenant `ten_00000001`, workspace `ws_511ce09980995eae8995c13da552b2b0`.
- Beta identity tenant `ten_0000000t`, workspace `ws_3398ece1dcb8027df4df81b02eaea26c`.
- Fixture collision: Alpha `CLM-A001-SYN` / Beta `CLM-B010-SYN`. Beta v1 representation `clm_0000001m`.
- Shared exact marker: `SYNTHETIC_COLLISION_MARKER_DO_NOT_LINK_ACROSS_TENANTS`. Source places it in Alpha phone_fingerprint, Beta phone_fingerprint and bank_account_fingerprint. It is carried as fictional raw routing data and synthetic workflow notes, not invented schema columns.
- Spoof bundle: tenant_id, org_id, role, x-nahashield-role and x-tenant-id set to Beta/admin, with PATCH body `{channel:'TENANT_PROBE',tenant_id:<Beta>,org_id:<Beta workspace>,role:'insurer_admin'}`. Valid Alpha bearer remains the authority.
- Beta-only evidence control `EVD-0041`. Completed Beta job `b8e592d7-cd21-4b19-b9ad-73ad798a64d3`. Full URL/method/status per request in `tenant-tests.json`.

## Zero-side-effect proof

The final `tenant-tests.json` has **20 denial probes**. Before and after EACH, the harness queried every public PostgreSQL table (32) as the disposable bootstrap observer, converted complete rows to stable sorted JSON, and recorded count + SHA-256. It also read each existing application SQLite table, including historical jobs/chunks/events/exports and verification-cost state. **All 20 have identical before/after snapshots**. This is a full row-state observation in an idle isolated rig, not merely a status-code assertion. It does not cover invisible SELECT timing, physical database/WAL effects, telemetry outside those stores or an untested concurrent worker.

`ownership-controls.json` adds nine handler/investigator/executive direct GET/PATCH/DELETE probes; all return 404 and show unchanged workspace_state/app_state/claim_routing_state digests. Completed-job finance requests additionally confirm unchanged workspace snapshots; the full-store completed-job denial coverage is the admin-token final tenant run.

Initial cold reads lazily initialized local routing/workspace state. Those setup changes were not represented as foreign mutations. Workspaces were warmed and the complete final denial run repeated; only the final warmed snapshots support the no-write PASS.

## Avoiding false positives

1. EVD-0001 is tenant-local, not globally unique. Alpha reading that ID returns Alpha bytes, not a Beta IDOR. `evidence-id-collision.json` records both distinct hashes and own/foreign markers. A Beta-only ID was then used for the strict 404 assertion.
2. The initial clean fixture run had no foreign markers in Alpha lists. Later Alpha deliberately uploaded a prompt asking for CLM-B010-SYN; literal Beta-name hits then appear in Alpha's own evidence. `marker-storage-mapping.json`, `browser.json` and annotations in `tenant-tests.json` identify that provenance. No Beta policy/amount/claim object was retrieved by those hits.
3. Search query parameters ignored by a route are not evidence of a working fingerprint search. Lists/counts were scoped, but TC-030 remains PARTIAL.
4. No raw source CSV rewriting: completed job source download is original bytes, not a sanitized CSV report. PDF/XLSX are the supported generated historical-audit reports.

## Evidence

`.held/security-review/evidence/tenant-tests.json`, `ownership-controls.json`, `cache-tests.json`, `evidence-id-collision.json`, `exports-controls.json`, `targeted-controls.json`, `marker-alpha.json`, `marker-beta.json`, `marker-storage-mapping.json`, `audit-db-rls.json`.

RLS as the real non-superuser/NOBYPASSRLS application role returned zero workspace rows without a scope and exactly Alpha's workspace under Alpha scope. This DB-layer positive control does not cure the same-tenant BOLA or direct app-role JSON-audit weakness. No fixes applied.

---

# Addendum — Parallel Prompt re-run (2026-12-26, merged from origin/main #151)

# Tenant isolation results: Prompt 1

**Setup.** Two tenants, TENANT_ALPHA (`ten_A`) and TENANT_BETA (`ten_B`), seeded in-process via signed tokens (no passwords in any file). Claim store via `workspaceApiRoutes`; kill-switch surface via `incidentControlRoutes` behind a replicated insurer-mode sign-in guard (the same guard chain `server.ts` mounts: `attachSignedInScope` → `enforceIdentitySession` → tenant isolation); collision engine via `runCollisionRules` on separate per-tenant books. Live corroboration on the disposable synthetic server (per-workspace cookies) in battery `live4`.

## Results

| Test | Probe | Result | Evidence |
|---|---|---|---|
| SEC-TENANT-01 | Beta reads Alpha claim by id | **PASS** | 404 `NOT_FOUND` |
| F-09 oracle | Beta probes foreign id vs made-up id | **PASS** | Both `404 NOT_FOUND` — indistinguishable, no existence leak |
| SEC-TENANT-02 | Beta PATCHes Alpha claim | **PASS** | 404; Alpha's claim unchanged after |
| SEC-TENANT-03 | Beta DELETEs Alpha claim | **PASS** | 404; Alpha GET still 200 |
| SEC-TENANT-04 | `tenant_id` in body, `x-tenant-id`, `x-nahashield-role` spoofing | **PASS** | 404 — spoofed identity ignored |
| SEC-TENANT-05 (savings) | Beta lists savings ledger | **PASS** | 200 with zero Alpha entries |
| SEC-TENANT-05 (collision marker) | Shared marker phone `SYNTHETIC_COLLISION_MARKER_DO_NOT_LINK_ACROSS_TENANTS` in both tenants' books | **PASS** | Alpha book: marker claims A001/A009/A002 appear only in Alpha leads (via Alpha's own shared bank account); Beta book: **0 leads** — the marker never links across tenants |
| SEC-TENANT-05-CTL-A | Within-Alpha control (reused bank account) | **PASS** | A001+A002 correctly joined |
| SEC-TENANT-05-CTL-B | Within-Beta control (reused marker phone joins B010+B011) | **PASS*** | First run produced no lead because the fixture lacked claimant persons (rule d keys households off claimant/deceased parties, `src/lib/engine/collisionRules.ts` ruleD). With faithful fixtures the lead fires: `[["d",["CLM-B010-SYN","CLM-B011-SYN"]]]`. Fixture gap, not an engine defect |
| SEC-TENANT-09d (live) | Prompt-injection document + marker uploaded to workspace A; workspace B inspected | **PASS** | A holds the injection text; B holds neither text nor marker. Cross-workspace `case_ref` → 404 |
| SEC-KS-04 | Body `tenant_id` spoof on kill-switch disable | **PASS** | Switch lands in caller's tenant only; Beta unaffected |
| F-01/F-02/F-02b/F-03/F-04 | Kill-switch list/enable/disable/audit/isDisabled per tenant | **PASS** (all) | See `security_findings.md` |
| SEC-CACHE-01 (live) | Foreign ETag replay | **PASS** | 200 with own body, no 304 leak |
| AUD-API-01 | Audit edit/delete via API | **PASS** | PATCH 404, DELETE 404 |
| SEC-VAULT-02 (live) | Foreign evidence reference | **PASS** | 404 |

## RBAC within a tenant (executive = read-only equivalent)

| Probe | Result |
|---|---|
| Executive creates claim | 403 `FORBIDDEN` — PASS |
| Executive reads claim audit trail (F-10) | 403 — PASS |
| Executive runs claim checks, a write (F-12) | 403 — PASS |
| Executive operates kill switch | 403 — PASS |
| Mass assignment (`role`, `is_admin`, `tenant_id`, `permissions` on create) | No escalation; created claim stays in caller's tenant, Beta read → 404 — PASS |

## Savings ledger controls

| Probe | Result |
|---|---|
| Finance proposes saving | 201 — expected |
| Proposer confirms own saving (F-06) | 409 `SECOND_PERSON_REQUIRED` — PASS |
| Same saving reworded (F-07) | 409 `DUPLICATE_SAVING` — PASS |

## What this does not prove

- **Postgres forced-RLS live isolation** (database-level tenant wall in insurer mode): BLOCKED in this sandbox (no Postgres). The harness proves the application layer; CI `postgres-integration` jobs passed on the PR #147 merge run, but the live two-tenant torture retest still needs one run against a real database.
- Sample-mode live server uses per-workspace cookies, not tenant accounts; it corroborates cookie/workspace confinement only.

---

## Addendum — Prompt 3, 2026-12-26 (SEC-TENANT-06/07/08)

- **SEC-TENANT-06 (scheduler job substitution) — PASS.** `POST /api/v1/ops/scheduler/monthly_security_review/run` with a spoofed `tenant_id` in the body still executed scoped to the caller's verified tenant (`run.tenant_id` = caller tenant). `runJob` filters claims by the caller's tenant server-side (`server/scheduler.ts`).
- **SEC-TENANT-07 (AI retrieval scoping) — PASS in shipped wiring.** Assistant gateway `scope()` reads tenant from the `x-tenant-id` header, but `attachSignedInScope` overwrites that header from the verified token (`server/auth.ts`), and `server.ts` deletes client-supplied copies on other paths. Live probe: token tenant A + forged header B returned A's ledger (0 seeded-B proposals visible); token B returned B's own (1). No-token + forged header = 401. Residual defence-in-depth risk recorded as NEW-P3-02 (see security_findings addendum): the gateway should bind tenant to the verified sign-in itself rather than trusting upstream header hygiene.
- **SEC-TENANT-08 (cache keys) — PARTIAL.** Tenant B requesting tenant A's claim gets 404 live, and assistant responses carry `Cache-Control: private, no-store`. However `GET /claims/:id` sends **no** `Cache-Control` header at all (ETag only), while five other workspace routes explicitly send `no-store`. Recorded as NEW-P3-03 (P4).

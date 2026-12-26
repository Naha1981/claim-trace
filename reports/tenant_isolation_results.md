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

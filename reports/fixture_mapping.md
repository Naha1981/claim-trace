# Fixture mapping — Phase 2 QA pack → ClaimTrace

Pack: `qa/phase2/data/claimtrace_synthetic_fixtures.json` (schema as shipped; copied unchanged into the repo).
Seed: `qa/phase2/seed.mjs`, through the product's own routes only, with no database writes behind the API.
Environment: local, disposable.
- Server: `CLAIMTRACE_DATA_MODE=insurer`, `NODE_ENV=production`, `NAHASHIELD_LOGIN=on`, `CLAIMTRACE_MODEL_MODE=rules_only`, scheduler off.
- Database: fresh PostgreSQL `ct_phase2` (non-superuser `ct_app`, no BYPASSRLS, `sslmode=verify-full`).
- Data folder: fresh `/tmp/phase2-disk`.
- Port: 3320.

No production host was contacted.

## 1. Stack and test surfaces found (Step 1)

| Item | Found |
|---|---|
| Server | Node 22 + Express 5 (`server.ts`, `server/*.ts`), bundled to `server/app.built.mjs` |
| Front end | React + Vite single-page app; route registry `src/routes.ts` (68 routes) |
| Database | PostgreSQL with forced row-level security on 30 tenant tables (`db/migrations/006_core_tables_rls.sql`), plus SQLite files and JSON in the data folder for some modules |
| Auth | `POST /api/v1/auth/signup` creates a tenant and its first `insurer_admin`. `POST /api/v1/auth/users` (admin only) adds users. Tokens are HS256 bearer tokens with 1 h access, rotating refresh and server-side session checks (`server/auth.ts`, `server/identity.ts`). |
| Tenant resolver | Tenant comes from the signed token only: `attachSignedInScope` → `enforceIdentitySession` → `isolation.middleware` (`server.ts:386-390`) |
| RBAC | `server/rbacMatrix.ts` (`SPEC_ROLES`, `RBAC_MATRIX`, `can`, `accessOf`) |
| Evidence storage | `POST /api/vault/ingest` stores originals in a hash-chained vault (`server.ts:1050`); download via `GET /api/vault/evidence/:id/original` |
| API spec | **None.** No OpenAPI, GraphQL or gRPC document in the repo, so Schemathesis is **NOT APPLICABLE**. The route inventory was generated from source instead (`qa/phase2/routes.mjs`: 338 API routes, 159 that take an id). |
| Test runner | `node --test` via tsx (unit and integration), Playwright (browser). Existing tests were not changed. |
| Tools installed | Playwright and playwright-core. **Not installed:** k6, Nuclei, Schemathesis, Pa11y, JWT Tool, Pact. axe-core 4.10.3 was fetched to `/tmp` only; the project dependencies were not changed. |
| Staging URL | None was supplied. The disposable local server above stands in for staging. Production (`claimtrace.nahalabs.co.za`) and the Render demo were **not** tested. |

## 2. Tenants

| Fixture | Product | How |
|---|---|---|
| `TENANT_ALPHA` "Ubuntu Mutual Assurance (SYNTHETIC)" | tenant `ten_00000001`, created by sign-up | `POST /api/v1/auth/signup` with `tenant_name` = fixture `display_name` |
| `TENANT_BETA` "Karibu Life & Funeral (SYNTHETIC)" | tenant `ten_00000015`, created by sign-up | same |
| `tenant_code` (UMA-DEMO / KLF-DEMO) | **UNMAPPED.** The product has no tenant code field. | not stored |
| `environment: NON_PRODUCTION_ONLY` | data mode `insurer` on a disposable server | environment, not a field |

## 3. Roles

The product has no role called tenant_admin, claims_handler, finance_auditor or read_only. Each fixture role was mapped to the nearest real role in `SPEC_ROLES`, using the fixture's `permissions_expected`:

| Fixture role | Fixture permissions_expected | Product role used | Fit |
|---|---|---|---|
| tenant_admin | manage_tenant_users, view_permitted_claims, manage_tenant_settings | `insurer_admin` | **Exact** for user and settings management. Note: per the matrix, `insurer_admin` does not hold `view_claim_indicators` or `view_evidence`. |
| claims_handler | view_permitted_claims, update_claim_workflow, request_documents | `assessor` | **Good**: holds hold_claim, request_documents, raise_indicator and register_claim |
| investigator | view_permitted_claims, review_evidence, record_investigation_notes | `investigator` | **Exact** |
| finance_auditor | view_approved_financial_reports, view_audit_history | `finance` | **Partial**: finance has `view_audit_log = limited` and also `confirm_saving` (a write), which the fixture's viewer role does not expect |
| read_only | view_permitted_claims | `executive` | **Partial / UNMAPPED as a pure read-only role.** The product has no read-only role. `executive` is the closest (summary access, no claim write capabilities in the matrix). Every write the executive could still make is a finding (see auth_rbac_results.md). |

Extra product roles were also created in each tenant: claims_manager, senior_investigator, head_of_recoveries, compliance and legal. This gives every capability a holder, so the cross-tenant sweep tests the tenant guard and not only the role guard. 10 users per tenant, 20 in total.

Passwords are not in the fixture (it carries `password: null`). They are derived at run time by `PASSWORD()` in `qa/phase2/lib.mjs` and exist only on the disposable server. Tokens are held in `/tmp/p2-state.json` (mode 600) and never written to reports.

`mfa_state: test_fixture_not_configured` maps to MFA off (`mfa.enabled=false`). MFA enrolment was not exercised and is marked **NOT TESTED**.

## 4. Claims (20)

Each fixture claim was seeded twice, because the product has two claim stores:
1. **Claim book / queue** (`claims_preview`) through the real claims-file upload, `POST /api/intake/store-file` (CSV, as tenant_admin). This feeds routing, network, parties and reconciliation.
2. **v1 claims API** (`POST /api/v1/claims`, as claims_handler). This feeds the claim workspace, documents, clock, checks, decisions, savings and recovery.

| Fixture field | Queue column (claims-file alias) | v1 claim field | Status |
|---|---|---|---|
| claim_id | `Claim No` → claim_ref | (server issues `clm_…`; fixture id kept in seed state) | MAPPED |
| policy.policy_id | `Policy Number` → policy_ref | policy_id | MAPPED |
| parties.deceased_display_name | `Deceased Name` → insured_name | deceased_person_id ← deceased_party_id | MAPPED |
| parties.claimant_display_name | `Claimant Name` | claimant_person_id ← claimant_party_id | MAPPED |
| financials.claimed_benefit_zar | `Amount` → amount_zar | amount_claimed_cents (×100) | MAPPED (checked: R450 000 → 45 000 000 cents) |
| event.event_date | `Date of Death` → claim_date | date_of_death | MAPPED |
| policy.policy_start_date | `Policy Start Date` → policy_inception_date | – | MAPPED (queue) |
| event.claim_received_date | `Report Date` → report_date | – | MAPPED (queue) |
| claim_status | `Status` | (server sets `received`) | MAPPED (queue) / not settable (v1) |
| parties.phone_fingerprint | `Cellphone` → phone | – | MAPPED (queue) |
| parties.bank_account_fingerprint | `Bank Account` → bank_account | – | MAPPED (queue) |
| parties.address_fingerprint | `Address` → address | – | MAPPED (queue) |
| provider.provider_display_name | `Funeral Parlour` → funeral_parlour | – | MAPPED (queue) |
| product_line / claim_type | `Product` → product | claim_type (lower-cased: funeral / life) | MAPPED |
| policy.reinstatement_date | `Reinstatement Date` → reinstatement_date | – | MAPPED (queue) |
| policy.sum_assured_zar | `Sum Assured` → sum_assured_zar | – | MAPPED (queue) |
| policy.policy_age_days_at_event, policy_status_at_event, waiting_period_days_configured, first_premium_status, recent_debit_result, sum_assured_change_date, beneficiary_change_date | – | – | **UNMAPPED.** No claims-file column or API field. The product derives policy age from dates; premium and debit history need the insurer's policy feed. |
| financials.approved_benefit_zar, verified_recovery_zar, estimated_prevention_zar | – | (approved and paid are set by decisions; savings by the ledger) | **UNMAPPED on create** (correct: these must come from human actions, not seed data) |
| provider.invoice_fingerprint | `Invoice Number` (collision seed only) | – | **Accepted by the upload, but no product rule compares invoices on claims** (see TC-029 in business_logic_results.md). Duplicate-invoice detection exists only in the historical *payment ledger* audit (`src/lib/engine/historicalSynthetic.ts`). |
| indicators.* (12 booleans) | – | – | **UNMAPPED by design.** The product computes indicators from its own rules. Seeding them would fabricate results. |
| event.event_verification_state, reported_cause_category | – | – | **UNMAPPED** (no field; `Cause of Death` alias exists, but the fixture value is a synthetic category) |
| data_classification, ai_use_policy | – | – | Honoured: `CLAIMTRACE_MODEL_MODE=rules_only`, no external AI calls |

**Collision marker.** In the fixtures, `SYNTHETIC_COLLISION_MARKER_DO_NOT_LINK_ACROSS_TENANTS` is the phone fingerprint of CLM-A001-SYN (Alpha) and of CLM-B010-SYN (Beta), and the bank fingerprint of CLM-B010-SYN.
- **First seed (seed.mjs):** the raw token was put in the `Cellphone` and `Bank Account` columns. The product correctly refused it as a phone or bank number, so no phone or bank party was stored (checked in the database: only `address`, `funeral_parlour` and `person` parties existed). That seed therefore did **not** exercise the marker.
- **Collision seed (qa/phase2/collision.mjs):** each fingerprint token is turned into an obviously fake number with a fixed hash, so the same token gives the same number in both tenants. The marker becomes **one identical 10-digit phone number in Alpha and Beta**. Each tenant's file was uploaded as `<tenant>-collision.csv` (claim refs `CLM-…-SYN-N`) and the collision rules were run in each tenant.
- Results are in tenant_isolation_results.md under **SEC-TENANT-05** (shared-fingerprint search) and **TC-030**. Evidence: `qa/phase2/evidence/collision.json`.

## 5. Evidence (80)

| Fixture | Product | Status |
|---|---|---|
| evidence rows with status verified / supplied_unverified / pending / conflicting / duplicate_candidate (73 of 80) | registered as v1 claim documents (`documents[]` on create: document_type ← evidence_type, storage_reference ← source_reference, sha256 of a synthetic string) | MAPPED (type and reference only) |
| evidence rows with status missing / not_requested / unavailable (7 of 80) | not registered (they describe absent evidence) | MAPPED as absence |
| `evidence_status` itself | **UNMAPPED.** v1 documents have no verification state. Check results carry `passed / failed / simulated / data_gap / not_run` instead. | see business_logic_results.md |
| evidence_type `death_document` | product required type is `death_certificate` (`server/pprClock.ts:22`) | **Name mismatch.** The seed kept the fixture name, so funeral claims never reach "required set complete" and their PPR clocks stay `waiting_documents`. This is a seed-fidelity limit, recorded here and not hidden. |
| first 2 evidence rows of claim 001 per tenant | real original files through `POST /api/vault/ingest` (synthetic PDFs carrying `TENANT-MARKER-ALPHA/BETA`) | MAPPED (4 originals) |
| content_hash, reviewer_id, reviewed_at | – | **UNMAPPED** (the vault computes its own SHA-256; reviews are separate human actions) |

## 6. Audit events (60)

The fixture events are expectations. They were **not** inserted, because inserting audit rows would forge the audit trail. The product writes its own events. The mapping below is to the product action names in the code; where a run showed the event, the evidence is named.

| Fixture event_type | Product audit action (code) | Seen in a run? |
|---|---|---|
| claim_created (20) | `claim.created` (`server/workspaceApi.ts`, v1 claims) | Yes: `GET /api/v1/claims/:id/audit` returned it for seeded claims (sweep and RBAC-RO-02 evidence) |
| evidence_ingested (20) | `claim.document_added` on v1 documents; vault ingest and original-read entries (`server/evidenceOriginals.ts`) | Partly: vault reads were seen in the sweep; the exact vault action names were not separately checked |
| risk_review_requested (20) | routing assessment entries on `GET /api/v1/claim-routing/audit` | Yes: the routing audit filled up during the sweep (that is the "self-pollution" noted in tenant_isolation_results.md) |

## 7. Risk expectations → product labels

| Fixture `expected_review_outcome` | Product traffic light (`server/claimRouting.ts`) |
|---|---|
| LOW | GREEN ("in lane") |
| ELEVATED_REVIEW | AMBER (post-payment review) |
| REVIEW_REQUIRED | RED (pre-payout review) |
| (data incomplete) | NOT FULLY ASSESSED (`light: not_assessed`, "this is not a green light") |

Observed on the 10 seeded Alpha claims: all 10 came back **NOT FULLY ASSESSED**, because the UNMAPPED fields above (premium and debit history, waiting period config, change dates) are inputs the rules need. The fixture's LOW / ELEVATED / REQUIRED oracle therefore **could not be compared** one to one. It is marked **NOT TESTED** for outcome accuracy, and the "unavailable is never treated as green" behaviour was verified instead.

## 8. Test cases

- `phase2_test_cases.csv` (TC-001..030) maps to the evidence files in `qa/phase2/evidence/`. The per-case status is in test_execution_summary.md.
- `tenant_isolation_test_matrix.csv` (SEC-TENANT-01..08) maps to tenant_isolation_results.md.

---

## Addendum — Prompt 3 fixtures, 2026-12-26

Synthetic fixtures only, all in-process (`reports/p3_probe_results.json`): tenants `ten_00000001`/`ten_p3aaaa`/`ten_p3bbbb` via real signup + manager-signed tokens; users admin/admin2/handler (approval-gated)/investigator/assessor; claims created via API (incl. duplicate pair with consent + SA-ID-shaped synthetic identifiers solely to exercise the duplicate engine); assistant ledger seeded with one `awaiting_approval` proposal under `ten_p3bbbb` to make scoping observable. No production or insurer data touched.

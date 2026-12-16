# Security findings: Phase 2

**Environment.** Disposable local server on port 3320, built from branch `arena/d4ca1e25-claim-trace` at `79230e0`. It used a fresh Postgres database (`ct_phase2`), `CLAIMTRACE_DATA_MODE=insurer`, sign-in on, and `CLAIMTRACE_MODEL_MODE=rules_only`. There were no external AI calls and no outbound internet for the app.
**Data.** Synthetic only: Tenant Alpha "Ubuntu Mutual Assurance (SYNTHETIC)" (`ten_00000001`) and Tenant Beta "Karibu Life & Funeral (SYNTHETIC)" (`ten_00000015`). Each had 5 fixture roles plus 5 extra product roles, 10 claims in each claim store, and 40 evidence rows.
**Production was never touched.**
**Written before any fix** (brief: report first). Retest results are added in the "Retest" column after the fix workflow.

Severity scale: **P0** stop-ship, **P1** must fix before any pilot, **P2** fix before production or accept in writing, **P3** fix soon, **P4** minor.

## Summary

| Severity | Count | IDs |
|---|---|---|
| P0 | 0 | none |
| P1 | 7 | F-01, F-02, F-03, F-04, F-05, F-06, F-07 |
| P2 | 14 | F-08 to F-20, F-34 (added after the fixes) |
| P3 | 10 | F-21 to F-27, F-29 to F-31 |
| P4 | 3 | F-28, F-32, F-33 |

The full table with every required field is in `defect_register.csv`. The detail for each finding is below.

---

## P1

### F-01 SEC-KS-01: one insurer can read another insurer's kill switches
- **Where:** `GET /api/ops/kill-switch`, `server/incidentControl.ts:103`.
- **Actor:** Alpha tenant_admin (insurer_admin) and Alpha compliance.
- **Steps:**
  1. Beta compliance disables `rule:<id>` with reason "Beta S2: rule misfiring on Beta claims".
  2. Alpha admin calls `GET /api/ops/kill-switch`.
- **Expected:** only Alpha's switches.
- **Observed:** 200 with Beta's switch, its reason text and Beta's user id (`usr_00000021`). This was seen in both directions (Beta also sees Alpha's: `inc_00000001`, `usr_00000002`).
- **Evidence:** `qa/phase2/evidence/proofs-tenant.json` (SEC-KS-01); `listsweep-alpha-to-beta/results.json`; `listsweep-beta-to-alpha/results.json`.
- **Impact:** cross-tenant disclosure of incident information (which rules are misfiring at a competitor, and who acted).
- **Root cause:** `switches` is one process-wide `Map` keyed `type:id`, with no tenant. The list returns `[...switches.values()]`.
- **Fix:** key switches by `tenant:type:id` and store `tenant_id`; filter the list to the caller's tenant.
- **Regression test:** two tenants; B disables; A's list must not contain B's switch.

### F-02 SEC-KS-02: one insurer can switch another insurer's rule back on
- **Where:** `POST /api/ops/kill-switch/:type/:id/enable|disable`, `incidentControl.ts:67` and `:85`.
- **Actor:** Alpha compliance.
- **Steps:**
  1. Beta disables `rule:X`.
  2. Alpha calls `POST /api/ops/kill-switch/rule/X/enable`.
- **Expected:** 404 (not Alpha's switch).
- **Observed:** 200, and Beta then sees `disabled=false`. The sweeps also recorded 2 disable and 1 enable calls accepted against the other tenant's targets.
- **Evidence:** `proofs-tenant.json` (SEC-KS-02); `sweep-alpha-to-beta/results.json`.
- **Impact:** an integrity breach of an emergency control. One insurer can undo another insurer's emergency stop, or stop rules for every insurer.
- **Root cause:** same as F-01 (global key, no tenant check). In addition, `incident_id` in the body is not checked against the caller's tenant.
- **Fix:** tenant-scoped key; enable returns 404 for other tenants; the `incident_id` must belong to the caller's tenant.
- **Regression test:** A cannot enable B's switch; A cannot disable a switch for B; B's switch stays disabled.

### F-03 SEC-IA-01: incident and kill-switch audit trail is shared by all insurers
- **Where:** `GET /api/ops/incident-audit`, `incidentControl.ts:175`.
- **Actor:** Alpha tenant_admin and compliance.
- **Steps:** Beta creates an incident and toggles a switch; Alpha reads the incident audit.
- **Expected:** only Alpha entries.
- **Observed:** 200 with 5 Beta entries (incident id, severity, trigger, actor ids). This was seen in both directions.
- **Evidence:** `proofs-tenant.json` (SEC-IA-01); both list sweeps.
- **Impact:** cross-tenant disclosure.
- **Root cause:** `auditLog` is one global hash chain, and entries carry no tenant.
- **Fix:** record `tenant_id` on each entry and return only the caller's entries. Keep the global chain for integrity, but verify it server-side and return only `chain_valid` plus the tenant's entries.
- **Regression test:** B's actions never appear in A's incident audit; `chain_valid` stays true.

### F-04 SEC-KS-03: the emergency stop does not stop anything
- **Where:** `isDisabled()` at `incidentControl.ts:53`. There are no callers outside `server/incidentControl.test.ts`.
- **Actor:** compliance or insurer_admin (either tenant).
- **Steps:**
  1. Disable `rule:<collision rule>`.
  2. Run `POST /api/network/run`.
  3. Run claim routing.
- **Expected:** the disabled rule, model, agent or integration does not run. The reply says it was skipped because it is switched off.
- **Observed:** code search shows no production code consults the switch. The API reply still says "No automated action from it will run until a human re-enables it."
- **Evidence:** `grep -rn "isDisabled(" server src` (only the unit test).
- **Not proven live:** the full run-after-disable journey was not exercised, because the switch ids are free text and do not map to rule ids.
- **Impact:** an unverified critical control, plus a misleading safety message. During a real incident the operator would believe automation had stopped.
- **Root cause:** the switch was built as a record, not wired into the engines.
- **Fix:** consult `isDisabled(tenant, type, id)` in the engines that run automated actions: collision rules (per rule letter), claim routing, agents and integrations. Until then, change the reply text so it does not promise enforcement.
- **Regression test:** disable `rule:d`, run the network rules, and check that rule d shows `state: skipped` with reason "switched off".

### F-05 SEC-IDEM-01: idempotency cache is shared across insurers (cross-tenant reply, lost write)
- **Where:** every `POST`, `PATCH` or `DELETE` under `/api/v1`. The cause is in `server/mapsApi.ts:303-312` and `server/telcoApi.ts:83-92`. Those routers are mounted at `/api/v1` (`server.ts:443`, `:449`) before `workspaceApiRoutes` (`:455`), and their `r.use` idempotency middleware runs for every request entering the router, not just maps and telco routes.
- **Actor:** Beta claims_handler (any role, any tenant).
- **Steps:**
  1. Alpha claims_handler sends `POST /api/v1/claims` with `Idempotency-Key: K` and policy `POL-CACHE-ALPHA-SYN`.
  2. Beta claims_handler sends `POST /api/v1/claims` with the same `K` and policy `POL-CACHE-BETA-SYN`.
- **Expected:** Beta gets its own new claim.
- **Observed:** Beta got `201` with **Alpha's claim body** (`clm_0000004d`, `tenant_id: ten_00000001`, policy `POL-CACHE-ALPHA-SYN`). Beta's claim was **never created**: its claim list had 0 `POL-CACHE-BETA-SYN`.
- **Evidence:** `qa/phase2/evidence/extra.json` (SEC-TENANT-08a); `/tmp/p2c46.mjs` output, recorded in tenant_isolation_results.md.
- **Same root cause:** BL-03, where a same key with a different body returned the cached 201 instead of 409 (`bizlogic.json`).
- **Not affected:** `/api/intake/store-file` with the same key in both tenants was correctly kept apart (SEC-TENANT-08b PASS).
- **Impact:**
  - Cross-tenant data disclosure for anyone who knows or guesses another client's key. Integrations that derive keys from claim numbers would collide by accident.
  - A silent lost write: the caller is told the claim was created when it was not.
  - Same-tenant users also replay each other's replies.
- **Root cause:** the cache key is `${method} ${path} ${key}`, with no tenant, user or body hash. Router-level middleware is applied to the whole `/api/v1` mount.
- **Fix:**
  - Scope the maps and telco caches to `[tenant, user, method, path, key]` plus a body hash, with 409 on a different body (as `workspaceApi.ts:250` already does).
  - Apply the middleware only to the maps and telco paths, so it no longer intercepts other `/api/v1` routes.
- **Regression test:** same key in two tenants creates two claims in the right tenants; same key with a different body gives 409.

### F-06 BL-11: a saving can be confirmed by the same person who proposed it (no maker-checker)
- **Where:** `POST /api/v1/savings/:id/confirm`, `server/workspaceApi.ts` around line 740; `server/savingsLedger.ts` `confirmEntry`.
- **Actor:** Alpha finance (finance_auditor).
- **Steps:**
  1. Finance proposes saving `sle_00000002`.
  2. The same user confirms it.
- **Expected:** 403 or 409, "a second person must confirm".
- **Observed:** 200, `status=confirmed`.
- **Contradicting documents:**
  - `docs/insurer-pack/STAKEHOLDER_ANSWERS.md:37` promises two-person sign-off.
  - The Savings ledger screen says "Estimated opportunity, awaiting dual sign-off".
- **Evidence:** `bizlogic.json` (BL-11); `/tmp/p2bl2.mjs` run; screenshot `evidence/shots/1440x900_read_only_savings-ledger.jpg`.
- **Impact:** confirmed savings drive the 15% fee invoice, so one person can raise ClaimTrace's own invoice. This is a financial integrity issue, and the documents mislead buyers.
- **Root cause:** `confirmEntry` checks the role but not `confirmed_by !== proposed_by`.
- **Fix:** refuse a confirmation by the proposer (409 `SECOND_PERSON_REQUIRED`) and record both people.
- **Regression test:** the proposer's confirmation is refused; a second finance user's confirmation succeeds.

### F-07 BL-10 / BL-13: the same saving can be booked twice (double-counted rand and fee)
- **Where:** `server/savingsLedger.ts:71` (`dedupeKey`).
- **Actor:** Alpha finance.
- **Steps:** propose the same saving (same claim, same kind, same amount) twice, with a different description.
- **Expected:** the second proposal is refused as a duplicate (409).
- **Observed:** 201 both times. The ledger holds 2 entries for one saving, so the 2026-12 statement counts R37,000 gross and a R5,550 fee instead of R18,500 and R2,775.
- **Evidence:** `bizlogic.json` (BL-10, BL-13); `/tmp/p2bl2.mjs` statement output.
- **Impact:** double-counted savings and double fees. This breaks the brief's business rule "no double-counted savings".
- **Root cause:** the dedupe key includes the free-text description, so any wording change makes a "new" saving.
- **Fix:** dedupe on `tenant + claim + saving kind + amount` (not description). A genuinely separate second saving on the same claim needs an explicit, audited reason.
- **Regression test:** the same saving with a different description gives 409; the ledger keeps 1 entry.

---

## P2

| ID | Finding | Where | Actor | Observed | Evidence |
|---|---|---|---|---|---|
| F-08 SEC-IL-01 | Intake log shared by all insurers | `GET /api/intake/log`, `insurerIntake.ts:228`; global `intakeLog` (`:40`) | Alpha read_only (executive) | Beta sent `report.pbeta…`; Alpha saw the Beta event (`source: PBETAMXPT9H0I`, status, message). The log also shows other insurers' claim counts and flagged rand on successful runs. The 100-entry cap is shared, so one insurer can push another's events out. | `evidence/intake-log-leak.json` |
| F-09 SEC-OR-01/02 | Existence oracle plus sequential ids | v1 claims, recovery, incidents | Any Alpha role | A foreign id gives `403 TENANT_ACCESS_DENIED`; a made-up id gives `404`. Scanning 300 sequential `clm_` ids counted 10 claims belonging to other organisations. 342 REVIEW rows per sweep direction show the same pattern. | `proofs-tenant.json`; `sweep-*/results.json` |
| F-10 RBAC-RO-02 | Read-only role reads claim audit trail | `GET /api/v1/claims/:id/audit`, `workspaceApi.ts:923` | Alpha executive | 200 (matrix: executive has no `view_audit_log`) | `proofs-rbac.json` |
| F-11 RBAC-MUT-01 | Read-only and finance roles add evidence to the vault | `POST /api/vault/ingest`, `server.ts:1050` | Alpha executive, Alpha finance | 201 each | `proofs-rbac.json` (RBAC-MUT-read_only, -finance_auditor) |
| F-12 BL-07 | Read-only role runs checks that write to the claim and turn "no score" into 0 | `POST /api/v1/claims/:id/checks`, `workspaceApi.ts:942` | Alpha executive | 200; `duplicate_risk_score` null → 0. The executive should not write, and a 0 implies a computed score that was never calculated. | `bizlogic.json` (BL-07) |
| F-13 BL-04 | The "documents" check counts files, not the required ones | `workspaceApi.ts:959` | Alpha claims_handler | Funeral claim `clm_00000045` has only `claim_form`; required are `death_certificate` and `claimant_id`. The check says `passed / documents_present` while the claim's own clock says `waiting_documents`. | `/tmp/p2bl2.mjs`, `/tmp/p2c45.mjs` output |
| F-14 TC-012 | Concurrent edits: silent last-write-wins | `PATCH /api/v1/claims/:id`, `workspaceApi.ts:820-836` | Alpha claims_manager and investigator | Both 200; final owner is whoever wrote last; no version or ETag. The audit records only `fields: [owner_id]`, not old and new values. | `evidence/tc012.json` |
| F-15 AUD-DB-01 | Database app role can rewrite audit tables | Postgres, role `ct_app` | n/a (database) | `ct_app` owns the audit tables with UPDATE and DELETE, and there is no append-only trigger. Shown inside rolled-back transactions. | `evidence/db-audit-tamper.json` |
| F-16 INP-XSS-03 | CSP has no `script-src` / `default-src` | app shell headers | anyone | CSP is only `frame-ancestors 'self'; object-src 'none'; base-uri 'self'`. No XSS was found (INP-XSS-01/02 PASS); this is missing defence in depth. | `inputs.json` |
| F-17 RBAC-ESC-02 | Insurer admin can create a "NahaLabs support" account (and policyholder, beneficiary, agent accounts) | `POST /api/v1/auth/users`, `identity.ts:23`, `:455` | Alpha insurer_admin | 201 role `nahalabs_support`. The account stays in Alpha's tenant and has no claim-book access, but it is labelled as vendor staff in the UI and audit, and is an observability admin (`observabilityApi.ts:35`). This lets an insurer user impersonate vendor support in the audit trail. | `proofs-rbac.json` |
| F-18 TC-029 / BL-08 | Duplicate provider invoice is not surfaced on claims | collision rules (`src/lib/engine/collisionRules.ts`) | Alpha investigator | CLM-A001 and CLM-A009 share invoice `SYN_INVOICE_ALPHA_DUPLICATE_01`; no lead was raised. Duplicate-invoice logic exists only for historical payment ledgers (`historicalSynthetic.ts`). | `evidence/collision.json` |
| F-19 PRIV-FB-01 | Browser contacts Google Firestore on every page load; approval sync sends claim ref, amount and signer names to Firestore | `src/lib/firebase.ts:56-120`, `:171-235` | any signed-in user | 10 "Please check your Firebase configuration" console errors in the UI run (the sandbox had no internet). Code: `testConnection()` on load in every mode; `syncApprovalRecordToFirestore` writes `caseRef`, `amountAtStake` and signer names after a Google sign-in. An unapproved processor on insurer data unless agreed in writing. | `evidence/ui.json` consoleErrors; code |
| F-20 BL-SAV-01 | Savings ledger screen shows R0 "human-confirmed" while the API ledger holds confirmed savings | `/savings-ledger` screen vs `GET /api/v1/savings` | Alpha read_only | Screen shows R0 in all 6 states; API ledger has `sle_00000001/2` confirmed (R37,000 gross). There are two ledgers and the screen reads the other one. | `evidence/shots/1440x900_read_only_savings-ledger.jpg`; `bizlogic.json` |
| F-34 REL-DB-01 | A database connection drop stops the whole server (found in the release-gate run, after the fixes) | `server/singleInstance.ts:147` | n/a | The app's Postgres sessions were cut. The server exited ("single-server lock was lost … stopping") and stayed down until restarted. After the restart, sessions were valid and no data was lost. | `qa/phase2/evidence/db-connection-drop.json`, `db-drop-restart.json` |

## P3 / P4

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| F-21 SEC-POR-01 | P3 | Proof-of-residence draft accepted (201) for a Beta claim id or a made-up id. Stored only in Alpha; Beta cannot see it, so there is no leak. Bad input validation. (`mapsApi.ts:585`) | `proofs-tenant.json` |
| F-22 BL-17 | P3 | `GET /api/network/claims/:ref` answers `lane: in_lane, hold_reasons: []` for a claim that is not in the book. An unknown claim reads as "in lane". (`collisionRules.ts:337`) | `/tmp/p2fp.mjs` output |
| F-23 INP-CSV-01 | P3 | Look-back leads CSV (`src/lib/lookbackReport.ts:69`) does not neutralise `= + - @`. A claim number like `=2+2` reaches the spreadsheet as a formula. The Assistant audit CSV is neutralised. | `evidence/csv-injection.txt` |
| F-24 SEC-WH-01 | P3 | Intake webhook compares the secret with `!==` (not constant-time) and has no nonce or timestamp, so a captured call can be replayed. Low impact: a replay only re-analyses and logs. (`insurerIntake.ts:282`) | code review |
| F-25 API-RL-01 | P3 | No per-user throttle on v1 reads: one user ran about 680 requests/s on `/api/state`, `/api/v1/claims` and claim audit for 60 s, with no 429. Routing, network and party routes do throttle. | `evidence/perf-nothink.json` |
| F-26 CFG-AC-01 | P3 | If `NAHASHIELD_ACCESS_CODE` is set, a static header grants `insurer_admin` in `ten_bootstrap` (`auth.ts:199-206`). Not set in this test, so **NOT TESTED live**; code review only. | code review |
| F-27 A11Y-01 | P3 | Logo link has no accessible name at 390 px (axe `link-name`, serious; 10 routes for 2 roles). | `accessibility_results.md` |
| F-28 INP-UP-05 | P4 | Malformed base64 claims file gives a misleading message ("header line but no claim rows"). | `inputs.json` |
| F-29 A11Y-02 | P3 | Colour contrast below 4.5:1 on `/address-verification` and `/map-check` (`.text-slate-700`). | `accessibility_results.md` |
| F-30 UX-01 | P3 | Home welcome card says "It is empty" and "Load your claims" is unticked although 14 claims are loaded. | `ux_audit.md` |
| F-31 UX-02 | P3 | AI agents screen on insurer data says "Your fictional question" and shows a "View as Head of Forensics" switcher to a signed-in investigator. | `ux_audit.md` |
| F-32 HDR-01 | P4 | No HSTS header. The test ran on local http, so **NOT TESTED** on a TLS deployment. | `inputs.json` |
| F-33 UX-03 | P4 | "Not for your role" page highlights "Home" in the side menu. | `ux_audit.md` |

## Retest after fixes (16 Dec 2026)

The fixes were made only after the findings above were written. Each fix has a regression test. Each test was run against the **old** code (swapped in with `git show HEAD:`), where it failed, and then against the fixed code, where it passed. The live retest used a rebuilt server and a **fresh** database (`ct_phase2r`, reseeded: 64 steps ok, 0 not ok). It replays the original repro steps (`qa/phase2/retest.mjs`, evidence `qa/phase2/evidence/retest.json`).

| ID | Fix | Regression test (fails on old code) | Live retest on fixed build |
|---|---|---|---|
| F-01 | Kill-switch list is filtered to the caller's insurer (`server/incidentControl.ts`) | `incidentControl.test.ts` | **PASS.** Beta disabled a rule. Alpha's list: 200, Beta switch not visible. |
| F-02 | Enable/disable is keyed by insurer; another insurer's switch is "not found" | `incidentControl.test.ts` | **PASS.** Alpha enable: 404 NOT_FOUND. Beta's switch is still disabled. |
| F-03 | Incident and kill-switch audit is stored and read per insurer | `incidentControl.test.ts` | **PASS.** Alpha audit: 200, 0 Beta entries. |
| F-04 | The collision engine checks the kill switch before every run (`collision-rules` = all; `collision-a`…`l` = one rule), in that insurer only (`server/collisionRules.ts`). Switch ids that no engine checks answer `enforced: false`, so the screen no longer over-promises. | `incidentControl.test.ts`, `collisionRules.test.ts` | **PASS.** Alpha switched rule d off. Alpha run: rule d `off`, reason "Switched off by the kill switch". Beta run: rule d not switched off (`skipped`, no phone data in the fresh database). |
| F-05 | `/api/v1` maps and telco replays are keyed by insurer + user + role + method + path + key. The same key with a different body gets 409 (`server/apiSafety.ts` `routerReplay`). | `idempotencyScope.test.ts` (3 tests) | **PASS.** Same key in Alpha then Beta: two different claims, each in its own insurer. Same key with a different body: 409 IDEMPOTENCY_CONFLICT. |
| F-06 | Two people: whoever proposed a saving cannot confirm it. Refusal: 409 `SECOND_PERSON_REQUIRED`. The audit now records both proposer and approver (`server/savingsLedger.ts`, `server/workspaceApi.ts`). | `savingsLedger.test.ts` | **PASS.** Self-confirm: 409 SECOND_PERSON_REQUIRED. A second Alpha finance user confirmed: 200. |
| F-07 | A saving on a claim is a duplicate if the insurer, claim, kind, class and amount match, whatever the description says. The description still separates portfolio entries that have no claim. | `savingsLedger.test.ts` (reworded duplicate) | **PASS.** Reworded resubmission: 409 DUPLICATE_SAVING. One entry on the claim. |

One correction to the retest script, recorded rather than hidden: the first F-04 run read a field called `enabled`, but the run reply calls it `state`. The product behaved correctly. Only the check's field name changed, and it gained one condition: Beta's reason must not mention the kill switch.

**Still open:** F-08 to F-33 (P2–P4). They are unchanged by this work and none has been accepted in writing.

## What held (PASS, with evidence)

- **Tenant isolation:**
  - Tenant comes from the token only: a body `tenant_id` and an `x-tenant-id` header are ignored (SEC-TT-01..03).
  - Claim agent routes are safe across tenants.
  - The Assistant refuses a foreign case and an injection-style question; agent context for a Beta claim gives 404 (SEC-TENANT-07a/b).
  - Collision rules never joined the shared marker across tenants, and within-tenant controls fired (SEC-TENANT-05, TC-030).
  - A vault original that exists only in Beta gives 404 to Alpha, identical to a made-up id (SEC-VAULT-01).
  - A same key on a claims-file upload is kept apart (SEC-TENANT-08b).
- **Auth:**
  - Rejected with 401: alg none, tampered payload, wrong key, HS512 swap, malformed token (AUTH-JWT-00..07).
  - Tokens expired 1 h ago, expired 1 s ago, or issued in the future all give 401 (TC-008).
  - Disabled user, role change, logout and refresh reuse all revoke access (AUTH-REV-01..04).
  - Cross-site Origin is refused (CSRF-01); no ambient cookies are used for auth (CSRF-02).
  - Wrong-password throttle gives 429 after 8 failures with Retry-After 900 (TC-022a).
  - Kill switch with no sign-in or with only demo headers gives 401 (SEC-KS-03b).
- **RBAC:**
  - Self-promotion is refused (ESC-01).
  - Cross-tenant role change and reset link give 404 (ESC-03/04).
  - Owner console is refused (ESC-05).
  - Executive and finance cannot download originals (RO-01, FIN-01).
- **Input handling:**
  - Notes stay inert; XSS payloads in stored claims render as text in the UI, with no script dialog in 400 page visits (XSS-01/02).
  - SQL injection, path traversal, file-type spoofing, executables and 30 MB uploads are all refused (SQL-01, PT-01/02, UP-01..04).
  - SSRF to metadata and localhost is refused (SSRF-01).
  - There is no API to edit or delete audit; the vault hash chain is valid (AUD-01/02).

## Tooling notes

- **Not used:** Schemathesis, because there is no OpenAPI spec in the repo. Nuclei, because there is no staging target and scanning is only allowed on staging. jwt_tool, because it is not installed; equivalent JWT checks were scripted without printing tokens. k6, because it is not installed; a node loop at 1–2 VUs was used instead.
- **Used:** Pa11y-equivalent axe-core 4.10.3 was run through Playwright on authenticated pages.
- **Not created:** a Threat Dragon model, because of time. The threats are listed per finding instead. This is noted as an open item in release_decision.md.

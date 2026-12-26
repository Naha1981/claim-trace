# Business-logic & edge-case results — TC-001, TC-011–017, TC-025, TC-029 + contradiction audit

**Assessment date:** 2026-12-25. **Code:** `421ae5a25cb301c0444d69f5c8352f90fb5713d8` on `arena/2023e6a5-claim-trace`. **Disposition: FIND & REPORT ONLY — no app code was edited, and nothing here is a fix.**

**Environment:** disposable local rig only — app `127.0.0.1:3320` (Node 22.22.3 runtime limitation disclosed), disposable PostgreSQL `127.0.0.1:35432`, synthetic pack `claimtrace_synthetic_fixtures.json` (TENANT_ALPHA / TENANT_BETA, 20 claims, 80 evidence, 60 audits). Harnesses: `.arena/security-review/bl2.mjs` (HTTP), `bl2b.mjs` (financial delta run), `bl-engine.ts` (engine-level pure functions). Evidence: `.held/security-review/evidence/bl2-http.json`, `bl2b-http.json`, `bl-engine.json`.

**Verdict summary:** 29 of 37 recorded checks PASS across the three harnesses — the previously failing Phase-2 defects F-05, F-06, F-07, F-12, F-13 and the versioned F-14 path are verified fixed in this build (F-20 persists as CT-BL-01). 1 distinct hard FAIL (CT-BL-01 savings-screen contradiction, measured in both HTTP runs), 8 new business-logic defects (4×P2, 4×P3, no new P0/P1). Money math is exact-cents correct everywhere it was measured; the failures are in what the user can *see* and *reach*, not in the arithmetic.

---

## 1. Duplicate submission & idempotency (TC-011)

| Check | Expected | Observed | Verdict |
|---|---|---|---|
| Same `Idempotency-Key` twice, same body | one claim, deterministic replay | first 201 `clm_…`, replay 201 same id; 1 stored | PASS |
| Double-click (two parallel POSTs, same key) | one claim, no duplicate | both 201 same id; 1 stored | PASS |
| Same key, different body | refused, no replay of first reply | 409 `IDEMPOTENCY_CONFLICT` | PASS (Phase-2 F-05/B-03 fix verified) |
| Same key + body, different user | replay scoped per identity | fresh 201, never the first user's reply | PASS |
| Beta replays Alpha's key/body | Beta gets own reply; no cross-tenant leak | Beta own claim both times; `leak=false` | PASS |
| Repeated webhook delivery (same `X-Webhook-Id`) | push never processed twice | live push refused 503 (no webhook secret configured on rig); replay guard verified at engine level: repeat→409 `WEBHOOK_REPLAYED`, stale>5min→401, malformed→400 | PARTIAL — end-to-end redelivery untested on this rig (config prerequisite), guard unit-verified |

Residual honesty note: the replay caches are process-local and bounded (`apiSafety.ts`; webhook ids capped at 50,000 in-process). A restart loses the replay memory — durability of idempotency across restarts was not tested.

## 2. Concurrent update (TC-012)

| Check | Expected | Observed | Verdict |
|---|---|---|---|
| Two permitted users PATCH with the version they read (`If-Match`) | explicit conflict, zero silent lost update | loser 409 `VERSION_CONFLICT` with current version; winner 200; ETag advances | PASS (F-14 fix verified) |
| Same concurrent edits **without** `If-Match` | — | both 200; last write silently wins; audit does record `from`/`to` per field | PARTIAL → **CT-BL-05 (P3)**: optimistic locking is opt-in |

## 3. Evidence/verification states (TC-013–016)

| Check | Expected | Observed | Verdict |
|---|---|---|---|
| `documents` check with required documents missing (A007) | never "passed" | `failed/documents_missing` with the missing list | PASS (F-13 fix verified) |
| Attempt to mark fully verified with evidence missing | unsupported verification prevented | no `/verify` route (404); unknown check type → `data_gap/unknown_check`; no "verified" status exists to abuse | PASS |
| Read-only (executive) runs checks | 403, no score written | 403 `FORBIDDEN`; claim unchanged | PASS (F-12 fix verified) |
| Unavailable external verification (A008) | never adverse | identity/death/beneficiary/fraud = `data_gap` or `simulated`, all `not_run`; claim scores/status unchanged | PASS |
| Pending verification (B009) | pending distinct from verified/failed | v1 claim model has no pending verification state; stand-ins emit only `simulated`/`data_gap` | PARTIAL → **CT-BL-04 (P2)** (fixture_mapping.md §5 gap) |
| Conflicting dates (B007) | conflict visible, sources retained, human review | `date_conflict` finding: "Death certificate records … 2026-01-10 but the claim records 2026-06-12"; `human_review_required=true`; `automatic_adverse_action=false`; second-review route live | PASS |

`unavailable` (A008) never turned into adverse fraud **or** a clean green — confirmed on the live app (claim fields byte-identical before/after checks).

## 4. Financial integrity (TC-017)

**Arithmetic — exact and correct (engine-level, `bl-engine.json` BL-MONEY):**

| Input | credited_cents | fee_cents | Exact Rand |
|---|---|---|---|
| Class A, gross R 789 750,00 | 78 975 000 | 11 846 250 | fee **R 118 462,50** — exact, no float artifact |
| Class B, gross R 789 750,00 | 39 487 500 | 5 923 125 | fee R 59 231,25 (7.5% of gross = 15% of credited) |
| Class C / D | 0 | 0 | no credit, no fee |
| Protected R 50 000,00 | 5 000 000 | 0 | full credit, no fee |
| Statement totals (A+B+protected confirmed) | 123 462 500 | 17 769 375 | headline `R1234625.00` (exact cents, `toFixed(2)`) |

Every card total reconciled to the exact rows behind it **in the ledger module and the statement object**. Double-counting is refused: same claim+class+gross booked again under different wording → 409 `DUPLICATE_SAVING` (F-07 fix verified); proposer cannot self-confirm → 409 `SECOND_PERSON_REQUIRED` (F-06 fix verified); confirming twice is idempotent.

**HTTP-level (live):** propose A R18,500.00 → 201, credited 1850000, fee 277500; A/B/C/protected on R 789 750,00 all exact; statement build 2026-12 counts confirmed entries only.

**Two real failures around the money:**
- **CT-BL-01 (P2) — FAIL TC-017g.** The `/savings-ledger` screen renders `/api/state` `ledger_entries` (the value/recovery ledger), while the savings module the fee math lives in is `/api/v1/savings-ledger`. Live: API items=10, screen rows=0, overlap=0. A pilot finance user sees **R0 and no fee anywhere** while the API holds 10 proposed entries.
- **CT-BL-03 (P2) — TC-017d.** `confirm_saving` is held by the finance desk only (`server/rbacMatrix.ts:124`); proposer self-confirm refused; tenant_admin / co_admin / executive / investigator all 403. With **one finance seat per organisation** (this rig's config, and a typical pilot) there is no eligible second person, so the confirmed-savings → fee-invoice stage is unreachable through the configured seats. The math is right; the org design can never exercise it.

## 5. Traffic lights & provider duplicate (TC-029, BL-15)

- **TC-029 PASS.** Uploaded Alpha file with the shared invoice `SYN_INVOICE_ALPHA_DUPLICATE_01` on `CLM-A001-SYN` + `CLM-A009-SYN`: rule m ("Same funeral parlour invoice on more than one claim") ran, produced exactly 1 lead joining both claims, with the innocent explanation ("one funeral is often paid from several policies…") and next human check. The word "fraud" appears nowhere in any lead. The fixture-LOW claim A001 is not labelled fraud anywhere.
- **BL-15/15b — oracle mismatch → CT-BL-02 (P2).** Alpha: A001 and A006 render **RED** (hard rule H-01, shared bank account across policies) with "Human review required … This is not a decline"; the other 8 are `not_assessed` ("Information incomplete"). Beta: B001 (fixture **LOW**, clean life claim) and B004 are RED; 8 `not_assessed`. Across the 20-claim pack: 2 RED, 18 `not_assessed`, 0 amber, 0 green. No incomplete claim is ever shown green (the anti-false-confidence guard holds), but the fixture's clean LOW claims land visually RED — the opposite side of the same coin.

## 6. Statutory & date edge cases (engine-level, `bl-engine.json` — 9/9 PASS)

| Rule | Result |
|---|---|
| SA ID Luhn / DOB / gender (`parseSaId` + leakage rules) | PASS — tampered check digit detected; "ID number fails its check digit", "ID gender digit differs", "Birth date differs" all fire as data-check **leads** with innocent explanations; no live-DHA claim |
| **12-month funeral/microinsurance suicide cap (PPR Rule 2A.7.2/2A.7.3)** vs 24m life wording | PASS — configured 730d on funeral/microinsurance → effective 365d + U8 compliance lead ("capped at 365 days for funeral cover"); **life keeps 730d**: suicide at policy day 400 is clear for funeral but a lead under the 24m life wording |
| `<31d` continuity waiver (PPR continuity of cover) | PASS — waives only with prior end date + verified flag + gap 0–31 days; unverified, 40-day gap, or missing prior never waive |
| Direct beneficiary vs Letters of Executorship (E5) | PASS — executor claiming a benefit payable to a nominated beneficiary = lead; nominated-beneficiary claim = clear |
| Future `date_of_death` | Ingest path: rejected to the exceptions log ("Date of death 2027-06-01 is in the future…"). **API path: accepted** → CT-BL-06 (P3) |
| Leap-year / month-end / SAST midnight / Excel serial | PASS — 2024-02-29 valid; 2026-02-30 rejected; `31/01/2026` day-first parsed; `2026-01-01T00:30:00+02:00` keeps the SA date; Excel serial 46000 → 2025-12-09 |
| Waiting-period band arithmetic | PASS — 29 Feb→1 Mar = 0 completed months; 31 Jan→28 Feb = 0 months; 31 Jan→1 Mar = 1 month (no band inflation) |

## 7. AI grounding (TC-025)

`GET /api/claims/CLM-A001-SYN/agent-context` → 200 with `related_evidence` (10 items), timer, related policies/recovery cases, adapters. `POST …/agent-analyze` → 201, `provider_label="Deterministic NahaShield Engine"`, `model_label="claims-rules-v1"`, `synthetic_only=true`, 6 evidence-grounded brief checks. **PARTIAL:** the deterministic chain discloses itself honestly and traces to evidence ids; live-model grounding is **BLOCKED** (model NOT_SET_UP — assistant 503, consistent with the security phase). No fabricated model confidence observed.

## 8. Contradiction & false-confidence audit

| # | Contradiction | Where | Severity |
|---|---|---|---|
| C1 | **Two ledgers, one screen.** `/savings-ledger` screen shows the `/api/state` value ledger (0 rows) while the savings API holds the fee-bearing entries (10 rows). The screen's own note says figures come from "a fictional sample ledger" — but a pilot org's real savings are invisible. | `src/App.tsx:398`; `server/store.ts` vs `server/savingsLedger.ts` | **CT-BL-01 (P2)** — F-20 persists |
| C2 | **Fee shown as whole rand, stored and row-shown as cents.** Card layer `formatZar` rounds (`Math.round`): the R 118 462,50 fee renders **R 118 463**; savings rows and the statement headline show exact cents; the phase-0 CSV export prints raw numbers (`String(value)`) while the PDF dossier prints `formatZar`. Finance will query every 50-cent difference. | `src/utils/format.ts:7-13`; `src/components/ValueBoard.tsx:49`; `server.ts:1457-1464` vs `src/utils/pdfReport.ts` | **CT-BL-07 (P3)** |
| C3 | **Count clashes between docs and pack.** `docs/delivery/P1A-SUPPORTING-EVIDENCE.md:28` baselines "**All 22 sample claims** … Red 7, Amber 7, Not fully assessed 7, Green 1" (the demo book), while the Phase-2 synthetic pack is 20 claims with 2 RED / 18 not_assessed / 0 amber / 0 green. No document points out these are different books. | docs vs pack | **CT-BL-08 (P3)** |
| C4 | **"Verified" labelling.** The workspace renders simulated checks as "Bank account check: **not verified** … simulated … never counts as a reason" — honest. No UI surface was found claiming "Verified" for a simulated backend check. | `src/components/CaseWorkspaceView.tsx:380-456` | No defect (verified honest) |
| C5 | **SAMPLE data in org surfaces is labelled.** The six-month workspace carries a "SAMPLE · fictional data" pill, SAMPLE decisions are labelled SAMPLE and never overwrite a person's own decision, and the PDF prints "FICTIONAL SAMPLE DATA". | `src/components/ManagerWorkspace.tsx:74,106,208,249` | No defect (verified honest) |
| C6 | **Silent-action check.** Buttons that write log their writes (`claim.updated` audit with from/to; savings events audited); the only silent path found is unversioned PATCH last-write-wins (CT-BL-05) and the unprojected `date_of_death` (CT-BL-06). | `server/workspaceApi.ts:843-858` | Folded into CT-BL-05/06 |
| C7 | **Stale-comment check.** `server.ts:484-504` mount comments match the actual F-05/F-14 behaviour; `claimLedger.ts` SAMPLE helpers match their "labelled SAMPLE" comment. No stale promise comment found in the audited paths. | — | No defect |

## 9. Original ClaimTrace promises vs actual code status

Source: `ClaimTrace_Agent_Prompt_Success_Definition.md` (Parts 1–8) and the Phase-2 test pack.

| Promise | Status | Basis |
|---|---|---|
| Idempotent ingestion; "no duplicate claim or payout; response is deterministic" | **Fully Implemented** (process-local replay bounded; restart durability untested) | TC-011a–e |
| Concurrent edits produce an explicit conflict | **Partially Implemented** — conflict only when the client sends `If-Match`/`expected_version` | TC-012a/b; `workspaceApi.ts:837-858` |
| Unavailable verification never adverse; no fabricated scores | **Fully Implemented** | TC-014; BL-06; `workspaceApi.ts:996-1013` |
| Pending/unavailable/missing/conflicting remain distinct states | **Partially Implemented** — missing/conflicting/unavailable distinct; **pending not representable** on v1 claims | TC-015/016; CT-BL-04 |
| Duplicate provider invoice surfaced as lead, never auto-fraud | **Fully Implemented** (rule m) | TC-029 |
| Legitimate parlour/scheme payouts not falsely flagged Red | **Partially Implemented** — wording is innocent everywhere, but fixture-LOW claims render RED via H-01 | BL-15/15b; CT-BL-02 |
| Money separation (Estimated/Protected/Saved/Recovered) + 15% fee model, exact cents | **Fully Implemented** in ledger + statement | BL-MONEY; TC-017a–f |
| "Verify every card reconciles to the exact rows behind it" | **Partially Implemented** — ledger/statement reconcile exactly; the savings screen does not show them | CT-BL-01 |
| Zero double-counting of savings | **Fully Implemented** | TC-017b; BL-MONEY dedupe |
| Every hold/approval has a named human approver; maker-checker | **Fully Implemented** — and unreachable with one finance seat | TC-017c/d; CT-BL-03 |
| S5 reconciliation: rows read = analysed + rejected, Rand to the cent | **Fully Implemented** in the ingest report and statement totals | BL-DATES; BL-MONEY |
| S8 one-click Proof-of-Value PDF + XLSX, hash-stamped, from stored data | **Fully Implemented** (PDF/XLSX generated and verified in the security phase) | `.held/security-review/evidence/exports-controls.json` |
| S1 100,000-row look-back through the real endpoint | **Not Verifiable locally** (HTTP body/archive caps; no large-file benchmark run in scope) | security phase bounded tests |
| S2/S3 recall/precision targets on planted fraud | **Not Verifiable** (no planted-fraud benchmark executed in this assessment) | — |
| D2 no US-hosted model on insurer data | **Not Verifiable locally** (no live model connected; deterministic engine only) | TC-025 |
| PPR clocks on SA business days | **Fully Implemented** (2-biz-day clock observed on agent-context) | TC-025 run brief |
| Future-DOD rejection | **Partially Implemented** — ingest path rejects; direct claims API accepts | BL-DATES; CT-BL-06 |

## 10. Client-disappointment pre-mortem (Pilot #1, day 7) — 15 most likely causes

Grounded strictly in the codebase and this assessment; ranked by likelihood × severity.

1. **The CFO page shows R0 saved.** CT-BL-01: the savings screen never renders the API's proposed/confirmed savings (overlap 0). The "proof test" page cannot be produced from what the client sees.
2. **The 15% fee invoice can never be issued.** CT-BL-03: one finance seat; maker-checker correctly blocks self-confirmation; no other seat can confirm. Confirmed savings are unreachable in the pilot org config.
3. **Valid claims arrive pre-flagged Red.** CT-BL-02: clean LOW claims (A001/B001 analogues) render RED on the shared-account hard rule on day 1; assessors lose trust in the light.
4. **80% of the queue reads "Information incomplete".** Claims-file uploads lack premium/waiting-period/debit-history columns (fixture_mapping §4), so 18/20 pack claims are `not_assessed`; the pilot file was never mapped for those columns.
5. **The AI demo underwhelms.** Live model NOT_SET_UP (assistant 503); "ask why" answers come from a deterministic engine — disclosed honestly, but sold as AI.
6. **Intake automation fails at setup.** First webhook push returns 503 "no webhook secret configured" — an undocumented-at-point-of-use prerequisite; the pilot's first automated delivery bounces.
7. **Finance disputes cent-level numbers.** CT-BL-07: cards round to whole rand (R 118 463), rows and CSV show exact cents — reconciliation meetings burn time on display artifacts.
8. **Operations cannot record "waiting on Home Affairs".** CT-BL-04: no pending verification state on v1 claims — the daily stand-up question has no field.
9. **Data-quality doubts from intake inconsistency.** CT-BL-06: future DOD accepted via API, rejected via CSV; `date_of_death` never visible in the claim projection — "which dates does the system actually hold?"
10. **Two assessors edit one claim; an edit vanishes.** CT-BL-05: without `If-Match` the last write silently wins; UAT discovers it before the vendor does.
11. **Security sign-off stalls.** CT-LOCAL-01..04 (P1): read-only escalation, fee-setting fallback, same-tenant BOLA, SSRF — found by any competent pilot pentest; rollout freezes.
12. **IT security blocks the browser story.** CT-LOCAL-06: access+refresh tokens in JS-readable localStorage.
13. **Content-disarm requirement blocks uploads.** CT-LOCAL-07: active-PDF markers and `.pdf.exe` accepted and re-served — email-gateway-grade AV is a procurement gate.
14. **Count confusion in the boardroom.** CT-BL-08: docs promise a 22-claim book with "Green 1"; the pilot pack shows 2 RED / 18 not_assessed / 0 green — the demo story and the pilot reality visibly disagree.
15. **Scale promise can't be demonstrated.** S1 (100k rows) is Not Verifiable on the local rig and blocked by HTTP caps — the look-back pitch, the thing "Lawrence buys first", cannot be shown at contract size in a pilot environment.

### Top 5 fixes before onboarding Pilot #1

1. **One ledger of record:** render `/api/v1/savings-ledger` on the savings screen (or feed `ledger_entries` from it) so every card reconciles to visible rows (CT-BL-01).
2. **Make the fee stage reachable:** provision a second finance approver per org (or a documented service-account approver policy) and rehearse propose→confirm→statement→fee invoice in onboarding (CT-BL-03).
3. **Calibrate H-01 and the mapping wizard:** downgrade shared-account RED to amber/lead when household linkage is absent, show the innocent explanation on the light card, and map premium/waiting-period/debit columns before day 1 (CT-BL-02 + §4 gap).
4. **Close the silent-write gaps:** enforce `If-Match` on PATCH, align API/ingest date validation (reject future DOD), project `date_of_death`, and render cent-exact money on cards (CT-BL-05/06/07).
5. **Ship the pending state + webhook setup runbook:** represent pending verification on claims (TC-015) and document the webhook-secret step at the point of the 503 (CT-BL-04/08).

## 11. Limitations

- Webhook redelivery was verified at engine level only; the rig has no webhook secret configured, so the live guard path was honestly refused (503). No production/external service was contacted.
- Statement totals with confirmed entries were verified at engine level (two approvers) because the live rig cannot confirm entries (CT-BL-03). The engine and HTTP layer share the same module.
- S1/S2/S3 scale and recall targets, and live-model grounding (TC-025), are Not Verifiable/BLOCKED on this rig; nothing was simulated to fake them.
- Browser UI rendering was verified at source level (`formatZar`/`formatZarExact` call sites); no full browser matrix was run in this phase.
- Idempotency replay caches are process-local; restart durability was not tested.
- All data synthetic; no live audit organisation, Render deployment, or real insurer data touched. No app code, protected file, or fixture source changed.

---

# Addendum — Parallel Prompt re-run (2026-12-26, merged from origin/main #151)

# Business logic, financial integrity & contradictions: Prompt 2

**Date:** 2026-12-26 · **Code:** `main` at `7ba80b9` · **Mode:** report-only — no application code changed.
**Method:** pure-function edge probes against current source + an in-process harness driving the real `workspaceApiRoutes` with signed tokens for two tenants (`ten_P2A`, `ten_P2B`), reusing the `qa/phase2/` equivalents and the Phase 2 BL register as the retest baseline (prior report preserved in `reports/prior-79230e0/business_logic_results.md`). The attached fixture pack was again absent from the workspace; repo equivalents used. Disposable only — no production, no external calls (the engine is pure functions; no Home Affairs/bank lookups were made or claimed).

## Summary

| Area | Verdict |
|---|---|
| Duplicate submission / Idempotency-Key / double-clicks / repeated webhooks | **PASS** (all four) |
| F-14 concurrent overwrite | **REPRODUCED** — exact mechanism + fix spec below (P2, still open) |
| States stay distinct (`pending`/`unavailable`/`missing`/`conflicting`/`verified`/`rejected`) | **PASS** in API/check layer, one P4 nit |
| Duplicate invoice = lead, not fraud; parlour scheme payouts not falsely Red | PASS on wording; **one P3** (payment hold can fire on legitimate cessions) |
| Statutory/date edges (SA ID, future death, SAST, suicide cap, continuity, employer G/H, beneficiary≠executorship) | **PASS** (6/6 areas) |
| Money zero-double-counting | **PASS in cents ledger**; **one P3** — whole-rand display vs cents (`R 118 462,50` shows as `R 118 463`) |
| Contradiction & false-confidence audit | 2 structural items open (F-20 screen/ledger split; formatZar), several historical ones confirmed fixed |

## 1. Duplicates, idempotency, double-clicks, webhooks

| Probe | Expected | Observed | Result |
|---|---|---|---|
| BL-IDM-01 Same `Idempotency-Key` + same body, claims create ×2 | one claim, replay returns it | `201 clm_00000001`, replay `201` same id, stored count 1 | PASS |
| BL-IDM-02 Same key, **different** body | 409 | `409 IDEMPOTENCY_CONFLICT` | PASS (F-05 fix confirmed live-flavoured) |
| BL-IDM-03 Same key, **different tenant** | separate claims | Tenant B `201 clm_00000003`, distinct from A's | PASS (SEC-TENANT-08a/F-05 confirmed) |
| BL-IDM-04 Double-click: savings POST with **no key**, twice | refused, nothing created | `400 IDEMPOTENCY_KEY_REQUIRED` both times | PASS (fail-closed) |
| BL-IDM-04b Double-click with fresh keys (debug retest) | second refused as duplicate | `409 DUPLICATE_SAVING` | PASS (F-07 confirmed) |
| BL-IDM-05 Statement after 1 confirmed saving (BL-13 retest) | counted once | totals `gross 1_850_000, fee 277_500, entries 1` | PASS (was double-counted pre-F-07) |
| BL-WH-01 Webhook replay guard (`checkWebhookFreshness`, `server/insurerIntake.ts:54`) | fresh ok; replay refused; stale refused; headerless refused | fresh `null`, replay `409 WEBHOOK_REPLAYED`, 6-min-old `401 WEBHOOK_STALE`, missing `400 WEBHOOK_REPLAY_HEADERS` | PASS — a repeated webhook is never processed twice |
| Ingest duplicate rows (BL-ING-02) | flagged, not silently double-used | report `duplicate_rows_retained: 1`; queue-level dedupe was PASS in Phase 2 (BL-01: re-upload stored 0, skipped 10) and is unchanged code | PASS (report transparency retested; live re-upload not re-run) |

## 2. F-14 — concurrent-update overwrite: exact reproduction and fix spec

**Repro (this run, `ten_P2A` claim `clm_00000004`):**
1. Create claim → `version: 1`, `owner_id: null`.
2. `PATCH {owner_id: "usr_p2_one"}` → 200, version → 2.
3. `PATCH {owner_id: "usr_p2_two"}` → **200**, version → 3. (A third PATCH carrying the stale `version: 1` → also **200**, version → 4.)
4. Final state: `owner_id = usr_p2_two` (last writer wins). The intermediate value is overwritten with no signal to either writer.

**What the server already does:** increments `version` on every PATCH; the audit trail records `{"owner_id": {"from": null, "to": "usr_p2_one"}}` with the new version (Phase 2's "audit has no old/new values" is fixed). Unknown PATCH fields are rejected (`400 VALIDATION_ERROR … Editable fields: owner_id, agent_id, channel`).

**The gap:** `version` is written but never *checked*. A client holding version 1 can overwrite version 3 silently.

**Fix spec (for the fix step — not applied):**
- PATCH accepts an optional `version` precondition. If supplied and ≠ current version → `409 VERSION_CONFLICT` returning the current version + `owner_id`/updated fields so the client can re-read and re-apply. If absent → current behaviour (back-compat), but the web client should always send it.
- Regression test: PATCH v1 → 200 (now v2); replay PATCH with v1 → 409; PATCH with v2 → 200.
- Severity stays **P2**: silent data loss between two staff members, mitigated only by the audit trail after the fact.

## 3. Evidence states stay distinct

Mapped to the check layer (`src/lib/engine/checkResult.ts`: `lead | clear | gap | not_applicable`; API checks `status/result` pairs):

| Probe | Observed | Result |
|---|---|---|
| BL-F13-01 Documents check, funeral claim with **no** documents (required: `death_certificate`, `claimant_id`) | `documents / failed / documents_missing`, missing list named | **PASS — F-13 FIXED** (was `passed` with docs missing) |
| Identity/death/beneficiary/fraud stand-ins on empty claim | `data_gap/not_run` etc.; **none** report `passed` | PASS (BL-05 confirmed) |
| BL-SAID-02 Conflicting data (SA ID birth date ≠ supplied DOB) | stays a visible `ID1 lead` naming the mismatch; never silently cleared | PASS (conflicting stays conflicted) |
| BL-STATE-01 All-null estate facts | zero `lead` statuses — unavailable never turns adverse | PASS, with P4 nit below |
| Fresh claim scores | `fraud_risk_score / duplicate_risk_score / evidence_strength_score = null` | PASS — unknown is null, never a fabricated 0 |

**P4 nit (NEW-P2-03):** `estateChecks` E5/E6 return `clear` (not `gap`) when fields are `undefined` rather than `null`, because the guards test `=== null` (`src/lib/engine/estateRules.ts:95`). Production fact-builders pass nulls, so this is robustness, not a live false-confidence: change guards to `== null` when next touched.

`pending`/`verified`/`rejected` as *document* states (TC-015/016) remain **not representable** on v1 documents — unchanged from Phase 2, recorded honestly rather than forced.

## 4. Duplicate invoice & parlour scheme payouts

| Probe | Observed | Result |
|---|---|---|
| BL-INV-01 Same parlour invoice `INV-P2-01` on two claims (A001-style + A009-style) | Rule `m` lead: *"One parlour invoice on claims for 2 different people"*, refs joined; the word "fraud" appears nowhere in the lead | PASS — flagged as a lead for a person, not called fraud (F-18 confirmed fixed) |
| BL-PARL-01 Legitimate cessions: 5 claims, one parlour, one cession bank account | Rule `d` lead fires **with `hold=true`** (same bank account ≥3 households); no fraud wording | **REVIEW (P3, NEW-P2-02)** — wording is safe, but a payment *hold* recommendation can land on lawful parlour scheme payouts. Fix direction: when the shared account is the parlour's own (payee = funeral_parlour party on those claims), downgrade hold→lead or exclude; keep the lead visible. |

## 5. Statutory & date edges — all PASS

| Area | Probe | Observed |
|---|---|---|
| SA ID (BL-SAID-01) | Luhn-valid generated IDs (M `8001015009087`, F `9002154999087`); flipped check digit; month-13 ID; internal ref | DOB/gender/citizenship parsed correctly (`1980-01-01` M, `1990-02-15` F); flipped digit `checksum_ok=false`; impossible date → `birth_date: null`; `SYN-INS-0001` → null (never judged as an ID). Century picked by `onOrBefore` so 2025 beats 2125 |
| Future `date_of_death` (BL-ING-01) | ingest row dated 2027-01-15 (today in-run: 2026-12-26) | Excluded from rows; `report.rejected_rows: [{source_row: 2, claim_ref: "FUT-001", reason: "Date of death 2027-01-15 is in the future…"}]`, `rows_rejected: 1` |
| SAST timers (BL-TIME-01/02/03) | holidays, business-day adds, PPR timer, midnight rollover | 25 Dec + 16 Dec are holidays; `24 Dec 2026 +1bd → Mon 28 Dec`; leap `28 Feb 2024 +1bd → 29 Feb 2024`; month-end `30 Jan 2026 +1bd → 2 Feb 2026`; Saturday not a business day; deadline lands on a business day (29 Dec), breach flags only after it passes, dispute notice suppresses the initial breach; `22:30Z → "02 Jan 2026, 00:30 SAST"`; exactly-at-deadline reads "Due", not "Overdue" |
| Suicide cap PPR 2A.7.2 (BL-SUI-01) | `effectiveSuicideExclusionDays` (`deceasedIdentityRules.ts:109`) | Funeral wording 730d → **365d, overCap=true**; life 730d → 730d unchanged; microinsurance 365d clean; null stays null |
| Continuity waiver `<31d` (BL-CONT-01) | gap 31 / 32 / unverified / missing end / end-after-inception / gap 0 | only gap 0–31 **with** verified flag waives; everything else false. Missing data never waives |
| Employer G/H (BL-EMP-01) | A9 on retail vs group (`applicationRules.ts:100`) | Retail → `not_applicable` ("never counted as missing"); group without sections → lead |
| Beneficiary ≠ executorship (BL-EST-01/02) | E12/E5 (`estateRules.ts:93-137`) | Direct nominated-beneficiary payout → E12 `not_applicable`, *"Letters of Executorship are not required"*; executor claiming a beneficiary's benefit → E5 lead |

## 6. Money: zero double-counting, and the `formatZar` flag

**Ledger arithmetic (cents-exact, BL-MONEY-02):** Class A `R 789 750` gross → creditable R789,750, fee `11_846_250` cents = **R118 462,50 exact**; Class B → credited 50% (R394 875), fee 15% of credited (R59 231,25); Class C → credited 0, fee 0; `protected` kind → full credit, fee 0. Kinds are mutually exclusive per entry (one saving cannot be both `protected` and `saved`), `Estimated` (triage's capped expected recovery) is a separate surface never summed into ledger totals, and statement totals counted the confirmed saving **once** (BL-IDM-05). The locked demo figures reconcile: R789,750 × 15% = R118,462.50; net R518,375 = credited − fee − review/legal costs (Step 8 definitions).

**⚠ NEW-P2-01 (P3) — whole-rand display vs cents ledger.** `formatZar` (`src/utils/format.ts:7`) does `Math.round(amount)`: `formatZar(118462.50) = "R 118 463"`, `formatZar(118462.49) = "R 118 462"`. Every fee/saving shown through `formatZar` (savings screens, `ChecksLab` totals, `ReportsView`) can therefore differ from the cents ledger by up to R0.50 per line — and the headline pilot fee displays as **R118,463 while the ledger says R118,462.50**. Lines rounded independently may also fail to sum to the displayed total. Fix direction: a cents-exact formatter (`R 118 462,50`) for money screens/statements, or an explicit "rounded" footnote applied consistently. Display-only; no money is miscalculated.

## 7. Contradiction & false-confidence audit (UI / API / DB / exports / READMEs)

| # | Contradiction checked | Verdict |
|---|---|---|
| C-1 | Documents check green while required docs missing (F-13) | **FIXED** — `failed/documents_missing` with the missing list (BL-F13-01) |
| C-2 | Read-only role runs checks / fabricated score 0 (F-12/BL-07) | **FIXED** (Prompt 1: 403; scores `null` on fresh claim this run) |
| C-3 | Unknown claim ref shows `in_lane` (F-22) | **FIXED (code-verified)** — `server/collisionRules.ts:239` returns `lane: 'not_assessed'` when the ref is not in the book; live route needs the DB store |
| C-4 | Savings **screen** vs savings **ledger API** (F-20) | **STILL SPLIT (P2, unverified live)** — `SavingsLedgerView` summarises the client engine ledger from app state (`summarizeLedger`, `src/components/SavingsLedgerView.tsx:14`); it does not read `GET /v1/savings-ledger`. API side is now correct (deduped, maker-checker, statement-once), but whether a confirmed saving appears on the screen was **not** retested (no browser in sandbox). Treat F-20 as open until a UI retest or wiring fix |
| C-5 | Displayed fee (whole rand) vs ledger fee (cents) | NEW-P2-01 above |
| C-6 | Public wording promising "fully verified" | Clean — no `fully verified` string in `src/`; checks speak of missing documents plainly |
| C-7 | README/docs promises vs behaviour | No root README exists; no contradictory promise surface found in-repo (`docs/` claim-level wording spot-checked via code strings). The two real contradictions are C-4/C-5 |
| C-8 | Exports vs screens | Statement/board-pack totals are computed in cents server-side (`server/savingsLedger.ts:42`) and counted once (BL-IDM-05); any export rendered through `formatZar` inherits C-5's rounding |

## Top 5 real pre-pilot fixes (owner's list — nothing applied in this run)

1. **F-14 (P2)** — version-precondition PATCH: `409 VERSION_CONFLICT` on stale write (spec §2). Server already tracks `version` and audits from→to; the check is the missing piece.
2. **F-20 (P2)** — confirm with a UI retest, then wire the Savings ledger screen to the workspace savings-ledger API (one ledger, not two).
3. **NEW-P2-01 (P3)** — cents-exact money display (`R 118 462,50`) on financial screens/fee totals, or a consistent rounding footnote.
4. **NEW-P2-02 (P3)** — rule `d`: don't recommend a payment hold when the shared account is the funeral parlour's own cession account (keep the lead, drop the hold).
5. **Prompt 1 P3 bundle (one hardening PR)** — NEW-01 fail-closed kill-switch factory; NEW-02 double-extension filename cleaning; NEW-03 flag active-content PDFs; `npm audit` jsdom/fabric chain upgrade. (NEW-P2-03 `== null` guard nit can ride along.)

**Not retested (honest):** live browser screens (no Chromium in sandbox) incl. F-20's visual half; live store-file re-upload dedupe (PASS stands from Phase 2, code unchanged); DB-store lane endpoint live (F-22 code-verified); `Estimated` surfacing on RecoveryDesk UI (API/locked figures only).

*Evidence: probe output `/tmp/p2/probe-results.json` (25 probes) from this run; scratch files removed from the repo after execution. Register updated in `defect_register.csv`.*

---

## Addendum — Prompt 3, 2026-12-26 (TC-001 journey, TC-025 grounding)

### TC-001 happy-path journey — PASS with one P4 gap

Live journey on the `711ed07` tree with synthetic handler/investigator/assessor users (evidence: `reports/p3_probe_results.json`, probes TC-001-a…e):

1. Handler creates claim → 201.
2. Handler adds note → 201 (stored on the claim).
3. Two documents registered → 201/201; clock starts (`clock=running`).
4. Investigator pauses clock for investigation → 200, `clock=paused`.
5. Audit trail → 200, 5 entries, every entry carrying actor + timestamp: `claim.created`, `claim.document_added` ×2, `claim.clock_started`, `claim.clock_paused`.

**Gap (NEW-P3-01, P4):** the note in step 2 leaves **no audit entry**. The notes handler (`POST /claims/:claimId/notes`, `server/workspaceApi.ts`) stores the note without calling `audit()`, unlike create/documents/clock/pause. The note itself is retrievable on the claim, so this is an accountability gap, not data loss.

### TC-025 AI evidence grounding — PASS

A duplicate pair (same policy, deceased, claimant, amount, consent) run through `POST /claims/:id/checks` produced a real indicator on the second claim:

```json
{"indicator_id":"ind_00000006","rule_id":"DUP-01","severity":"high","status":"open",
 "summary":"A possible duplicate signal needs human review. No action has been taken on the claim."}
```

Every surfaced indicator carries its `rule_id` and a plain-language `summary`; no ungrounded score was presented as fact (checks that cannot run return `data_gap` with a reason, never a fabricated 0).

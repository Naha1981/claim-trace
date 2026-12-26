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

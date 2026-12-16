# Business-logic results

These tests check the brief's business rules:
- Evidence states stay distinct.
- No double-counted savings.
- Estimated, assisted, verified and recovered amounts stay separate.
- Idempotency.
- Unavailable is never treated as negative.
- No fabricated scores.

Scripts: `qa/phase2/bizlogic.mjs`, `collision.mjs`, `extra.mjs`, `tc012.mjs`, plus ad-hoc probes `/tmp/p2bl2.mjs` and `/tmp/p2c45.mjs`, whose output is quoted below. Evidence: `qa/phase2/evidence/bizlogic.json`, `collision.json`, `extra.json`, `tc012.json`.

**Script errors corrected.** Four `bizlogic.mjs` verdicts were wrong because of mistakes in my test script. They were re-checked by hand, and the corrected verdicts are below. The original JSON is kept unedited, so the change is visible.
- **BL-04:** the script picked a claim whose required list was empty, so its PASS did not test the rule.
- **BL-08:** it read an undefined scenario name.
- **BL-15:** this one is limited by the data, not the script.

| ID | Rule | Expected | Observed | Result |
|---|---|---|---|---|
| BL-01 (TC-011) | Uploading the same 10 claims again | nothing added | 200, stored=0, skipped=10, "Already in your queue. Not added twice." | PASS |
| BL-02 (TC-011) | Same Idempotency-Key twice, same body | one claim | first 201 `clm_0000003w`, replay 201 same id, 1 stored | PASS |
| BL-03 | Same key, different body | 409 | 201 replay of the first reply | **FAIL**. Root cause is F-05: the shared maps and telco cache answers before the claims router's own (correct) check. |
| SEC-TENANT-08a | Same key, different tenant | separate claims | Beta received Alpha's reply; Beta's claim not created | **FAIL F-05 (P1)** |
| BL-04 (TC-013) | "documents" check with required documents missing | failed | Corrected by hand: funeral claim `clm_00000045` with only `claim_form` (required: `death_certificate`, `claimant_id`). Check returned `passed / documents_present`; the same claim's clock says `waiting_documents`. | **FAIL F-13 (P2)** |
| BL-05 (TC-014) | Identity, death, beneficiary and fraud stand-ins never report "passed" | data_gap or simulated | identity=`data_gap/not_run`; death, beneficiary and fraud = `simulated/not_run` | PASS |
| TC-014 (collision rules) | Missing columns are not treated as "clear" | rule skipped with reason | Rules a, b, c: `state: skipped`, e.g. "This file has no ID number of the deceased." | PASS |
| BL-17 | Unknown claim ref in the network view | not found or not assessed | `lane: in_lane`, `hold_reasons: []` for a ref that is not in the book | **FAIL F-22 (P3)** |
| BL-06 | No fraud or evidence-strength score unless an engine computed one | null | 10 of 10 null | PASS |
| BL-07 | Read-only user runs a duplicate check | 403; score stays null | 200; `duplicate_risk_score` null → 0 | **FAIL F-12 (P2)**: a write by a read-only role, and a fabricated 0 |
| BL-08 / TC-029 | Repeated provider invoice (CLM-A001 + CLM-A009, `SYN_INVOICE_ALPHA_DUPLICATE_01`) | candidate surfaced for human review, not called fraud | Corrected by hand via `collision.mjs`: invoice uploaded in an `Invoice Number` column; rules ran; **no lead** joins A001 and A009. No claim-side duplicate-invoice rule exists (only for historical payment ledgers). No "fraud" wording anywhere in leads. | **FAIL F-18 (P2)** |
| BL-09 | Fee on a proposed saving | 15% | R18,500 credited → R2,775 fee | RECORDED (matches the stated 15%) |
| BL-10 (TC-017) | Same saving booked twice (different description) | 409 | 201 twice | **FAIL F-07 (P1)** |
| BL-11 | Proposer confirms own saving | refused | 200 confirmed | **FAIL F-06 (P1)** |
| BL-12 | Confirming the same entry twice | no double | 200, still one confirmed entry | PASS |
| BL-13 (TC-017) | Statement totals | one saving counted once | 2026-12 statement: 2 entries, R37,000 gross, R5,550 fee (should be R18,500 and R2,775) | **FAIL** (same root cause as F-07) |
| BL-14 | Uploads alone add nothing to the value ledger | 0 | `ledger_entries=0` | PASS |
| BL-15 | Traffic light matches the fixture's expected outcome (12 ELEVATED, 6 REVIEW_REQUIRED, 2 LOW) | per fixture | All 10 Alpha queue claims `not_assessed` ("information incomplete"), because premium and debit history, waiting period and change dates have no claims-file column (see fixture_mapping.md §4). Never shown as green. | **NOT TESTED** for accuracy; "unavailable is not green" PASS |
| BL-16 | Re-running the assessment | idempotent | 200, added=0, idempotent=true | PASS |
| BL-SAV-01 (TC-017) | Savings screen agrees with the savings ledger | same totals | Screen: R0 in every state. API ledger: 2 confirmed entries. | **FAIL F-20 (P2)** |
| TC-012 | Concurrent conflicting edits | explicit conflict | both 200; last write wins; audit has no old or new values | **FAIL F-14 (P2)** |

## Evidence-state rules (TC-013 to TC-016)

| TC | Result | Note |
|---|---|---|
| TC-013 missing documents → "fully verified" | **FAIL (F-13)** | The product has no "fully verified" claim status to abuse, which is good. But the documents check gives a green "passed" with required documents missing. |
| TC-014 unavailable is not negative | **PASS** (with the P3 exception F-22) | Stand-ins say `simulated` or `data_gap`; missing columns make rules `skipped`; incomplete claims are "not fully assessed", "this is not a green light". |
| TC-015 pending stays distinct | **NOT TESTED (UNMAPPED)** | v1 documents carry no verification state. The fixture's `pending`, `supplied_unverified` and `conflicting` cannot be represented (fixture_mapping.md §5). |
| TC-016 conflicting dates | **NOT TESTED (UNMAPPED)** | Same reason. No conflict view was found for v1 documents. |

## Money kept separate (TC-017)

- **Separation holds:** the Savings ledger screen keeps six separate states, and never mixes them:
  1. Potentially protected.
  2. Human-confirmed protected.
  3. Recovery initiated.
  4. Cash received.
  5. Bank reconciled.
  6. Fees settled (labelled "a cost, never a saving").
- **Still broken:**
  - the same saving can be counted twice (F-07);
  - the screen does not show the API ledger's confirmed savings (F-20);
  - the "dual sign-off" it promises is not enforced (F-06).

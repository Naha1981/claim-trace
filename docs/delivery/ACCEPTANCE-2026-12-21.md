# ClaimTrace — real-use click-by-click acceptance test ("no simulations" pass)

## 1. What was tested, and when

| | |
|---|---|
| Build | `main` at **`79f3bc7`** (Merge PR #121), which includes PR #119 (Daily Triage fixes) |
| Where | A **production build** (`npm start`) run in the sandbox with the live site's settings from `render.yaml`: `NODE_ENV=production`, `CLAIMTRACE_DATA_MODE=synthetic`, `CLAIMTRACE_MODEL_MODE=rules_only`, `NAHASHIELD_LOGIN=on`. The live Render URL can't be reached from this sandbox, so the live site matches this only after a Manual Deploy of `79f3bc7`. |
| When | 21 Dec 2026, 09:40–09:57 UTC (sandbox clock) |
| Browser | Headless Chromium at 1440×900, tablet 820×1180 and mobile 390×844 |
| Test data | `acceptance-21dec/AT-fictional-claims.csv`: 12 fictional claims and one sample PDF from `public/samples`. The one ID number (AT-009) deliberately **fails** the check digit. No real people. |
| Organisations | Org A "TestInsurer A Evaluation" (creator, plus a claims manager and a second insurer admin added in Settings) and Org B "TestInsurer B Evaluation". Both were deleted afterwards (`.data` removed). |

**Context for every result:** the live site runs in fictional-data-only mode by design (`render.yaml`). That means:
- every organisation, including a newly signed-up one, shows the banner "SYNTHETIC DATA · no real people". That banner is honest;
- AI is off (rules only).

A true "real insurer data" mode (with a database, a South African host and the release gate lifted) is not what the live site runs.

## 2. Summary table

| Stage | Step | Result | Exact observed behaviour | HTTP / screenshot |
|---|---|---|---|---|
| 0 | 1 | PASS | Sign-up landed signed in as `insurer_admin` with the extra `routing_viewer` grant (view only). Settings lists users and roles, and the creator can add users. With the default grant, the server reports `record_payment: false`. | `s0-A-landing.png` |
| 0 | 1b | **FAIL (P0)** | The creator changed **their own** role to `finance` (`POST /api/v1/auth/users/usr_00000002/role` → 200). After signing in again the server reports `record_payment: true`. One person can give themselves payout recording, with no second approver. | HTTP 200, then 200 |
| 0 | 2 | PASS | The new organisation's queue says "No claims in your queue yet" and shows "Import a claims file". No `POL-SYN`, `SYN-CLM`, R 518 375, R 572 000 or R 117 000 anywhere. The empty queue does offer a "SAMPLE DATA · Load the sample book" button (opt-in). | `s0-A-landing.png` |
| 1 | 3 | PASS | 12 rows read and 12 added, 0 skipped. Every row has its own result line. Columns read are listed, and `beneficiary_type`, `approved_by` and `notes` are listed as "Not used". Payment status is "unknown", not assumed. | `s1-after-add.png` |
| 1 | 4 | **FAIL** | There is **no column-mapping review or confirm step before import**. The mapping only appears after the claims have been added. | — |
| 1 | 5 | PASS | After F5 all 12 claims are still in Org A. | — |
| 1 | 6 | PARTIAL | The PDF was sealed to AT-003 as EVD-0001. The stored file SHA-256 `c6cdd7f8…0dbdfd` matches the local hash exactly, and it survives F5, with "Download verified original" offered. **No text extraction (OCR) result and no preview** were shown. The sealed file is **not linked** to the claim's evidence drawer, where the workspace still says "0 evidence items". | — |
| 2 | 7 | PASS, with 2 defects | The 4 cards run RED 6 / R 126 000 → AMBER 0 → GREEN 2 / R 51 000 → NOT FULLY ASSESSED 4 / R 91 000. That is 12 claims and R 268 000, matching the CSV exactly. All four tiles are above the fold. At risk is R 126 000 (6 of 12), and the net formula is shown with nothing in red reading "Not shown". The agents section is hidden in this organisation, and Watchful Eye is not built. **Defects:** (a) "Needs your OK — 12 waiting" includes the 2 GREEN claims, marked "Urgent"; (b) RED rows AT-002 and AT-005 say "No indicator on its own fields". | `s2-triage-fold.png` |
| 3 | 8 | PARTIAL | Each card opens exactly its claims: Red AT-002 to AT-007, Green AT-001 and AT-009, Not fully assessed AT-008 and AT-010 to AT-012. The route is shown as real text, never "NOT SHOWN FOR YOUR ROLE". **Missing columns:** row number, insured name, claim type, date of death / date received, payment status, outstanding checks. **No search or filter** on the filtered list. The deadline reads **22 Dec** here but "Due 23 Dec 2026" in the claims queue and on Home. | `s3-red-list.png` |
| 3 | 9 | **FAIL** | The case workspace (`/case-workspace?claim=AT-003`) has 4 tabs and 8 sub-sections, not the 16 sections. On this **Red** claim it shows "Rule hits: **0 of 6 sample rules**". It shows "Inception to death **999 days**" (real: 2,345) and "Death to registration **0 days**" (real: 3). It is labelled "Synthetic example", "Data provenance: Synthetic sample" and status "UPLOADED_SAMPLE", and says "Reviewing as **Head of Forensics**" to an insurer admin. The Evidence tab lists **sample documents that were never uploaded** ("Death notification … SYN-DOC-003 (sample)", "Claim form … Source: sample intake"). The identity tab is honest: 7 sources, all "Not checked". The evidence **report** page (`/claim-report`) is correct. | `s5-workspace.png`, `s3-red-report.png` |
| 4 | 10 | PARTIAL | The finding panel shows: title, colour, rule H-01 v1, inputs fingerprint, why it matters, innocent explanation, what clears it, next step, the masked value (•••• 7001), provenance "Insurer record" with time, and "Simulated, not verified" for AVS-R. **Missing:** the status pill vocabulary (PASS / MISMATCH / REVIEW / MISSING / NOT CHECKED / UNAVAILABLE) and an evidence-strength tag on the finding. Rules that did **not** fire are labelled "(found, not counted)". | — |
| 4 | 11 | PARTIAL | "Open supporting evidence" opens the drawer: the source record, masked account, "No bank statement file is on record…", verification results with honest "Unavailable", people & providers, forensics ("No document check has run"), and an audit trail of 5 rows. It **does not** open the uploaded original file, and **no manual-verification upload path** (DHA / bank / court reference and date) was found. | — |
| 4 | 12 | PASS | The cross-claim link AT-004 opens `/claim-report?claim=AT-004`, and Back returns to AT-003. On the report page, "Other policies involved: ATPOL-004, ATPOL-005" is plain text, not links. | — |
| 5 | 13 | **FAIL** | The creator is correctly view-only. The claims manager recorded "keep investigating" with the note "Test escalation note 123…", receipt `DEC-7afc8b03…`, and it **persists after F5**. **But:** (a) the audit row says the actor was **`head_of_forensics`**, not `claims_manager`, and a page view by the insurer admin is logged as **`finance_cfo`**: the role is not recorded verbatim (cause: `getActorContext` in `server.ts` `/api/decisions`); (b) the Red review table still shows AT-003 "Awaiting review" — the decision is not linked to the routing review. **Export:** "Print or save as PDF" gives 3 pages matching the screen, with no "SYNTHETIC ONLY" stamp (PASS). | `s6-audit.png`, `s5-report-AT-009.pdf` |
| 6 | 14 | BLOCKED | The file produced **0 Amber** claims, so there was no Amber claim to open. | — |
| 6 | 15 | PASS | AT-008 is NOT FULLY ASSESSED: "No document was supplied with this claim, so the document check could not run … this is not a green light". It was not forced to Green. | — |
| 6 | 16 | **FAIL** | The GREEN AT-001 pass report lists all 12 checks and says AVS-R is "simulated, not verified" and the document check "not performed" (honest). **But:** (a) **the parlour scheme control AT-006/AT-007 went RED** (H-01) because there is no way to mark a verified parlour beneficiary, and the `beneficiary_type` column is ignored; (b) **AT-009, with an invalid ID check digit and a gender mismatch, went GREEN**, because imported claims get no SA ID check; (c) **5 checks show "Done, no flag" without running** (see list 3, item 2); (d) the Green report says "every required check ran" while the document check was "not performed"; (e) **the assessor pattern** (AT-010 to AT-012, all `assessor_test_1`) is not detected, because `approved_by` is ignored and there is no internal-audit check. | `s3-red-report.png` |
| 7 | 17 | BLOCKED | `GET /api/assistant/proposals` returns 200 with 0 proposals. Asking the assistant returns **503 "The Assistant is switched off by an administrator"** (honest, no fake bot reply). With no proposal there was nothing to Skip. No 401 was seen. | 200 / 503 |
| 8 | 18 | PASS | Recovery shows R 0 everywhere and no invented cases. | — |
| 8 | 19 | **FAIL (not built)** | The savings ledger shows 6 states, all R 0, with nothing invented. **There are no Class A/B/C columns and no 15% fee.** The browser also got **HTTP 403 on `/api/v1/savings-ledger`** for the insurer admin, yet the page shows R 0 instead of "not permitted for your role". | HTTP 403 |
| 8 | 20 | **FAIL (not built)** | There is no billing or usage-metering screen. `/finance` is an invoice-draft workbench marked "Sample records only". | — |
| 9 | 21 | PASS | The second `insurer_admin` has no extra grants and sees "NOT SHOWN FOR YOUR ROLE" in the claims queue. It does not inherit the creator's route view. | — |
| 9 | 22 | PASS | Org B starts empty. 11 screens checked (Home, queue, Needs your OK, vault, recovery, savings, compliance, settings, plus 3 direct links to AT-003) showed no Org A data. The API returns **404** for `claims/AT-003` and its H-01 evidence, and the screens say "Claim not available". | HTTP 404 |
| 10 | 23 | PASS | Tablet: no sideways overflow on Home, report or workspace. Mobile: no page overflow, the cards are readable, and the bottom navigation works. The top tab strip scrolls sideways without a visible cue. | `s10-mobile-triage.png` |

## 3. SIMULATIONS OR HARDCODED DATA FOUND (inside a newly signed-up organisation)

1. **Placeholder facts on every imported claim:** "Inception to death 999 days" and "Death to registration 0 days". These are hardcoded in `server/uploadStore.ts` (`rowsToRecords`) and shown in the case workspace and in the Needs your OK timeline.
2. **Checks reported as run that never ran (imported claims).** In `src/lib/engine/routing/scenarios.ts` (`factsFromPreview`) plus the upload defaults:
   - S-02 word of mouth: "no" when the informant is blank;
   - S-04 unusual registration office: always "no";
   - S-05 shared doctor: "no" when the doctor is blank;
   - S-06 agent pattern: always "no";
   - S-07 living-person signal: always "no".

   All five show as **"Done, no flag"** in Green pass reports.
3. **Sample documents in a real claim's workspace:**
   - "Death notification … Reference SYN-DOC-003 (sample)";
   - "Claim form … Source: sample intake";
   - "Bank detail record … simulated verification response".
4. **Sample labels on real claims:**
   - "Synthetic example", "Data provenance: Synthetic sample", "UPLOADED_SAMPLE";
   - "Rule hits 0 of 6 sample rules";
   - "Reviewing as Head of Forensics";
   - Needs your OK: "SYNTHETIC SAMPLE" and "A deterministic sample rule flagged this claim";
   - the claim selector is labelled "Choose sample claim" / "Choose sample case", with "Sample indicators only." under a real claim.
5. **SIM swap & RICA screen:** a built-in sample case "CLM-2026-0008 · 100/100 Critical · URGENT HUMAN REVIEW · a payment hold is proposed", labelled SAMPLE.
6. **Network screen:** "SAMPLE RESEARCH PREVIEW", 32 fictional `SYN-` entities, instead of Org A's own links (AT-003/004/005 share an account).
7. **Document forensics:** opens with a preloaded "edited sample" pack: "4 things in this pack do not agree".
8. **Evidence vault:** a "Simulate Tamper Attack" button.
9. **Intake:** example connectors "Harbour Mutual / Summit Life / Any insurer — Proven on mock feed", each with a "Pull claims" button. They are labelled mock. The server blocks the test feed only when the host is in insurer-data mode.
10. **Bank check (AVS-R):** a simulator. It is labelled "Simulated, not verified" everywhere and never counted. This is honest but is still a simulation in the workspace.
11. **Nothing pretended to be live.** No DHA, AVS-R, SIM/RICA, HPCSA or court check returned "Verified" or "Match". The identity tab shows all 7 sources as "Not checked", and AI is honestly off.

## 4. TOP 5 FIXES NEEDED (ranked)

1. **P0 Security / separation of duties.** An admin can change their own role (or anyone's) into a payment role with no second approver. Block self-role changes, and require a second admin for `finance` / `claims_manager` grants. Endpoint: `POST /api/v1/auth/users/:id/role`.
2. **P0/P1 Audit integrity.**
   - Decision and view audit rows must record the signed-in account's **real role and user**: `claims_manager` and its user ID, not `head_of_forensics` or `finance_cfo`.
   - A decision recorded in Needs your OK must update the Red review row, which still says "Awaiting review".
3. **P1 Honesty on imported claims.**
   - Remove the 999/0-day placeholders.
   - Report S-02, S-04, S-05, S-06 and S-07 as "Not checked — the file had no column for this" instead of "Done, no flag".
   - Fix the Green wording "every required check ran".

   ⚠ Some imported claims may move from GREEN to NOT FULLY ASSESSED. That changes lights, which needs **owner sign-off** under Lawrence's rule that lights, rules and counts stay unchanged.
4. **P1 Broken flow in the case workspace.** For imported claims:
   - show the real rule hits (H-01 / H-02), the real dates and the real role;
   - remove the sample documents and labels;
   - link evidence sealed in the vault to the claim and its finding drawer.

   The evidence **report** is already right; the workspace contradicts it.
5. **P1 Rule coverage the insurer asked for.** These are engine changes and need owner sign-off:
   - the funeral-parlour beneficiary safeguard (read `beneficiary_type` or a verified parlour relationship) so scheme payouts are not Red;
   - an SA ID check-digit / date-of-birth / gender check on import;
   - an internal-audit check for one assessor approving incomplete claims (`approved_by`).

**P2, after the top 5:**
- a column-mapping review before import;
- the Red list's missing columns and its search/filter;
- the deadline mismatch (22 vs 23 Dec);
- Needs your OK including Green claims, and Red rows saying "No indicator";
- the "(found, not counted)" label;
- the 403 shown as R 0 on the savings ledger;
- sample screens inside a real organisation (SIM/RICA, Network, Document forensics, tamper simulation, mock connectors);
- the Class A/B/C ledger with the 15% fee, and usage metering (not built);
- the 16-section workspace and the finding status-pill / evidence-strength tags (not built).

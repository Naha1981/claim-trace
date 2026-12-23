# Owner Screen Prompts and End-of-Day Blueprint

Master Recovery Pack: all 10 screen prompts (P-NeedsOK → P-Integrations), decisions D1–D8, the full 10-claim X-ray walkthrough, and the actual End-of-Day Report. Hand alongside `ClaimTrace_corrections_plan.md`.

---

## PART 1: All 10 Screen Specifications (`P-NeedsOK` to `P-Integrations`)

*(Universal rule for ALL 10 screens: ONE main table, zero stacked `FULL TOOLS` duplication, zero `overflow-y: auto` inner scroll clipping, every KPI card clicks open its exact underlying rows, and a newly signed-in real org starts at `0` with zero sample data.)*

### 1. `P-NeedsOK` *(Plan Step 4 · Decision D4)*
* **List View (`/needs-ok`):** Full-width clean grid (3 cols desktop / 2 tablet / 1 mobile) of **closed clickable cards** — NO permanent middle evidence column, NO right decision column, NO duplicate bottom `SYN-TL-*` table.
* **Unified Queue (`D4`):** One queue of claims waiting for a human, **held (`RED`) claims first**, sorted by nearest deadline (SAST), then highest Rands. **One count** matching the sidebar badge (`10` = `10` everywhere). Show `Overdue` only after the deadline actually passes.
* **Each Closed Card:** `Claim Ref` (`whitespace-nowrap`), single Route pill (`RED` / `AMBER` / `NOT FULLY ASSESSED`), single-line `R` amount, **1 crisp headline reason** (highest-severity trigger matching the evidence), accurate age vs. submission date, `Open & review →`.
* **Opened Claim View (clicking ANY card):** Hides the other cards (`← Back to Needs Your OK`, `Previous / Next`), displaying **ONLY that claim**: **ONE** red/amber/grey banner (never two stacked boxes; never glue `NOT FULLY ASSESSED` inside a `RED` pill—show unverified AVS-R calmly below), **ONE** de-duplicated evidence list, `"Open evidence report"`, `"Open sealed evidence"`, `"Print / PDF Dossier"`, `"Open 16-section workspace"`, plus the Decision panel (`Innocent explanation`, `5-step checklist`, `min 10 chars note`, **3 neutral buttons**). Reconcile `SYN-CLM-001` vs `003` `"Bank check mismatch"` wording.

### 2. `P-Triage` *(Plan Step 5 — `Daily Triage` & `Claims & cases`)*
* **`Daily Triage`:** Order cards **`RED` (`Hold for human review`) → `AMBER` (`Pay, review after`) → `GREEN` (`Normal processing`) → `NOT ASSESSED` (`Get missing info`)** with high-contrast white text on Red/Green. Clickable `Closed 6-month look-back` tiles with reconciled math (`Net = Protected + Saved − review − legal`, `Recovered` separate). Compact `Watchful Eye: NOT CONNECTED` strip. Match `Needs your OK` card count to sidebar badge.
* **Single-Colour Card Drill-Down:** Clicking `RED` from `Daily Triage` opens **only** Red claims (`1..N`) with soft tinted header & crisp outlined `Export CSV` (**no** `Amber`/`Green` pills inside single-colour drill-down).
* **`Claims & cases`:** Keeps `All | Red | Amber | Green | Not assessed` filter pills. Default sort: **Priority (`RED → AMBER → NOT ASSESSED → GREEN`), then Rands**. Fix `SYN-TL-08` routing precedence (any hard Red trigger MUST stay `RED` even when AVS-R is offline!). Deduplicate `Why` text (`1` crisp line + `"+1 not verified"` pill). Replace dev tags (`(Living Signal)`, `(Green Lane)`, `(AVS-R Mismatch)`, `"Not on file"`) with realistic fictional SA names/SLA states. Shorten `"Claims review team (pre-payout)"` → `"Pre-payout review"`. Clean layout down to `390px` mobile width.

### 3. `P-Recoveries` *(Plan Step 7)*
* **4 Clickable Top KPI Cards (`Recovery cases`, `Paid out`, `Realistically recoverable`, `Cash received`):** Clicking any card filters the single table below **AND** opens a `"How this was calculated"` strip (`Cash received` shows **only** bank-matched receipts!).
* **Fix Math (`nrv_low` in `triage.ts`):** Cap `"Expected recovery (low)"` at original payout (never higher than payout, never negative `-R 147 500` → `R 0 — likely loss if pursued`).
* **Delete Clutter:** Remove duplicate `Largest realistic recoveries` table, `"Amber claims to check"` button, and bottom `"separate API record"` developer box. Translate legal jargon (`CPA s300`, `Rule 46A`, `IPILRA`) into **plain English first** (`"Assets found — civil recovery candidate"`, `"No assets — stop legal spend"`), keeping statutory refs inside the opened single-case screen (`← Back to Recoveries`).

### 4. `P-Ledger` *(Plan Step 8 · Decision D7)*
* **Move `Class A / B / C` + `15% Illustrative Pilot Fee` cards to VERY TOP (above the fold)** as **4 clickable filter buttons** (`Class A 100%` | `Class B 50%` | `Class C 0%` | `15% Pilot Fee`) + `"Show all (13: 12 live + 1 backtest)"` reset. Clarify how `Class B` (`50% × Recovered`) relates to `Daily Triage` (`not in net`).
* **Lock One Fee Model (`D7`):** Stage 1 Pilot = `15%` strictly on Finance-verified `Class A + B` creditable value, consistent formatting **`R 118 462,50`** on `R 789 750` across every screen & certificate.
* **Merge & Clean:** Merge `Latest ledger lines` + `Class A/B/C` into **ONE** unified table (`Date | Case | Event | Amount | Class | Credit % | Creditable | Why | Sign-off | Open →`). Make `Ledger checks` clickable. Delete bottom duplicate `"Showing 1 case entries"` (`SYN-RC-007`) blocks and orphan `ⓘ` icons.

### 5. `P-Reports` *(Plan Step 9)*
* **Delete** `"Inspect value evidence"` detour to the old `"Make the result defensible"` screen, and **delete** the hidden below-the-fold `· snapshot` panel (no silent blinking!).
* **Clean 2×3 Grid of 6 Report Cards**, each with an explicit button directly on the card: `6-Month Look-Back Pack` (`Open look-back →`), `Monthly Board Summary` (`Preview & save PDF →`), `Single-Claim 16-Point Final Dossier` (`Choose a claim →`), `Finance / Class A-B-C Value Ledger` (`Download CSV`), `Red / Amber / Green / Not Assessed Lists` (`Download CSV`), `Finance & Class A/B/C Attribution Certificate` (`Preview & print A4 →`).
* Dedicated full-width preview screen (`← Back to Reports`) fixing `Slide 2 · Review activity`, `"1 decision recorded"`, real readable **Slide 5** text (no blank `ⓘ`), `"10` in Needs OK vs `22` open", and zero duplicated/clipped slides.

### 6. `P-AI` *(Plan Step 10 · Decision D8)*
* **Delete** the `FULL TOOLS` block, red `"Sign-in is required"` error, contradictory `"Needs your OK (0)"`, 6 task boxes (`"Verify a doctor, lawyer or parlour"`), and dead `Ask` chat bar (redesign chat separately later!).
* **Real Orgs (when no compliant SA AI host configured):** One calm card: `"AI Assistants: Not connected — deterministic rules, OCR, forensics & network run 100% without AI."`
* **Demo Preview:** 4 clickable cards (`1 waiting`, `3 approved`, `2 refused`, `5 runs`) opening matching sample drafts badged `"Advisory only · Simulated preview · Human approves every step"`.

### 7. `P-Vault` *(Plan Step 11)*
* Fix overlapping `"Manual Investigator Upload"` box clipped on the dropzone. Collapse technical hashes cleanly under `"All documents locked against tampering ✓"`.
* **Delete** `IPILRA` / `WinDeed` property clutter and the ungrouped 24-row text wall (`SYN-DOC-001..003` with clipped duplicates). Show **3 closed, clickable Claim Folder cards** (`SYN-CLM-001`, `SYN-CLM-002`, `SYN-CLM-003` — 8 funeral docs each: `TR4716`, `DHA-1663`, `DHA-1680`, `Death Cert`, `Smart ID front/back`, `<3m Bank Stmt`, `SAPS AR/CAS`) → click opens compact 8-row table (`← Back to Evidence vault`).

### 8. `P-Audit` *(Plan Step 12)*
* Clickable top KPI row (`Total actions`, `Decisions`, `Exports & prints`, `Role changes`) filtering **ONE** Audit table. Default to meaningful actions (`6` fictional preview examples in Demo Preview; `page views` hidden behind toggle).
* **Delete** duplicate `"SA Insurance Regulatory Research"` panels, orphan `ⓘ` circles, mid-word wraps (`/complia\nnce`), and tech jargon (`Mandatory Evidence Tag Enum`, `Basdeo Notices`, `Age-Free Consent Tiering`). Keep `Cross-insurer matching: LOCKED`.

### 9. `P-Consent` *(Plan Step 13)*
* Move 5 summary KPI cards (`Third-Party Policies`, `Missing Consent`, `Unverified Contact`, `Escalated`, `Exposure at Gap`) to **TOP** as clickable filters over **ONE** Policy Consent table.
* **Delete** duplicated `"Consent & Silent Duress Simulator"` and duplicated `"SILENT DURESS ALERT · SYN-POL-006"` boxes (move policy-level duress details into the opened row). Rewrite `"Tier (Age-Free)"` in plain English (`"Policyholder Verification Tier"`). Remove orphan `ⓘ` icons.

### 10. `P-Integrations` *(Plan Step 14 · Decision D5)*
* Move `Integrations` off the main sidebar into **`Settings`** (clean **10-item sidebar**). Fix sliced heading & empty table by listing all adapters (`DHA NPR`, `BankservAfrica AVS-R`, `Telco SIM/RICA`, `HPCSA/SANC`, `CIPC`, `Court Registrar`, `AML/Sanctions`, `Cross-Insurer Pool`, `AI Model Host`).
* **Real Insurer Workspaces:** Show **`Not connected — manual verification required`** (or `DISABLED — POPIA s57` for cross-insurer) — zero made-up `"Sample answers"`, and remove the broken SIM/RICA `Run check` form + red sign-out error. *(In Demo Preview only: tag mock feeds `"Synthetic sample (not live)"`.)*

---

## PART 2: Full X-Ray Walkthrough — How 10 Claims Today Become the Final End-of-Day Report

Let's trace **10 fictional claims arriving today (`23 Dec 2026`, total `R 290 000`)**: **3 RED (`R 120k`), 2 AMBER (`R 45k`), 3 GREEN (`R 60k`), 2 NOT ASSESSED (`R 65k`)**.

### Step 1 — `Settings` & `Integrations` (Before 08:00 AM)
* **Tenant Isolation & RBAC:** Insurer runs inside its own sealed `org_id` (PostgreSQL forced RLS). Maker-checker (`PR #123`) requires **two admins** to grant payout/approval roles; creators get admin + read-only route view (`no unilateral record_payment`).
* **Product Rules Set:** `6m` natural waiting period + `<31d` prior-insurer waiver; **statutory `12-month` funeral/microinsurance suicide cap** (*PPR Rule 2A.7.2*; `24m` only for configured life); **2-business-day PPR clock**; verified **Funeral Parlour Scheme whitelist (`****7741`)**; `Employer Sec G/H` required **only** on group employer schemes.
* **`Settings → Integrations`:** External bureaus (`DHA NPR`, `Bank AVS-R`, `SIM/RICA`, `HPCSA`, `Court`, `AML`) are **`Not connected`** → manual verification mode active (zero simulated passes!).
* **`Settings → AI`:** `OFF` (or approved compliant endpoint only—**rules still run 100% without AI**).

### Step 2 — Intake (`08:00–09:00 AM` via `Import claims`, PDF Upload, or API/Webhook)
* **Batch CSV/Excel (`CLM-01, 05, 08`):** Clerk uploads file → confirms **column mapping** → blank/corrupt rows go to Exceptions Log (never guessed!).
* **Single PDF Packs (`CLM-03, 07, 09`):** Digital text extracts via `pdfjs-dist`; scanned photos auto-OCR via `tesseract` (blurry scan on `CLM-09` flagged at `52%` confidence).
* **Core API / Webhook (`CLM-02, 06, 10`):** Pushes claims automatically (`Idempotency-Key` blocks duplicate ingestion; fail-open timeout protects core).
* **`Evidence vault`:** Immediately hashes every file (`SHA-256`), locks chain of custody, preserves original scan.

### Step 3 — Deterministic Rules + `Consent review` Run Automatically (Seconds Later)
1. **Checklist & Reg 21 (`TR4716` / `DHA-1663` / `1680` / `SAPS`):** Flags `CLM-09` (missing `DHA-1663` p.3, `AR` slip with no `CAS`, expired `4.2m` bank statement) & `CLM-10` (child `age 24` missing student letter). Marks `Employer G/H = N/A` on retail `CLM-07`.
2. **SA ID & Bank Math:** Checks 13-digit SA ID Luhn/DOB/gender, bank CDV, and statement arithmetic (**catches `CLM-01` closing balance off by `R 4 200`**).
3. **Document Forensics:** Flags **`Canva` metadata + `11-day` edit gap** on `CLM-01`, serial mismatches, `dHash` reuse (**leads only, never proof of forgery**).
4. **Cross-Claim Network (`Same Insurer Only`):** Catches `CLM-02` (duplicate deceased ID + non-parlour acct `****4821` reused across 3 claims), `CLM-05` (doctor in `LP` signing `GP` claim), `CLM-01` (`Durban` ID stamp vs `Joburg` death + `DHA-1663 Sec C` unnatural cause concealed as Natural!). **Innocent Control:** Clears `CLM-06` (`****7741` repeated 684 times for verified scheme parlour `Ubuntu Heritage Funerals` with signed `Sec D` authority and zero doctor/stamp collusion!).
5. **Policy, Waiting Period & `Consent review`:** Flags `CLM-01` (`4m` natural breach, no waiver), clears `CLM-08` (`3m` natural death **with verified `14d`-gap `<31d` waiver**), flags `CLM-04` (`Month 7` + `14d` beneficiary change + urban `DHA-1680` + unverified contact check).
6. **Internal Staff Audit:** Catches `CLM-03` (paid earlier by `assessor_jsoap` while `DHA-1663` & bank statement were missing!).
* **Server Routing Output:** **`3 RED` (`CLM-01..03`), `2 AMBER` (`CLM-04..05`), `3 GREEN` (`CLM-06..08` after manual checks logged), `2 NOT ASSESSED` (`CLM-09..10` — PPR clock paused)**.

### Step 4 — `AI workforce` *(Optional Helper — Never Decides!)*
* If `OFF`: everything works identically.
* If `ON` (compliant endpoint): summarises leads on `CLM-01..03` and drafts polite missing-doc letters for `CLM-09..10` (screened by banned-wording linter), sitting in `AI workforce` until a **human** clicks `Approve` or `Refuse`.

### Step 5 — Daily Human Decisions Across Screens (`09:30 AM – 04:30 PM`)
* **`Daily Triage`:** Manager sees `10` claims (`3 RED R 120k · 2 AMBER R 45k · 3 GREEN R 60k · 2 NOT ASSESSED R 65k`).
* **`GREEN` (`CLM-06, 07, 08`):** Assessors check Pass Reports + manual verification receipts (`MAN-...`) → pay inside 48h SLA (`R 60 000`).
* **`AMBER` (`CLM-04, 05`):** Assessors verify context → pay inside 48h SLA (`R 45 000`) & tag for post-pay review.
* **`NOT ASSESSED` (`CLM-09, 10`):** Clerk approves polite missing-docs request manually → clock stays paused (`R 65 000`).
* **`RED` & `Needs your OK` (`CLM-01, 02, 03`):** Investigator opens each claim → opens `Evidence vault` PDFs → ticks 5-step inspection checklist → logs manual mortuary check (`MAN-MRT-441`) → records reasoned decision → holds **`CLM-01` & `CLM-02` (`Protected: R 80 000`)**; routes already-paid **`CLM-03` (`R 40 000`)** to **`Recoveries` + Internal Audit**.
* **`Recoveries` & `Savings ledger`:** `CLM-03` enters recovery review; Forensics + Finance co-sign **`Class A / B / C`** on `CLM-01` & `CLM-02`.
* **`Audit controls`:** Immutably records every human decision, manual verification, export, and approval under real names & roles.

---

## PART 3: Actual End-of-Day Report Established (`Reports` Screen at `05:00 PM`)

> *Below is the exact printable End-of-Day Report (`23 December 2026, 17:00 SAST`) generated for those **10 fictional claims**—reconciling 100% across `Daily Triage`, `Needs your OK`, `Recoveries`, `Savings ledger`, and `Audit controls`.*

---

# CLAIMTRACE — END-OF-DAY CLAIMS INTELLIGENCE REPORT

| Field | Detail |
|---|---|
| **Insurer Workspace** | `Demo Insurer (Fictional End-of-Day Example)` · **Date:** `23 Dec 2026 (08:00–17:00 SAST)` |
| **Total Claims Scanned** | **`10` claims · `R 290 000`** *(CSV: `3` · Excel: `1` · Single PDFs: `3` · API/Webhook: `3` · Rejected rows: `0`)* |
| **External APIs** | Deterministic & Forensic Rules: **LIVE** · `DHA NPR / AVS-R / SIM / HPCSA / AML`: **NOT CONNECTED** *(Manual refs logged where stated)* |
| **Decision Boundary** | **Decision support only.** All holds, payouts, and escalations were decided by named human staff. |

### 1. End-of-Day Tally *(Must Equal 10 Claims · R 290 000)*

| Route | Claims | Rand Value | Outcome at 17:00 SAST |
|---|---:|---:|---|
| **`RED` — Hold for human review** | **`3`** | **`R 120 000`** | `2` held pre-payout (`R 80 000`) · `1` already paid, escalated to Recoveries & Internal Audit (`R 40 000`) |
| **`AMBER` — Pay, review after** | **`2`** | **`R 45 000`** | `2` paid inside 48h SLA · queued for post-pay review |
| **`GREEN` — Normal processing** | **`3`** | **`R 60 000`** | `3` paid inside 48h SLA (with manual verification receipts & innocent controls) |
| **`NOT ASSESSED` — Get missing info** | **`2`** | **`R 65 000`** | `2` paused awaiting missing docs / verification (`PPR clock paused`) |
| **TOTAL** | **`10`** | **`R 290 000`** | **`80k + 40k + 45k + 60k + 65k = R 290 000` (100% reconciled)** |

---

### 2. Claim-by-Claim Matrix Findings (`Why Each Claim Got Its Colour`)

| Claim Ref | Value | Route | Matrix Rules Triggered / Passed & Evidence | Human Decision & Owner |
|---|---:|---|---|---|
| **`CLM-01`** | `R 45 000` | **`RED`** | `Month 4` natural wait breach (no `<31d` waiver); `DHA-1663 Sec C` (`CAS`) concealed as Natural; `Canva` PDF + `R 4 200` math variance; `Durban` stamp vs `JHB` death; manual call `MAN-MRT-441` confirmed unnatural. | **Held pre-payout → SIU (`Class A` candidate)** (`T. Mokoena`) |
| **`CLM-02`** | `R 35 000` | **`RED`** | Duplicate deceased ID already paid; personal bank `****4821` reused across `3` unrelated claims. | **Held pre-payout → SIU (`Class A` candidate)** (`T. Mokoena`) |
| **`CLM-03`** | `R 40 000` | **`RED`** | Internal staff audit: paid earlier in core system by `assessor_jsoap` while `DHA-1663` & `<3m` bank statement were missing. | **Escalated → Recoveries + Internal Audit** (`L. Naidoo`) |
| **`CLM-04`** | `R 25 000` | **`AMBER`** | `Month 7` (`38d` post-wait); beneficiary changed `14d` prior; urban Pretoria `DHA-1680` (*Reg 21 check*); benign context: age 68 home passing. | **Paid in SLA → Post-pay callback queued** (`L. Naidoo`) |
| **`CLM-05`** | `R 20 000` | **`AMBER`** | Certifying doctor `SYN-MP-04912` (`LP`) signing claim in `GP` (no forgery confirmed). | **Paid in SLA → Post-pay HPCSA/practice check** (`S. Dlamini`) |
| **`CLM-06`** | `R 18 000` | **`GREEN`** | **Funeral Parlour Safeguard (`PASS`):** `****7741` repeated `684×` suppressed (`Ubuntu Heritage Funerals` valid `Sec D`); manual checks `MAN-DHA-1091`, `MAN-AVS-442`, `MAN-AML-409` attached. | **Paid normally in 48h SLA** (`S. Dlamini`) |
| **`CLM-07`** | `R 22 000` | **`GREEN`** | Retail policy `24m` active; `Employer G/H = N/A`; ID/bank/docs `PASS` + manual checks `MAN-1092/443`. | **Paid normally in 48h SLA** (`S. Dlamini`) |
| **`CLM-08`** | `R 20 000` | **`GREEN`** | `Month 3` natural death **WITH verified `14d`-gap `<31d` prior FSCA-insurer continuity waiver** + manual checks `MAN-1093/444`. | **Paid normally in 48h SLA** (`S. Dlamini`) |
| **`CLM-09`** | `R 50 000` | **`NOT ASSESSED`** | `Month 9` fatal accident (inside `12m` funeral suicide cap!): missing `DHA-1663` p.3, missing `CAS` docket (only `AR` slip), `4.2m` expired bank statement, `OCR 52%`. | **Clock paused → Polite docs request sent** (`P. Mthembu`) |
| **`CLM-10`** | `R 15 000` | **`NOT ASSESSED`** | Dependent child `age 24` missing `TR4716 Item 10` student/disability proof + mandatory external `DHA/AVS` check not yet logged. | **Clock paused → Polite docs request sent** (`P. Mthembu`) |

---

### 3. Money Position & Audit Summary (`17:00 SAST`)
* **Protected (Held pre-payout, pending final SIU/Finance confirmation):** **`R 80 000`** (`CLM-01` + `CLM-02`)
* **Confirmed Saved (`Class A / B / C` signed off today):** **`R 0`** *(awaiting final SIU + CFO dual sign-off before counting as Saved or earning 15% pilot credit!)*
* **In Post-Pay Recovery Pipeline:** **`R 40 000`** (`CLM-03` · **`Cash recovered today: R 0`**)
* **Audit Actions Logged Today:** `10` ingest events · `3` manual verification receipts · `4` payouts cleared · `3` escalations · `2` missing-doc drafts · `0` AI auto-decisions · `0` cross-tenant accesses.

### 4. Available One-Click Downloads on `Reports`
* `[Download End-of-Day Summary PDF]` · `[Print 16-Point Single-Claim Dossier (`CLM-01`..10`)]` · `[Export CSV: Red (3) / Amber (2) / Green (3) / Not Assessed (2) / All (10)]` · `[Finance & Class A/B/C Attribution Certificate]`

---

## How the three pieces fit together

1. **`ClaimTrace_corrections_plan.md`** → The 16-step order & rules (Steps 0–15 + Decisions D1–D8).
2. **`OWNER_SCREEN_PROMPTS_AND_EOD_BLUEPRINT.md` (this file)** → All 10 `P-*` screen specs, plus the 10-claim X-ray walkthrough & End-of-Day Report (the EOD pack is a later feature, only after Steps 1–14).
3. **The separate `F1–F85` + `V1–V18` audit list** → Referenced by Step 1 (F1, F2, F22, F40, F41), Step 2, Step 15 and others; keep it alongside these two files.

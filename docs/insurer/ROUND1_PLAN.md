# Round 1 implementation plan: run in a new session branched from `main`

Written 19 Dec 2026. Every file and line reference was checked against `main` at `4feeebf`.
Release status: **DO NOT SHIP** until Round 1 passes and the owner gives the go-ahead. Even then, the live-build check still has to pass.

Round 1 scope, as agreed with the owner:

- data-truth fixes;
- the Red / Amber / Green / Grey labels and colours;
- one investigator drill-down page per colour;
- an 8-group menu with a "More tools" switch;
- the Workstream 1 fixes;
- every place that files evidence checks the claim.

**Stop after Round 1** and report to the owner. Round 2 (Workstream 3 statutory rules and OCR, Workstream 4 Class A/B/C ledger and metering) starts only when the owner says go.

---

## 0. Start state: what is on `main` and what is only in PR #101

PR #101 (`arena/2023e6a5-claim-trace`) is open and must **not** be merged as a bundle. It holds three commits. None of them is on `main`:

| Commit | What it does | Files | Round 1 action |
|---|---|---|---|
| `06974a8` | **CT-UX-006 + NF-1.** Vault evidence is sealed only to a claim in the caller's own claims book. Repeat requests are safe. Tamper and restore are gated. | `server/vaultClaimBinding.ts` (new), `server.ts` vault routes, `server/store.ts` `appendEvidence`, `src/components/EvidenceVaultView.tsx`, `EvidenceIngestion.tsx`, `CaseWorkspaceView.tsx`, `src/App.tsx`, `src/lib/reconClient.ts`, `src/lib/engine/types.ts`, 3 test files, `docs/insurer/PHASE1_EXIT_REPORT.md` | **Cherry-pick first** (step 1). It merges cleanly onto `4feeebf` apart from the three generated `docs/delivery/*.json` files. Take main's copy of those, then regenerate them. |
| `9274d01` | Six stranger-walkthrough bugs:<br>(1) real organisations never see the built-in routing scenarios;<br>(2/3) a quiet signed-out Home;<br>(4) the admin "Loading route" hang;<br>(5) the login form falls through to organisation sign-in;<br>(a) a progress line in Case Workspace;<br>(b) greyed buttons say why. | `server.ts`, `server/claimRouting.ts`, `HomeView.tsx`, `ClaimsPreviewView.tsx`, `CaseWorkspaceView.tsx`, `NeedsOkView.tsx`, `RiskLight.tsx`, `routing/ClaimRouting.tsx`, `useClaimRouting.ts`, `LoginView.tsx`, `src/lib/auth/*`, `caseProgress.ts` | **Owner decision.** It edits the same screens Round 1 rebuilds (Home, Claims, Case Workspace). Recommended: cherry-pick it right after `06974a8`, before the Round 1 edits, so those fixes are not lost and do not conflict later. The owner wanted the login part (`LoginView.tsx`, `src/lib/auth/signInAny.ts`, `clientAuth.ts`) reviewable on its own, so put that into a separate commit or PR. |
| `4462351` | Local Hugging Face models (pinned installs, media check, semantic retrieval; off by default) | `server/modelRuntime.ts`, `mediaCheck.ts`, `semanticRetrieval.ts`, `package.json`, scripts | **Not part of Round 1.** Leave it in PR #101. |

**The Home colour table already exists on `main`:** `src/components/HomeView.tsx:80-150`, `lightDeadlineMatrix`.

- A row click only sets `sessionStorage['claimtrace-light-filter']` and opens `/claims`, where `ClaimsPreviewView.tsx:34-51` filters once.
- There is **no** per-colour investigator page.
- The KPI cards (`HomeView.tsx:89-116`) are plain `<article>`s and cannot be clicked. This is the "dead end" the insurers reported.

**PR #90** (Address check #30, 11 claims-agent playbooks #57) is **already merged on main** (merge `73add19`, 14 Dec 2026). Nothing to integrate. Only check that both are still reachable after the menu change.

**Data-truth fixes:** none are on `main` yet, and none are in PR #101. All of section 3 is new work.

---

## 1. Branch setup (new session)

```
git fetch origin
git switch -c <new-branch> origin/main          # the session's own branch
git fetch origin arena/2023e6a5-claim-trace      # makes 06974a8 and 9274d01 available
git cherry-pick 06974a8                          # CT-UX-006 + NF-1
# Expected conflicts: only the three generated files. Take main's copy, regenerate, continue:
git checkout origin/main -- docs/delivery/ai-call-inventory.json docs/delivery/persistence-readiness.json docs/delivery/shipment-readiness.json
node scripts/refresh-delivery-hashes.mjs
node scripts/shipment-readiness.mjs --waiting-insurers 10 > docs/delivery/shipment-readiness.json   # exit 2 is expected
node scripts/ai-call-inventory.mjs > docs/delivery/ai-call-inventory.json
git add docs/delivery && git cherry-pick --continue
# Optional, owner decision: git cherry-pick 9274d01 (split the login files out, see section 0)
```

Before any Round 1 edit, run the baseline: `npm run lint`, `npm test`, gates, `npm run build`, `npm run gate:lock`. Record the counts.

For comparison:
- `main` alone: `npm test` 2789 tests (2782 pass, 0 fail, 7 skipped), gates 479/479, components 292/292, locked Playwright 51 passed and 1 skipped.
- With all three PR #101 commits: `npm test` 2846 tests (2839 pass, 0 fail, 7 skipped), components 295/295.

---

## 2. Guardrails (do not skip)

- **Locked tests.** Never edit `docs/LOCKED.json` or `tests/e2e/checks.spec.ts`, `features.spec.ts`, `tenant.spec.ts`. `npm run gate:lock` must pass.
  - `tenant.spec.ts:460-475` needs a nav landmark named **"Primary modules"** that contains:
    - a group whose `summary` has `title="AI agents"` and holds a button named exactly **"AI agents"**, which opens `/ai-agents`;
    - a group whose `summary` has `title="Investigate"` and holds a button matching **/SIM swap/**, which opens `/sim-rica`.
  - The locked specs open pages by URL: `/checks`, `/sim-rica`, `/address-verification`, `/map-check`, `/voice`, `/manager`, `/ai-chat`, `/tenant`, `/value-board`, `/case-desk`, `/retro-audit`, `/document-forensics`, `/rule-checks`, `/connected-agents`, `/browser-agent`, `/acceptance`, `/case-workspace`, `/network`, `/intake`. **No route may be removed or renamed.**
- **Protected files (AGENTS.md "Do not edit"):** `src/lib/engine/ledgerStages.ts`, `src/lib/engine/timers.ts`.
- **Unlocked tests that encode today's labels or menu** must be updated *in the same commit* as the deliberate change, never weakened:
  - `src/lib/engine/routing/routing.test.ts:185-188`
  - `src/lib/engine/claimLight.test.ts:62`
  - `tests/e2e/glance.spec.ts:54,108,121`
  - `tests/e2e/enterprise-shell.spec.ts:51-54,83` (`summary[title="Claims"]`)
  - `tests/e2e/voice-mic.spec.ts`, `tests/e2e/agents-switch.spec.ts`, `tests/e2e/navigation-contract.ts`
- **Principles:**
  - unknown never becomes false or green;
  - simulated is never shown as live;
  - no AI decides, pays, holds or contacts anyone;
  - no cross-tenant data;
  - no invented rand;
  - no universal 48-hour promise.
- **Names:**
  - No real private company or person names, and no private form codes, in code or demo data: Safrican, TR4716, Liberty, Momentum, Rosemary Ndlovu, Dr. Tlowana.
  - Public government and police form names are allowed: BI/DHA-1663, BI/DHA-1680, SAPS AR/OAR, SAPS CAS.
  - "liberty" in `https://tiles.openfreemap.org/styles/liberty` is a map style name. **Leave it.** "Ndlovu" in the fictional surname lists is a common surname, not a reference to the real case.
- **Hygiene:** never push to `main`. Commit one self-contained piece at a time. Do not commit `.phase0/`, `*.tmp.*`, `test-results/*`, `docs/acceptance/*`, `server/*.built.mjs*` or `server/built-chunks/`.

---

## 3. Work items, in order

### R1-1. Every place that files evidence checks the claim (CT-UX-006b)

After the `06974a8` cherry-pick, the vault routes are safe. These other writers call `store.appendEvidence` **without** the claim check (`server/vaultClaimBinding.ts` `bindEvidenceToClaim`):

| Writer | Today | Fix |
|---|---|---|
| `server/telecomRisk.ts` (single-line router) | Hardcoded `case_ref:'CLM-2026-0008'` | Take the claim from the request and bind it to the caller's book. 422 when missing or foreign. |
| `server/hostedExecutor.ts:39` | Hardcoded `'SYN-RC-004'`. Synthetic-only, enforced by `server/hostedSkills.ts:3` | On an insurer service: refuse. In synthetic mode: keep it, but label it as a fixture. |
| `server/workforce.ts:24` | `case_ref: j.case_id` from a remote job | Bind `j.case_id` to the book. If it does not bind, fail closed and audit. |
| `server/externalResearch.ts:644` | Its own claim argument | Bind before sealing. |
| `server/store.ts` consent response (around line 1816 after the cherry-pick) | Sealed to `policy.policy_id` (a policy, not a claim) | Keep the policy link in a separate field. Seal to a claim only when one is supplied and binds. Otherwise record it as policy-level evidence, which is never shown on a claim. |
| `server/store.ts` approved agent proposals (around line 2394) | `proposal.claim_id` | Bind at approval time. A proposal whose claim has left the book is refused. |

- **Tests:** one regression test per writer covering missing, foreign, nonexistent and valid claims, with "+0 records" on every refusal.
- **Old records:** add a read-only report listing evidence whose `case_ref` is not in the current book (`GET /api/vault/unbound`, admin only). Do not rewrite append-only history.

### R1-2. Data truth: no "Verified" without a real check, and no made-up dates

`src/components/CaseWorkspaceView.tsx` on `main`:

- **`deathMatrix` (94-138)** returns `'Verified'` whenever a flag is absent (lines 98, 105, 112). The record arrays at 246-330 do the same: lines 256, 264, 274 and 312 cover AVS-R, living-person, DHA office and others.
  - Replace these with a status derived from a **verification record**: source, time, result, reference, method.
  - Without such a record, show **"Unverified — manual check required"**. If the input field is missing, show **"Not provided"**.
  - For simulated adapters, show **"Simulated / Not connected"**.
  - The badge style at line 454 must not use emerald green for anything but a real verification.
- **`timelineEvents` (140-155):**
  - Inception and death dates are computed backwards from `submitted_at`.
  - Line 152 hardcodes `when: '2026-11-25'` for "Flag raised".
  - Use only dates present in the record. Show **"Date not recorded"** otherwise. Take "Flag raised" from the routing assessment or audit time.
- **The heading at line ~351** drops "Synthetic example" in insurer mode. The insurer's own data must never carry fictional rows. In insurer mode, render only rows backed by the claim record.

Other places:

- `src/lib/engine/claimsAgents.ts:260,293,303` set `coverage_status: 'Verified'` for a deterministic business-day calculation. Rename to **"Calculated"**, which is a computation and not a verification. Line 351 maps `Verified Fact` to Verified; keep that only when the evidence tag comes from a recorded verification.
- `src/components/KpiSummaryWidget.tsx:533`: "Verified" means the hash matched. Reword to **"Hash matches"**: a hash is not proof of authenticity.
- `src/components/StakeholderApprovalWorkflow.tsx:312,416,554,695` and `src/components/recon/PartyCardPanel.tsx:9`: these are workflow or record statuses. Keep them, but check that every "verified" status has a recorded source. Add a test.
- **Provenance flags forced to "synthetic":**
  - `src/lib/engine/routing/assess.ts:349`: `synthetic: true` on every assessment. Set it from the data mode or source.
  - `server/retrospectiveLeakage.ts:58,73,82`: `synthetic: true` on **uploaded** look-back files. Use `synthetic: false` plus `provenance: 'authorised_evaluation'` for an organisation's upload.
  - `historicalAuditJobs.ts` is handled in R1-7.
- **No 48-hour promise.** There are 35 hits in 17 files. Main UI sites:
  - `src/navigation.ts:35` intro "inside 48 hours";
  - `src/components/PayoutQueue.tsx:7,73,112` ("past 48 hours", "48-hour clock");
  - `BeforePayoutView.tsx:10`;
  - `SixMonthReviewPanel.tsx:38,47`;
  - `src/lib/engine/monitoring.ts:3-34` (`paid_within_48h`);
  - `src/lib/engine/claimantPortal.ts:107,154`.

  Show **each claim's own deadline from its own clock**, the routing review deadline from the catalogue (`server/claimRouting.ts`), as "due DD Mon, N business days left", or **"No clock (start date missing)"**.
  - `src/lib/engine/caseRules.ts:20` "Death within 48 hours of policy issue" is a **rule**, not a promise. Keep it.
  - KPI field names such as `paid_within_48h` may stay internally if a test or export contract depends on them. Their on-screen label becomes "paid within the target window (configurable)".
- **Money figures:**
  - Home KPIs (`HomeView.tsx:89-116`) come from `summarizeLedger(entries)`. On an organisation with no ledger entries, each shows **"Not yet measured"**, not R 0.
  - The R 117 000 "Saved" figure is the synthetic seed: `src/lib/engine/valueBoard.ts:5-8` `WORKSPACE_FIGURES` from `db/seeds/syntheticData` `SYNTHETIC_LEDGER_ENTRIES`. It may appear only in synthetic mode, labelled **"Synthetic Preview"**.
  - In synthetic mode the Red/Amber/Green totals are computed from the fictional claims book, so the walkthrough works end to end.
  - The 15% fee stays a setting labelled **"Illustrative calculation — not an invoice until Finance sign-off"**.
  - `ClaimsPreviewView.tsx:135` literal `R 0` "Paid out" becomes the value from the record, or "Not recorded" (CT-UX-009).
- **Tests:**
  - a unit test on `deathMatrix` and `timelineEvents` with records lacking verification and dates;
  - a component test that insurer mode renders no fictional rows;
  - a wording-gate rule that fails on a new hardcoded "48 hours" in UI strings.

### R1-3. Colours and labels: Red / Amber / Green / Grey

Wording, exactly as approved:

| Light | Label | Meaning |
|---|---|---|
| Red | **Hold and verify before paying** | Material anomalies, fraud risk, protected after flagging |
| Amber | **Pay, then review** | Moderate or contextual indicators, reviewed after payment |
| Green | **Clear, pay normally** | Every executed check passed cleanly |
| Grey | **Not fully assessed (data or checks missing)** | Never shown green |

Change these files:

- `src/lib/engine/routing/display.ts:14-19` `ROUTE_DISPLAY`: label, message, workflow and sentence for each light.
- `src/lib/engine/trafficLight.ts`:
  - `Light` has no `not_assessed`;
  - `lightForTier(null)` returns `'green'` (line 26). This is a data-truth bug: no tier means **not assessed**. Add `not_assessed` and return it;
  - update `LIGHT_LABEL` and `LIGHT_MEANING`.
- `src/lib/engine/claimLight.ts` (`CLAIM_LIGHT_WORD`), `src/components/RiskLight.tsx`, and `PayoutQueue.tsx` `LIGHT_WORD`.
- **Grey rule:** a claim is green only when every *required* check ran on real data. A required check that is missing or simulated (DHA, AVS-R, SIM/RICA) makes the claim grey, or amber/red with "also check data". Confirm in `src/lib/engine/routing/assess.ts` that `completeness` already enforces this. Add tests for "simulated DHA + no flags ⇒ grey".
- **Money colours** (the owner's complaint: "Protected / Saved" in green):
  - `src/tokens.css:81-82` (light) and `145-146` (dark) define `--ct-money-protected` (blue) and `--ct-money-saved` (green `#1E7A55`). These are used in `src/glance.css:67-75,93-100,144-147`.
  - **Protected** ("stopped before payout") and **Saved** ("confirmed stopped before payout") use the **red/rose** tokens, because they are money linked to Red claims.
  - **Recovered** ("cash matched") stays neutral or blue.
  - **Green is reserved for "Clear, pay normally"**.
  - Keep AA contrast in light and dark mode (add a token pair, don't hardcode hex).
  - `OverviewLedgerView.tsx` (`/executive`) uses emerald for "Protected value" (lines 369-383). Apply the same rule there.
- **Tests:** update `routing.test.ts:185-188`, `claimLight.test.ts:62` and `glance.spec.ts:54,108,121` to the approved labels in the same commit. Add a contrast check for the new tokens.

### R1-4. One investigator drill-down page per colour

- **Routes:** add `'/claims/red' | '/claims/amber' | '/claims/green' | '/claims/not-assessed'` to `src/routes.ts`, the single route registry. Alternatively, add one route `/colour?light=` with four canonical links. Add them to the navigation contract so there are no 404s.
- **Data:**
  - Use the existing tenant-scoped routing API: `GET /api/v1/claim-routing/overview` and `GET /api/v1/claim-routing/claims/:ref` (`server/claimRouting.ts:604,634`). It is mounted with `isolation.current` in `server.ts:476`.
  - Each `Assessment` (`src/lib/engine/routing/types.ts:134`) already carries `checks[]`, each with:
    - `detail` (why);
    - `evidence[]` (refs);
    - `missing[]`;
    - `simulated`;
    - `exemption_applied` (innocent controls, e.g. `LinkKind 'funeral_parlour' | 'group_scheme' | 'family'`, `types.ts:46`);
    - `required_verification` (next human action);
    - `not_counted_reason`.
  - Do not use an AI and do not re-score in the browser.
- **Innocent explanations:** the routing catalogue has none (`grep -c innocent src/lib/engine/routing/catalogue.ts` = 0).
  - Add an `innocent_explanations: string[]` field per catalogue rule and pass it through on each `CheckResult`.
  - Include "Funeral parlour is the nominated scheme beneficiary" for shared-account and shared-beneficiary rules, and "Shared household phone" for contact collisions.
  - The rule catalogue is versioned (`catalogue_version`, `inputs_sha256`), so bump the version and keep old assessments readable.
- **Page contents** (same layout for each colour, light and dark mode, accessible table with sortable columns):
  1. A header with the light, the approved label and sentence, the count and rand total. The rand total is computed, or "Not yet measured".
  2. **One row per claim:**
     - claim ref, policy, amount;
     - deadline from its own clock;
     - **why it got this colour**: counted checks for red/amber. For **green**, list the checks that ran and passed *and* the checks not run (simulated or unavailable), e.g. "DHA: Simulated / Not connected — manual check required";
     - evidence refs;
     - innocent explanations;
     - next human action;
     - review status (`HumanReviewStatus`).
  3. Row actions:
     - **Open claim**, which opens Case Workspace. Extend `openWithClaim` in `src/lib/reconClient.ts:80` to accept `'/case-workspace'`; the `06974a8` cherry-pick already adds `'/vault'`.
     - **Evidence vault** (`/vault?claim=`).
     - **Single-claim PDF**: generate in the browser with the existing `jspdf` and `jspdf-autotable` dependencies (`package.json:47-48`), following `src/lib/lookbackReport.ts:94` `buildBoardPdf`. The PDF holds the same fields as the row plus the check list, a "Decision support only — a person decides" footer, and the data provenance (Synthetic Preview or authorised evaluation).
  4. Filters: search and deadline bucket. The "Needs your OK" filter links to `/needs-ok`.
- **Home wiring:**
  - Make the KPI cards (`HomeView.tsx:89-116`) and the matrix rows (`:137`) `<button>`s.
  - Protected and Saved open `/claims/red`. "At risk now" opens a red+amber view. Each matrix row opens its colour page directly; drop the `sessionStorage` hand-off.
  - "Needs your OK" stays prominent on Home and inside Claims & cases.
  - Apply the same wiring to `ClaimsPreviewView.tsx:127` `LightStrip`.
- **Tests:**
  - A unit test that the page model for each colour contains exactly the claims of that light from a fixture book. Green rows list the checks not run.
  - A tenant test: organisation B's claims never appear on organisation A's colour pages.
  - A Playwright spec covering:
    - Home → each colour tile → page → Open claim → Case Workspace on that claim → back;
    - the PDF download is non-empty and contains the claim ref;
    - a signed-out user is asked to sign in, with no fictional rows shown;
    - insurer-mode behaviour.

### R1-5. Menu: 8 investigator groups and "More tools"

`src/navigation.ts` (139 lines) has 10 groups and about 60 pages today. Target:

| Group (summary `title`) | Pages shown by default | Behind **More tools** |
|---|---|---|
| **Home** | Home (`/`), Needs your OK (`/needs-ok`) | — |
| **Claims & cases** | Claims & cases (`/claims`, with filter pills: All, Red, Amber, Green, Not fully assessed, Awaiting docs, Recovery review), the 4 colour pages, Before payout, Case workspace | Finding reviews, Inquiries & WhatsApp, Claimant portal, Intake, Intake snapshot, Close & reconcile |
| **Investigate** *(keep this exact title)* | Case workspace, Evidence vault, Document forensics, Address check, **SIM swap & RICA check** *(keep "SIM swap" in the name)*, Relationship map | Investigation rooms, Risk Radar, Risk scores & forensics, SIM/RICA/mule rules, ClaimTrace Intelligence, External research, Forensic desk, Map check, Document intelligence, Evidence annotation |
| **Recovery** | Recovery desk, Bank reconciliation | Legal escalation, Case and recovery desk, Dispatch centre |
| **Savings & reports** | Savings ledger, Board reports | Executive board, Evidence & value, Rand found, Verification costs, Finance sign-off, Finance & invoices, Document studio, Look-back scan, Six-month check, Six-month audit |
| **AI agents** *(keep this exact title and the "AI agents" page button)* | AI agents (`/ai-agents`), marked "Advisory only" and "Simulated" when connectors are off | Agent operations hub, Scheduled checks, Agent connections |
| **Compliance** | Consent (`/consent`), POPIA & audit trail (`/compliance`) | Proposed internal controls, AI governance |
| **Settings** (footer) | Settings, Data sources | Connected accounts, Platform owner, Help pages (Example, Acceptance map, Sample sign-in, Voice commands) |

Notes:

- "Investigate" also lists Case workspace and Evidence vault, the two most-used investigator screens. If a page may appear only once, keep it under Claims & cases and link it from Investigate's landing page.
- **Implementation:**
  - Add `advanced?: true` to page entries.
  - Add a "More tools" switch in the sidebar footer. Persist it with the existing `src/lib/uiSettings.ts` pattern. A new browser-storage key changes the `persistence-readiness` lexical scan, so run `refresh-delivery-hashes` and review it.
  - Default is off for every role.
  - **Every route stays registered and reachable by URL.** Typing a hidden URL opens the page and highlights its group.
- **Group `summary title`s change:**
  - "Claims" becomes "Claims & cases": update `enterprise-shell.spec.ts:51-54,83`.
  - "Value & Reports" becomes "Savings & reports".
  - "Look-back" folds into Savings & reports.
  - "Compliance" stays.
- **Data truth inside Investigate:** SIM swap & RICA, Address check, Map check and every offline adapter keep their "Simulated / Not connected" labelling. The locked `features.spec.ts` already asserts "SAMPLE - NOT A LIVE TELCO CHECK" and "Missing telco data is unknown, never a clean check."
- **Tests:**
  - A unit test that every route in `src/routes.ts` maps to a group or More tools, and that none is orphaned.
  - Playwright: the default menu shows exactly 8 groups; More tools reveals the rest; the locked `tenant.spec.ts` still passes.

### R1-6. Branding: ClaimTrace by NahaLabs (Pty) Ltd, no dead routes

- There are no "Lovable" references on main (checked). There are 50 "NahaShield" occurrences in `src`, `server.ts` and `server/*.ts`.
- **Change only what a person sees:** page titles, headers, footers, PDF and XLSX headers and footers, and email/WhatsApp templates. Use "ClaimTrace" and "NahaLabs (Pty) Ltd".
- **Do not rename:**
  - environment variables (`NAHASHIELD_*`): these are deploy config on Render;
  - storage keys (`nahashield-theme` in `index.html:7`, `nahashield-auth-session`, and so on): renaming them would sign every user out;
  - the server log line `[NahaShield] Running on http`: the test harnesses wait for "Running on http". If the prefix changes, keep that substring.
- **Test:** a gate that scans the built `index.html` and visible strings for "NahaShield" and "Lovable", and walks every nav route expecting no 404 / "Not Found" screen.

### R1-7. Workstream 1 fixes

1. **`server/historicalAuditJobs.ts` provenance.** Confirmed on main:
   - create (line 72) always stores `synthetic_only = 1`;
   - the audit event (line 77) always says `synthetic_only: true`;
   - line 63 requires `b.synthetic_only === true` unless insurer mode;
   - the PDF header (line 165) is always "CLAIMTRACE - SYNTHETIC AUDIT REVIEW PACK";
   - the XLSX "Audit provenance" sheet (line 171) is always `['Synthetic only', true]`.

   **Fix:**
   - Work out the provenance from `who(req)` (lines 33-37: `account:<tenant>` for signed-in organisations, `sample:<workspace>` for visitors) and the data mode.
   - Built-in fixtures and visitors: `synthetic`, labelled **"SYNTHETIC / FICTIONAL DATA ONLY"**.
   - An authenticated organisation upload: `authorised_evaluation`, labelled **"Authorised Evaluation — Pending Finance & Source Verification"**.
   - Store it in a new `provenance TEXT` column (SQLite `ALTER TABLE ... ADD COLUMN` with default `'synthetic'` for existing rows; keep `synthetic_only` for compatibility).
   - Use it in the event, the PDF and the XLSX.
   - **Tests:** one each for visitor, sample and organisation, checking the PDF text and the XLSX cell.
2. **"SAMPLE" badge on Before payout (#20).**
   - **Not reproduced in main's code.** `BeforePayoutView.tsx:86` shows "SAMPLE · fictional data" only when `result.synthetic`. The server (`server/retrospectiveLeakage.ts:88-110`) returns `synthetic: false` for uploads and `true` only for `{sample:true}`.
   - Step 1: reproduce on the live site or a local production build **as an organisation account**. Capture the request body and response (look for `"sample":true` being sent from a stale `source.current` after "Load sample").
   - Likely related bug: the look-back `/upload` routes (`retrospectiveLeakage.ts:58,73,82`) force `synthetic: true` on uploaded files, and `src/lib/engine/prePayout.ts:136` labels screens `SYNTHETIC` when `options.synthetic`. Fix those together with R1-2.
   - **Test:** an organisation upload never renders a SAMPLE or SYNTHETIC badge.
3. **PR #90:** merged on main (`73add19`). Only confirm that Address check (`/address-verification`) and the playbooks (AI agents) are reachable after R1-5.
4. **Render memory.**
   - `render.yaml:17` is `plan: 0.5c-512mb`; line 46 is `plan: free`.
   - Heavy modules are already loaded lazily:
     - `pdfjs-dist`: `server/documentClaimsParse.ts:54`, `server/researchFallback.ts:43`;
     - `tesseract.js`: `documentClaimsParse.ts:125`;
     - `onnxruntime-node`: `server/mediaCheck.ts:54,131`;
     - PGlite: `server/reconciliation.ts:54`.
   - `exceljs` is imported statically in `server/lookbackLabJob.ts:6`. Check whether that file runs only in the worker; if not, import it lazily.
   - **Measure on the new branch's production build:**
     - RSS at boot;
     - RSS after Home loads;
     - RSS peak during a look-back of 10 000 and 50 000 fictional rows (`scripts/lookback-scale-test.mts`), using `scripts/check-production-memory.mjs`.
   - Reference point: the PR #101 build idled at **121 MB RSS** in this sandbox (synthetic data, after browser use). This number is not for `main` and is not a look-back peak.
   - `CLAIMTRACE_DEV_PGLITE_DIR` is a local-preview database only. It is **refused on an insurer-data server** (`server/dataMode.ts:69`, `server/reconciliation.ts:68-73`). Production needs `DATABASE_URL` with `sslmode=verify-full`.
   - Document the plan recommendation (512 MB vs 1 GB) from the measured peaks.

### R1-8. Remove real private names from code and demo data

On main:

- `server/insurerIntake.ts:129,162,221,225`: `mockLibertyClaims`, `mockMomentumClaims`. Rename to fictional insurers, e.g. the existing "Harbour Mutual" and "Summit Life" from `src/lib/engine/insurerProfiles.ts:53,85`.
- `src/lib/engine/columnMapping.ts:243-244`: `INSURER_PROFILES` `{id:'liberty', label:'Liberty'}` and `{id:'uma', label:'UMA'}`. `src/components/lookback/UploadMapPanel.tsx:28` defaults to `'liberty'`.
  - Rename the ids and labels to fictional or generic ones.
  - **Accept the old ids as aliases when reading saved mappings**, so a stored column mapping is not lost.
- Tests that use the names: `server/insurerConnector.test.ts` (23), `src/lib/engine/insurerProfiles.test.ts` (8), `server/lookbackLab.test.ts` (4), `server/messageTemplates.test.ts` (4), `server/incidentControl.test.ts` (1), `src/lib/engine/productRequirements.test.ts` (1). Update them to the fictional names.
- **Test:** a gate that fails on the banned names in `src`, `server`, `db`, `public` and `scripts`. Allow the openfreemap style URL.

---

## 4. Checks and exit criteria for Round 1

Run all of these on the final commit and report exact numbers:

1. `npm run lint` (tsc). If `npx tsc` overflows the stack, use the script (it sets `--stack-size`).
2. ESLint on changed files.
3. `npm test`: report tests, pass, fail and skipped. No new skips.
4. CI gates: `node node_modules/tsx/dist/cli.mjs --test --test-reporter=tap tests/ci-gates/*.spec.ts`.
5. Component tests: `node node_modules/tsx/dist/cli.mjs --test src/components/*.test.ts`.
6. `npm run check:wording`.
7. `npm run build`.
8. `npm run gate:lock` (the lock check plus locked Playwright). Must match the baseline: 51 passed, 1 skipped.
9. `npm run test:e2e` (full Playwright). Report pass, fail and skip per spec. Fix failures caused by Round 1; list any that already fail on `main`, with evidence.
10. Browser check in synthetic **and** insurer mode, signed out and in every role: Home → colour pages → claim → PDF; menu default vs More tools. Take screenshots at 1440 px and 390 px, light and dark.

**Delivery hashes**, last, in the AGENTS.md order:
1. `node scripts/refresh-delivery-hashes.mjs`
2. `node scripts/shipment-readiness.mjs --waiting-insurers 10 > docs/delivery/shipment-readiness.json` (exit 2 is expected)
3. `node scripts/ai-call-inventory.mjs > docs/delivery/ai-call-inventory.json`

Any later `.ts` or `.tsx` change makes step 3 stale again.

**Exit report to the owner:**
- files changed;
- before and after for each item;
- the exact outputs of checks 1-10;
- measured memory;
- the status of every simulated adapter (DHA NPR, Bank AVS-R, Telco SIM/RICA, HPCSA, CIPC, Maps: all simulated or gated until contracted);
- open limitations.

Release status stays **DO NOT SHIP** until the owner approves **and** the live footer commit matches `/api/health` `build_id`.

---

## 5. Not in Round 1 (Round 2, after the owner says go)

- **Workstream 3:**
  - scanned-PDF OCR fallback in `server/documentClaimsParse.ts`, with page and memory caps;
  - wiring `PackConsistencyPanel`;
  - BI/DHA-1663 and BI/DHA-1680 structured types;
  - SAPS AR/OAR vs CAS;
  - the waiting-period continuity rule (< 31-day gap with verified prior cover);
  - the month-7 spike and 24-month accident rules;
  - the funeral-parlour beneficiary innocent control, plus the parlour-doctor cluster rule;
  - the internal assessor document-bypass rule;
  - generic "Funeral Claim Form" templates (no private form codes).
- **Workstream 4:** Class A/B/C savings ledger (100% / 50% / 0%), the illustrative 15% fee, tenant-isolated usage metering and a draft invoice export.
- **Workstream 5:** fictional demo scenarios for each new rule, plus tests.

## 6. Needs the owner or an outside party (cannot be done from a sandbox)

- Deploying to `mtrace.nahalabs.co.za`, and matching the live footer commit to `/api/health` `build_id` (the live-build gate is open).
- Insurer-mode HTTP tests against a PostgreSQL staging service.
- Accepting or reverting the `timers.ts` change in `4dc5bb4`, already on main. Reviewed: 85,933 comparisons against the earlier version, 0 differences. The change still breaks the AGENTS.md "Do not edit" rule.
- A separate PR for the login fix from `9274d01`.
- Live connectors (DHA, AVS-R, SIM/RICA, HPCSA, CIPC, Maps, WhatsApp/SMS): these need contracts and approval. They stay simulated.

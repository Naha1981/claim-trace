# ClaimTrace Phase 0 report: baseline, reproduction and verification

Date: 18 December 2026. Scope: inspection only. **No product code was changed, nothing was committed, merged or deployed.**
Source register: `claimtrace_consolidated_ux_defect_register_and_arena_prompt_2026-12-18.md` (copy in this folder).

Evidence folder: `.phase0/` in the repository checkout. It is untracked and must not be committed. Every PASS below names the log or file it rests on. Any check that was not run is marked **NOT TESTED**.

---

## Disclosure: temporary instrumentation and synthetic data written

| What | Where | Effect |
|---|---|---|
| `vault-probe.mjs` (API probe) | local server :3200, data dir `/tmp/ctlive` | Created synthetic evidence `EVD-0001..0012` in the test org "Walkthrough Mutual a1", and 1 item in the test org "Brand New Mutual" |
| `p0-vault-ui.tmp.mjs` (browser probe) | same server | Sealed 1 item through the real UI as `EVD-0013`, case ref `POL-SYN-2002` |
| `tamper-probe.mjs` | same server, default sample org | Called simulate-tamper and then restore 4 times. The chain was left **valid**. This added 8 audit rows |
| Second and third worktrees | `/tmp/mainwt2`, `/tmp/mainwt3` | Used only for build-hash checks, then removed |
| `/tmp/mainwt` | detached worktree at `4feeebf` | `node_modules` and `external-research/node_modules` are symlinks. Remove it later with `git worktree remove /tmp/mainwt` |

The live site was not touched: the sandbox cannot reach `claimtrace.nahalabs.co.za`, and curl returns 000. No real insurer data or personal data was used.

---

## A. Baseline

| Item | Value | Evidence |
|---|---|---|
| Reviewed source | `main` = `origin/main` = `4feeebfd10692e9a52a0202f8df2b96f6505b380` (merge of PR #100, 17 Dec) | `git fetch`, `git log` |
| Working branch | `arena/2023e6a5-claim-trace` at `9274d01`, PR #101 open and unmerged | `git log` |
| Working tree | Clean for tracked files. Untracked items are local tools only (`.held/`, `*.tmp.mjs`, `.phase0/`) | `git status` |
| Live site | `claimtrace.nahalabs.co.za`, Render `claimtrace-test`. The owner reported build id **`B8dt5OLl`** after deploying `4feeebf`. autoDeploy is OFF | Owner report, 17 Dec |
| **Build vs commit** | Building `4feeebf` locally gives **`index-BtJDfs6X.js`**, not `B8dt5OLl`. **Mismatch not explained.** See below | `logs/p0-main-build*.log` |
| Dependencies | `package-lock.json` is identical on main and PR #101. Installed vite is 8.4.0, the same as the lock. `npm run build` on main: exit 0 | `logs/p0-main-build.log` |

**Build-id investigation.** `build_id` is the Vite hash of `index-*.js` (`server.ts:497-500`). That hash depends on three build-time values: the commit string (`RENDER_GIT_COMMIT` or git), `CLAIMTRACE_AI_AGENTS_MENU` and `CLAIMTRACE_DATA_MODE` (`vite.config.ts:21`). The build is deterministic across paths: a separate worktree gave the same hash.

- With the Render values from `render.test.yaml` (synthetic, menu on, commit `4feeebfd`), the result is `BtJDfs6X`.
- Ten other environment combinations, and the 11 preceding main commits, also never produced `B8dt5OLl`.

Possible explanations, none of which I could check:

- a dashboard env value on Render that is not in the yaml;
- a different deploy;
- the id was taken from another deploy.

**To settle it, the owner needs to read the commit in the live page footer (`BUILD_COMMIT`) and `build_id` from `/api/health`.** Until then, the Phase 0 exit-gate item "deployed-build mismatch understood" is **NOT MET**.

**Routes and navigation (main):**
- `src/routes.ts`: route list and `LEGACY_ALIASES`. Unknown paths go to `/`, or to `/leakage` in a static preview (line 155). Redirects in `App.tsx:293-299` cover `/map-check`, `/ai-ops`, `/hub`, `/manager` and `/investigator`.
- `src/navigation.ts`: groups shown in the sidebar.
- `LayoutShell.tsx`: sidebar, top tabs and the mobile bottom nav.

**Tests on main (`4feeebf`, run 18 Dec 14:13-14:20 UTC, Node 24.13.0):**

| Check | Result | Evidence |
|---|---|---|
| `npm test` (hash-locked script) | 2772 tests: 2763 pass, **2 fail**, 7 skip. Both failures are `ERR_MODULE_NOT_FOUND robots-parser` in `externalResearch*.test.ts`, caused by a worktree setup gap (`external-research/node_modules` was missing), not by the code | `logs/p0-main-npmtest.log` |
| Same two files re-run after linking the sub-package modules | 19/19 pass | `logs/p0-main-extresearch.log` |
| **Net `npm test`** | **2789 tests: 2782 pass, 0 fail, 7 skip.** Matches the earlier main baseline | both logs above |
| CI gates (`tests/ci-gates/*.spec.ts`) | 479/479 pass | `logs/p0-main-gates.log` |
| Component tests (`src/components/*.test.ts`, not in `npm test`) | 292/292 pass | `logs/p0-main-components.log` |
| tsc (`npm run lint`) | exit 0, no output | `logs/p0-main-lint.log` |
| Wording gate | clean, 196 files | `logs/p0-main-wording.log` |
| `check-lock.mjs` | 44 locked tests present, PASS | `logs/p0-main-checklock.log` |
| Locked Playwright specs (`gate:lock`: checks, features, tenant), local chromium via `CT_CHROME` | 52 tests: **51 passed, 1 skipped**, exit 0 | `logs/p0-main-gatelock.log` |
| ESLint, licence and provenance scripts | **NOT TESTED** in this Phase 0 run. They passed on PR #101 earlier, but that was a different commit | — |

**Known failures:** none on main once the environment is fixed.

**Register vs implementation:** the register was written against main or the live site. PR #101 touches only CT-UX-010 among the 22 (login), plus adjacent copy in Case Workspace, NeedsOk, Home and the Claims queue. It does **not** fix any other finding (`git diff 4feeebf 9274d01` reviewed). Every classification below refers to **main**.

---

## B. Matrix of all 22 findings (main `4feeebf`)

Classifications: **Confirmed**, **Needs investigation**, **Previously fixed**, **Not reproduced**, **Assumption needing evidence**.

| ID | Sev (register → Phase 0) | Implementation | Repro / evidence | Expected | Actual | Classification | Next action |
|---|---|---|---|---|---|---|---|
| CT-UX-001 | P1 → P1 | `CaseWorkspaceView.tsx` 246-330 (`telecomRecords`, `relationshipRecords`, `geoRecords`, `docRecords`), `deathMatrix` 94-138; the heading at 351 drops "Synthetic example" when `insurerData` is true | Code: the record arrays are built without any data-mode check. RICA `state:'Verified'` is fixed (264); the funeral home is `'Verified'` (112); hospital and employer are fixed `'Pending'`. The sources say "simulated … (sample)" | In insurer mode, no simulated record is shown as a result | Simulated telecom, document, geo and relationship records render in insurer mode. Only the heading label changes | **Confirmed (code)**. Not yet seen in a browser in insurer mode, because :3200 runs synthetic | Add a render test in insurer mode as the repro (Phase 1) |
| CT-UX-002 | P1 → P1 | same file: 98, 105, 256, 274, 312 | Code: `state: flag ? 'Pending'/'Flagged' : 'Verified'` | "Verified" only with a positive verification record | No flag is shown as "Verified" | **Confirmed (code)** | Unit test on `deathMatrix` and the record builders |
| CT-UX-003 | P1 → P1 | `timelineEvents` 140-155 | Code: inception and death dates are computed backwards from `submitted_at` minus durations; line 152 hardcodes `'2026-11-25'` for "Flag raised" | Dates from records, or "unknown" | Reconstructed dates and a fixed flag date | **Confirmed (code)** | Unit test on `timelineEvents` |
| CT-UX-004 | P1 → P1 | `ClaimsPreviewView.tsx` 155-174 (Signals column only uses 5 claim booleans) | **Live on :3200** (`.phase0/app/_claims.txt`): row SYN-2001 shows "NOT FULLY ASSESSED · Shared bank account … waiting period" and **Signals: None**. Case Workspace says "Why this case is open: Deterministic review rule" while routing names other reasons (`_case_workspace.txt`) | One consistent account of risk, kept apart from verification gaps | Conflicting statements on the same row and screen | **Confirmed (code and running app)** | Component test asserting that Signals reflects route reasons |
| CT-UX-005 | P1 → P1 | `HomeView.tsx:65,76` `onNavigate('/needs-ok')` with no claim; `NeedsOkView.tsx:93-94` `selectedId = queue[0]` | Code, and the running app: `/needs-ok` opens on SYN-2006 (`_needs_ok.txt`) whichever row was used | Opens on the claim that was tapped | First queue claim selected | **Confirmed (code)**. Clicking a Home row was not run, because Home had no claim rows in this org state | Component test: tap row X, expect X selected |
| **CT-UX-006** | P1 → **P0** | See section C | API and browser probes | — | Misbinding possible from the UI and from the API; the server does not validate | **Confirmed. P0 Critical, OPEN, RELEASE BLOCKER** | See C and G |
| CT-UX-007 | P1 → P1 | `NeedsOkView.tsx:70-76,120-125,254-262`; centre panel 202-240 | Code: 5 free checkboxes. "Open the original evidence" has no link to originals on the page, only the text "Original documents live in Evidence". Ticking needs no evidence to have been opened | Evidence visible, or opening it recorded, before the attestation | Attestation without access | **Confirmed (code)** | Test: the checkbox is disabled until evidence is opened (product decision needed) |
| CT-UX-008 | P1 → P1 | `ClaimsPreviewView.tsx:70-71` initial `noticeText` with "15 December 2026"; no reset on `selectedClaimId` change (only setter calls at 247 and 256) | Code | Template per claim, date computed | Fixed date; text carries over when switching claims | **Confirmed (code)** | Component test: edit, switch claim, expect reset |
| CT-UX-009 | P1 → P1 | `ClaimsPreviewView.tsx:135` literal `R 0` | **Live** (`_claims.txt`): "Paid out R 0" | Value from records, or "not recorded" | Hardcoded | **Confirmed** | Test that it renders from data |
| CT-UX-010 | P1 pending retest → P1 on main | `LoginView.tsx` (main): `signInWithPassword` form (76-87) plus `<OrgAccountAuth>` below (line 57 of the excerpt); insurer mode shows only the org form | Code on main: synthetic mode shows two forms, and the main form calls `/api/auth/login`, which does not know org accounts. PR #101 (`signInAnyAccount`) fixes the rejection; the residual is one failed-attempt count on the other system | One form for all accounts | Two forms; org account refused in the main form | **Confirmed on main, fixed in PR #101 (not merged, not deployed)** | Merge decision belongs to the owner |
| CT-UX-011 | P2 → P2 | `EvidenceIngestion.tsx` / `EvidenceVaultView.tsx` "(NOT NULL)"; "Merkle root" in `EvidenceVaultView` and `ProposedControlsView`; `api_key_header` in `IntakeView`; `CLAIMTRACE_AI_MODEL` in `AiConnectionCard`; "loopback" in `aiRegister.ts:44`; vault screenshot shows "content_hash and prev_chain_hash" | grep plus screenshot `.phase0/ui/B-ref-overwritten.png` | Plain language | Jargon present | **Confirmed in part**. The "Render restart" string was not found in `src/` | Find where the Render text comes from (server messages?) |
| CT-UX-012 | P2 → P2 | `LayoutShell.tsx` sidebar with sub-items, plus top module tabs, plus inner case tabs | Screenshot: the sidebar "Compliance" sub-items and the top tabs list the same 5 items | One clear navigation layer | Duplicated layers | **Confirmed** | Design work (Phase 2) |
| CT-UX-013 | P2 → P2 | `App.tsx:300-301` BootSplash when `loading && !data`; Suspense at 408 | Code only. No repeat-flash repro attempted | — | — | **Needs investigation**. The repro must be on the live build, which is blocked by the build-id question | Record a session on the live site |
| CT-UX-014 | P2 → P2 | AI agent views | Not exercised | — | — | **Assumption needing evidence** | Owner-observed walkthrough plus provider logs |
| CT-UX-015 | P2 → P2 | Look-back and Value views | Not exercised | — | — | **Needs investigation** (layout repro at 1440 and 390 px) | Screenshots |
| CT-UX-016 | P2 → P2 | `LayoutShell.tsx:55` Claims matcher: `/claims`, `/investigate`, `/review` only | Code | Claims tab highlighted on `/case-workspace` | Not highlighted | **Confirmed (code)** | Unit test on the matcher |
| CT-UX-017 | P2 potential → P2 | `App.tsx:63-87` `loadState`: no sequence guard or AbortController; called from 15+ places | Code. The race was not reproduced | Latest response wins | An older response can overwrite a newer one | **Confirmed (code); race not reproduced** | Test with delayed fetches |
| CT-UX-018 | P2 → P2 | `CaseWorkspaceView.tsx:578-590` `role="dialog"`, no `aria-modal`, no focus move, trap, return or Escape | Code | Accessible modal | Missing | **Confirmed (code)** | Component and a11y test |
| CT-UX-019 | P2 → P2 | — | Screen reader not run | — | — | **Assumption needing evidence** (NOT TESTED: no screen reader in the sandbox) | Manual NVDA or VoiceOver pass |
| CT-UX-020 | P3 → P3 | `routes.ts:155` | **Live**: `/no-such-route-p0` renders text identical to Home (`.phase0/app`) | Not Found page | Silent Home | **Confirmed** | Route test |
| CT-UX-021 | P2 → folded into P0 | `EvidenceVaultView.tsx` manual form (`#ev-case`, posts `/api/vault/evidence`) and `EvidenceIngestion` (`#ingest-case-ref`, posts `/api/vault/ingest`) on one page | Browser: both fields visible, each with its own case ref (`.phase0/ui/log.txt`) | One flow with an unmistakable claim | Two forms, two endpoints, two independent case refs | **Confirmed**. Root of part of 006 | Fix together with 006 |
| CT-UX-022 | P2 → P2 | Route structure: Needs OK, Case Workspace, Vault and checks are separate routes; the vault is not claim-scoped | Running app: vault opened after SYN-2007 still shows `SYN-RC-004` | Claim context carried | Re-entry needed | **Confirmed (structure)** | Phase 2 design |

**Extra findings (not in the register), found during Phase 0:**

- **NF-1 (proposed P1, security).** `POST /api/vault/simulate-tamper` and `/api/vault/restore` (`server.ts:1219-1238`) have no role gate and no data-mode gate. `store.simulateTamperAttack` (`server/store.ts:1660`) alters a stored evidence item's `content_summary` and breaks the chain.
  - Probe (`.phase0/tamper-probe.json`): the **policyholder, agent, finance and executive** sample roles all got 200, and the chain turned invalid. Restore was also open to all.
  - The button is shown to the claims handler (screenshot).
  - Insurer mode with Postgres: **NOT TESTED**.
- **NF-2 (P3).** NeedsOk "What happened" renders "Funeral claim SYN-2006 () was flagged", with empty brackets (`_needs_ok.txt`).

---

## C. Evidence Vault security report (CT-UX-006)

### Code path (identical on main and PR #101)

1. **UI.**
   - `EvidenceVaultView.tsx:40`: `caseRef` defaults to `'SYN-RC-004'`. The manual form posts `/api/vault/evidence` (metadata only).
   - The page renders `<EvidenceIngestion defaultCaseRef={caseRef}>` (260-263).
   - `EvidenceIngestion.tsx:128`: `useState(defaultCaseRef || 'SYN-RC-004')` is read **once** and never re-synced.
   - Lines 272-273 **overwrite** the case ref with `suggested_case_ref`, the first reference found in the dropped file (`evidenceIngestion.ts:230,435`; regex `SYN-RC-\d+|SYN-POL-\d+|CLM-…|POL-…`).
   - The field `#ingest-case-ref` is free text (825). Submit is at 403-418.
   - The page is not claim-scoped: there is no claim from the URL or the route.
2. **API.**
   - `POST /api/vault/ingest` (`server.ts:1077`) and `POST /api/vault/evidence` (1048) pass a role gate (`evidenceWriteGate.ts`).
   - Neither checks `case_ref` against the tenant's claims.
   - When `case_ref` is missing, ingest falls back to the hardcoded `SYN-RC-004` (about line 1135).
3. **Store.** `store.appendEvidence` (`server/store.ts:1524`) checks the tag, tamper state and chain. `case_ref` is part of the chain hash. Ids are sequential `EVD-NNNN`.
4. **Database.** `evidence_items.case_ref TEXT NOT NULL` (`001_initial_schema.sql:42`) has **no foreign key to claims**. An append-only trigger applies; RLS is org-scoped (`006_core_tables_rls.sql:31-34`).
5. **Display.** `server/forensicDesk.ts:63` attaches evidence to a claim where `case_ref === claim_id`. A misbound item therefore **appears on the other claim**.

### The six tests

| Test | Method | Result | Evidence |
|---|---|---|---|
| A: normal association (claims A and B) | API, claims manager of org a1 | 201. SYN-2001 → `EVD-0001`, read back with the right claim. Chain valid | `vault-probe.json` |
| B: switch claim mid-upload | **Real browser.** The handler types `SYN-2001` into the upload form, then stages `statement-POL-SYN-2002.txt`, then clicks "Process & Seal" | The field silently changed to **`POL-SYN-2002`**. The POST sent `case_ref:"POL-SYN-2002"`. Stored as **`EVD-0013`, case_ref `POL-SYN-2002`, which is not a claim in this tenant** (`claim_exists:false`). No warning was shown | `ui/log.txt`, `ui/B-ref-overwritten.png` |
| C: tamper the claim id in the request | API | Another real claim of the same tenant: 201. Unknown `NO-SUCH-CLAIM-999`: **201**. Omitted with the document naming `CLM-OTHER-77`: **201 stored as `SYN-RC-004`**. Omitted with no reference: **201 `SYN-RC-004`**. `/evidence` with `FOREIGN-TENANT-CLM-1`: **201**. Another org's handler sealing to `SYN-2001` (not its claim): **201** | `vault-probe.json` |
| D: stale selection or cached state | Real browser: open Case Workspace on **SYN-2007**, then go to `/vault` | Both forms show **`SYN-RC-004`**, not SYN-2007. The upload form never follows the manual form (one-time state). Two independent case-ref fields on one page | `ui/D-vault-after-claim-SYN-2007.png`, `ui/log.txt` |
| E: repeated or concurrent submissions | API | The same `Idempotency-Key` twice gave **two records** (`EVD-0007`, `EVD-0008`): the key is ignored. 3 concurrent posts gave 3 distinct ids, each with its own correct case and no cross-mixing | `vault-probe.json` |
| F: seal, then retrieve via another claim | API | Chain verify valid (12 items). Original download: own admin 200; other org's handler **404**; the other org cannot see the item. A sealed item keeps whatever `case_ref` was sent, permanently | `vault-probe.json` |

### Answers to the required questions

- **Owning claim:** whatever string was in `case_ref` at submit time. It can come from typing, the `SYN-RC-004` default, or the file's first reference.
- **Persisted claim id:** `evidence_items.case_ref`, free text, inside the chain hash.
- **Server-side validation:** **none** against the tenant's claims, on either endpoint. Role and tenant gates work.
- **Does sealing preserve the association?** Yes, exactly as sent. A **wrong** binding is therefore sealed and cannot be edited (append-only plus hash chain).
- **Does request manipulation bypass the frontend?** Yes. Any string is accepted, including non-existent claims.
- **Database enforcement:** none. There is no foreign key and no check.
- **Test coverage:** `uploadEvidenceE2E.test.ts` covers the happy path only. `workspaceEvidenceSafety.test.ts:46` covers a different endpoint (`/claims/:id/evidence-links`, where a foreign claim gets 422). **No test covers vault `case_ref` validation.**
- **Tenant isolation:** holds. No cross-org read or download was possible.

### Final risk

**CT-UX-006: P0 Critical, OPEN, RELEASE BLOCKER.** Misbinding is reproducible from the normal UI (Test B) and from the API (Test C). It is not prevented by the server or the database. Once sealed, it is permanent, and it is displayed on the wrong claim's forensic desk.

---

## D. Open P0/P1 release blockers

| ID | Why it blocks |
|---|---|
| CT-UX-006 (P0) | Evidence can be permanently sealed to the wrong claim or to a non-existent one, with no server check |
| NF-1 (proposed P1) | Any signed-in role, including external roles, can break the evidence chain. Needs an owner decision on severity |
| CT-UX-001, 002, 003 | Simulated or derived facts shown as verified facts on the claim screen in insurer mode |
| CT-UX-004, 005, 007, 008, 009 | Wrong claim selected, attestation without evidence, wrong notice text or date carried across claims, false "R 0" |
| CT-UX-010 | Open on main and on the live site. The fix sits in PR #101, awaiting the owner |
| Build mismatch | Deployed build id cannot be tied to `4feeebf` |

## E. Previously fixed findings (not reopened)

- **F-29, F-30, F-31, F-33 and the brand-link `aria-label`** are recorded in the register as already fixed. I did not reopen them.
- No register item was found fixed on main.
- CT-UX-010 is fixed only on PR #101 (evidence: `src/lib/auth/signInAny.ts`, `LoginView.tsx`, and the PR #101 test numbers), not on main.

## F. Unverified findings and what is needed

| ID | Missing evidence |
|---|---|
| Build id | Owner reads the footer commit and `/api/health` `build_id` on the live site |
| CT-UX-013 | Screen recording of navigation on the live build, plus the network timeline |
| CT-UX-014 | AI walkthrough with provider logs (synthetic). Approval prompts captured |
| CT-UX-015 | Screenshots at 1440 and 390 px of Look-back and Value & Reports |
| CT-UX-017 | Delayed-response test to show the race (code risk confirmed) |
| CT-UX-019 | A manual screen-reader pass (NVDA or VoiceOver). Not possible in the sandbox |
| CT-UX-001 / 005 | Browser confirmation in insurer mode; tapping a Home row with routed claims present |
| NF-1 | Behaviour in insurer mode with Postgres (append-only trigger may block the update) |
| ESLint, licences, provenance on main | Not run in Phase 0 |

## G. Proposed remediation order (not executed)

1. **CT-UX-006 server first.**
   - Validate `case_ref` against the tenant's claims on `/api/vault/ingest` and `/api/vault/evidence`.
   - Remove the `SYN-RC-004` fallback.
   - Honour `Idempotency-Key`.
   - Add a negative test for each of tests B to F.
2. **CT-UX-006 and 021 UI.**
   - Scope the vault to a claim from the route.
   - Never overwrite the chosen claim silently: show a suggestion with a confirmation instead.
   - Re-sync or remove the duplicate case-ref state.
   - One upload flow.
3. **NF-1.** Role gate, plus a data-mode gate (synthetic only), for simulate-tamper and restore.
4. **CT-UX-001, 002, 003.** Truthful states in insurer mode: "Not checked" instead of "Verified", and no derived or hardcoded dates.
5. **CT-UX-005, 008, 009, 004, 007.** Claim carried in navigation, per-claim notice state, data-driven paid-out figure, a single risk summary, evidence-gated attestation.
6. **CT-UX-010.** Owner decision on PR #101.
7. **P2 and P3 items** (016, 018, 020, 017, then 011-015, 019, 022) in Phase 2.

All of this respects the preservation rules: no `ledgerStages.ts` or `timers.ts` edits, old URLs kept, leads never verdicts.

## H. Files and components affected (not modified)

- `server.ts` (vault routes 1048, 1077, 1202-1238)
- `server/store.ts` (`appendEvidence` 1524, `simulateTamperAttack` 1660, `restoreValidChain` 1688)
- `server/evidenceWriteGate.ts`, `server/forensicDesk.ts`
- `db/migrations/001_initial_schema.sql` (new migration needed, not an edit)
- `src/components/EvidenceVaultView.tsx`, `EvidenceIngestion.tsx`, `src/lib/engine/evidenceIngestion.ts`
- `src/components/CaseWorkspaceView.tsx`, `ClaimsPreviewView.tsx`, `NeedsOkView.tsx`, `HomeView.tsx`, `LayoutShell.tsx`, `LoginView.tsx`
- `src/App.tsx`, `src/routes.ts`, `src/navigation.ts`
- New tests in `server/` (vault validation) and `src/components/*.test.ts`

## I. Owner approval gate

**Phase 0 complete? Not fully.**

- **Done:**
  - baseline tests on main;
  - all 22 findings classified;
  - CT-UX-006 reproduced in the UI and the API, with backend and DB enforcement checked;
  - every P1 has either code-level repro evidence or a stated gap.
- **Open exit-gate item:** the deployed build id `B8dt5OLl` does not match a local build of `4feeebf`. The owner needs to confirm the live commit from the footer and `/api/health`.

**Safe to proceed to Phase 1?** Only once the owner:

1. confirms the live commit;
2. accepts CT-UX-006 as the first fix (server-side validation before any UI work);
3. decides the severity of NF-1;
4. decides on PR #101 (it is independent of these findings).

Until then: no implementation, no merge, no deploy.

# ClaimTrace — Consolidated UX Defect Register & Controlled Arena AI Remediation Brief

**Date:** 18 December 2026  
**Repository:** https://github.com/Naha1981/claim-trace  
**Live application:** https://claimtrace.nahalabs.co.za  
**Target:** Frontend, UI, UX and claims-handler workflow remediation  
**Change policy:** Work on a separate branch. Do not push to `main`, merge, deploy, or modify production data.

---

## 1. Purpose and evidence standard

This brief combines:

1. The owner's hands-on walkthrough findings.
2. A code inspection of the current repository's React/Vite frontend, including `src/App.tsx`, `src/navigation.ts`, `src/components/LayoutShell.tsx`, `HomeView.tsx`, `ClaimsPreviewView.tsx`, `NeedsOkView.tsx`, `CaseWorkspaceView.tsx`, and the existing UX/accessibility reports.
3. Existing repository guardrails in `AGENTS.md` and `docs/RELEASE_PROTOCOL.md`.

The inspection is not a claim that the deployed website is running the exact same commit as the code reviewed. Before changing anything, Arena AI must identify the live build/commit and compare it with the repository branch. Where the walkthrough and current code disagree, reproduce the issue against the exact build and record the result.

**Evidence labels used below:**
- **Owner-observed:** Seen during the owner's walkthrough; not necessarily independently reproduced in code.
- **Code-confirmed:** The current frontend source contains the behaviour or implementation described.
- **Potential:** A credible issue from static inspection that must be reproduced before it is treated as a confirmed defect.
- **Historical report:** Appears in a checked-in QA report but may have been fixed later. Re-test; do not automatically reopen it.

## 2. Severity scale

Use the severity definitions from `docs/RELEASE_PROTOCOL.md`:

- **P0 — Critical / release blocker:** Exposes another insurer's data, loses or misattributes evidence/data/money, or prevents the main claims task. Do not release while a confirmed P0 remains.
- **P1 — High:** A core screen or workflow is materially wrong or misleading, or a human control can be bypassed or falsely attested.
- **P2 — Medium:** A real usability, reliability, accessibility or efficiency problem with a workaround.
- **P3 — Low:** Cosmetic, orientation or edge-case friction with limited impact.

A potential cross-claim evidence misfiling is marked **P1 pending reproduction**; escalate it to **P0** if an actual insurer's evidence can be sealed or associated with the wrong claim.

---

## 3. Consolidated defect register

| ID | Severity | Area | Consolidated defect | Evidence status |
|---|---|---|---|---|
| CT-UX-001 | **P1 High** | Data provenance / insurer mode | Synthetic relationship, telecom, document, geospatial and AI evidence records can be rendered in the Case Workspace even when insurer mode changes the page heading to remove the synthetic label. | Code-confirmed |
| CT-UX-002 | **P1 High** | Verification status | Identity/death checks can display `Verified` merely because an adverse flag is absent, rather than because a source check actually ran and returned a verified result. | Code-confirmed |
| CT-UX-003 | **P1 High** | Case timeline / audit credibility | Timeline dates are partly reconstructed from durations and include a hardcoded `2026-11-25` event. A derived or fixed date can look like an actual historical event. | Code-confirmed |
| CT-UX-004 | **P1 High** | Risk signals / queue scan | A row can show `Signals: None` while another risk explanation or route finding is present. Risk indicators and verification gaps are not consistently separated. | Owner-observed; code-supported |
| CT-UX-005 | **P1 High** | Claim context / navigation | Opening a claim from Home sends the user to `/needs-ok` without passing the claim ID; the destination selects the first claim by default. Users can land on a different claim from the one they clicked. | Code-confirmed |
| CT-UX-006 | **P1 High; escalate to P0 if reproduced** | Evidence Vault / claim binding | Walkthrough showed conflicting prefilled claim IDs and an evidence-sealing action that could associate one claim's document with another claim. Duplicate-looking upload/sealing forms increase the risk. | Owner-observed; needs isolated reproduction |
| CT-UX-007 | **P1 High** | Human decision workflow | The decision screen requires five inspection checkboxes, but the original evidence is not necessarily visible in the same decision context. A handler can tick attestations without actually opening the source material. | Owner-observed; code-supported |
| CT-UX-008 | **P1 High** | Claimant notice workflow | The notice template has a fixed expected-completion date of 15 December 2026 and its text state is not keyed to the selected claim. Switching claims can carry the previous claim's wording/date into the next claim. | Code-confirmed |
| CT-UX-009 | **P1 High** | Financial display | Claims queue `Paid out` is hardcoded to `R 0` instead of being derived from the relevant data source/state. A displayed zero can be mistaken for a real zero. | Code-confirmed |
| CT-UX-010 | **P1 High pending retest** | Authentication UX | Walkthrough reported two stacked login forms and the primary sign-in action rejecting organisation accounts. This blocks onboarding if reproducible. The older checked-in UX report recorded successful sign-in in its own test run, so the exact deployed build and all account types must be retested. | Owner-observed; historical evidence conflicts |
| CT-UX-011 | **P2 Medium** | Admin / technical language | Business users reportedly see infrastructure and developer details such as model IDs, Render restart instructions, loopback bridge addresses, REST URLs, `api_key_header`, `(NOT NULL)`, SHA-256 and Merkle-root terminology. | Owner-observed; page-by-page code retest required |
| CT-UX-012 | **P2 Medium** | Information architecture | Three competing navigation layers (large sidebar, top module tabs, and inner case tabs) create duplicate concepts, long tab strips and uncertainty about where work is done. | Owner-observed; code-confirmed structure |
| CT-UX-013 | **P2 Medium; verify build first** | Loading / perceived performance | Walkthrough showed repeated full-screen `Loading your workspace...` transitions and skeleton flashes between modules. The current `App.tsx` shows the full BootSplash when initial data is absent; ordinary route changes also use route-level Suspense loading. Reproduce against the live build before changing it. | Owner-observed; partial code support |
| CT-UX-014 | **P2 Medium** | AI touchpoints | AI tools require users to type prompts for routine next steps; the walkthrough encountered provider errors. The browser agent requested approval for low-impact read-only clicks, and video summaries add wait time where a structured summary may be faster. | Owner-observed |
| CT-UX-015 | **P2 Medium** | Look-back / reporting hierarchy | Large upload/sample-loader panels push look-back results below the fold. The Value & Reports area has many separate destinations, including sparse pages that could be grouped without removing their functions. | Owner-observed; navigation structure code-confirmed |
| CT-UX-016 | **P2 Medium** | Mobile navigation | The mobile bottom navigation's Claims matcher does not include `/case-workspace`, so the current destination may not be indicated while a Case Workspace is open. | Code-confirmed |
| CT-UX-017 | **P2 Medium — potential** | Async state / role transitions | `loadState()` can be invoked by route, role and claim-added events but has no visible request-sequence guard or abort mechanism. A slow older response may overwrite a newer view's data. Reproduce with delayed/out-of-order responses. | Potential; code-confirmed absence of guard in inspected function |
| CT-UX-018 | **P2 Medium** | Evidence Inspector accessibility | The Case Workspace implements its own dialog. The component does not visibly declare `aria-modal`, manage focus entry/return, trap focus or close on Escape. Verify whether a global utility supplies any of these behaviours; otherwise fix it. | Code-confirmed local implementation; global behaviour unverified |
| CT-UX-019 | **P2 Medium / assurance gap** | Accessibility | The checked-in accessibility report records keyboard-only and screen-reader checks as not tested, while the later release-gate addendum records a keyboard walk as completed. Screen-reader reading order remains unproven. Refresh evidence against the exact target build instead of relying on either stale report alone. | Conflicting historical reports; re-test required |
| CT-UX-020 | **P3 Low** | Invalid routes | An unknown route silently falls back to Home (or `/leakage` in static preview) rather than displaying a Not Found page with a safe way back. | Code-confirmed |
| CT-UX-021 | **P2 Medium** | Evidence Vault form clarity | The walkthrough found two upload/sealing forms on one screen, with technical fields exposed. Determine whether these are genuinely duplicate operations or distinct steps; make their purpose and claim binding unmistakable. | Owner-observed; code retest required |
| CT-UX-022 | **P2 Medium** | Findings review / evidence access | Risk explanations, source documents, checks and human decisions are distributed across separate screens. A handler must leave the claim, re-enter references and return to the decision queue. | Owner-observed; code-supported by current route structure |

### Important exclusions: do not reopen already-fixed items without new evidence

The repository contains later fixes that supersede parts of older QA reports. In particular:

- The current brand link has `aria-label="ClaimTrace home"`; do not reopen the old mobile logo-name defect solely from the older accessibility report.
- The older `UX-01` Home empty-workspace contradiction is recorded as fixed in the 16 December release-gate addendum (`F-30`). Re-test only if it reappears.
- The older contrast issue is recorded as fixed (`F-29`). Re-run axe after visual changes, but do not assume it is still open.
- The older `View as` role switcher and fictional wording issue is recorded as fixed (`F-31`). Do not reintroduce it.
- The earlier `Not for your role` menu highlight defect is recorded as fixed (`F-33`).
- The release-gate addendum reports a keyboard-only walk, but screen-reader support and current-build coverage still need explicit verification.

These exclusions are important: Arena AI must not waste time re-fixing resolved defects or undoing later work.

---

## 4. Target user experience

Redesign around the claims handler's job, not the backend module structure. Keep the visual language that is already working: light-first enterprise presentation, calm neutral surfaces, restrained brand green, clear typography, readable tables, and the existing dark-mode option.

### Proposed information architecture

Use five operational destinations, with Admin kept separate and role-gated:

1. **Daily Triage** — Home, Needs Your OK, Claims queue, Before payout and Finding reviews. This is the default landing page.
2. **Claims & Case Workspace** — one persistent claim context for overview, timeline, evidence, identity, address/geospatial, telecom/bank, relationships, AI-assisted leads, human decisions and audit history.
3. **Portfolio Intelligence** — look-back scans, six-month audit, Risk Radar, Relationship Map and investigation rooms.
4. **Recovery** — recovery desk, legal escalation, case/recovery assignment, bank reconciliation and dispatch.
5. **Board & Finance** — savings ledger, executive board, evidence/value, finance sign-off, costs, invoices and board reports.

**Admin & Connections** should sit in a clearly separate lower navigation group and only be visible to authorised roles. It should contain users/roles, integrations, data-source status, AI health and POPIA/privacy controls.

This is a grouping proposal, not permission to delete routes. Preserve every existing capability and old URL. Existing pages can become subviews, tabs, drawers or links inside the new workspaces. Keep backwards-compatible route aliases.

### Daily Triage queue row

Each row should make the next action clear without requiring a user to read small explanatory text:

`Claim reference | claim amount | SLA/deadline | Risk signals | Verification gaps | owner | one clear action`

Risk signals and data completeness must be separate fields. Never show `Signals: None` if a rule has fired. Never infer that a check passed because no signal exists.

### Single Case Workspace

When a claim is opened, keep its claim ID visible and persistent. The workspace should include:

- A compact case header: claim reference, status, amount, SLA, assigned owner and data-mode/provenance status.
- A small, non-overflowing set of case tabs: **Overview**, **Evidence & Forensics**, **Identity / Address / Network**, **Decisions & Audit**. If more detail is needed, use sub-sections within a tab rather than a second competing navigation bar.
- A contextual evidence viewer with original document, extracted fields, provenance, verification state and custody information.
- A clearly visible decision panel with alternatives, reasoned-decision field and authorised actions.
- Claim-scoped actions. Address, SIM/RICA, document, network and vault actions must inherit the open claim ID; users must not retype it or accidentally work on another claim.

Do not automatically execute external or sensitive checks merely to make the interface look complete. Run a check only when its data source is configured, enabled, authorised and permitted by the existing policy. A missing result must remain `Not checked` or `Unavailable`, not `Verified`.

### Human decision design

- Keep the human as the decision-maker.
- Show original evidence and its limitations at the point of decision.
- Replace meaningless checkbox theatre with truthful evidence-view events plus an explicit human attestation and a reasoned disposition.
- Do not remove role authorisation, dual approval, maker-checker, or audit requirements.
- No automated decline, payout, freeze, claimant message, legal notice or other external side effect.

### AI design

- Provide grounded, pre-populated next-human-check suggestions where the existing data supports them; do not make users type routine prompts to get basic workflow guidance.
- Clearly label each statement as `Confirmed`, `Assumption` or `Not found` where applicable.
- Keep the AI optional and useful; a 2–4 line structured summary should be the fast default. Video may remain an optional secondary feature.
- A second-person approval remains required for OSINT identifier approval and any other action required by existing policy. Do not bypass policy just to reduce clicks.
- If a provider is unavailable, show a plain-language unavailable state and a useful manual alternative; do not show raw provider errors.

---

## 5. Controlled remediation plan

### Phase 0 — Freeze, baseline and verify the build

1. Read `AGENTS.md`, `docs/RELEASE_PROTOCOL.md`, `docs/LOCKED.json`, and the current defect/QA reports before editing.
2. Identify the exact `main` commit and the live website's build ID/commit (the app exposes build information in the account menu). State whether they match.
3. Create a new branch from the reviewed current `main`, for example `arena/ux-remediation-2026-12-18`. Do not work directly on `main`.
4. Run the existing tests and capture a baseline before making changes. Save the test output and screenshots.
5. Reproduce owner-observed issues against an isolated test copy with synthetic data and test accounts. Never run destructive tests against the live site or real insurer data.
6. Update this register with `Confirmed`, `Not reproduced`, `Already fixed`, or `Needs product decision`, including steps, role, data mode, viewport and evidence.

**Phase 0 exit gate:** No implementation begins until the deployed-build mismatch is understood and every P1 item has a reproducible test or a clear statement of what evidence is missing.

### Phase 1 — Correctness and trust before cosmetics

Fix in this order:

1. CT-UX-001: separate synthetic/demo artefacts from insurer data views. No fictional evidence, sample RICA, sample document or invented relationship may appear as insurer evidence.
2. CT-UX-002: make verification states source-driven. Absence of an adverse flag is not a successful verification.
3. CT-UX-003: use actual source/audit timestamps for the timeline. Label calculations as estimates; remove fixed historical events from live timelines.
4. CT-UX-004: reconcile all route/rule findings with the visible signal chips; separate risk signals from missing checks.
5. CT-UX-005 and CT-UX-006: preserve the exact claim anchor through navigation and evidence upload/sealing. Add explicit claim binding and reject mismatched claim references.
6. CT-UX-007: make evidence visible and accessible before a decision can be attested; preserve human reasons and authorisation.
7. CT-UX-008 and CT-UX-009: make notice drafts claim-specific and values source-driven; never display a hardcoded `R0` as a live figure.
8. CT-UX-010: reproduce and fix the organisation sign-in path if the current build still has the failure.

If any fix requires a database schema change, permission change, altered business rule, new external integration, or a change to an API contract, stop and produce a separate backend-impact proposal. Do not quietly expand the frontend task.

### Phase 2 — Simplify navigation and workflow

1. Implement the proposed five operational destinations and the separate Admin group.
2. Consolidate duplicate top-level navigation concepts and remove overflowing tab bars.
3. Preserve all existing functionality through subviews, route aliases or contextual navigation. Do not delete components, routes or feature flags as a shortcut.
4. Build Daily Triage as the task-first landing page: urgent claims, verification needed, post-pay leads and ready-for-human-review states.
5. Build the Case Workspace as the single claim anchor. Integrate claim-scoped evidence/check tools without requiring manual re-entry of the claim ID.
6. Reorganise Board & Finance and Look-back screens so key outputs appear before large upload/sample-loader controls.

### Phase 3 — Micro-interactions and operational polish

1. Unify sign-in into one clear organisation/sample entry path while retaining the correct authentication mechanisms and role boundaries.
2. Move developer and infrastructure controls into Admin/Diagnostics. Business users should see plain-language connection status and next steps.
3. Keep the application shell persistent across route changes. Use local skeletons or in-place progress states; do not blank the whole application for ordinary navigation.
4. Add request cancellation/sequence protection for route- and role-scoped data loads. A stale response must not overwrite a newer route/role view.
5. Keep AI summaries short and immediate where possible; video remains optional.
6. Provide a proper Not Found page for invalid URLs.
7. Correct the mobile navigation's active-state logic for `/case-workspace` and all current routes.
8. Correct Evidence Inspector dialog behaviour: accessible name, `aria-modal`, focus entry/return, Escape handling and keyboard-safe focus behaviour.

### Phase 4 — Regression, accessibility and acceptance

Run all applicable checks from the repository instructions. At minimum:

- `npm test`
- `npx tsx --test tests/ci-gates/*.spec.ts`
- `npm run lint`
- `npx eslint <changed files>`
- `npm run check:wording`
- `npm run build`
- `npm run gate:lock`
- Relevant Playwright/browser E2E tests and new targeted tests for every confirmed defect.

Run the app in a real browser on an isolated environment and test:

- Signed out, organisation sign-in, and all applicable roles.
- Sample mode and insurer mode separately.
- Desktop 1440×900 and 1366×768; tablet 1024×768 and 768×1024; mobile 390×844.
- Keyboard-only navigation, focus visibility, dialog focus handling, screen-reader reading order, WCAG AA contrast and reduced-motion behaviour.
- Slow network, delayed/out-of-order API responses, failed AI connection, failed map/provider connection, empty data, missing verification, duplicate claim reference and incorrect claim ID.
- Full claim journey: queue → open exact claim → inspect source evidence → run an authorised check → record a reasoned human decision → inspect audit trail → return to queue without losing context.

For every defect, provide a regression test that fails before the fix and passes after it. Do not weaken, delete or rewrite locked tests just to get a green result.

### Phase 5 — Report and handover

Produce:

1. Updated defect register with before/after status, severity, evidence and test IDs.
2. Screenshots of each fixed screen at desktop and mobile sizes.
3. List of files changed and a short explanation of each change.
4. Test commands actually executed and their exact pass/fail counts.
5. Explicit list of anything not tested or requiring a backend/product decision.
6. A route/feature preservation map showing where each old capability now lives.
7. A rollback note describing how to revert the branch safely.

Do not merge or deploy. Present the branch, commit IDs, evidence and outstanding decisions for owner review.

---

## 6. Non-negotiable preservation rules

These are hard constraints, not suggestions:

- **Never push to `main`. Never merge or deploy without the owner's approval.**
- Do not edit `src/lib/engine/ledgerStages.ts` or `src/lib/engine/timers.ts`.
- Do not change the locked `npm test` script or locked tests unless the owner explicitly approves a separate test change.
- Do not change claim decision rules, risk scoring, payout behaviour, financial attribution, maker-checker, role permissions, tenant isolation, evidence custody or audit semantics as part of a visual redesign.
- Do not add Firebase/Firestore features. `AGENTS.md` says PostgreSQL is the source for client-visible data and Firebase files are starter-template leftovers.
- Do not introduce paid dependencies. Check licences before adding any dependency; prefer the existing stack.
- Never use real personal data in fixtures or screenshots. Keep synthetic records clearly labelled.
- No simulated value in an insurer/live path. Never turn `Not checked`, `Unavailable`, `Unknown` or `No data` into `Verified`, `Passed` or `R0` unless the actual source says so.
- Every client-visible query remains scoped to the signed-in tenant. Never weaken tenant isolation.
- Never send personal data to an unapproved model/provider. Do not add external AI calls, telemetry payloads or new data egress.
- Leads, never verdicts. No automated adverse action. An agent must not submit forms, message claimants, pay, decline, freeze, or litigate on anyone's behalf.
- Preserve all old URLs or add safe redirects. Do not silently send an unknown route to Home.
- Never expose raw error codes, secrets, API keys, host internals or implementation jargon to ordinary business users.
- Keep light mode as default, retain the dark-mode toggle, use existing design tokens and brand green, and meet WCAG AA.

---

## 7. Paste-ready Arena AI instruction

You are modifying the private NahaLabs ClaimTrace repository:

**Repository:** https://github.com/Naha1981/claim-trace  
**Live reference only (do not modify or test destructively):** https://claimtrace.nahalabs.co.za

Your assignment is to execute the **ClaimTrace Consolidated UX Defect Register & Controlled Remediation Brief dated 18 December 2026**. Treat this document as the implementation scope and `AGENTS.md` plus `docs/RELEASE_PROTOCOL.md` as mandatory repository rules.

### Your operating method

1. First inspect the current branch, commit, working tree and the live build identifier. Tell me whether the live app matches the code you are reviewing. Do not assume it does.
2. Read `AGENTS.md`, `docs/RELEASE_PROTOCOL.md`, `docs/LOCKED.json`, the current UX/accessibility reports and relevant components/tests. Inspect the actual code before proposing edits.
3. Create a new branch from the current reviewed `main`, named `arena/ux-remediation-2026-12-18` (or a unique equivalent). Never edit or push to `main`.
4. Reproduce and classify the register findings before fixing them. Record `Confirmed`, `Not reproduced`, `Already fixed` or `Needs product decision`, with the exact role, data mode, route, viewport, reproduction steps and evidence.
5. Fix P1 data-truth, claim-context, evidence-binding and decision-workflow defects before changing navigation or styling.
6. Then implement the information-architecture and interaction changes in Phases 2–3. Preserve all old functionality and direct URLs. Group existing screens; do not delete them.
7. Add a regression test for every confirmed defect. Tests must fail on the old behaviour and pass on the fixed behaviour. Do not weaken assertions or remove locked tests.
8. Run the full required checks and browser tests in Phase 4. Use synthetic fixtures and isolated databases only.
9. Produce the Phase 5 evidence and handover report. Stop at a reviewable branch. Do not merge, push to main, publish or deploy.

### Execution boundaries

- This is primarily a frontend/UI/UX remediation. If a defect requires database, API contract, role permission, tenant-isolation, business-rule, financial-calculation or external-integration changes, do not make that change silently. Document the required backend change, impact, test plan and ask for owner approval.
- Do not alter `src/lib/engine/ledgerStages.ts`, `src/lib/engine/timers.ts`, the locked test script, locked tests, authentication authority, role permissions, tenant boundaries or audit/evidence semantics.
- Do not create new paid dependencies, new AI-provider calls, new data egress or synthetic-to-live shortcuts.
- Preserve human decision-making and all existing safeguards. Never automate a claim decline, payment, freeze, claimant communication or legal action.
- Keep synthetic data visibly synthetic and ensure it cannot be presented as insurer evidence.
- If the current code already contains a fix, do not re-implement it. Prove it with a targeted regression test and update the register.

### Required deliverables

A. Updated defect register with severity, evidence status, reproduction steps, owner decision if needed, code files and regression test IDs.  
B. A controlled implementation plan completed in small, reviewable commits on the new branch.  
C. Before/after screenshots of Home/Daily Triage, Claims queue, Case Workspace, Needs Your OK, Evidence Vault, Look-back, Board & Finance and Admin at desktop and mobile sizes.  
D. A route/feature map proving no existing capability or old URL was lost.  
E. Exact test commands, pass/fail/skip totals, browser roles and viewports tested, and an explicit NOT TESTED list.  
F. A summary of all files changed, any backend work deferred, and rollback instructions.  
G. A final statement confirming that `main` was not changed, no production data was touched, and no deployment/merge occurred.

**Success means:** the handler can identify the correct claim, understand risk signals separately from missing checks, inspect source evidence in context, record a reasoned human decision, and navigate the entire workflow without losing claim context—while every existing security, privacy, audit, evidence and decision boundary remains intact.

Do not start with a wholesale redesign. Baseline first, fix the P1 trust defects, test them, then simplify the workflow in controlled stages.

---

## 8. Owner acceptance checklist

- [ ] The deployed build and reviewed source commit have been identified.
- [ ] Every P1 defect is fixed or explicitly documented as not reproduced / requiring a separate decision.
- [ ] No synthetic evidence is presented as insurer evidence.
- [ ] No check is marked Verified unless its source actually verified it.
- [ ] Timeline events are source-backed or explicitly labelled as derived estimates.
- [ ] Opening a claim always preserves its exact claim ID across tools and evidence actions.
- [ ] A document cannot be sealed against a different claim reference.
- [ ] The decision maker can see the evidence and alternative explanation before attesting.
- [ ] Notice drafts and financial values are claim-specific and source-driven.
- [ ] Navigation is simpler without losing old routes or features.
- [ ] Loading, error, empty and unavailable states are clear and local to the affected screen.
- [ ] Mobile navigation correctly identifies the active workspace.
- [ ] Keyboard, dialog and screen-reader behaviour have been tested.
- [ ] All required test gates pass, with exact evidence attached.
- [ ] Arena AI stopped before merge/deploy and presented the branch for owner review.

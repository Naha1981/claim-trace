# ClaimTrace corrections: plan and execution plan

For the coding agent. Code studied: main at 40c706d4, 23 December 2026. The audit was run on live build CP4vu6Tw (22 December).

Give the agent this file AND the owner's full corrections list. Codes used below:

- F1 to F85 = the page-by-page audit findings

- V1 to V18 = the signed-out visitor walk

- P-name = the owner's screen prompt (P-NeedsOK, P-Triage, P-Recoveries, P-Ledger, P-Reports, P-AI, P-Vault, P-Audit, P-Consent, P-Integrations)

Where this file and a prompt disagree, follow the owner's decision in section 3.

## 1. Set up correctly

- Read AGENTS.md first.

- Run with CLAIMTRACE_UI_V2=on. It is off by default, and without it you see the OLD screens, not the ones in the audit.

- The new menu is src/components/v2/nav.ts. The old one is src/navigation.ts.

- Test three states: signed out, the sample workspace ("Explore a worked example"), and a signed-in empty organisation.

## 2. Rules for every step

1. One step, one branch, one pull request. Do not merge. Wait for the owner.

2. Reproduce first. Commits #126 to #128 may already fix some items. Report each item as still broken, already fixed (with a screenshot) or cannot reproduce.

3. Do not touch: autoDeploy, render*.yaml, docs/ops/held, docs/LOCKED.json, the test script in package.json, src/lib/engine/ledgerStages.ts, src/lib/engine/timers.ts.

4. Fix only the current step. Note other problems; do not fix them.

5. Hide pages and panels from view before deleting code. Keep old URLs working.

6. Checks: npm run lint, npx tsc --noEmit, npm run build, npm test, npm run check:wording, npm run gate:lock, then refresh delivery hashes as AGENTS.md says.

7. Report: before and after screenshots at 1440x900 and 1366x768, exact test results, PR link. Then stop.

## 3. Owner decisions (answer before the step that needs them)

| # | Question | Recommendation | Step |
|---|---|---|---|
| D1 | SYN-CLM-001 says the person may be alive. Hold it, or pay and review later? (V6, V7) | Hold. Confirm the rule with Lawrence | 3 |
| D2 | May a simulated bank result be shown as a reason? (F18) | No. Show "Not verified" | 3 |
| D3 | May the Head of Forensics record decisions? (F9) | Yes to hold, escalate, request information. Clearing for payment stays with a separate role | 6 |
| D4 | What is in Needs your OK: 10 open claims plus a red tab (P-NeedsOK), or held claims only (V2)? | One queue of claims waiting for a person, held claims first, sorted by deadline, one count | 4 |
| D5 | Integrations: add on/off and login fields (F14), or show honest status only (P-Integrations)? | Honest status now. Add connect controls when there is a real provider. Label made-up sources "Sample answers", not "Not connected" | 14 |
| D6 | Delete users and organisations (F16), while the audit log cannot be edited | Erase personal data, keep an anonymised audit trail. Get POPIA advice | 14 |
| D7 | Which fee model is correct? (F56) | Pick one and show it on every page | 8 |
| D8 | P-AI removes the chat box and tasks. You also asked for an OpenMausBot-style chat. Which? | Hide them for now; redesign separately | 10 |

## 4. Execution order

### Step 0: Baseline (no code changes)

Run all checks on main. Walk every screen in all three states. Produce the still-broken / fixed table.

### Step 1: Close the open addresses (F1, F2, F22, F40, F41). URGENT

Confirmed still broken on main:

- GET /api/state signed out, with a dummy cookie, returns about 20 KB: organisation name, alerts, users, approval workflows. Code: server.ts, about line 605.

- GET /api/auth/sample-roles returns a working password. Code: server/auth.ts, about line 149. LoginView.tsx calls it.

- Adding the cookie ct_sample=1 by hand returns the full sample book (about 90 KB). That is synthetic data, but the cookie must never open anything else.

Done when: signed out with no sample cookie returns no workspace data; no address returns a password; the sample walkthrough still works; a test covers each.

### Step 2: Decisions and evidence are true (F3, F4, F5, F10, F57, F61, V3)

- The document check reads the claim's attached documents.

- No clearing without at least one cited piece of evidence.

- One claim has one state and one count everywhere.

- Audit times are when the event happened, in one time zone.

- Fix or remove the bad sample decision on SYN-CLM-002.

### Step 3: Import and routing (F6, F7, F8, F17, F18, F19, F60, V5 to V11). Needs D1, D2

- Date of death is its own field. Future dates go to exceptions. Show a template before upload.

- Imported claims get a route. Any hard red rule stays red even when an outside check is unavailable.

- Card, table, report and "why" panel show the same reasons.

- Recording a decision moves the claim out of the queue.

- Add one test per rule.

### Step 4: Needs your OK (P-NeedsOK, V1, V2, V4, V12, V13, V15, F24, F28). Needs D4

Closed cards, then one claim on its own page. No duplicate boxes. Full amounts on one line. Deadline badge shows time left, in SAST, and says Overdue only after it passes.

### Step 5: Daily Triage and Claims & cases (P-Triage, V14, F37, F38, F67)

One count, priority sort, one reason per row, readable sample names, route column, works at 390 px wide.

### Step 6: Case workspace and evidence report (F9, F49, F55, F64, F65, F66, F84, F85, V17). Needs D3

Include a working PDF and print.

### Step 7: Recoveries (P-Recoveries)

Note: the "Expected recovery (low)" figure comes from nrv_low in src/lib/engine/triage.ts, which is not capped at the payout. The main figure is capped. Cap what is shown, or label the uncapped one "Estimated asset value". Add a test.

### Step 8: Savings ledger and money pages (P-Ledger, F11, F12, F20, F33, F56, F71). Needs D7

One source for each amount. 15% of R 789 750 is R 118 462,50 everywhere.

### Step 9: Reports (P-Reports, F21, F27)

### Step 10: AI workforce (P-AI, F23, F30, F43, F44, F78, F79). Needs D8

### Step 11: Evidence vault (P-Vault, F50, F51, F59, V16)

### Step 12: Audit controls (P-Audit, F25, F26, F45, F73)

### Step 13: Consent review (P-Consent, F72)

### Step 14: Settings and Integrations (P-Integrations, F13 to F16, F31, F32, F34, F46, F47, F62, F63). Needs D5, D6

Do as three pull requests: (a) move Integrations into Settings, giving 10 menu items, and update the navigation tests; (b) users, roles and connector errors; (c) deletion and retention. Remove the audit test organisation from the live database only with the owner's approval.

### Step 15: Remaining items (split by page)

F29, F35, F36, F39, F42, F48, F52, F53, F54, F58, F68, F69, F70, F74, F75, F76, F77, F80, F81, F82, F83, V18.

### Later, as a new feature

The end-of-day "take-home pack" in Reports. Start only after steps 1 to 14.

## 5. Universal rule (apply on each screen as you reach it, not all at once)

One main table. No repeated panels. No scrolling box inside a scrolling page. Every summary card opens the rows behind its number. A real empty organisation shows 0 and never sample figures.

## 6. Message to paste to the agent for each step

> Do Step N of ClaimTrace_corrections_plan.md only. First reproduce each listed item and tell me in plain English what is still broken and what you will change. Wait for my "go". Then fix, test, open a PR with screenshots, and stop. Do not merge.

## Step 14(a) only — Settings → Integrations, P-Integrations, confirmed D5

**DO NOT MERGE. Awaiting the owner's approval.** Step 14(b) (users/roles/connector errors) and 14(c) (deletion/retention) are not included.

### Approved prerequisite

Squash-merged Step 13 PR #142 with the owner's explicit approval. GitHub confirms merge commit `4f0e7150c1a2b9238227fc665d7b89d1daeedbf5`. Fetched `origin/main` and merged it into the existing Arena branch (no branch switch, no push to main). This PR's diff against main is Step 14(a) only.

### Reproduction → fix

- **11 main sidebar items → exactly the approved 10**, in the specified order. Integrations is reached from the footer Settings gear, not another primary item. Updated all four navigation tests/contracts.
- **Empty visitor table and red sign-out error → complete read-only inventory without a provider-session request for visitors.** Removed the SIM/RICA check form, mode switches, sample input fields, result panel and secondary check-log table from this screen. No replacement run/check action or second table.
- **Settings text-only card → working Integrations entry**, also available from the visitor and sample-role Settings states. Canonical home: `/settings/integrations`.
- Both `/data-sources` and `/integrations` now replace-route to that home, preserving the query string and fragment. The v1 legacy menu entry still works. Classic and v2 have one clear `Integrations` H1, with a Settings breadcrumb (not another H1/H2). Literal glyph clipping was not reproduced in v2; the classic doubled naming is gone.
- **One table** with `Source | What it answers | State | Provider`. Nine primary rows in the approved order: DHA NPR, BankservAfrica AVS-R, Telco SIM/RICA, HPCSA/SANC, CIPC, Court Registrar, AML/Sanctions, Cross-Insurer Pool, AI Model Host. All four repo auxiliaries remain in that same table under **Additional adapters**: Public-record person search, Photo and video check, Address to map, Send a message. These are inventory entries, not claims that licensed feeds have been commissioned. No inner scrolling container.

### D5 — presentation AND server enforcement

- For real accounts, including a real organisation on a sample-data host: every unconnected/off/held adapter reads **Not connected — manual verification required**. Cross-Insurer Pool always reads **Disabled — requires POPIA s57**. No made-up status/provider labels in the real table, including during loading or a status-fetch failure.
- Only Demo Preview shows **Synthetic sample (not live)** for mock entries. Entries without a mock adapter remain honestly not connected. Cross-Insurer Pool stays disabled in demo too.
- The server derives demo eligibility from the authenticated sample tenant AND sample-data hosting mode; request body flags, claim-reference prefixes, role headers and screen settings do not grant it. The lower-level check runner also requires explicit trusted demo context before generating an answer. Real accounts cannot turn on a simulated source; demo-only overrides are ignored for real accounts. An insurer-mode host blocks simulated provider modes even with demo context. Live connector validation/release gates remain in place; failures never fall back to mock answers.
- Regression tests exercise every existing provider kind with real-looking and SAMPLE-/SYN-looking references, explicit synthetic configuration, insurer mode and a spoofed request-body demo flag. Refused checks return no answer.

### Checks — exact final results

| Check | Result |
|---|---|
| `npm run lint` | PASS, exit 0 |
| `npx tsc --noEmit` | PASS, exit 0 |
| ESLint on changed TS/TSX files | 0 errors; 1 pre-existing unused-disable warning in StandaloneRoutes.tsx |
| `npm run build` | PASS, exit 0 |
| `npm test` | **3,069 tests: 3,056 pass / 1 fail / 12 skipped** |
| `npm run check:wording` | PASS, clean (228 files) |
| `npm run gate:lock` | Lock check PASS (44 locked tests present); **49 pass / 2 fail / 1 skipped** |
| Focused provider/inventory/nav tests | **57/57 pass** |
| New Integrations Playwright tests | **2/2 pass**, both against the rebuilt preview and the standard CI webServer configuration |
| Inventory + delivery hash gates | **25/25 pass** |
| Hash refresh | AGENTS order: refresh-delivery-hashes → shipment-readiness (expected exit 2) → ai-call-inventory last, after staging new source files |
| `git diff --check` | PASS |

**The three outstanding assertions are pre-existing, not introduced here:**
1. `tests/ci-gates/forensic-desk.spec.ts:20` — expects `/This request only wakes the host/` in src/main.tsx; the current source does not contain that wording.
2. `tests/e2e/checks.spec.ts:23` — expects `Creditable` in the class totals; the current ChecksLab does not render that label.
3. `tests/e2e/tenant.spec.ts:396` — expects `of 6 sample rules`; the current workspace renders `of 5`.

These are the same failures documented and baseline-verified for Step 13. All relevant source/test files are byte-unchanged against current `origin/main` (`4f0e715`). No locked test was edited. An initial concurrent gate run timed out during test-server startup under load; the sequential rerun completed with the exact 49/2/1 result above. Initial pre-refresh hash failures were resolved by the required refresh and confirmed green; they are not residual failures.

### Browser coverage and limits

- Signed-out Demo Preview and a fresh signed-in real organisation at **1440×900 and 1366×768**, including both aliases and Settings navigation. One table, 13 adapter rows plus its group divider, one heading, no check form, no alert and no inner vertical scroll trap.
- All **15** published sample-role accounts were checked: ten permitted staff roles see the full inventory. Existing Settings restrictions remain for policyholder, beneficiary, agent, head_of_forensics and nahalabs_support. **Head of forensics is already absent from the existing Settings allowlist**; this is recorded for the separate Step 14(b), not silently changed here. Investigator classic/v1 view also confirms a single H1.
- Insurer-view screenshots use a disclosed `/api/ui-settings` interception (`data_mode: insurer`) with a real signed-in organisation. A complete production insurer-mode server cannot be started locally without the required verified PostgreSQL connection and production controls; none were bypassed. Server-side insurer-mode refusal is covered directly by tests. Production/Render verification is still needed; these are not claimed as production screenshots.

### Before/after evidence (workspace artifacts, not added to Git)

- Before: `.held/step14/before/{demo,real,insurer}-{1440x900,1366x768}.png`
- After: `.held/step14/after/{demo,real,insurer}-{1440x900,1366x768}.png`
- Full-page after views: the same names with `-full.png`, showing all additional adapters.
- DOM measurements: adjacent `{mode}-{1440,1366}.json`; roles: `.held/step14/after/role-report.json`.
- Exact check logs: `.held/step14/checks/`.

### Guardrails / regression confirmation

- **All protected files untouched:** autoDeploy, render*.yaml, docs/ops/held, docs/LOCKED.json, package.json, ledgerStages.ts and timers.ts. No tenant/account deletion, production database mutation, dependency or deployment change.
- **Tenant isolation:** existing unit checks and locked tenant-isolation browser case pass; actor/tenant authentication is unchanged, and the provider demo path is more restrictive.
- **CSV imports:** unit coverage passes; no import parser or colour logic changed. Honest-import colour shifts from earlier steps are unchanged by this PR.
- **Exports:** locked retro CSV, case-desk export and graph CSV cases pass. No export or masking code changed.
- **Six-month look-back:** locked 5,000-row chunk retrospective passes; both historical/prospective protocol gates pass. Existing six-month-ledger-form and historical-audit caveats remain; no broader completion claim.
- No live DHA confirmation is claimed. Assessor thresholds and Internal Audit segregation are unchanged.

**Stopping at this PR for approval. Do not merge Step 14(a).**

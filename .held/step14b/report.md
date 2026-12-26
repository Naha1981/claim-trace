# Step 14(b) — implementation and validation report

**DO NOT MERGE. Awaiting the owner's approval.** Step 14(c), deletion/retention, deployment changes and production-data changes are out of scope.

### Approved prerequisite and baseline

Squash-merged PR #143 with the owner's explicit approval, then fetched and merged `origin/main` (`ea6f1ba`) into the assigned Arena branch. No branch switch or push to main. This PR contains only Step 14(b)'s diff against main.

Before screenshots were refreshed against an independently exported clean `ea6f1ba` baseline, not against the in-progress source. All accounts and failure fixtures are fictional and local.

### 1. Forensics: one narrow read-only grant, not admin access

- Shared explicit presentation permission admits `head_of_forensics` to **`/settings/integrations` only**. It does not add Forensics to the general Settings/Admin & Connections allowlist. Both v1 and v2 enforce this boundary.
- Blocked Settings explains **“Only an organisation administrator can manage users, roles, organisation MFA or billing”** and links Forensics to the read-only inventory.
- The inventory uses a new minimal **GET `/api/providers/status`** endpoint. Its rows contain only `kind`, `effective`, `provider_name`; no configuration, keys, credential fields, audit data or action flags.
- The provider router admits authenticated Forensics only to that status endpoint. Connector check/mode/proposal doors and full provider metadata/audit doors are denied. User/role-management and AI Test connection requests remain server-denied. No admin/test controls appear in their inventory UI.
- Personal self-service MFA is unchanged. The integration grant does not open organisation-wide MFA or billing administration. No billing-management feature or permission was introduced.
- **Head of Forensics** is now in the administrator's invite/role dropdown. Role labels are human-readable.

### 2. Maker-checker: unchanged enforcement, readable onboarding

- Server identity and RBAC money-role approval logic are untouched.
- Helper explicitly explains the reason for two different administrators and the sequence: **add another administrator → they sign in → they approve the pending role**. Uses **Claims Manager**, not `claims_manager`.
- Pale helper colour is replaced with existing semantic theme tokens. Browser-measured light contrast: **16.10:1** (was 1.49:1). Unit verification of the existing dark token pair: **15.41:1**. Both exceed 4.5:1; no new raw colour values.
- Regression flow proves a new Finance account is paused, the maker cannot approve through UI or direct API, the first co-admin can be added, and that different admin activates the pending role. No bypass was added.

### 3. Plain-English errors with distinct states

- Unconfigured AI tests show neutral **Not connected yet**, not red Not working. A configured local model also gets a neutral cloud-test-not-available explanation rather than a false cloud outage.
- Invalid MFA code shows exactly **“That verification code didn't match — please try again”**, while the valid signed-in session remains usable.
- Real-account expiry shows an honest **Your sign-in has expired** prompt and no sample-role explanation or misleading admin panels.
- Typed identity errors distinguish invalid credentials, MFA validation, permission denial and actual expiry. Pending second-admin login messages remain informative.
- AI/bridge timeout, upstream refusal, code-only permission errors and network failures become plain, actionable messages. Expected role restrictions are not presented as a broken connection or a false sign-out.
- Removed the bridge raw JSON dump. Only whitelisted diagnostic reference/status fields may appear under a **collapsed-by-default Technical details for IT** toggle, available to the organisation administrator. No raw provider response, stack, key, token, prompt or arbitrary response fields are dumped.
- Existing setup instructions are separately collapsed for IT; no connection credentials are rendered.

### Tests and exact results

| Check | Result |
|---|---|
| `npm run lint` | PASS, exit 0 |
| `npx tsc --noEmit` | PASS, exit 0 |
| ESLint on changed TS/TSX files | 0 errors; 1 existing unused-disable warning in StandaloneRoutes.tsx |
| `npm run build` | PASS, exit 0 |
| `npm test` | **3,075 total: 3,062 pass / 1 fail / 12 skipped** |
| `npx tsx --test tests/ci-gates/*.spec.ts` | **492 pass / 1 known failure**, the same forensic-desk assertion below |
| `npm run check:wording` | PASS, clean (229 files scanned) |
| `npm run gate:lock` | Lock check PASS (44 locked tests present); **49 pass / 2 fail / 1 skipped** |
| Focused identity/RBAC/provider/new Settings tests + delivery hash gates | **68/68 pass**, including both updated navigation contracts |
| Playwright: new Step 14(b) tests + existing Step 14(a) regression tests | **7/7 pass**, both with standard CI webServer fixtures and against the rebuilt preview |
| Delivery hashes | Refreshed in AGENTS order after staging new files: refresh → shipment (expected exit 2) → AI inventory last; verified green |
| `git diff --check` | PASS |

**Known pre-existing failures on main (unchanged files, not new regressions):**

1. `tests/ci-gates/forensic-desk.spec.ts:20` — “offline shell explicitly excludes API/personal responses and is opt-in with versioned static assets”: expects `/This request only wakes the host/` in src/main.tsx, where that wording is absent.
2. `tests/e2e/checks.spec.ts:23` — “class A B C totals, no double counting”: expects `Creditable`, which current ChecksLab does not render.
3. `tests/e2e/tenant.spec.ts:396` — “PPR boundary cases, rule-hit view and graph lead export”: expects `of 6 sample rules`; current CaseWorkspaceView renders `of 5`.

The assertions and their relevant source files are byte-unchanged against `origin/main` (`ea6f1ba`). These are the same previously baseline-verified failures reported for Steps 13/14(a). No locked test was edited to hide them.

### Coverage

- New unit tests cover narrow Forensics access, blocked Settings subpages/unknown roles, role-dropdown inclusion, immutable second-admin role list, helper wording and contrast, MFA vs expired-session vs invalid-password errors, plain-English timeout/role/network messages, and collapsed whitelisted diagnostics without JSON.
- Provider-route test proves Forensics gets only the minimal status shape and cannot call connection actions, contract or audit doors.
- New Playwright coverage exercises actual organisation signup, inviting/logging in as Forensics, server-denied admin/test calls, own-account MFA setup, both shells, maker-checker approvals, neutral unconfigured testing, invalid MFA with a still-valid session, controlled expiry, controlled provider errors, hidden diagnostics, and network failure.
- All **15 published sample roles** are exercised: four existing claimant/vendor-facing restrictions remain; Forensics gains only the inventory view and remains blocked from full Settings; the other existing staff Settings boundaries are preserved.
- Existing Step 14(a) tests still cover both old URLs, the 13-row inventory, D5 labels, no check form/sign-out alert, and server refusal to return simulated answers to real organisations.
- Browser tests use local synthetic data stores. The full production insurer-mode deployment was not started or changed. Controlled provider failures are explicitly browser fixtures; no live provider was contacted.

### Before / after screenshots

Captured with **1440×900 and 1366×768 viewports**, saved as full-page PNGs so the users/roles section is also visible:

- Before (clean merged Step 14(a) main): `.held/step14b/before/`
- After: `.held/step14b/after/`
- Examples: `one-admin-settings-*`, `pending-finance-*`, `unconfigured-ai-test-*`, `invalid-mfa-message-*`, `forensic-settings-*`, `forensic-integrations-*`, `expired-real-session-*`, `connector-errors-collapsed-*`, `connector-role-denied-*`, `connector-network-errors-*`.
- Measured helper contrast: `.held/step14b/after/helper-contrast.json`.
- Exact command logs: `.held/step14b/checks/`.

Evidence stays in the workspace, not Git, following the existing artifact convention.

### Guardrails / regression confirmation

- **All protected files untouched:** autoDeploy, render*.yaml, docs/ops/held, docs/LOCKED.json, package.json, ledgerStages.ts and timers.ts. No dependency, deployment, production-database, user-deletion or retention changes.
- **Tenant isolation:** unit identity/RBAC tests and locked tenant-isolation browser case pass. Authentication/tenant-scoping and maker-checker server logic are unchanged; no new authority is accepted from client role headers.
- **CSV imports:** unit coverage passes; import code and honest-import colour behavior are unchanged.
- **Exports:** locked retro CSV, case-desk export and graph CSV cases pass. No masking/export code changed.
- **Six-month look-back:** locked 5,000-row chunk retrospective and historical/prospective protocol gates pass. Existing six-month-ledger-form and historical-audit caveats remain; no broader completion claim.
- No live DHA confirmation is claimed. Assessor thresholds and Internal Audit segregation are unchanged.

**Stopping here for the owner's review. DO NOT MERGE Step 14(b).**

Original pre-GO reproduction retained separately in `reproduction-report.md`. The subsequent approved merge and clean `ea6f1ba` before-capture supersede that report’s historical PR/main status.

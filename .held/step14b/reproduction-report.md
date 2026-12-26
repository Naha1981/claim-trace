# Step 14(b) — reproduction only

No application code, protected files, Git commits, deployments or production data were changed. Waiting for the owner's GO before making fixes. Step 14(c), deletion/retention, is out of scope.

## Baseline and merge discrepancy

After `git fetch origin`, GitHub still reports PR #143 **open, merged:false**, and `origin/main` is `4f0e715` (Step 13). The current Arena branch is `e2306d3`, containing Step 14(a). No merge was attempted.

To reproduce against actual latest main rather than assume the merge happened, exported `origin/main` into a temporary directory and started it independently at port 3004, with a fresh local fictional data store and UX v2 enabled. The repository checkout remains on its assigned branch. The Step 14(a) preview remains separate at port 3003.

The plan contains the identifiers F13, F15, F31, F32, F34, F46, F47, F62 and F63, but not their individual original audit descriptions. Findings below cover the owner's explicit Step 14(b) bullets; they are not invented one-to-one mappings of those identifiers.

## 1. Head of Forensics and segregation of duties

### Already working

Using a real locally-created organisation account with role `head_of_forensics`:

- Settings and legacy Integrations UI are blocked by the existing Settings/Admin & Connections allowlist.
- Listing users, creating a user, changing another user's role, and obtaining somebody else's password reset link each return 403 with “Only an insurer admin manages users and roles.”
- Testing the AI connector returns 403 with “Only an administrator can test the AI connection.”
- Read-only AI/bridge status endpoints return 200. That does not grant connector-management or user-management rights.
- There is no billing-management panel or billing-management route in this Settings implementation. External or future billing controls were not tested; absence of a panel is not a claim about external billing-system security.

**MFA distinction:** the existing `/mfa/setup`, `/mfa/enable` and `/mfa/disable` routes operate on the authenticated person's own account, not an administrator-selected target. Forensics can set up their own MFA (confirmed 200); this is not organisation-wide MFA administration. I recommend preserving personal MFA self-service while granting no authority over somebody else's MFA, users, roles or billing. If the owner's ban is intended to include even personal MFA self-service, that requires an explicit scope decision before changing it.

### Still broken / recommendation

- The broad blocked screen says the area is restricted to “authorised insurer staff”, even though Head of Forensics is authorised insurer staff. The explanation should identify the actual admin-only action.
- Head of Forensics is missing from the Settings invite/role dropdown even though the server accepts that role. A test admin could create it through the local API, but not through the existing UI.
- **Recommendation:** allow Head of Forensics to view the existing read-only Integrations inventory/status page through a narrowly scoped read permission. Operational reviewers need to know which evidence sources are unavailable. Do **not** add Forensics to a blanket Settings/admin allowlist; do not expose user lists, role assignments, other people's MFA, billing, credentials, connect controls or Test connection.

## 2. Two-admin maker-checker onboarding

### Already working

A fresh one-admin organisation already shows:

> Nobody can change their own role. Roles that can record a payment or a money decision (claims manager, senior investigator, head of recoveries, finance, legal) take effect only when a second administrator approves. Add a second administrator first so someone can approve.

And a specific helper:

> Security rule: invite a second administrator to approve payment/approval roles — Segregation of Duties. While only one administrator exists, a new finance or claims_manager login starts paused until that second administrator approves it.

Functional reproduction:

1. Created a Finance user through the real Settings UI.
2. UI showed “created but switched off”, “Waiting for a second administrator”, and explained that the account cannot sign in until approval.
3. The maker's Approve button was disabled with an explanation. Direct maker approval also returned 409 with a human-readable explanation.
4. Pending Finance login returned 403, awaiting second-admin approval.
5. Created the first co-admin, who was active immediately (the supported bootstrap path).
6. That different admin approved Finance successfully; the account became active. The one-admin-only helper then disappeared.

No removal or relaxation of maker-checker controls is needed.

### Still broken

The important one-admin helper is visually almost invisible in light mode: computed text colour `rgb(202, 213, 224)` on white, **1.49:1 contrast**, at 13px. The wording exists but does not meet a clear/readable onboarding requirement. It also uses the internal name `claims_manager`.

Proposed fix after GO: readable theme-token colours and plain role names; clearly explain why two different administrators are required and the sequence “add another insurer administrator → that person signs in → they approve the pending role”. Keep all server approval restrictions intact.

## 3. Connector errors and role-denied messaging

### Already working

- Signed-out Demo Preview → Settings shows a clean sign-in prompt, with no false red sign-out alert.
- A real Finance user sees “Only an insurer admin manages users. Ask your admin for changes.” and has no Test connection button.
- Real Forensics user/role/connector-test denials are human-readable and server-enforced.
- Connection-status responses do not expose keys or tokens.

### Still broken — actual normal local flows

- **Unconfigured AI:** Test connection returns the expected “No AI connection is set up”, but the UI renders a red **Not working** result. No configured connection actually failed; this should be a neutral not-connected/setup state.
- **Wrong MFA code:** entering an invalid authenticator code shows **“You are signed out, or your sign-in has expired. Sign in again to do this.”** The same session's `/me` still returns 200. The code-validation failure is being mistaken for an expired sign-in.

### Still broken — controlled local failure responses (no live provider contacted)

- AI last-call status renders raw `CLOUD_MODEL_TIMEOUT`.
- Bridge status renders `BRIDGE_TIMEOUT` and `BRIDGE_HTTP_ERROR` directly.
- “Status as sent by the server” expands a raw JSON panel containing internal error/status codes.
- A code-only role-denied AI test response appears verbatim as `ROLE_NOT_ALLOWED` in a red alert.
- Network failures in both cards appear verbatim as **Failed to fetch**.
- A simulated expired `/me` response for a real organisation account incorrectly shows “This is a sample role login” instead of an accurate expired-session/sign-in message.

Proposed fix after GO: consistently map errors to plain, actionable sentences; distinguish unavailable/not configured, not permitted, validation failure, expired sign-in and real upstream failure. Keep codes in internal diagnostics, not Settings text. A role-denied connector card must not suggest the user has signed out or that a healthy service is broken. Do not weaken the server permissions to eliminate an error message.

## Evidence and checks

- Screenshots at 1440×900 and 1366×768 viewports (full-page captures): `.held/step14b/repro/one-admin-settings-*`, `pending-finance-*`, `invalid-mfa-message-*`, `unconfigured-ai-test-*`, `connector-raw-codes-*`, `connector-role-denied-code-*`, `connector-network-errors-*`, `two-admin-settings-*`.
- Additional role/session captures: `forensic-settings-1440x900.png`, `forensic-data-sources-1440x900.png`, `finance-role-denied-1440x900.png`, `expired-real-session-1440x900.png`, `visitor-settings.png`.
- Measured results: `report.json`, `message-report.json`, `helper-contrast.json` in the same folder.
- Existing identity and RBAC unit tests on the exported latest-main baseline: **21/21 pass**, log `identity-tests.log`. No full implementation battery was run because this is the reproduction-only phase.
- Repository tracked diff is empty. Protected files are untouched. Only local fictional test accounts were created, in the separate temporary development data store.

**Waiting for GO. No fixes, PR, or merge for Step 14(b) yet.**

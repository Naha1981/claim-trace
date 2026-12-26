# Step 14(c) — reproduction findings, awaiting GO

## Status and safety

PR #144 was OPEN when checked. Squash-merged it under the owner's explicit instruction, then fetched and merged origin/main into the assigned branch `arena/2023e6a5-claim-trace`. Latest main: `fdfa15723b011a36d053cef1c2b09dd440fb542d`; local sync merge: `58ad928`. No Step 14(c) implementation, source edits, commit, push or new PR yet. No further merge is authorised.

Read the repository's `ClaimTrace_corrections_plan.md`, Decision D6 and Step 14 split. Scope after GO: Step 14(c) only, plus the explicitly requested supplied-logo/favicon/loading-screen update. Do not include the separate baseline-CI fixes without approval.

All reproduction used fictional accounts. Database checks created a new in-memory PGlite database directly, never opening DATABASE_URL or CT_TEST_PG_URL. Queries ran as a non-superuser application role. Browser checks used separate empty temporary synthetic stores at ports 3007/3008, with a minimal environment excluding database URLs and provider credentials. Both temporary servers have been stopped. No live/production database or audit test organisation was accessed or changed.

No tracked-file diff against origin/main remains. Protected deployment files, docs/ops/held, docs/LOCKED.json, package.json, ledgerStages.ts and timers.ts are untouched. Temporary test reports were restored.

## Already working — keep it

1. **Audit immutability.** Migration 013 protects both `audit_log` and `identity_audit`. Local non-superuser attempts to UPDATE/DELETE changed zero rows; TRUNCATE explicitly failed with AUDIT_APPEND_ONLY. Existing app-role/table-owner tests also pass. No audit rows were lost.
2. **Disable user revokes access.** Admin disable returned 200; the fictional user's session count went from 1 to 0; old access and refresh tokens both returned 401. A separate tenant attempting the same change received 404. A new status-change audit event was appended.
3. **Pseudonymous identity actor references already exist.** The exercised identity events used `usr_...` actor IDs, so those links need not be rewritten to remove profile credentials.
4. **Some retention controls already exist.** Reconciliation and party-card stores erase expired personal values; collision matching deletes expired claim facts. Defaults use 1,826 days and closure can extend retention. These are category-specific jobs, not whole-organisation offboarding. This is source inspection, not a claim that all production retention is enforced.
5. **POPIA request handling already warns against deletion of open claims.** Existing tests confirm requests list matching records, have a 30-day clock, and advise restriction for an open claim. The endpoint explicitly says nothing is exported or deleted automatically. All three POPIA tests passed. This is guidance/request tracking, not an executable legal-hold gate.
6. **Individual exports exist.** There are case, graph, ledger, look-back and report exports. Their existence is not a complete tenant offboarding export.

## Still missing / broken for D6

### A. Disable is not personal-profile erasure

After disabling a fictional user, the stored email, password hash and enabled MFA secret remained unchanged. The user row remained. The UI provides status controls, not a genuine remove/anonymise operation. The auth router has no user-deletion, organisation-offboarding or whole-tenant export workflow; representative requests to the missing routes returned 404.

There are two identity representations to account for: `identity_users` (email/password/MFA/session-backed accounts) and the core `users` table (`display_name`, active flag). Signup's optional display name is currently stored in the audit details rather than an erasable profile field. A safe implementation must inventory both rather than claim that clearing one account row clears everything.

### B. Existing immutable history is not guaranteed anonymous

Confirmed by local signup: a supplied fictional display name was written into `identity_audit.details.display_name`, alongside tenant_name. Consequently, deleting profile email/MFA data alone cannot honestly be called complete historical anonymisation.

Source inspection also found reconciliation events using the operator's email as actor_id. Those events belong to another append-only trail. Generic audit details can contain user-supplied text, so the exercise does not establish that every historic audit field is free of personal data.

**Boundary:** do not UPDATE, DELETE, TRUNCATE or drop old audit rows, disable triggers, or rebuild an audit chain to conceal these values. Future events should use user_id references and exclude direct profile fields. Historical personal values need an explicit legal/access/retention review; pseudonymisation must not be described as guaranteed irreversible anonymisation. Production cannot be labelled fully D6-compliant merely after adding a delete button.

### C. Whole-organisation deletion is not a safe existing operation

No offboarding/deletion UI or server workflow was found in Settings, identity routes or owner admin. The owner route is a read-only overview, not a deletion tool. In the isolated core database, deleting org_config while audit_log referenced it failed on its foreign-key constraint. This is incidental database integrity, not a business retention/hold decision. Retaining a minimal pseudonymous organisation reference is preferable to attempting cascading audit deletion.

### D. Five-year / legal-review gate is missing from the offboarding surface

Settings currently has a descriptive Data retention paragraph, not an enforced hold-check/confirmation/export workflow. It does not explain the requested FAIS s18 boundary. POPIA's existing five-year category text is not a substitute for reviewed statutory applicability, dates or litigation/regulatory holds. Existing expiry sweeps filter by retain_until; the inspected statements do not consult a shared organisation legal-hold register.

The requested five-year FAIS s18 boundary must be presented with the production legal-review requirement: record-category applicability and the correct start/end events need legal confirmation; five years since signup or an admin checkbox alone is not blanket deletion permission. Unknown or unresolved holds must fail closed. Offboarding an organisation must not erase active claims, retained insurer records, evidence or audit history.

### E. Clean pre-offboarding export is missing

No complete tenant-scoped export package/manifest was found that covers identity profiles without credentials, claims, evidence references/originals, decisions, ledger, audit history and the other tenant stores, with explicit inclusion/omission reporting. Current individual CSV/PDF exports are insufficient to advertise a complete offboarding archive. Password hashes, MFA secrets, refresh/access tokens, provider credentials and other tenants' rows must never be bundled. Backups and separate local stores require an honest limitation, not a false complete-erasure claim.

## Proposed implementation after GO

- Distinguish **disable**, **erase personal profile**, and **offboard organisation**. Preserve stable pseudonymous user/organisation references and every immutable audit row. Revoke sessions and prevent erased accounts being revived with retained credentials.
- Keep future audit events free of direct profile names/emails. Explicitly report the historical audit-PII limitation without rewriting history.
- Require an organisation administrator; tenant-scope every operation. Check retention/holds on the server and require explicit confirmation for any eligible destructive operation. Block active/retained/held/unknown production cases; legal review is required before production activation.
- Provide an authenticated, tenant-scoped, secret-free export before offboarding, with a manifest and honest limitations. Do not equate one CSV or an empty manifest with a complete export.
- Use the supplied logo for the loading artwork and a legible cropped symbol for the favicon, without AI regeneration. The old favicon and static boot splash currently point to `/brand/claimtrace-icon.svg`. No branding files have been changed yet.
- Do not touch any real/live audit test organisation. No Step 15 work or baseline-CI fixes in this change. No merge.

## Three baseline failures — separate tiny follow-up assessment

- **forensic-desk.spec.ts:20 — Yes:** stale source-copy assertion expects “This request only wakes the host” in main.tsx; update coverage to the actual boot/offline boundary, retaining the no-API/personal-response caching checks rather than restoring potentially misleading copy.
- **checks.spec.ts:23 — Yes:** case-sensitive `/Creditable/` fails against the existing lowercase “Fee (15% of creditable)”; a casing-only assertion/copy correction can leave all calculations unchanged.
- **tenant.spec.ts:396 — Yes, with explicit locked-test approval:** the test expects six rules, but the corrected UI implements five and excludes the simulated bank result; align the stale expectation with the five actual rows and keep PPR-boundary assertions. Do not invent a sixth rule or change docs/LOCKED.json.

All three reproduced again on synced main. The initial browser diagnostic used UX v2 and hit its different workspace surface; the definitive baseline rerun used the same legacy shell as gate:lock and reproduced exactly the known Creditable and six-versus-five failures. No tests were edited.

## Evidence and validation

- `repro/api-db-results.json`, `repro/api-db.log`: isolated API/database results.
- `repro/existing-tests.log`: **31/31 pass** (audit append-only, core database persistence/isolation and identity suites).
- `repro/popia-tests.log`: **3/3 pass**.
- `repro/baseline-ci.log`: **4 pass / 1 expected baseline failure**.
- `repro/baseline-browser-v1.log`: **2 expected baseline failures**, exact existing assertions.
- `repro/settings-1440x900.png`, `repro/settings-1366x768.png`: current Settings full-page captures at both viewports.
- `repro/browser-results.json`, `repro/settings-text.txt`: observed Settings controls and retention wording.

This was targeted reproduction, not a fresh full lint/build/unit/lock validation for an implementation. Awaiting the owner's **go** before application or test edits.

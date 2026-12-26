# Step 14(c) / Decision D6 — implementation and validation report

**DO NOT MERGE.** This PR implements only the approved Step 14(c) privacy/retention/export work plus the explicitly requested supplied-logo update. The three stale baseline tests are deliberately deferred to the owner's separate follow-up PR.

### Baseline and safety

- PR #144 was open when checked; squash-merged it under the owner's explicit instruction and synced `origin/main` **fdfa157** into the assigned Arena branch before reproduction/implementation.
- Reproduced against synced main before editing. Found: disabling revoked sessions but retained profile credentials; no offboarding workflow; raw signup display name could enter immutable identity history; no complete pre-offboarding export.
- **No live/production database was accessed. No real/live audit test organisation was touched or deleted.** Test databases were fresh in-memory PGlite, and previews used isolated fictional-data folders with a minimal environment excluding database URLs and provider credentials.

### 1. Forward-only audit privacy

- New identity events record pseudonymous user IDs and roles, not signup display names, tenant names or emails.
- New operational audit writes normalise signed-in actors to their user ID and real role; profile/credential metadata fields and email text are removed at the NEW-write boundary.
- Reconciliation actors and upload-intake capture, party-card views/checks, collision-review history and evidence-read events now use user IDs rather than profile emails.
- **No existing audit row is rewritten. Migration 013 and its triggers are byte-unchanged.** Historical free text and profile values remain a legal/access-review concern; pseudonymisation is not advertised as irreversible anonymisation.
- Exact disclosure appears in Settings and the export manifest:

> Legacy immutable audit entries created prior to this change remain read-only for audit integrity; POPIA legal review is required before production.

### 2. Erase disabled user profile — distinct from Disable

- Organisation-admin only; target must be in the same tenant and already disabled; explicit confirmation and retention/hold review required.
- Clears mutable display name, password hash, MFA state, extra/pending grants and sessions. Email becomes the unique **non-personal** `erased-<user_id>@profile.invalid` tombstone required by the existing non-null/unique schema. The UI explains this replacement.
- Preserves user ID and immutable audit links. Erased accounts cannot be re-enabled, reassigned a role or issued reset links. Erasure survives a database restart.
- Guards own/last-active-admin erasure and both user/organisation legal holds. Re-checks administrator authority and disabled status after the asynchronous hold lookup, including a tested reactivation race.
- New migration **019** adds mutable profile controls only. Database hold flags are checked again under row locks at commit. Core `users` display name/active flag, identity profile, sessions and the appended erasure event commit in one database transaction for the matched workspace. The application has no hold-release endpoint.
- **Important production boundary:** insurer-mode profile erasure remains blocked until formal POPIA/retention hold verification is available. A checkbox cannot override production clearance. Fictional-data hosts can exercise the actual erasure workflow.

### 3. Data Retention, Export & Offboarding

- New Settings card surfaces the approved **FAIS s18 five-year / POPIA legal-review boundary**, requiring review of applicable record categories, start dates and holds. No claim that five years since signup permits blanket deletion.
- Blanket organisation deletion is blocked. No Delete organisation button. The explicit organisation-offboarding endpoint refuses destructive requests.
- Admin-only, tenant-verified, no-store, rate-limited **gzip JSON review archive** includes projected `claims`, `routing`, `decisions`, `evidence_metadata`, `savings_ledger`, and `audit_trail`, with versioned inclusion/omission manifest and row counts.
- Field-by-field allowlisted construction, stable pseudonymous references, no spreading raw source objects. Direct profiles, passwords/hashes, MFA secrets, access/refresh/reset tokens, connection/API keys, unrestricted free text and raw audit details are excluded.
- Cross-tenant endpoint access, mixed-tenant nested metadata, and injected secret-bearing source fields are tested.
- **Honest limitation:** a pre-offboarding metadata review archive, NOT a complete handover or restorable backup. Original evidence files, separate worker/SQLite stores, reconciliation/party personal values, backups and provider-side copies are omitted explicitly. Core audit_log is read in full when used; workspace snapshots (including SQL-backed snapshots) can be bounded. Durable identity audit is exported beyond the memory window; synthetic-file history may be bounded. No atomic snapshot across separate stores is claimed.

### 4. Supplied branding

- Uses the owner's supplied image, not AI-regenerated artwork.
- Responsive full logo on both static first-paint and React loading splashes.
- Cropped symbol PNG favicon/apple touch icon; existing legacy brand assets retained.

### Validation — final source

| Check | Result |
|---|---|
| `npm run lint` | PASS |
| `npx tsc --noEmit` | PASS |
| ESLint all changed TS/TSX | PASS, 0 errors/warnings |
| `npm run build` | PASS |
| `npm run check:wording` | PASS, 229 files |
| `npm test` | **3,079 total: 3,066 pass / 1 known baseline fail / 12 skipped** |
| CI gates | **492 pass / 1 known baseline fail** |
| Focused privacy/identity/database/append-only/reconciliation/party/collision + delivery gates | **105/105 pass** |
| Step 14(c) + existing Step 14(a)/(b) browser tests | **9/9 pass**, replayed against refreshed preview |
| `npm run gate:lock` | Lock check PASS (44 present); **49 pass / 2 known baseline fail / 1 skipped** |
| Delivery hashes | Refreshed in AGENTS order: persistence → shipment (expected exit 2) → AI inventory LAST; focused gates pass |
| Diff whitespace/protected-file checks | PASS |

**The same three pre-existing failures remain; no stale baseline test was edited:**

1. `tests/ci-gates/forensic-desk.spec.ts:20`: expects `/This request only wakes the host/` in `src/main.tsx`.
2. `tests/e2e/checks.spec.ts:23` (assertion line 28): expects case-sensitive `Creditable`; UI says lowercase `creditable`.
3. `tests/e2e/tenant.spec.ts:396` (assertion line 408): expects six sample rules; corrected UI has five actual rules, not a simulated sixth.

Their tests and corresponding source files are unchanged against main. These are deferred exactly as requested. Related privacy tests were updated to expect user IDs instead of emails, and the store-method ownership/failure inventories were extended for the new guarded detached export read, without weakening the guards. Existing account response shape remains compatible.

### Browser evidence / regressions

- Before and after full-page screenshots captured at **1440×900 and 1366×768**.
- Clean-main Settings before captures: `.held/step14c/before/settings-*` (from the pre-GO reproduction).
- Before logo captures replay exact `origin/main:index.html` with its unchanged old logo asset and module execution held; this is a controlled static-shell baseline, not a claim to replay the full old backend.
- After: `.held/step14c/after/{retention-export,erase-confirmation,erased-profile,loading-logo}-*` plus the Step 14(b) regression captures.
- Exact logs: `.held/step14c/checks/`. Evidence is retained in the workspace, not committed as generated artifacts.
- Browser coverage includes disabled-before-erase, unchecked confirmation blocking, tombstone/no reactivation, real archive download/decompression/manifest, no destructive organisation button, statutory/legal notices, logo/favicon, all **15 sample roles**, both shells' Forensics boundary, personal MFA, maker-checker, neutral unconfigured AI and plain connector errors.
- **Tenant isolation:** focused database/RBAC checks and locked browser isolation pass; token tenant determines export workspace, never caller headers.
- **CSV imports:** existing import/readability/chooser and unit coverage pass; no importer business logic changed (only audit actor references).
- **Exports:** locked retro CSV, graph CSV, case-desk and board/Finance export tests pass; new offboarding archive has explicit scope/omissions.
- **Six-month look-back:** locked 5,000-row-chunk retrospective passes. No broader production-completeness claim.

### Protected files

Unchanged: autoDeploy, render*.yaml, docs/ops/held, docs/LOCKED.json, package.json, ledgerStages.ts, timers.ts, **and migration 013**. No dependencies or production deployment configuration changed.

Implementation boundary and operator caveats are documented in `docs/PRIVACY_OFFBOARDING.md`.

**STOP: awaiting owner review. DO NOT MERGE.**

Original pre-GO findings and evidence remain in `reproduction-report.md` and `repro/`.

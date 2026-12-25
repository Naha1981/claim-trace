# Profile erasure and offboarding boundary (Step 14(c), Decision D6)

## These are different operations

- **Switch off** revokes sessions but preserves the profile. This is reversible.
- **Erase disabled user profile** is an organisation-admin action, requiring a disabled account, explicit confirmation and a retention/hold review. It clears the mutable profile name, password hash, MFA state and sessions. The contact email becomes a unique non-personal `erased-<user_id>@profile.invalid` tombstone because the identity schema requires a unique email string. The user ID remains for audit references. Erased accounts cannot be switched on, given a role or issued a reset link.
- **Organisation deletion is blocked.** No blanket delete button or destructive organisation endpoint is enabled. An export is not permission to delete.

An administrator cannot erase their own active account or remove the last active administrator. Cross-tenant targets return 404. User and organisation `profile_hold` controls block erasure. Database holds are checked again under row locks when the erasure is committed; the application has no hold-release endpoint. With PostgreSQL, the matching core `users` profile name/active flag, identity profile, session removals and the new erasure audit event are changed in one database transaction, scoped to the current organisation/workspace.

**Insurer mode fails closed:** profile erasure is blocked pending formal retention and legal-hold verification. A checkbox does not override this. Synthetic-data hosts can exercise the workflow with fictional accounts. This is not production legal clearance.

## Audit history

New identity events omit signup names, email addresses and tenant names and record user IDs and roles. New core audit writes normalise a signed-in actor to their user ID/real role and remove profile/credential fields and email text from metadata. New reconciliation, upload-intake, party-card and collision-review actor references use user IDs. New evidence-read events record a user ID rather than the reader's email. These changes apply at write boundaries only.

Migration 013, its triggers and all existing audit rows are untouched. Historic rows may contain personal information. Do not rewrite or rebuild them to claim anonymisation. Pseudonymous references are not a guarantee of irreversible anonymisation.

> Legacy immutable audit entries created prior to this change remain read-only for audit integrity; POPIA legal review is required before production.

This change is not a general-purpose PII detector for arbitrary claimant documents or every free-text field in every subsystem. Operator access restrictions and legal review remain necessary for historical records and source content.

## Retention and legal review

The Settings notice identifies the requested **FAIS s18 five-year statutory retention / POPIA boundary**. Counsel must confirm applicable record categories, the correct start/end events, other applicable duties and litigation/regulatory holds before production. Five years since account signup is not a universal deletion date. Unknown hold status is not clearance. Existing category-specific expiry jobs are not whole-organisation deletion and were not broadened here.

No live database or audit test organisation is accessed or removed by this work. Any operational removal requires separate explicit owner approval and an approved legal/hold procedure.

## Secret-free pre-offboarding review archive

`GET /api/settings/offboarding/export` requires a live organisation-admin session. Its workspace must match the server-derived workspace for the signed-in tenant; caller-supplied tenant IDs are not used. Responses are rate-limited, no-store gzip JSON attachments. Export failures return an error, not a partial-success archive.

Included metadata projections:

- claims and policy references, amounts and status;
- routing assessments, reviews and payment metadata;
- human decision metadata;
- evidence metadata;
- savings-ledger amounts and confirmation flags;
- core, identity and routing audit event metadata.

Every archive contains a versioned inclusion/omission manifest and counts. IDs are stable pseudonymous references within the exported record graph. Output is constructed field by field, never by serialising the source objects wholesale. Direct profiles, free text, credentials, hashes of original evidence content and raw audit details are excluded. Passwords, MFA secrets, access/refresh/reset tokens and API keys are never intentionally included.

**This is not a complete handover or restorable backup.** Original evidence files, reconciliation/party personal values, separate SQLite/worker stores, backups and provider-side records are explicitly omitted. The core audit_log table is read in full when used; workspace snapshots, including SQL-backed snapshots, may be bounded. Identity audit is read from durable PostgreSQL rather than its bounded memory cache; synthetic-file history may be bounded. Routing is the current persisted workspace state. The archive does not claim an atomic snapshot across independent stores. Review the manifest and arrange separately authorised transfers of omitted records before any future offboarding.

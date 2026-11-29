# ClaimTrace release-candidate verification — 29 November 2026

## Release decision

This branch now has repeatable unit, browser, persistence, backup/restore and PostgreSQL checks. It is a **verified synthetic/evaluation release candidate**, not authorization to process a paying insurer's live claims. No production deployment or customer-data migration was performed. The existing app deliberately labels its records and many integrations as synthetic; those labels have not been removed to give a false impression of completion.

This report supersedes the earlier remediation report's test/runtime/persistence status, not the client's full acceptance requirements.

## Evidence from this workspace

A clean `npm ci` followed by `npm run check` under **Node 24.13.0** passed:

| Gate | Actual result |
| --- | --- |
| TypeScript | Pass |
| ESLint | Zero errors; eight pre-existing warnings |
| npm audit, including development dependencies | Zero reported vulnerabilities |
| Unit/integration/fuzz suite | **351 passed, zero failed, zero skipped** |
| Production client build | Pass; large-bundle warning remains |
| Chromium desktop/mobile browser suite | **46 passed**, zero retries |
| Dedicated PostgreSQL integration | **1 passed** against a disposable local PostgreSQL **17.6** server, not a mock or client database |

Browser checks load and refresh twenty routes at both 1440px and 390px, check for uncaught JS errors/unexpected API 5xx, exercise vault quarantine/restore, CSV intake into leakage review, theme persistence, email sign-in persistence and role-header resistance, and document upload/seal/download with exact byte comparison. The external regulatory-feed endpoint may be unavailable in route smoke; a separate deterministic failure-path test explicitly verifies its visible unavailable state. No successful live-provider verification is inferred from that test. UI layout presence is not an accessibility, load, or exhaustive visual certification.

PostgreSQL validation applied the schema plus additive evidence migration, confirmed metadata and original bytes after reloading the store, and proved the database's append-only trigger rejects UPDATE. It exposed and fixed an existing reload bug: evidence was sorted by event timestamp rather than its sealed predecessor links. The fix reconstructs append order without rewriting historical seals and rejects forks/incomplete chains.

## Implemented in this release candidate

- Browser-safe SHA-256 with Node-compatible UTF-8 test vectors; no browser `node:crypto` import.
- Pinned Node runtime, locked installs, patched transitive gRPC/UUID dependencies with existing file-ingestion regression tests retained.
- Persistent SQLite snapshots for versioned claim/recovery APIs, transactional mutation/replay receipts, restart tests, rollback tests and checksum failure refusal. Factory defaults remain in-memory for isolated unit harnesses; the application mounts the durable configuration.
- Signed account tokens are sent by shared browser API helpers and the investigator/intake screens. Password sign-in is saved; sign-out clears loaded account state. Authenticated tenants resolve to stable separate workspace stores. Legacy workspace role headers cannot elevate a bearer user. Unsupported own-claim-only roles cannot load the broad legacy insurer workspace.
- Bounded visitor-store cache with idle-only eviction, preserved persisted data and concurrency-safe workspace key creation.
- Atomic local state-file replacement, failure on unreadable/mismatched files instead of silently reseeding, and production refusal to fall back to another store when configured PostgreSQL fails.
- Serialized evidence appends with the actual workspace organization, concurrent-append/restart regression tests, private tenant-scoped content-addressed original storage, and hash-checked original downloads with read audit.
- Version 2 evidence seals bind title, source, processing authority, attachment metadata and retained-original flag. Legacy seals are kept unchanged. JSONB key reordering does not invalidate v2 seals. PostgreSQL additions are in `db/migrations/002_evidence_originals.sql`.
- Live-updating claim/case timer readouts; numeric amount sorting and invalid-pagination rejection; authenticated investigation failures/empty queues no longer silently turn into sample records.
- Operator-invoked file/SQLite backup and restore with SHA-256 manifests, integrity-first restore to a new directory, private permissions and a tested corruption refusal path.
- A complete CI update is supplied in `docs/ci/claimtrace-ci.yml`: it adds working-branch triggers, Chromium acceptance, the vulnerability audit and a disposable PostgreSQL service job. **GitHub rejected executable workflow updates because the connected App lacks `workflows` permission.** The existing `.github/workflows/ci.yml` is therefore unchanged; an owner must apply the proposed update or grant the connection that permission. Hosted Actions for this change have not been run or claimed as passed.

## Deployment and rollback procedure

1. Review the diff and obtain client acceptance of the delivered scope. Do not enable real-data intake on the public evaluation instance.
2. Confirm the approved hosting location, lawful processing, supported workflows, account/role roster and provider integrations with the insurer. Secrets belong in the hosting secret manager, never a repository or chat.
3. Use Node 24.13.0, `npm ci`, and `npm run check`. Run `npm run test:postgres` with `DATABASE_TEST_URL` pointing **only** to a disposable synthetic PostgreSQL database. This test initializes schema and synthetic data; never aim it at a client database.
4. Stop writes and back up the existing data root before changing a mount/path or applying migrations. `npm run backup:data -- /secure/new-backup-directory` backs up **file/SQLite data only**, including session-signing keys and retained originals. PostgreSQL requires its **separate managed snapshot/pg_dump backup**. Protect both backups as sensitive data. These scripts do not upload or encrypt backups and are not cross-file online snapshot guarantees; stop the app for a consistent whole-directory capture.
5. `render.yaml` adds a persistent disk and sets `NAHASHIELD_DATA_DIR=/var/data/claimtrace`. **Copy/restore existing `.data` contents first**; simply switching the variable starts a different directory and would hide existing local workspaces. Preserve the workspace signing key or old visitor cookies will not resolve. The Render blueprint remains labelled synthetic; it does not establish SA residency or configure client authentication by itself.
6. Configure stable auth signing secrets, provisioned accounts, the intended database/volume and real provider settings through the hosting manager. Require sign-in for any live-data deployment. The example settings are not production credentials.
7. Apply additive PostgreSQL migration 002 through startup/migration tooling. It does not reseal, delete or backfill historical evidence. Legacy attachments without retained bytes do not acquire invented originals.
8. Validate in staging: health, signed account/tenant separation, original upload/download, claim/recovery operations and explicit provider failure states. Do not silently merge sample Finance totals or in-memory/legacy data into client records.
9. Deploy only the reviewed revision. Verify again on the actual approved hostname before client handoff.
10. To restore file state, stop the application, use `npm run restore:data -- /secure/backup /new/data-root`, then point `NAHASHIELD_DATA_DIR` at the restored root. Never overwrite a live directory. Restore PostgreSQL from its separate backup when needed. Existing v2 records require v2-aware code; blindly downgrading to code that cannot verify those seals is not a safe rollback.

## Customer acceptance still required

Automated checks cannot approve or invent client requirements. Production handoff still depends on the approved live deployment and real service accounts, complete tenant/role onboarding, canonical integration of all legacy/UI and versioned API data, a client-approved Finance fee/attribution policy, independently verified bank/provider results, scoped real agent/tool execution and appropriate audit/retention/residency controls. Original files on a private volume are not a certified WORM archive. A typed confirmation code is not independent MFA. Existing public map/voice/agent samples and hosted-runner contracts have not been transformed into verified live integrations by these changes.

These are release-approval facts, not functionality concealed behind a green test badge. Do not describe this branch as fully accepted for live claims without resolving and validating the actual client scope.

## Dedicated-deployment hardening follow-up

The separate staging/client deployment handoff is in [the deployment runbook](../deployment-runbook.md) and `deploy/`. This leaves the existing public evaluation site untouched and does not authorize provisioning, spend, DNS changes or live records.

After the hardening changes, the complete Node 24.13.0 `npm run check` passed again: **362 tests passed, 46 browser tests passed, zero audit vulnerabilities, zero ESLint errors/eight existing warnings, TypeScript/build passed**. New regression checks cover protected configuration, malformed/duplicate/plaintext rosters, origin/database URL safeguards, Google provisioned-identity role/tenant preservation, release-file integrity/path/symlink refusal, service-mode downgrade refusal, and actual unsafe server startup failing before creating its data root.

The disposable PostgreSQL **17.6** integration also passed with **protected-mode certificate verification and a trusted local test CA**. A separate negative check using the same self-signed server without its CA was refused with no local fallback. These are local synthetic TLS/database tests, not evidence of a provisioned hosting service or live provider acceptance.

The systemd template was syntax-checked with its Node executable path substituted to this sandbox's `/usr/local/bin/node`. The delivered unit intentionally uses `/usr/bin/node` and must be checked with Node installed on the actual target host; no systemd service or Caddy/TLS endpoint has been deployed here. Release manifests are checksums, not code signatures or live-claims approval. The checksummed package was installed separately with `npm ci --omit=dev` (zero reported vulnerabilities) and smoke-tested under Node 24.13.0 against the disposable TLS PostgreSQL server: built UI served, health reported staging/PostgreSQL/no live approval, unsigned state requests were refused, a named synthetic account signed in, tenant identity and the workspace signing key survived restart, and both SIGTERM shutdowns exited cleanly with code 0. This was a local packaged-runtime check, not a public staging deployment; target-host acceptance remains an operator/client step.

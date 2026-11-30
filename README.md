# ClaimTrace

Claims investigation and recovery workspace with human approval gates, evidence records and synthetic evaluation datasets.

## Run locally

Use **Node 24.13.0** (see `.node-version` / `.nvmrc`).

```sh
npm ci
cp .env.example .env
npm run build
npm start
```

Open `http://localhost:3000`. The default is an **isolated synthetic evaluation**, not live insurer processing. Keep `.env`, `.data`, account secrets and backups out of Git. Set `NAHASHIELD_DATA_DIR` to a private persistent volume for hosted use. Never change that path on an existing installation without migrating the data and workspace signing key.

For development with Vite middleware, use `npm run dev`.

## Verify a release

```sh
npm run check
```

This performs TypeScript, ESLint, dependency audit, unit/integration/fuzz tests, production build and Chromium desktop/mobile browser acceptance. Browser tests use a locked npm-distributed Linux Chromium binary and isolated synthetic state; they do not depend on a hardcoded system Chrome or download an unpinned browser.

For the database integration test, provision a **disposable synthetic PostgreSQL database**, set `DATABASE_TEST_URL` in your local environment, then run:

```sh
npm run test:postgres
```

Never run that test against a customer database: it initializes schema and synthetic records. The proposed Actions workflow in `docs/ci/claimtrace-ci.yml` provisions its own disposable PostgreSQL service. A repository owner must apply that workflow: the current GitHub App cannot modify executable workflows.

## Storage and operations

- The original reviewer store uses PostgreSQL when configured, otherwise local JSON for evaluation. Production fails closed if a configured PostgreSQL service cannot be initialized.
- Versioned claim/recovery APIs use transactional SQLite snapshots, replay responses and request receipts on the private volume.
- Uploaded evidence originals are privately retained by tenant/content hash and checked before download. New v2 record seals bind attachment metadata; legacy seals are preserved.
- Local JSON files are atomically replaced. Corrupt files are not silently replaced by fresh seed data.

File/SQLite backup and integrity-checked restore:

```sh
npm run backup:data -- /secure/new-backup-directory
npm run restore:data -- /secure/new-backup-directory /new/private-data-root
```

Stop the app for a consistent cross-file backup and before restore. Backups include sensitive signing keys and originals: protect/encrypt them. PostgreSQL needs a **separate managed snapshot/pg_dump backup**. Restore refuses an existing destination or mismatched manifest hashes.

## Client handoff

See [release verification and deployment/rollback procedure](docs/reports/2026-11-29-release-candidate.md) for measured results, data-path migration and client acceptance requirements. A green synthetic test suite is not verification of live external providers, approval of Finance fees, POPIA compliance or authorization for production claims decisions. No automated external contact or fraud/claim decision is enabled by these release checks.

For a **separate SA-hosted staging → dedicated client production** setup, see the [deployment runbook](docs/deployment-runbook.md) and templates in `deploy/`. `npm run deployment:preflight` checks protected configuration without printing values. `npm run release:package -- NEW_DIRECTORY` builds a clean, checksummed release; it does not provision infrastructure or approve real claims. The existing public site remains untouched.

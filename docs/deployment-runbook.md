# Dedicated staging → client deployment handoff

## Decision and scope

Recommended setup: a **separate South African staging installation**, followed by a **dedicated client production installation**. Keep `claimtrace.nahalabs.co.za` and its existing evaluation data/DNS unchanged. No infrastructure has been provisioned, no account connected, no money spent, no DNS changed, and no customer data moved by this package.

Use one Linux VM and private persistent volume per environment; do **not** autoscale this single-writer SQLite/local-store architecture or share its data root between processes. Use a separate managed PostgreSQL database per environment. A Cape Town `af-south-1` deployment is a candidate; `southafricanorth`/`southafricawest` are also recognized configuration labels. Provider service availability, actual residency (including backups/logs/support), capacity and pricing require confirmation in the selected account. This is not a claim of deployed infrastructure or POPIA certification. Do not apply the expensive reference-only `docs/ops/terraform` example.

The delivered software is a synthetic/evaluation release candidate. Its health response deliberately says `live_claims_approved: false`, even in production mode. **Production configuration is hardening, not approval for live claims.** Existing synthetic records, sample Finance totals, provider/voice/map/agent demos and independent acceptance gaps are not converted into real integrations by this package; see [the release report](reports/2026-11-29-release-candidate.md). Default seed data still exists. Do not import live records or relabel synthetic demonstrations as a client production database.

## Approval needed before provisioning

The accountable client/hosting owner must record the following, outside source control if sensitive:

| Decision | Required approval/information |
| --- | --- |
| Hosting account / payer | Named owner, provider, approved spend ceiling and alerts; separate staging/production accounts or equivalent isolation |
| Residency | Exact region, backups/logs/monitoring location, subprocessors and lawful-processing agreement |
| Domains | New approved staging hostname and dedicated client hostname; DNS owner and TLS responsibility; existing public hostname excluded |
| Access | Named tenant/account/role roster, admin and emergency access owners; no shared demonstration passwords |
| Client acceptance | Signed scope, supported real workflows, Finance fee policy, provider verification, human approvals, retention and deletion rules |
| Operations | On-call owner, backup retention/encryption/key custody, required RPO/RTO and witnessed restore; no recovery SLA is inferred from scripts |

No passwords, tokens, database URLs or personal client records belong in chat or Git. Enter them through the hosting/secret manager. A repository owner must also install the proposed [CI workflow](ci/README.md); the current GitHub App cannot change executable workflows. No hosted CI success is claimed.

## What the package enforces

- `NAHASHIELD_DEPLOYMENT=staging|production` validates configuration **before store initialization or opening the HTTP listener**; typos refuse startup rather than silently falling back. Evaluation remains the local default.
- Protected mode requires production Node environment, sign-in, a stable 32-byte hex signing secret, a complete uniquely identified account roster with scrypt password hashes and a named insurer admin, an absolute data root, an approved SA region label, a dedicated HTTPS origin and PostgreSQL. Access-code bypass and plaintext roster passwords are refused.
- Protected PostgreSQL connections verify server certificates. For a private CA use `NAHASHIELD_DB_CA` containing its PEM. No `ssl*` URL query parameters are allowed to override TLS. Database initialization failures stop startup; they never start an apparently successful replacement local database.
- Protected Google login only accepts a verified email already provisioned in the roster and preserves that user's role/tenant. The generic bundle does not enable Google sign-in: its public client ID must be supplied in a separately reviewed build and its server client ID configured consistently. No email-domain-based membership.
- Graceful SIGTERM/SIGINT stops accepting connections, drains requests, closes the workspace, recovery and enterprise-operations durable API handles and the original store, with a 30-second failure deadline. This is not an online cross-store backup guarantee.
- New enterprise drafts, content reviews and bank-match proposals persist in `NAHASHIELD_DATA_DIR/enterprise-operations.sqlite`. Include it in the complete data-root backup; the existing backup script copies SQLite stores automatically. Content review is not claim approval or delivery authority, and bank-match proposals do not post to the ledger. See the [new-workspace report](reports/2026-11-29-enterprise-new-workspaces.md) for scope and limits.
- SHA-256 manifests detect missing/changed/unlisted release files, traversal, duplicate paths and symbolic links. Installed `node_modules` is excluded and is supplied by locked `npm ci`. **Checksums are not a signature:** compare the revision and archive digest against a trusted delivery channel. Never execute an untrusted verifier/manifest as proof of authenticity.

## Build a reviewed release (developer/CI machine)

Use Node **24.13.0**, a clean checkout of the approved commit, no local `.env*` files except tracked `.env.example`, and no inherited `VITE_*` settings. Do not build on a host with client data. Use `npm ci` then `npm run check`; separately run `npm run test:postgres` against a disposable **synthetic** PostgreSQL database only. That test initializes data and must never target a client's database.

```sh
npm ci
npm run check
# Requires reviewed committed files; rebuilds dist rather than trusting stale output.
npm run release:package -- .cache/release-stage
npm run release:verify -- .cache/release-stage
mkdir -p releases
# The new output directory and archive must not already exist.
tar -C .cache/release-stage -czf releases/claimtrace-APPROVED_SHA.tar.gz .
sha256sum releases/claimtrace-APPROVED_SHA.tar.gz
```

Replace `APPROVED_SHA` with the actual reviewed Git SHA, compare it to `release-manifest.json`, and record the digest separately. Packaging copies only allowlisted tracked source plus the fresh production build; it excludes `.env`, `.data`, Git history, credentials, dependencies and test output. It performs no upload or deployment. Keep generated releases out of Git. The archive contains scripts needed for runtime/preflight/integrity/backup/restore, not the full test harness; run the full gate in the checkout, not an `--omit=dev` installation.

## Host installation (operator; staging first)

This is a **template**, not an executed cloud deployment. Adapt paths through review, without weakening certificate verification or file protections.

1. Provision approved SA host/private disk and a dedicated PostgreSQL service. Encrypt volumes and backups; keep DB off the public internet and restrict its security group to the app host. Allow external HTTPS only through the proxy; close public app-port access. Patch/monitor the host and establish SSH/admin controls.
2. Install official Node 24.13.0 at `/usr/bin/node` (and working npm), Caddy and systemd. The unit intentionally fails if Node is absent at that path: do not accidentally start another Node version. Confirm `node --version` and `npm --version`. Native dependencies must be installed for the target platform; do not copy workstation `node_modules`.
3. Create unprivileged system users `claimtrace-staging` and, **on the separate production host**, `claimtrace-production`, with no interactive login. Make `/opt/claimtrace/ENV/releases/SHA` root-owned and not service-writable. Transfer the archive over an authenticated channel, compare its SHA-256 digest and revision, then extract there. Reject unexpected files before execution.
4. In the extracted release run `node scripts/verify-release.mjs .`, `npm ci --omit=dev`, and verify again. Installation needs registry access. Give only the environment's service group read/traverse access (`chown -R root:claimtrace-staging RELEASE`; `chmod -R g+rX RELEASE`); leave writes with root. The archive starts with restrictive 0600 files / 0700 directories. Ensure **parent directories** permit that service group to traverse, not the world to read. Create `/opt/claimtrace/staging/current` pointing to the exact immutable release. Always verify a resolved release path, not a symlink argument.
5. Copy `deploy/staging.env.template` to `/etc/claimtrace/staging.env`, replace **all** placeholders through the host secret manager, and set ownership `root:claimtrace-staging`, mode `0640`; protect the parent directory too. For production use the production template and completely separate secrets/database/volume. `NAHASHIELD_USERS_JSON` must be one line containing named `user_id,email,password_hash,role,tenant_id` entries. Generate scrypt hashes using the existing `hashPassword` in `server/auth.ts` in a secure operator tool; never put plaintext passwords on command lines or chat. If writing systemd EnvironmentFile values manually, apply its quoting rules (single-quote JSON, no `export`, no shell interpolation); a private CA PEM may need a correctly quoted multiline value. A dedicated secret-manager integration is preferable.
6. Copy `deploy/claimtrace@.service` to `/etc/systemd/system/`, review and run `systemd-analyze verify` on the **target host**. `StateDirectory` creates the environment's private 0700 data root. The service enforces protected mode at startup, integrity verification and preflight. Run `systemctl daemon-reload`, then `systemctl start claimtrace@staging`. Inspect status/journal without exposing secrets. Enable on boot only after acceptance. Do not start more than one process against a data root. Service logs need access controls/retention and must not be posted wholesale.
7. Configure the dedicated host's Caddy from `deploy/Caddyfile` with approved `CLAIMTRACE_HOST` and `CLAIMTRACE_PORT=3101` for staging (3102 production). Validate via `caddy validate` with those variables in Caddy's service environment. Caddy must reach the app on loopback; firewall public 3101/3102. Caddy obtains TLS certificates only after approved DNS/network configuration. DNS and certificate issuance are separate authorized operator actions, not performed here. The app trusts one proxy hop: do not expose it directly or add unreviewed proxies.
8. Preflight rejects incomplete configuration; do not bypass it. A label is not proof of an actual private mount or region. Verify host volume mount, permissions, capacity/alerts, routing and database identity separately. A failed service must remain stopped; do not fall back to evaluation settings to make it look healthy.

## Staging acceptance (synthetic only)

- HTTPS serves the built UI. `/api/health` reports expected `deployment_mode`, `db_mode: postgres`, valid vault, and `live_claims_approved: false`. It is a liveness snapshot, not certification of every integration.
- A protected API request without login is refused. Named accounts can sign in; sign-out works. Verify real configured role restrictions and two tenants cannot read each other's synthetic data. Never test with real identity records.
- Upload a fictional original, verify/download exact bytes as an authorized user, refuse another tenant, inspect audit. Restart the service; confirm the same accounts, records, original and valid seals remain. Exercise claim/recovery approvals without sending external messages or deciding actual claims.
- Verify unavailable provider/AI/map/voice/tool states remain explicit; no result is represented as a successful check without real proof. External messages, payments and adverse decisions require explicit authorization and appropriate human approval; this package grants none.
- Stop the app, back up **the complete private data root**, take a separate consistent PostgreSQL backup and protect secrets separately. Encrypt both and rehearse restoring both into new isolated resources with no outbound sends. Compare records, original hashes/audit and signing-key continuity after restore. Record measured recovery times against the agreed RPO/RTO; no load/soak or disaster-recovery SLA has been certified here.
- Have the client record pass/fail/blocked and approve the actual supported scope. Do not use a green synthetic suite to waive client acceptance, privacy/security review or provider contracts.

## Promotion, updates and rollback

Promote **the same reviewed archive**, not a fresh unreviewed rebuild, to the separately approved production host only after scope acceptance. Do not copy staging's synthetic database or secrets into client production. The current synthetic-seeded application still requires a reviewed client-data/onboarding plan; production mode alone does not complete that work. Leave live intake disabled until that review is implemented and accepted. Record SHA/digest, change owner, time and rollback point.

For updates: schedule a maintenance window, stop writes/service, capture the whole data-root backup and a matching PostgreSQL backup **before** startup applies additive migrations. Install the next immutable release and dependencies, verify, point `current` to it, start, then validate HTTPS/auth/tenants/records/originals/audit. Keep the prior release and backups until retention policy permits removal.

For rollback: stop the service first. Do not merely switch code if schema/seal compatibility is unknown. Restore file/SQLite state using `node scripts/restore-data.mjs BACKUP NEW_PRIVATE_ROOT` (it refuses existing destinations), restore the matching PostgreSQL backup to a new approved database, restore the signing secrets/workspace key, update protected configuration and point `current` to compatible reviewed code. Validate in isolation before routing traffic. Never overwrite a live root, reseal historical records or silently replace failed data with a sample. Preserve failure evidence and reconcile any writes since the backup under the client's incident procedure.

The file backup scripts do **not** encrypt or upload backups and do not back up PostgreSQL. Private disks/checksums are not WORM retention. Legal holds, erasure requests, independent MFA, external-provider acceptance and monitoring ownership require their actual approved implementation; they are not claimed by the templates.

### Lawrence synthetic retrospective store

`NAHASHIELD_DATA_DIR/lawrence-audit.sqlite` holds isolated synthetic-only chunk audit jobs, payment rows, results and hash-linked events. The full-root SQLite backup includes this store; graceful shutdown closes it. Per job: 100,000 rows maximum, chunks of 1–5,000 rows. Per tenant/workspace: 25 evaluation jobs maximum. No automated retention deletion or self-service job deletion is claimed: operator-reviewed cleanup is required, and old backups may retain records. This evaluation route rejects non-SYN identifier/bank aliases and does not accept live claims. Do not use this storage for production PII. It does not write to claims, savings or bank recovery ledgers.

Run `npm run test:lawrence` for technical checks, evidence capture and the commercial acceptance gate. It deliberately exits non-zero while business scenarios remain failed or blocked. `npm run report:lawrence` packages an already completed fresh capture without claiming acceptance. Evidence is in ignored `.data/lawrence-acceptance/`; the downloadable ZIP is `.data/lawrence-evidence.zip`. `npm run check:licenses:strict` also rejects unknown dependency metadata. `npm run check:operational-logs -- path/to/actual.log` scans supplied logs without echoing PII. A clean local scan is not proof that every production log path is safe.

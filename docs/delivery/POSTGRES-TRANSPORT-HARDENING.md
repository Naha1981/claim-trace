# Verified transport and configured-database startup

## Delivered engineering change — not production database acceptance

Both existing legacy PostgreSQL pools now use `verifiedPostgresConfig()` from `server/postgresTransport.ts`. Certificate and hostname verification are mandatory in all environments. A configured original-core database or mirror that fails initialization/restore now **aborts server startup**, rather than silently continuing with local files/seed state. No schema, migration SQL, live-data permission or canonical production repository is added.

Initial regression tests reproduced both defects: **0 PASS / 2 FAIL**. The core swallowed an injected database failure and fell back locally; the mirror explicitly disabled TLS peer verification. The final tests also cover actual TLS handshakes using the installed `pg.Client`, not only object-shape assertions.

## Connection contract / compatibility change

- Complete `postgres://` or `postgresql://` URL with explicit host, user, nonempty password and single database path. Percent-encoded credentials/database names and IPv6 hosts are handled. Fragments, malformed inputs, socket paths, empty identity fields, NULs and invalid ports are refused.
- No URL query parameters except one `sslmode=verify-full`. This **intentionally rejects** older `sslmode=require`, `disable`, `prefer`, `verify-ca`, `no-verify`, `ssl`, `sslrootcert`, `sslcert`, `sslkey`, host/port overrides, duplicate/encoded downgrade parameters and libpq-compat switches. It is not safe to repair verification by merely adding an `ssl` object: `pg` reparses `connectionString` after those options and can overwrite them or read URL-specified certificate/key paths.
- The builder parses once and returns explicit host/port/user/password/database options, **without `connectionString`**. It sets `rejectUnauthorized: true`, Node's hostname/IP checker, minimum TLS1.2 and PostgreSQL SSLRequest negotiation. Ambient `PGSSLMODE` cannot disable this explicit configuration. No custom identity-check bypass is accepted.
- System CA roots are the default. For a reviewed private issuer, provide certificate PEM through **`CLAIMTRACE_CORE_DB_CA_PEM`** and/or **`CLAIMTRACE_DURABLE_DB_CA_PEM`**, separately for each existing connection role. Each certificate PEM block is parsed; private keys, file paths, malformed/trailing non-certificate input and empty configured CA are refused. Custom CA replaces the default roots for that connection; this is not a merge-all-trust-stores operation.
- Connection wait is bounded to **10 seconds**, per-query client response wait to **15 seconds**, pool maximum **3**. These are transport safety defaults, not representative-load SLO evidence. Client query timeout is not proof of server-side cancellation or transaction rollback; uncertain execution still requires canonical command/transaction design.
- Configuration errors are fixed text, without input URL/password/path values. Startup wraps configuration, connection, SQL and restore failure in fixed `POSTGRES_STARTUP_FAILED` text without a secret-bearing cause/driver payload. The failed core pool and internally owned failed mirror pool are closed.

`.env.example` documents the new contract; **no actual deployment config, CA, URL or secret was read or changed**. Existing passwordless/non-TLS evaluation DB connections must not be silently grandfathered. Operators must deliberately reconcile their configuration with verified endpoints/CA or leave databases unconfigured for local synthetic evaluation. Do not deploy this change to a configured environment without that review.

## Startup behavior and retained boundaries

- Original core with `DATABASE_URL`: configuration/query/legacy initialization failure throws; no local JSON read/reseed/fallback afterward.
- Mirror with `CLAIMTRACE_DURABLE_DB_URL`: restore failure throws before core initialization or HTTP listener; no background mirror is started. Successful restore still has the limitations in [restore integrity](DURABLE-RESTORE-INTEGRITY.md).
- No configured DB: local synthetic preview remains supported. Non-original workspaces remain file-backed; this does **not** make every workspace canonical or fail-closed PostgreSQL. Existing corrupt local-file reseeding and other local writers are not fixed by this increment.
- Live/insurer/unknown data modes remain refused by the unchanged release policy. `NODE_ENV=production`, a URL or an approval-reference string does not grant live-data authority.
- This is startup failure handling, not complete runtime outage/transaction/worker/outbox recovery. Successful legacy initialization still executes the existing legacy migration/seed code; versioned approved migrations, role isolation and canonical coverage remain unaccepted. No actual DB SQL was executed during this work.
- Mirror and core startup are not one transaction. A successful mirror restore before a later core failure can have replaced verified files. No whole-directory/group rollback, fsync, crash or independent-plane backup proof is claimed.

## Executed verification

- **41 new tests**, plus existing mirror/inventory/readiness controls: **80 PASS / 0 FAIL / 0 SKIP** focused.
- Actual installed `pg.Client` against a loopback SSLRequest/TLS fixture: trusted matching IP certificate accepted; untrusted root, trusted wrong-host certificate, trusted expired certificate and plaintext-only endpoint refused **before PostgreSQL startup payload**. `PGSSLMODE=no-verify` cannot bypass verification. The fixture returns only minimal AuthenticationOk/ReadyForQuery; it is **not an actual PostgreSQL authentication, SQL or persistence server**.
- Test-only certificates/keys are generated in temporary directories using OpenSSL, valid relative to execution time, then removed. No persistent key fixtures or provider credentials. OpenSSL is required; missing tooling fails tests rather than skipping them.
- Two true `server.ts` subprocess tests use isolated synthetic state and deliberately invalid transport configuration. Both exit1, preserve the existing core-file marker, never announce an HTTP listener, and do not log the synthetic password/URL or fallback message. No network connection or SQL is made in those startup cases. The subprocess uses direct Node `--import tsx`, so a timeout kills the server process itself, not only a CLI wrapper.
- Injected actual legacy-pool queries verify core pool cleanup/no local downgrade and mirror verified configuration/disconnected failure. Additional configuration tests cover percent encoding, overrides, malformed/empty CA and fixed error text.
- Full `.cache/test-baseline-3L9n13/summary.json`: **exit2 / BLOCKED**, **1060 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck, ESLint, licence, non-strict provenance, wording, build, static lock and E2E collection pass. Strict provenance retains **28 open reviews**.
- No full local browser, actual provider/CA endpoint/rotation test, real PostgreSQL/roles/RLS/migration/transaction/concurrency/restore test or deployment. Exact-head configured CI including synthetic Playwright and bounded implementing-agent review required before merge. [Execution capture](postgres-transport-hardening-evidence.json) binds commands/log/source/protected hashes.

## Remaining shipment gates / rollback

P10-R01 and R08 receive partial remediation, **not production acceptance**. Actual endpoint/issuer/name/rotation/access configuration, production missing-DB policy, independent planes/keys/roles, canonical coverage/transactions/outbox/migration, startup/runtime failure and restore/concurrency proof remain required. All twelve DB gates remain `NOT_ACCEPTED`; named architecture/data-design review still precedes production schema/persistence implementation.

The inventory retains earlier source-review provenance and updated risk anchors. The shipment manifest is refreshed solely for the inventory hash; acceptance counters/status/design flags/null completion percentages are unchanged. All 34 features/all claim stages/prevention/recovery/manager-investigator/court reports/independent planes/historical evaluation then live pilot/maps-last and rights/processing/Finance/legal/release obligations remain. Engineering merges do not create insurer acceptance or a shipment ETA.

Rollback is a runtime/test/docs/template revert, not a DB migration. It would reintroduce disabled certificate verification and silent fallback: prefer a forward fix and reviewed CA/endpoint correction, **never `rejectUnauthorized: false` or unverified URL settings**. No production deployment, live-data processing, payment/contact/filing or external-provider action authorised. Prepared 2026-11-29; host timestamps in evidence are execution metadata only.

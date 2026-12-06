# Legacy mirror startup: redacted stages and exact URL contract

## Reported deployment failure

The owner reports that deploying PR37 merge `4ab177477be962d3d9c4e2e5d7c039af4094b71d` to existing Render service `claimtrace-test` built successfully, then exited with the old fixed `POSTGRES_STARTUP_FAILED: configured mirror could not restore; local fallback refused` message. They report old build `e851e6c` remains live; `CLAIMTRACE_DURABLE_DB_URL` set, `CLAIMTRACE_DURABLE_DB_CA_PEM` and `DATABASE_URL` absent, Node22. These are owner-reported facts, not a new authenticated Render/deployed-SHA inspection. No actual URL, password, database bytes or sign-in secrets were requested, inspected or changed.

**The old message does not identify the failed stage.** Do not infer URL rejection, certificate failure or source corruption from it alone. Node22 is outside this repository's supported runtime; `.nvmrc`, CI and package engines require Node24.13.0 (engines >=24.13.0 <25). A successful build is not startup/runtime support. Configure that runtime before a reviewed diagnostic deployment; changing Node is not permission to alter data/identity/storage/namespace or waive release gates.

## Exact mirror URL format (existing contract, not a new migration)

Set the **existing mirror role only**, outside Git:

```text
CLAIMTRACE_DURABLE_DB_URL=postgresql://USER:PERCENT_ENCODED_PASSWORD@HOST:5432/DATABASE
```

Or the same complete URL with exactly this optional query:

```text
CLAIMTRACE_DURABLE_DB_URL=postgresql://USER:PERCENT_ENCODED_PASSWORD@HOST:5432/DATABASE?sslmode=verify-full
```

- `postgres://` is also accepted. Port may be omitted, default5432, or an explicit valid1–65535 port. USER, PASSWORD, HOST and DATABASE must all be nonempty. No leading/trailing whitespace, fragment or extra unencoded database path segment.
- Percent-encode reserved characters in user/password/database components, **not the entire URL**. Examples: `@`→`%40`, `:`→`%3A`, `/`→`%2F`, `?`→`%3F`, `#`→`%23`, `%`→`%25`. Do not double-encode an already encoded credential. Keep the same reviewed host/database/role/password; this is not a request to rotate credentials or select a new database.
- No query string, or a single `sslmode=verify-full`, only. `sslmode=require`, `verify-ca`, `disable`, `no-verify`, `sslrootcert`, `sslcert`, `sslkey`, `host`, `port`, `application_name`, `pgbouncer`, `uselibpqcompat`, repeated parameters and other URL options are rejected before connecting. They are not silently passed through to `pg` or used to read files/weaken verification. A provider URL containing unsupported options must be reconciled with the provider/operator; do not silently strip options with unknown semantics or switch endpoint/storage.
- A supplied `?sslmode=require` URL would therefore fail **config** under this build. That is a conditional explanation, not a diagnosis of the owner's unseen URL.
- `DATABASE_URL` is the separate optional legacy **core-store** role. It need not be set to use the mirror. Do not set it to the mirror URL as a repair; doing so activates another database path.
- Missing `CLAIMTRACE_DURABLE_DB_CA_PEM` means use system CA roots with verification enabled. It does **not** mean “CA required” or “no TLS.” If the endpoint's issuer is not trusted by the system, the operator must obtain the correct provider certificate chain and configure reviewed certificate PEM outside Git. Actual PEM newlines, not a file path, private key or literal backslash-n encoding. Do not obtain or paste credentials/PEM in chat.
- Verification remains `rejectUnauthorized:true`, explicit hostname/IP identity verification, minimumTLS1.2 and PostgreSQL SSL negotiation, with bounded connection/query timeouts. No URL/ambient PGSSLMODE setting disables that. Do not use `NODE_TLS_REJECT_UNAUTHORIZED=0` or insecure SSL as a remedy.

The complete parser/TLS implementation is unchanged in `server/postgresTransport.ts`; `.env.example` now documents it. No storage/namespace/data-root/sign-in secret value changes are part of this increment.

## New startup error contract

The public terminal startup error is fixed text:

```text
POSTGRES_STARTUP_FAILED: configured mirror step=<STEP>; local fallback refused
```

| STEP | Meaning / next check |
| --- | --- |
| `config` | URL or optional CA validation, or local pool configuration construction, failed before acquiring a connection. Check the complete URL contract, encoding and optional certificate format privately. |
| `connect` | Acquiring the actual `pg` connection failed; includes network/DNS/timeout/authentication and unrecognised negotiation failures. Check endpoint reachability and role access with the operator. It is not proof that TLS succeeded. |
| `tls` | A recognised Node certificate/identity/protocol error or `pg` SSL-refusal error occurred during acquisition. Check provider trust chain, expiry and hostname/IP match. Do not disable verification. |
| `query` | A connection was acquired, then existing table-initialisation/read or its lease-release step failed. Release is before publication but after file restore, so this label alone does not prove no files were replaced. Check authorised table/schema access and connection availability; do not create a new empty store or guess SQL repairs. |
| `restore_integrity` | Selected-row/path/digest/snapshot preflight failed before any local restore writes. Preserve the original mirror and local files for review; no source deletion, hash rewriting or namespace change. |
| `restore_io` | Local restore filesystem preflight access failed with a recognised IO code, or staging/write/replace/cleanup failed. The existing per-file restore is not whole-directory transactional: some earlier files **may already have been replaced**. Stop for review; do not infer rollback or blindly retry. |
| `unknown` | Failure not branded within this restore boundary (for example the already-initialised guard). No guessed driver-message parsing or raw fallback is emitted. |

The error emits **no connection URL, user, password, hostname, database name, namespace, certificate, local/stored path, source bytes, SQL, raw driver code/message/detail, nested cause or cleanup error**. Only a fixed enum is interpolated. A fresh Error is returned to the top-level startup catch; its stack is application source locations, not the caught driver's stack/cause. No new raw logging is added. This is startup-only redaction, not a claim that every periodic mirror/other-endpoint log has been audited.

Config/restore phases are recorded at their actual operation boundaries. An explicit owned-pool `connect()` and **one leased client for the unchanged CREATE+SELECT** separate network/TLS/authentication from authenticated-query failure, rather than mislabelling a lazily connected `pool.query` error. Known TLS classification examines only own string-valued code/message descriptors and emits none of them; hostile getters/proxies cannot escape public formatting. Unrecognised connect errors stay connect; the stage is not a comprehensive remote root-cause diagnosis.

Private WeakMap annotation carries the step without trusting arbitrary `.step`, `.message`, `.cause` or forged error fields. Existing internal object exceptions remain the same for the integrity tests/callers; primitive throws are wrapped in a fixed private error. Only the server startup boundary formats the public stage-only error. Cleanup errors cannot replace the primary stage. Lease is released before publishing connected/synced state and on failure; failed owned pools close. Successful mirror flush still uses the pool. No change to snapshot SQL, validation rules, file bytes, namespace selection, restore ordering, path protections, temporary-file ownership or no-fallback policy.

## Verification / deployment boundary

- Controlled seven-case old/new restore probe: base source **1PASS6FAIL**, corrected source **7PASS0FAIL**. Same owned fixtures, six fixed-stage expectations and healthy restore control; config, bounded fake pool transport/TLS, query, integrity and IO failures. Only imports differ between the old/new probe files. Both old lazy-query and new explicit-connect fake entry points are covered without a callback/promise mismatch or external connection. The new formatter is present in the probe; old restore cannot brand its phase. This demonstrates missing phase attribution, not a diagnosis of the real Render failure.
- The first attempted17-case red harness returned1PASS16FAIL, but its promise-only connect mocks were incompatible with old `pool.query`'s callback acquisition, causing unhandled rejection and subsequent guard contamination. It is **not accepted as clean reproduction evidence**. The controlled seven-case probe supersedes it; final22 production diagnostic tests and real-loopback controls run cleanly on the corrected path.
- Final22 diagnostic tests: config/malformedCA/no-connection, connect/auth/DNS failures, knownTLS/plaintext-refusal, existing CREATE/SELECT failures, cleanup-release/end faults, digest/path integrity, local IO/preflight access, healthy lease/publication, forged/non-Error/hostile getters, source wiring and documented URL scheme/encoding/default-port/system-root controls.
- Five new actual-loopback controls in `postgresTls.test.ts`: mirror pool rejects untrustedCA/wronghost/expired/plaintext-only peers before startup credentials; actual server subprocess emits only fixedTLSstage, exits1, does not serve/overwrite synthetic identity. Ephemeral test certificates/protocol fixture only, **not a PostgreSQL authentication/SQL/persistence server or provider test**. Prior trusted/matching pg.Client and TLS refusal controls retained.
- Focused diagnostic/transport/startup/integrity tests: **91PASS0FAIL0SKIP**. The old mirror transport failure test now injects `Pool.connect` instead of `Pool.query` to match explicit acquisition, still asserts verified TLS/failed-pool close/disconnected. Existing real invalid-config subprocess additionally asserts mirrorstep=config. Existing snapshot/digest/path/staging/partial-IO controls preserved, not weakened.
- Broad **512PASS0FAIL0SKIP**. Full **ihv74I exit2/BLOCKED:1329unitPASS1existingmediaSKIP0FAIL100componentPASS38syntheticacceptancePASS6invariants**; typecheck/ESLint/licences/non-strictprovenance/wording/build/staticlock/E2EcollectionPASS, strict28open. Exact commands, results, source/protected hashes and scope checks: `docs/delivery/mirror-startup-diagnostics-evidence.json`. Exact-head CI/configured synthetic Playwright/bounded implementing-agent review required before merge. No new skip or release waiver.

**No deployment or database inspection is performed by this change.** Keep the old live service and existing storage/identity secrets intact. After the patch is reviewed/merged, the authorised Render operator should confirm the supported runtime and exact commit, then follow the controlled existing-service update/backup instructions in `RENDER-EVALUATION-HANDOFF.md`. A failed new start is not authority to unset the mirror URL, reset local data, change namespace, rotate secrets, delete mirror rows, rewrite digests or force local fallback. Share only the fixed `step=...` and deployment commit/runtime for follow-up—not the URL, PEM or raw database logs.

Existing canonical production architecture/persistence/authority/money/concurrency/report-court/independent-plane/rights/processing/Finance/legal/insurer gates remain. This legacy synthetic mirror is not canonical backup/restore acceptance. All34features/allstages/prevention-recovery/reports/court/six-monthhistorythenlivepilot/independentplanes/maps-last retained; no scope reduction, actual PG migration, real insurer data, production release, deployed-build attestation or payment discussion. Prepared2026-11-29; host timestamps are execution metadata only.

# Preserve invalid local core state instead of reseeding

## Runtime change

**Follow-on:** [atomic local snapshot publication](ATOMIC-LOCAL-SNAPSHOTS.md) replaces direct normal writes and initial creation with staged/synced single-file publication. The normal-write limitations below record the prior increment; command/audit/in-memory rollback and complete recovery remain unresolved.

`NahaShieldStore.init()` no longer treats an existing unreadable, malformed or wrong-owner snapshot as permission to write synthetic seeds over it. Only an `ENOENT` result from opening the state path permits first-run seeding, and that creation uses `wx` so a file appearing after the read cannot be overwritten.

Initial regression/control run: **18 tests, 2 PASS / 16 FAIL**. The previous catch silently fell through to `persistLocal()` after JSON/read failure; foreign-owner state also fell through. Final focused tests include positive first-run/reload controls and actual server startup refusal.

### Existing-file load

- Open directly rather than `existsSync` (which reports a dangling symlink as absent). On the tested Linux/Node24 platform use `O_NOFOLLOW` for the final component and nonblocking open, then require a regular-file descriptor.
- Decode strict UTF-8 and parse JSON; do not silently replace invalid bytes with Unicode replacement characters.
- Validate known top-level structure **before assigning live state**: matching workspace owner, fixed phase flag, required text, arrays of records, workflow record map, nullable backup array and finite supported threshold. Incomplete older snapshots are preserved and refused, not silently rebuilt from current seed examples.
- Read/parse/shape failures produce fixed `LOCAL_STATE_UNAVAILABLE` text without original file contents or driver payload. Original startup fails; private workspace middleware already awaits init and responds unavailable without shared fallback.
- Existing valid synthetic snapshots retain the prior compatibility behavior for org-scoped evidence chains and anomaly/telemetry initialization. This is **not** source authentication, a new approval migration or authority. Those compatibility writes and normal updates are not made transactional by this change.

### Missing-file load

Only genuinely missing state permits synthetic first-run creation. Exclusive creation refuses an intervening writer with a fixed failure instead of truncating that writer's bytes. Newly created files request mode0600; this does not retroactively change permissions on existing files or secure every directory/parent.

No automatic rename/delete/quarantine, reset, repair, backup digest rewrite or manual bypass command is provided. Preserve the original file and investigate/recover from an independently verified source. Renaming/removing it and restarting would create new synthetic state, not recover lost claims or approvals.

## Compatibility and limits

This intentionally stops startup/workspace load for truncated JSON, invalid UTF-8, foreign owner, incomplete top-level legacy snapshots, malformed containers and non-regular/final-symlink paths that previously fell through or were accepted. Review and preserve existing state before any deployment. No real state directory or deployment config was inspected.

This is **top-level snapshot consistency**, not complete row schemas, evidence byte/hash authenticity, signatures, delegated approval, financial/currency/claim linkage, privacy or historical-version validation. A well-shaped but semantically false row is not certified. The existing WORM/corruption indicators and all production holds remain.

The constructor still creates an in-memory synthetic seed before init; callers must honor init failure. Normal server/workspace paths await it. This increment is not a general lifecycle guard on every public method or canonical PostgreSQL repository. Normal local writes still overwrite the JSON file directly: no atomic replacement, fsync, cross-process transaction, lock or crash guarantee is added. A later IO failure during a valid compatibility write can still affect that file. Parent-directory symlinks/hostile filesystem swaps, missing-vs-deleted provenance and explicit reviewed recovery remain unresolved.

Configured PostgreSQL startup refusal/TLS checks from PR22 are unchanged; this change applies only to the local branch. It does not apply migration SQL or make local files production-ready. All twelve database gates remain NOT_ACCEPTED; named architecture/data-design review still precedes canonical production implementation.

## Verification and publication

Tests use isolated synthetic files and no inherited DB/provider config: malformed/truncated/primitive JSON, missing/invalid critical fields, wrong owner, invalid UTF-8, final regular/dangling symlinks, directory path, read error/redaction, competing first-run writer, valid reload and missing-file seed. A true `server.ts` subprocess with corrupt original state exits1, preserves bytes, never announces an HTTP listener and does not log the synthetic content marker.

Final **28 new cases** plus previous empty-workspace/WORM/transport/inventory/readiness checks: **78 PASS / 0 FAIL / 0 SKIP**. Full diagnostic `.cache/test-baseline-MnRf23/summary.json`: **exit2/BLOCKED**, **1088 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection pass; strict provenance retains **28 open reviews**. Source/log/protected hashes and exact commands are in [execution evidence](local-core-state-preservation-evidence.json). Exact-head CI including configured synthetic Playwright and bounded implementing-agent review are required before merge; no full local browser, actual PostgreSQL/provider, migration, real data, deployment, payment/contact/filing or insurer acceptance is claimed.

The inventory appends old/new core source hash and updated anchors, keeping P10-R04 partially remediated but unresolved. Shipment snapshot changes only its source-inventory hash; statuses/counters/design flags/null completion percentages are unchanged.

Rollback is runtime/test/docs revert, not DB migration; reintroduces demonstrated seed overwrite risk. Prefer a forward fix. Never replace corrupt real data with sample claims/balances/signatures to get a green startup. All34features/allstages/prevention/recovery/manager-investigator/court reports/independentplanes/historicalevaluationthenlivepilot/maps-last and design/rights/processing/Finance/legal/release requirements remain. Prepared2026-11-29; execution host timestamps are metadata, not approval currency.

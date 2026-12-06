# Atomic single-file local core snapshots

## Delivered scope

**Follow-on:** [per-instance persistence-failure latch](STORE-PERSISTENCE-FAILURE-LATCH.md) now blocks later reads/writes/re-init on that failed instance. The no-poison/later-same-instance-write limitations below record this earlier increment; memory rollback, durable recovery across new instances, command/audit transactions and canonical persistence remain open.

The existing legacy local core writer now calls `writeLocalSnapshot()` in `server/localSnapshotFile.ts` instead of truncating its destination in place. JSON serialization completes before filesystem changes. This hardens one file-publication boundary; it is **not** canonical production persistence or a command/audit transaction.

Three initial counterexamples/controls returned **1 PASS / 2 FAIL**: injected partial writes truncated the old snapshot, and an injected failed rename was irrelevant because the old implementation did not use atomic publication. An earlier attempt to report full Buffer differences was killed without usable case counts; the harness was changed to compare SHA-256 values, then the three cases were rerun. No failing assertion was waived.

## Publication contract on tested Linux/Node24 filesystem

1. Create the parent if needed; refuse known non-regular/final-symlink destinations and a symlink immediate parent. This is not a lock against hostile parent swaps or a complete ancestor policy.
2. Open an unpredictable, same-directory `.ct-core-<UUID>.tmp` exclusively, mode0600. Never delete somebody else's file after a failed exclusive open.
3. Write the complete serialized snapshot, `fsync` the file, close it.
4. For updates, atomically rename over the destination. For first-run creation, hard-link to the destination **exclusively**, then remove the staging name. Rename would overwrite a competing first-run writer; the hard-link must instead fail.
5. `fsync` the immediate parent directory, close its descriptor, then return success.

Errors before publication is attempted return fixed `LOCAL_STATE_WRITE_FAILED`; the previous destination was not replaced. Once a link/rename is attempted, any error is conservatively **`LOCAL_STATE_COMMIT_UNCERTAIN`**, even when the test knows the syscall failed before changing anything. A syscall may have taken effect before its return became uncertain. A directory-sync or post-link cleanup failure likewise must not be reported as a clean abort or acknowledged success.

There is **no blind rollback** after publication attempt. The complete old or new snapshot can be visible; inspect the durable state and command history before retry. Helper errors do not include filenames, contents or underlying driver payload. The existing init wrapper still reports `LOCAL_STATE_UNAVAILABLE` on startup failures and does not reseed failed existing state.

Owned staging files are cleaned on handled failures where possible; SIGKILL or cleanup failure may leave `.tmp` orphans. The core loader reads only its fixed final filename, and the existing mirror excludes `.tmp`. Orphans are **not** automatically promoted, trusted as recovery state, or deleted by a broad cleanup command.

First-run mode still refuses overwrite if another file appears. The previous first-run race regression was moved from direct `writeFileSync` to the exclusive link publication boundary, with the **same other-writer preservation assertion**. Successful replacement creates a new inode with mode0600; old inode metadata, ACLs, xattrs and shared-reader open handles are not preserved as an in-place update would be. Reconcile deployment/filesystem requirements before use.

## Evidence

Final **17 new cases** plus existing local-state/workspace/WORM/transport/inventory/readiness checks: **95 PASS / 0 FAIL / 0 SKIP**. Actual filesystem and injected errors cover partial write, serialization failure, file sync/close failure, rename failure, ambiguous rename return after actual replacement, directory sync failure, exclusive staging collision, first-run races, cleanup failure, symlink rejection, successful sync ordering/permissions and reload.

Two real child processes are killed with SIGKILL: immediately before rename, and after rename but before parent sync. Parent verifies a complete old or complete new JSON destination respectively, never a partial file. A subsequent explicit write works without promoting an orphan. These are **process-crash tests**, not physical power loss, kernel crash, storage-controller/cache or cross-process transaction proof.

Full reviewed diagnostic `.cache/test-baseline-NCZKIB/summary.json`: **exit2/BLOCKED**, **1105 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static lock/E2E collection pass; strict provenance retains **28 open reviews**. The first full run caught implicit-any parameters in new test mocks; explicit annotations fixed them and focused/full checks were repeated, with no waiver. Source/protected/log hashes and commands are in [execution evidence](atomic-local-snapshots-evidence.json). Exact-head configured synthetic CI including Playwright and bounded implementing-agent review are required before merge. No full local browser or actual PostgreSQL/provider/physical-power-loss/deployment evidence is inferred.

## Remaining blockers

- Many core methods mutate memory before persistence and perform separate domain/audit/alert publications. This increment does **not** roll back in-memory mutations, poison/guard every store method after IO failure, make a multi-write command atomic, or prevent a later writer from persisting earlier failed in-memory changes. Callers must not assume a rejected command had no effects; stop/investigate/reload appropriately after storage failure. Approved repositories, transactions, idempotency receipts and outbox remain required.
- No interprocess lock/CAS, stale-writer/lost-update prevention, replica coordination or independent insurer plane is supplied. Multiple complete writes can still overwrite one another logically.
- File and immediate-parent fsync are ordered and exercised, not a universal durability guarantee. Newly created ancestors are not recursively synced; filesystem/hardware semantics, space/permission failure and real power-loss recovery need independent operational proof. Unsupported hard-link/directory-sync filesystems fail; there is no unsafe fallback to truncation.
- Missing/deleted state provenance, complete row/financial/evidence/signature validation, reviewed backup/recovery and existing synthetic compatibility behavior remain bounded as in [local state preservation](LOCAL-CORE-STATE-PRESERVATION.md).
- Configured PostgreSQL behavior, schema/SQL/ADRs/auth/RBAC/releasePolicy/dependencies/workflows are unchanged. Named architecture/data-design review still precedes canonical production implementation. All twelve DB gates remain NOT_ACCEPTED; R04 receives partial remediation only.

No actual state directory, credentials or deployment config was inspected. No real data processing/contact/payment/filing or deployment. All34features/allstages/prevention/recovery/manager-investigator/court reports/independentplanes/historicalevaluationthenlivepilot/maps-last and design/rights/processing/Finance/legal/release obligations remain. Shipment snapshot refresh changes only the source-inventory hash, not counters/status/design/null completion percentages.

Rollback is code/tests/docs revert, not a DB migration. It reintroduces direct truncation; prefer a forward fix. Never restore/replay an orphan or replace real data with synthetic seeds merely to make startup pass. Prepared2026-11-29; host timestamps are execution metadata only.

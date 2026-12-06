# Legacy store persistence-failure latch

## Runtime change

An instance of `NahaShieldStore` now latches unavailable after **local snapshot serialization/publication failure or any init rejection**. It cannot serve new reads, accept another public operation, persist again or clear its condition by rerunning init. This closes the same-instance path where a rejected write's dirty in-memory projection could be served or saved by a later request.

Initial five regression/control cases returned **1 PASS / 4 FAIL**: a later mutation saved dirty memory, reads exposed it, ping claimed OK and re-init continued. Healthy business-validation rejection remained a positive control.

### Guard coverage

- Explicit entry checks on **all 25 current public methods**, including snapshot/agent/evidence reads, audit, approvals/recovery/claim operations, health ping and init. Checks run before argument validation/access, so failure does not turn into a misleading domain error or disclose dirty data through a later API call.
- Persistence itself also checks the latch, with checks on the private anomaly/workflow/recompute helpers. Local serialization or any snapshot-writer exception latches before propagating the original fixed failure/uncertainty. No blind rollback after ambiguous publication.
- Init is wrapped: rejection leaves the constructor's synthetic seed inaccessible through public reads. There is no public reset/unlatch operation, even after the disk recovers or memory is manually corrected.
- `assertAvailable()` exposes only the guard, not internal state or a recovery bypass. `dbMode` remains informational metadata; it is not a readiness signal.
- Workspace ingress checks the selected instance before downstream handlers or workspace metadata. A cached failed workspace returns the existing generic **503/no shared fallback** response; a distinct healthy workspace remains usable. The original-store health bypass also checks availability. Global health still describes the original store, not a complete readiness ledger for every private workspace.

A TypeScript-AST regression checks that every public store method starts with the guard. A runtime inventory invokes every one after fault injection, with invalid/absent arguments: all must fail `STORE_UNAVAILABLE` before changing memory or disk. The persistence backstop must also reject direct internal retry.

## Failure and reload semantics

Known pre-publication failure retains the previous complete file; uncertain publication can leave a complete newer file. **Neither case permits same-instance continuation.** Tests create a separate instance to demonstrate that it reads the visible file: old state after known pre-publication failure, new state after a rename/parent-sync uncertainty. These are recovery-behavior controls, **not proof the command was accepted or fully audited**. An uncertain first domain publication can precede its audit publication.

The message calls for verified reload, but the latch is **process-local and nonpersisted**. A new instance, ordinary cache eviction, a failed-init cache removal or process restart can reload the visible disk without a durable quarantine record or authenticated recovery approval. No external reviewed-recovery authorizer is enforced by this increment. Do not mistake the advisory message for that missing control.

Operators still need to stop/investigate/reconcile ambiguous effects and use independently verified state before resuming; this change provides no automated recovery, reset, file deletion, orphan promotion or retry command.

## Explicit remaining limits

- No rollback of mutated memory or earlier successful publications. Domain/audit/alerts may still be separate writes; no canonical command transaction, idempotency receipt or outbox.
- No revocation of previously returned mutable references or cancellation of in-flight work/external effects. Entry checks protect later calls; they do not retroactively invalidate an already running operation. Earlier evidence-original writes or provider actions are not undone.
- Normal runtime PostgreSQL query failures, other API stores and evidence-original IO are **not all routed through this latch**. Init failures are latched, but this is not complete all-store/runtime-outage handling.
- No interprocess lock/CAS, durable cross-instance failure coordination, stale-writer protection or independent insurer planes. A second instance can still write the same file; full canonical persistence design/proof remains required.
- Constructor-before-init behavior for a healthy object is retained for existing synthetic consumers. This is not a general readiness state machine requiring successful init before every method.
- [Atomic snapshot](ATOMIC-LOCAL-SNAPSHOTS.md) file-level/process-crash bounds and [local-load validation](LOCAL-CORE-STATE-PRESERVATION.md) limits remain: no physical power-loss guarantee, complete row/financial/evidence/source/approval authentication or approved recovery.

## Verification and publication

**13 new cases**, previous atomic/local/workspace/WORM/transport/inventory/readiness checks included: **111 PASS / 0 FAIL / 0 SKIP**. Actual synthetic filesystem fault/reload controls cover later-write refusal, dirty-read/health/init refusal, uncertain publication, serialization/init rejection, retained valid-input behavior, all-public-method static/runtime inventory and independent new-instance reload. Real HTTP tests verify cached-workspace read/write503, no downstream re-entry or shared fallback, separate healthy workspace, and failed-original health503.

Tests use isolated synthetic roots; HTTP fixtures remove their own generated workspace files. No actual state directories, private connected-app content or credentials inspected. Full `.cache/test-baseline-52wYna/summary.json`: **exit2/BLOCKED**, **1118 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection pass; strict provenance retains **28 open reviews**. Source/protected/log hashes and commands: [execution evidence](store-persistence-failure-latch-evidence.json). Exact-head CI including configured synthetic Playwright and bounded implementing-agent review required before merge. No real PostgreSQL/provider/migration/physical power-loss/deployment or insurer acceptance implied.

The inventory records old/new core/workspace-isolation hashes and relocated anchors, R04 partial remediation only. All twelve DB gates remain NOT_ACCEPTED. Read-only shipment snapshot changes only the source-inventory hash, not counters/status/design/null completion percentages. No schema/SQL/ADR/auth/RBAC/releasePolicy/PG transport/dependency/workflow or deployment-config change.

Rollback is runtime/test/docs revert, not database migration; it reopens known dirty-read/later-write paths, so prefer a forward fix. No live data, contact/payment/filing or production deployment authorised. All34features/allstages/prevention/recovery/manager-investigator/court reports/independentplanes/historicalevaluationthenlivepilot/maps-last and design/rights/processing/Finance/legal/release requirements remain. Named architecture/data-design review still precedes canonical production implementation. Prepared2026-11-29; host timestamps in evidence are execution metadata only.


## Follow-on: detached read models

[Detached store reads](DETACHED-STORE-READS.md) closes the reference escape through subsequent `getSnapshot`, `getClaimAgentContext` and `readEvidenceOriginal` calls. Those results now have detached nested data, including shared metadata, so retaining a read view before a later failure no longer exposes live memory through these three paths. The earlier reference-escape limits above are historical for that increment: mutator inputs/results and other/private/in-flight references remain outside the new read boundary. No retroactive revocation, immutable approved snapshots, command transaction or durable recovery acceptance implied.


## Follow-on: failed proposal outcomes

[Failed proposal outcomes](FAILED-PROPOSAL-OUTCOMES.md) broadens the private latch beyond init/local persistence to errors after proposal action dispatch or review-state mutation, through final audit/result copying. All later public calls on that instance refuse; called-helper errors cannot safely imply no effect. Flag is now named `failureLatched`. This does not route every command/PG error through the latch or provide rollback, durable cross-instance quarantine or reviewed recovery. Earlier evidence remains historical.

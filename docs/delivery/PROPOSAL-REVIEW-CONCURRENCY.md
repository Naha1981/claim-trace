# Same-instance proposal-review reservation

**HTTP follow-on:** [safe review responses](PROPOSAL-REVIEW-HTTP-BOUNDARY.md) now expose pending/terminal review conflicts as409with fixed text, not the historical generic400below. Availability/incomplete-response503 and error redaction do not add cross-instance locks, transactions or safe retry.

**Follow-on:** [failed proposal outcomes](FAILED-PROPOSAL-OUTCOMES.md) now latch the whole instance after an error in the potentially-effectful review phase. The mocked pre-effect-helper retry control described below records this earlier increment; it is explicitly updated to refuse continuation after dispatch, even when a test hook did no work. Verified preflight refusals before handoff remain usable. No durable recovery/transaction acceptance implied.

## Reproduced defect

`reviewClaimAgentProposal` checked `status === pending`, then awaited evidence/notice/decision actions before marking the proposal terminal. Another call could observe the same pending proposal during that await, apply the action again, or reject it and have its reviewer metadata overwritten by the first approval.

Initial11regressions/controls: **3 PASS / 8 FAIL**. Concurrent approve/approve and approve/reject races failed for all three action types; a20-request burst and held-action competitor also failed. Validation/pre-effect-error/local-write-failure controls already passed. These are actual calls to the store on isolated synthetic files, not a fabricated PG transaction test.

## Bounded runtime change

- After existing availability/owned-input/RBAC/lookup/pending/note checks, synchronously reserve the proposal ID in a **private per-instance Set** before the first proposal action/await.
- A competing review of that pending proposal throws fixed `PROPOSAL_REVIEW_IN_PROGRESS` before applying an action or changing review metadata. It is rejected, not queued or automatically retried.
- Hold the reservation through the branch action, terminal-state publication, final audit await and detached result copy. A `finally` always removes the transient reservation when the operation settles.
- Terminal proposals continue to use the existing already-reviewed refusal. Another proposal can proceed; this is not a workspace/claim-wide mutex. Validation/RBAC errors occur before reservation. Existing initialisation helpers and command/read ownership/failure guards remain unchanged.
- The Set is not in the snapshot or local JSON, does not add a status/schema/migration, and has no public clear/unlock endpoint. A hung operation holds its reservation; this change supplies no cancellation/timeout policy.

No HTTP/auth/UI policy change: existing review route error handling exposes the fixed reason using its existing generic error status (400), not a new409/retry/idempotency contract. Reads can still show `pending` while the action is underway, or a terminal status before its final audit completes. That existing multi-publication window is **not made atomic** by the Set.

## Verification

**13 new tests**, previous command/read/latch/public-method/HTTP/atomic/load/startup/workspace/WORM/originals/transport/inventory/readiness suite included: **176 PASS / 0 FAIL / 0 SKIP**.

- Six natural Promise.allSettled races: approve/approve and approve/reject for evidence append, notice and human-review hold. First succeeds, competitor refuses in-progress, exactly one corresponding action/review audit, first reviewer metadata retained on disk, later terminal review still refused.
-20concurrent approvals yield one success and19refusals, one evidence effect.
- Deliberately suspended action verifies competitor has no effect on pending state and another proposal can be rejected independently. Suspension is a test scheduling hook; the action itself still executes the real store implementation after release.
- Asynchronous **pre-effect** rejection releases the guard and leaves state unchanged, permitting a later valid review. This positive control does **not** mean all failed reviews are safe to retry.
- RBAC/note validation causes no reservation/state change; normal rejection remains usable.
- Local publication failure releases the transient Set but leaves the store failure latch effective: later review refuses STORE_UNAVAILABLE.
- Reservation remains held through a suspended final audit, is not persisted, and is cleaned up on success. No queue or reset is smuggled into persistence.
- Explicit scope control copies a proposal identity into another independently backed fixture instance: it is **not coordinated** by the first instance's Set. This documents the missing cross-instance/distributed lock, not independent-plane acceptance.

State roots are temporary synthetic files removed by tests. No actual PG/provider/parallel-process/load/physical power-loss, full local browser or deployed environment was tested. Exact-head configured CI/synthetic Playwright and bounded implementing-agent review required before merge. Full `.cache/test-baseline-Xk6mfl/summary.json`: **exit2/BLOCKED**, **1179 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains **28 open reviews**. Source/log/protected hashes: [execution evidence](proposal-review-concurrency-evidence.json).

## Remaining concurrency/recovery limits

This only prevents **overlapping reviews of the same pending proposal in the same object**. It does not coordinate another object/process/replica/cache reload/restart, even on the same file or proposal. Different proposals for the same claim and other commands are not serialised or revision-checked. In-flight commands can still conflict with other claim updates or proposal-array eviction. No distributed lock/CAS, stale-writer protection, immutable revision-pinned approval, authenticated delegated authority, command transaction, domain/audit receipt/outbox or idempotency record is provided.

`finally` releases on error too. A command may already have published an action or caused a PG/external effect before failing. A still-pending proposal is **not evidence that retry is safe**. Runtime PG uncertainty and non-local errors are not all covered by the existing instance latch. There is no durable failed-outcome quarantine/recovery authorizer here; investigate/reconcile partial effects rather than blind retry. Local publication failure still latches as before, but no rollback of earlier writes or memory is supplied.

The guard does not retroactively cancel work, revoke prior-code/private/reflection references, establish trusted report/court release or canonical production persistence. Existing [command ownership](OWNED-STORE-COMMAND-DATA.md), [read ownership](DETACHED-STORE-READS.md), [failure latch](STORE-PERSISTENCE-FAILURE-LATCH.md), [atomic-file](ATOMIC-LOCAL-SNAPSHOTS.md) and [local-load](LOCAL-CORE-STATE-PRESERVATION.md) bounds remain.

Inventory appends old/new core hash, same-instance scope and relocated source anchors only. All risks unresolved/all12DBgatesNOT_ACCEPTED; shipment source-inventory hash only, no status/counter/design/null-percentage change. No schema/SQL/ADR/auth/RBAC/releasePolicy/server-route/PGtransport/ownership-helper/atomicwriter/workspaceisolation/dependency/workflow/deployed-config change. Named architecture/data-design review still precedes canonical production implementation.

All34features/allstages/prevention/recovery/manager-investigator/court/independentplanes/history-then-live-pilot/maps-last and design/rights/processing/Finance/legal/release requirements retained. No actual state/secret/connected-app inspection, live processing/contact/payment/filing/deployment or ship/payment ETA inferred. Rollback runtime/test/docs only, not migration; it reopens the reproduced race. Prefer forward fix. Prepared2026-11-29; host timestamps are execution metadata only.

# Failed proposal outcomes: refuse same-instance continuation

**HTTP follow-on:** [proposal-review response boundary](PROPOSAL-REVIEW-HTTP-BOUNDARY.md) now redacts first-request errors and returns503/no-retry guidance for unavailable or incomplete responses,409for conflicts and500for unknown failures. The store contract below still preserves the original exception internally; statements about unchanged first-request mapping describe this earlier increment. Recovery/transaction acceptance remains open.

## Reproduced defect

A proposal review could publish its evidence, notice or decision, then throw before recording the proposal outcome. The per-proposal overlap reservation released correctly, but the proposal could remain pending and a later call could apply the action again. A failure in the final review audit could also leave a terminal-looking state accessible without a completed recording path.

Initial7regressions/controls: **2 PASS / 5 FAIL**. All three domain-action-then-audit failures allowed unsafe continuation; both final-audit failure cases left public state available. Linter and known tamper-simulation preflight controls already passed. Tests assert real partial state/file effects before checking refusal; no invented rollback or completed command is inferred.

## Runtime contract

`reviewClaimAgentProposal` now marks entry into its potentially-effectful phase:

- Before handing off an evidence/notice action, or changing the claim for a hold.
- Before mutating the proposal's terminal outcome, including explicit rejection with no domain action.

If any later step throws, through final audit and detached result construction, the **entire affected store instance** latches unavailable before rethrowing the original exception. This includes failures not caught by the local snapshot writer and a query-shaped rejection in the hold branch. A dispatched helper may publish before rejecting; no rollback is inferred from an exception.

The private flag is renamed `failureLatched` to reflect its broader scope. Existing init/local serialization/publication failures retain the same monotonic latch. Later public reads/commands/audit/health/init and the persistence backstop refuse `STORE_UNAVAILABLE`; no same-instance retry/reset is offered. Existing workspace availability middleware automatically refuses the known failed instance without a shared-data fallback.

Known preflight refusals **before** entering this phase remain usable: availability/owned-input/RBAC/lookup/pending/note, explicit linter, known tamper-simulation and missing hold-claim checks. Errors from a called helper are conservatively unavailable even if that helper might have failed before doing any work. The decision is based on execution phase, not an error-message whitelist.

The earlier concurrency regression that mocked a helper rejecting before an effect previously permitted retry. It is explicitly updated: after handoff, the caller cannot prove a real helper did no work merely because it threw. The unchanged-state assertion is retained, but the instance must now refuse continuation. No test was skipped or removed. The transient in-flight reservation still clears in `finally`; clearing it does **not** clear the failure latch.

This deliberately sacrifices same-instance availability after uncertain review outcomes. The first exception is preserved, **not sanitised or converted into a commit receipt**. Future availability errors have fixed text without the prior error payload. Existing first-request HTTP error mapping is unchanged; later middleware availability refusals are generic503. `dbMode` remains informational, not readiness.

## Verification

**13 new tests** (12 store/outcome controls and1HTTP middleware case), plus the updated concurrency control and previous ownership/latch/public-method/atomic/load/startup/workspace/WORM/originals/transport/inventory/readiness suite: **189 PASS / 0 FAIL / 0 SKIP**.

- Domain publication then sub-audit failure for each action: actual partial effect exists, proposal remains pending, first exception preserved; later review/read/init cannot proceed or change memory/disk.
- Final audit failure for approve and reject: terminal state can already be on disk, but the instance refuses reads/review rather than presenting it as available/completed.
- Runtime inventory invokes all25public methods with absent arguments after review failure, plus private persistence backstop: fixed refusal before argument access or further state/IO changes.
- Query-shaped fake rejects after in-memory hold mutation: no second query/ping succeeds. This is JavaScript failure-path proof, **not an actual PostgreSQL transaction/connection test**.
- Positive preflight linter/tamper/missing-claim controls remain available for explicit rejection or existing synthetic restore; existing RBAC/note/concurrent-competitor controls remain green.
- Old detached read views cannot change failed memory or clear the latch.
- Real HTTP against existing workspace middleware: failed supplied-original health returns generic503 before handler entry; a separate selected synthetic workspace remains200. It is an isolated fixture, not a full deployed-server or first-request error-mapping test; its signing-key/workspace root is generated and removed locally.
- Explicit **scope control**: a fresh instance can still load the visible partial outcome (extra evidence plus pending proposal). No retry is attempted. This demonstrates the missing durable quarantine/recovery authorizer, **not safe recovery**.

Full `.cache/test-baseline-pfJaFO/summary.json`: **exit2/BLOCKED**, **1192 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains **28 open reviews**. Commands and source/log/protected hashes: [execution evidence](failed-proposal-outcomes-evidence.json). Exact-head configured CI/synthetic Playwright and bounded implementing-agent review required before merge; not independent architecture/security/Finance/legal/insurer acceptance. Temporary synthetic roots removed; no actual state/credentials/connected-app inspection or live processing action.

## Critical remaining limits

The latch is **nonpersisted and per instance**. New object, cache eviction, failed-init removal, restart, replica or another process can still reload visible partial state without authenticated reviewed-recovery approval. The fixed message asks for verified reload but does not enforce a recovery authorizer. Reconcile effects independently before resuming; pending/terminal status alone is not a reliable command receipt.

No rollback of earlier file/PG/external effects or memory; no domain/audit transaction, immutable approved revision, idempotency receipt/outbox, trusted report/court release, delegated authority, CAS/stale-writer protection or independent insurer planes. Other commands' runtime PG/errors are **not all routed through this new review-specific catch**. Previously running operations are not cancelled/fenced at every await and may still change memory/perform external effects or complete; this protects later public calls, not a global stop-the-world transaction boundary. Other proposals in the **failed instance** now also refuse; unrelated healthy instances remain usable.

Previous [overlap guard](PROPOSAL-REVIEW-CONCURRENCY.md), [ownership](OWNED-STORE-COMMAND-DATA.md), [local load](LOCAL-CORE-STATE-PRESERVATION.md), [atomic snapshot](ATOMIC-LOCAL-SNAPSHOTS.md) and [instance latch](STORE-PERSISTENCE-FAILURE-LATCH.md) power-loss/deep-validation/restart/other-store limits remain. No automatic recovery/retry/file deletion/orphan promotion/new reset endpoint is provided.

Inventory appends core hash, failure scope and reviewed anchors. All risks unresolved/all12DBgatesNOT_ACCEPTED; shipment inventory hash only, no status/counter/design/null-percentage change. No schema/SQL/ADR/auth/RBAC/releasePolicy/server-route/PGtransport/ownership-helper/atomicwriter/workspaceisolation/dependency/workflow/deployed-config change. Canonical production implementation still awaits named architecture/data-design review.

All34features/allstages/prevention/recovery/manager-investigator/court/independentplanes/history-then-live-pilot/maps-last and design/rights/processing/Finance/legal/release requirements retained. No live import/contact/payment/filing/deployment, completion percentage or ship/payment ETA implied. Rollback runtime/tests/docs only, not migration; it reopens reproduced failed-outcome continuation, so prefer forward fix. Prepared2026-11-29; host timestamps are execution metadata only.

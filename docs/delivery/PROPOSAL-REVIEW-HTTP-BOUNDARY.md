# Proposal-review HTTP failure boundary

## Reproduced defect

The existing proposal-review endpoint returned raw `Error.message` with status400 for most failures, including a review whose action had already been applied before an audit failure. Concurrent/already-reviewed conflicts were also400. The denial-audit await and actor resolution were outside its try/catch; an asynchronous denial-audit error could escape the Express4 handler.

To test production logic without booting unrelated stores/providers, the old handler was **extracted verbatim** into `proposalReviewHandler`: same route path, store/proxy and `getActorContext` callback. The old and extracted body SHA256 matched before fixes. The first8tests executed that actual handler over HTTP: **4 PASS / 4 FAIL** (uncertain-response status/redaction, unknown-error status/redaction, in-progress409, terminal409). Healthy success, missing404 and two invalid-input400 controls passed. Denial-audit rejection was added after correction to avoid hanging an unhandled old async path.

## Runtime change

`server.ts` now mounts the tested handler at the same POST path. Outer login/auth/identity/workspace/same-origin middleware, actor resolver, role authority and store methods are unchanged. The handler rechecks availability and uses `private, no-store` responses.

| Condition | Response |
| --- | --- |
| Store unavailable, or review returned but response context/construction fails | **503**, fixed message: do not retry/submit again until an authorised reviewer reconciles the recorded outcome |
| Same proposal in progress or already reviewed | **409**, fixed conflict guidance, not a queue/receipt |
| Unexpected error while the store remains available | **500**, fixed inspection/no-resubmission guidance |
| Existing invalid action/reason | **400**, existing requirements retained |
| CFO/other unauthorised review role | **403**, existing denial audit and restriction retained |
| Missing proposal/claim before review returns | **404**, fixed workspace-scoped text without echoed identifiers |
| Outbound-linter preflight refusal | **422**, fixed wording-safety guidance without raw terms/error payload |
| Known synthetic tamper-mode preflight | **409**, fixed existing-restore guidance |

Availability and response phase outrank error text. A driver message saying “not found” must not disguise an already-applied/latched action as404. Known domain-message classification is used only during the review call; actor/denial-audit exceptions are not mistaken for domain refusals. Every exception response uses fixed text, never interpolated `Error.message`, stack, URL, credentials or arbitrary properties. Non-Error throws and exceptions raised while inspecting an unusual Error get the fixed unknown-error response.

The full handler, including actor lookup and denial-audit await, is now caught. A failed denial audit does not proceed to the action or falsely claim a successful denial audit. No raw error is forwarded to Express's default HTML/stack handler. If headers have already been sent, the boundary cannot roll back bytes and does not attempt another response; this is not a general streaming/network recovery guarantee.

Healthy success remains `{ ok, proposal, context }`. Failure remains `{ error }`, so existing network-mode `apiFetch`/sidebar display the warning without a UI contract rewrite. Those client sources are unchanged and have no new automatic retry. No Retry-After header, idempotency key, receipt or recovery endpoint is introduced. Status/message changes are intentional; clients must not treat503/500 as proof of rollback or blanket permission to retry. Middleware may still return its existing generic503 before this handler on later requests.

## Verification

**17 new tests**, **206 focused PASS / 0 FAIL / 0 SKIP** including existing failure/concurrency/ownership/latch/public-method/HTTP/atomic/load/startup/workspace/WORM/originals/transport/inventory/readiness checks:

- Real production handler with real store: action persists before injected audit failure; first response redacted503/no retry timing, later invalid request still503, store remains unavailable.
- Actual overlapping HTTP calls:409 competitor,200first, one evidence effect; repeated terminal review409.
- Unknown available-store exception500 without private synthetic payload; non-Error and throwing-message getter handled safely.
- Context failure **after review returns** is503 even when its error text resembles404; approval/evidence remain recorded and a repeated request409 does not reapply.
- CFO denial still403, selected actor/role audited; body role hints cannot grant authority. Denial-audit error caught/redacted500, no unhandled promise or misleading404.
- Actual linter/tamper/short-note preflight behaviour, missing404, input400 and unchanged success shape.
- Source wiring assertion mounts this handler after workspace selection at the existing route. Capture verifies the rest of `server.ts` equals the expected extraction-only rewrite, including unchanged actor/middleware logic.

The actor callback in focused HTTP fixtures supplies an already selected synthetic actor. These are **not full authentication/identity/deployed-plane acceptance tests**. Every server binds a temporary local port with bounded test requests; temporary state roots removed. No full local browser or actual PG/provider/deployment action performed. Exact-head configured CI/synthetic Playwright plus bounded implementing-agent review required before merge. Full `.cache/test-baseline-6HseIE/summary.json`: **exit2/BLOCKED**, **1209 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains **28 open reviews**. Commands, extraction/source/log/protected hashes: [execution evidence](proposal-review-http-boundary-evidence.json).

## Remaining limits / holds

This is one HTTP endpoint, not global API error redaction, auth redesign, input-schema validation, rate limiting, observability/correlation or incident recovery. Error-message classification is a bounded mapping of current domain refusals, not a typed canonical outcome protocol; unknown refusals on an available store fail to fixed500, not success. No new raw-error log/audit write was added by this catch. Other endpoints/default parser/middleware error responses remain outside this redaction boundary.

Store-level first exceptions remain original for internal callers. The [failed-outcome latch](FAILED-PROPOSAL-OUTCOMES.md) remains nonpersisted/per-instance: restart/cache eviction/new object/process can reload visible partial state without a reviewed recovery authorizer. No rollback, command/audit transaction, idempotency/outbox/receipt, immutable approved revision, trusted report/court release, delegated authority, CAS/concurrent-command/distributed lock or independent insurer-plane proof. Already-running work and other-store/runtime-PG gaps remain. A clearer HTTP warning does not make restart/retry safe.

Inventory appends server/handler hashes and source path, no acceptance/status change; all risks unresolved/all12DBgatesNOT_ACCEPTED. Shipment inventory hash only, no counter/design/null-percentage change. No core-store/SQL/schema/ADR/auth/RBAC/actor-resolver/releasePolicy/PGtransport/ownership/atomicwriter/workspaceisolation/frontend/dependency/workflow/deployed-config change. Server wiring is intentionally changed only to use the extracted handler.

All34features/allstages/prevention/recovery/manager-investigator/court/independentplanes/history-then-live-pilot/maps-last and design/rights/processing/Finance/legal/release requirements retained. Canonical production implementation awaits named architecture/data-design review. No actual state/credentials/connected-app inspection, live import/contact/payment/filing/deployment, completion percentage or ship/payment ETA implied. Rollback handler/wiring/tests/docs only, not migration, reopens misleading/raw errors; prefer forward fix. Prepared2026-11-29; host timestamps execution metadata only.

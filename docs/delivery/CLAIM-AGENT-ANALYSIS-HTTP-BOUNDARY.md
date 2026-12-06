# Claim-agent analysis HTTP failure boundary

## Reproduced defect

At base `0a29f880cfa5caa79cf29c7d89b4115ca4bc9881` (PR32 merge), `POST /api/claims/:claimId/agent-analyze` caught only the first context read and optional model synthesis. Actor lookup, deterministic processing, final run/proposal recording and response assembly were outside an error boundary. In Express4, an async handler's rejected promise is not automatically passed to the default error handler. The first read also mapped every error to404 and interpolated raw error text.

The route body was extracted **verbatim** to `claimAgentAnalysisHandler`, using the same store proxy, selected-actor callback and `runFreeModelChain` dependency. Old/extracted body SHA256 matched before correction. Eight initial tests returned **2 PASS / 6 FAIL**: actual run publication followed by audit failure, post-record context failure, unknown preflight read error, unavailable instance, actor failure, missing-claim disclosure. Healthy deterministic fallback and optional synthesis controls passed.

Red tests await the actual async handler directly with a minimal response double, so old rejected promises are observed by assertions instead of crashing an Express4 test server or hanging a request. Expanded post-fix tests additionally run the actual factory over local HTTP with a real store. This distinction is retained in [execution evidence](claim-agent-analysis-http-boundary-evidence.json).

## Bounded correction

The whole handler now catches exceptions and uses fixed public messages:

| Phase / condition | Response |
| --- | --- |
| Store unavailable at entry or after model settles | **503**, fixed do-not-retry/resubmit-until-reconciled warning |
| Recorder dispatched, including an error before known effects, audit failure after publication, or subsequent context/JSON failure | **503**, same conservative uncertain-outcome warning |
| Recognised missing claim during the initial context read only | **404**, fixed workspace-scoped text, no echoed identifier |
| Other available-store pre-dispatch failure, including actor lookup | **500**, fixed check-recorded-outcome guidance |

Availability and recording phase outrank error text. A post-record exception containing “Claim … not found” cannot be disguised as404. Missing-domain classification is restricted to the initial context read; actor/model/recording errors cannot use it. Preflight non-Error throws and throwing error-message getters fall back to fixed500; no raw error payload/stack/provider detail is interpolated or newly logged.

Availability is checked at entry and again after optional model synthesis/fallback, before dispatching the recorder. A failed instance is not used simply because the optional provider exception was swallowed by the existing deterministic fallback. The catch rechecks availability. Responses are `private, no-store`; no Retry-After header or retry queue. Already-sent bytes cannot be undone; the catch does not attempt a second response after headers were sent, not general streaming/network recovery.

Healthy201 `{ ok, run, created_proposals, context }` is unchanged. Prompt trim/400-code-unit truncation, default/fallback agent resolution, deterministic generation, optional model labels/narrative override and existing offline/empty-reply fallback remain. Model/source processing policy is unchanged: the production factory receives the same `runFreeModelChain`, not a new policy bypass. Selected server actor remains authoritative; body identity/role hints cannot replace it. CFO analysis remains allowed as before, with human-gated pending proposals, not automatic approval or claim/evidence action. No store methods are bound at mount time; request-local workspace proxy resolution remains.

## Verification

**20 new tests**, broad focused **333 PASS / 0 FAIL / 0 SKIP** including prior client correlation/lifecycle/reviewHTTP/store/concurrency/latch/ownership/atomic/load/workspace/WORM/transport/provenance/inventory/readiness checks.

- Direct actual-handler red/green cases for publication/audit failure, response context failure, unknown/missing/unavailable preflight, actor errors and healthy fallback/synthesis.
- Real HTTP + real store: run is on disk before injected audit failure503, pending proposals remain, no proposal/evidence action is applied, private-no-store/no Retry-After/no private marker. Store remains available in this audit-failure case: this explicitly demonstrates the remaining runtime latch gap, **not safe recovery**; no retry is attempted.
- Real HTTP post-record context failure503; real missing preflight404 without model/recorder dispatch.
- Selected CFO actor/body-spoof/default unknown agent/prompt truncation and pending human-review controls; empty model reply retains deterministic labels.
- Availability changed while the optional model settles blocks recorder dispatch even after fallback; actor error resembling a missing claim still500.
- Non-Error/throwing-message exceptions safely500; already-sent-header failure does not throw again/send another JSON; dispatched recorder stub that performed no known effect conservatively503 with unchanged private snapshot.
- Source wiring mounts the actual tested factory on the old path after workspace selection. Capture checks exact expected `server.ts` extraction-only rewrite, original/extracted body hashes, unchanged actor/middleware/model-policy sources and unchanged deterministic/model/record-success portions.

Fixtures use only temporary synthetic state/local ports and injected offline/synthetic model callbacks: **no real provider call, actual PostgreSQL, full production auth boot, local product-browser or deployed insurer-plane acceptance**. Temporary roots/servers removed; direct tests deliberately observe old rejected promises. Exact-head configured CI/synthetic Playwright and bounded implementing-agent review required before engineering merge, not independent acceptance. Full `.cache/test-baseline-2VzHM7/summary.json`: **exit2/BLOCKED, 1231 unit PASS / 1 existing media SKIP / 0 FAIL; 100 component PASS; 38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains28 open reviews. Diagnostic source/test/log/protected hashes are in the execution capture.

## Limits and unchanged holds

This is **one endpoint's response safety**, not global API/parser/middleware error redaction, input schema/rate limiting, complete client analysis-response validation, incident correlation, a transaction or a canonical typed command/outcome protocol. Current missing-message classification is bounded, not typed store errors. The adjacent context GET/other handlers remain outside this boundary.

Recording dispatch does not prove effects occurred;503 is deliberately conservative even when a called stub rejected before known mutation. Conversely, a run/proposals may already have been saved before audit/response failure. There is **no rollback, receipt, idempotency, durable uncertainty lock, automatic retry/refresh, cancellation, new timeout or authorised recovery endpoint**. Server actions/providers already running are not cancelled. The handler does not newly latch `recordClaimAgentRun` audit/runtime errors; the real publication-then-audit-failure control shows an available instance containing the partial result. Other requests/new objects/restart/eviction/replicas can still access or extend partial state. A warning or local busy release is NOT resubmission permission. No retry or forced restart is attempted as “recovery.”

Human approval is still necessary for proposed actions; it does not by itself provide immutable approved versions, delegated/revocable authority, command/audit atomicity, trusted report/court release, money lifecycle/CAS/distributed locks or independent insurer-plane proof. Those unresolved canonical design/runtime/operations gates remain. No field-level parser, nested response schema or report/source acceptance is manufactured here.

No core-store/SQL/schema/ADR/auth/RBAC/actor resolver/releasePolicy/model-policy/PGtransport/ownership/atomicwriter/workspace middleware/frontend/dependency/workflow/deployed-config change. Only production server wiring is extracted. Persistence inventory appends server/handler hashes/path/review context; all risks remain unresolved/all12 DB gates NOT_ACCEPTED. Shipment inventory hash only; counters/status/design/null completion percentages unchanged. Historical evidence remains unchanged.

All34 features, all claims stages, prevention/recovery, manager/investigator reports, counsel-reviewed court package, six-month historical then six-month live pilot, independent insurer planes and maps-last remain required. Canonical production implementation awaits named architecture/data-design review. No actual state/credentials/connected-app inspection, actual provider/PG/live-data/contact/payment/filing/deployment, independent acceptance, completion percentage or ship/payment ETA. Rollback handler/wiring/tests/docs only, not migration; it reopens unhandled/misclassified/disclosing errors, so prefer forward correction. Prepared2026-11-29; host timestamps are execution metadata only.


Follow-on: [failed-analysis same-instance refusal](FAILED-ANALYSIS-OUTCOMES.md) supersedes this capture’s available-after-analysis-audit-failure control: exceptions inside core run/proposal publication through audit/result detachment now latch that object unavailable. Historical capture remains intact; response-context errors after a successful recorder return and bypassed/mocked recorder errors remain separate, and no durable quarantine/recovery authority is added.

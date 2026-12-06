# Claim-agent context HTTP failure boundary

## Reproduced defect

At base `d238d6b80b94d82cd74e499f31d8e08a7a2b764a` (PR34 merge), `GET /api/claims/:claimId/agent-context` mapped every caught context/audit error to404 and returned raw `Error.message`. Actor lookup was outside the catch in the Express4 async handler. An audit already persisted before a rejection, or a final read failing after a successful audit, could be reported as “claim not found.”

The handler body was extracted **verbatim** to `claimAgentContextHandler`, using the same path/store proxy/selected-actor callback. Old/extracted body SHA256 matched before correction. Initial8 cases: **2 PASS / 6 FAIL** (unknown read, unavailable store, audit rejection, post-audit context failure, actor rejection, missing-claim identifier disclosure; healthy unaudited and audited controls PASS). Seven cases exercise actual HTTP with a real store; the actor case awaits the real handler with a minimal response double to observe the old escaped rejection without crashing/hanging an Express4 server. These synthetic fixtures are not evidence of a production incident.

## Bounded correction

The whole handler, including actor lookup and response assembly, is now caught. Public exception messages are fixed text; no interpolated error payload, stack, URL, provider detail or request identifier. Unknown/non-Error/throwing-message errors do not escape error classification.

| Condition | Response |
| --- | --- |
| Audit dispatched; its await or any later step fails | **503**, an access-audit entry may already have been recorded; check its outcome before repeating an audited refresh |
| No audit dispatched and store unavailable | **503**, fixed workspace-availability guidance |
| Recognised missing claim during initial context read only | **404**, fixed workspace-scoped text, no echoed identifier |
| Other available-store failure, including actor lookup or unaudited final read | **500**, fixed workspace-status guidance |

Audit phase/availability outrank error text. A post-audit error saying “Claim … not found” is not404. Actor errors cannot use the initial-read domain mapping. Missing-domain classification remains a bounded current-message check, not typed canonical store errors.

Availability is checked at entry, before optional audit dispatch and before final read, and rechecked in catch. Responses use `private, no-store`; no Retry-After header or retry queue. Already-sent bytes cannot be undone; the catch does not attempt a second response after headers were sent. This is not general network/streaming recovery.

Healthy200 `{ ok:true, ...context }` and the existing **two-read** behaviour are retained. Only strict `req.query.audit === '1'` records `CLAIM_AGENT_CONTEXT_FETCHED` with the same selected actor, object, claim/evidence-count/simulated-adapter details. Final context includes the optional audit event as before. Other query values/repeated audit query arrays do not silently enable audit. CFO reading/auditing remains allowed as before, and caller-supplied actor/role hints cannot replace the selected server actor. The factory does not bind workspace methods at mount time. Outer authentication/identity/workspace middleware and the actor resolver remain unchanged.

## Verification

**17 new tests**, broad focused **362 PASS / 0 FAIL / 0 SKIP** including previous analysis/review HTTP/latch/client correlation/lifecycle/ownership/load/atomic/workspace/WORM/transport/provenance/inventory/readiness checks.

- Actual HTTP preflight500/unavailable503/missing404, no raw synthetic private marker; audit-error503 and post-audit-read503, retained event.
- Audit actually persisted on disk before injected rejection:503 uncertainty warning/private-no-store/no Retry-After, store still available. This is explicitly **not rollback, a new failure latch or durable audit/recovery acceptance**, and no repeat audited refresh is attempted after that error.
- Healthy read shape/no run-proposal-audit write, healthy audited selected-actor event once and included in final context; strict audit values, selected CFO and ignored actor/role query hints, cache headers.
- Unaudited final-read failure is500, not falsely mapped to missing-initial-claim404; non-Error/throwing-message errors fixed500; actor error resembling a missing claim still500.
- Availability changed while audit settles prevents final context read and produces audit-uncertainty503; already-sent-header error does not escape or attempt another response.
- Source wiring mounts the actual tested factory on the old GET path after workspace selection. Capture verifies exact expected `server.ts` extraction-only rewrite, matched initial body hashes, unchanged actor/middleware sources and unchanged optional-audit payload/healthy return expression.

Fixtures own temporary synthetic stores/servers and close/remove them; requests bounded. The callback supplies an already selected synthetic actor: **not full product boot/authentication/identity/deployed-plane acceptance**. No real provider, actual PostgreSQL, product-browser or live-data/deployment action. Full `.cache/test-baseline-2GDRfn/summary.json`: **exit2/BLOCKED, 1260 unit PASS / 1 existing media SKIP / 0 FAIL; 100 component PASS; 38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains28 open reviews. Exact commands, source/test/log/protected hashes and full diagnostic results: [execution evidence](claim-agent-context-http-boundary-evidence.json). Exact-head configured CI including synthetic Playwright and bounded implementing-agent review required before engineering merge, not independent acceptance.

## Limits / unchanged holds

This is **one endpoint's error/status boundary**, not global API/parser/middleware redaction, field-level authorisation, input schema/rate limiting, full nested context validation, immutable metadata/custody, incident correlation or a canonical typed outcome/receipt protocol. Other endpoints/default errors remain outside it. An available-store runtime audit error is not newly quarantined by this handler; the persisted-event control demonstrates that limit. Other requests/new objects/restart/eviction/replicas and already-running work remain outside this response contract.

An access-audit entry can be recorded before a failed response. There is no audit/read transaction, rollback, receipt, idempotency, durable uncertainty lock, automatic retry/refresh, new timeout, cancellation or recovery endpoint. A503/500 warning or local busy release is NOT permission to repeat an audited refresh or infer whether an event committed. This does not newly qualify global `logAudit` runtime failure handling or independent audit durability. No recovery restart/replay/deletion/reset is attempted as a remedy.

Selected actor and existing scope are preserved, not authenticated anew by this fixture or granted new authority. The two reads are not an immutable historical snapshot or concurrency/CAS guarantee. No delegated/revocable command authority, money lifecycle, trusted report/court release, source rights/processing, independent insurer-plane or canonical PG proof is manufactured.

No core-store/SQL/schema/ADR/auth/RBAC/actor resolver/releasePolicy/model-policy/PGtransport/ownership-helper/atomicwriter/workspace middleware/frontend/dependency/workflow/deployed-config change. Server wiring intentionally extracted only. Persistence inventory appends server/handler hashes/path/review context; all risks unresolved/all12 DB gates NOT_ACCEPTED. Shipment inventory hash only; counters/status/design/null completion percentages unchanged. Historical captures remain unchanged.

All34 features, all claims stages, prevention/recovery, manager/investigator reports, counsel-reviewed court package, six-month historical then six-month live pilot, independent insurer planes and maps-last remain required. Canonical production implementation awaits named architecture/data-design review. No actual state/credentials/connected-app inspection, actual PG/provider/live-data/contact/payment/filing/deployment, independent acceptance, completion percentage or ship/payment ETA. Rollback handler/wiring/tests/docs only, not migration; it reopens misclassified/disclosing/escaped errors, so prefer forward correction. Prepared2026-11-29; host timestamps are execution metadata only.

# Proposal-review client success correlation

## Reproduced defect

At base `f953dc10761b251b61b7e6bb9baed6b1a341b7cb` (PR31 merge), the sidebar checked only the context's top-level claim ID before announcing review success. A resolved response with `ok:false`, wrong proposal identity, wrong/pending decision or contradictory context projection could still display a recorded decision and invoke the parent refresh callback. A separate error from that parent callback was caught as a review error, even after the reviewed context and success feedback had already been applied.

Before the correction, the actual DOM suite ran **33 cases: 21 PASS / 12 FAIL**. The original20 lifecycle controls and new healthy-rejection control passed;11 contradictory-success checks and1 parent-refresh-failure check failed. Transport fixtures are synthetic; this reproduces a client defect, not a production incident or proof that the server emitted these payloads.

## Bounded change

`claimAgentReviewConfirmation.ts` checks the existing response before the sidebar applies review context or emits success/calls the parent:

- explicit `ok:true`;
- proposal ID and claim ID match the submitted target, and terminal status matches the submitted approve/reject decision;
- context claim ID matches, expected sidebar container arrays/timer object exist, and exactly one context proposal matches the target ID;
- returned proposal and that projected record agree on claim/proposal/status, committed reference and reviewer identity/role/name/note/time;
- required reviewer metadata is nonempty, timestamp parseable, recorded role satisfies the existing review-role predicate, committed reference is explicit null or nonempty text, and rejected status has no committed reference.

The response's recorded role is not required to equal the UI role hint: **the server-selected actor remains authoritative**. These checks do not issue a role grant, authenticate the actor or prove a command/audit transaction. The proposal title/payload/revision and all other nested records are not exhaustively validated.

A missing/inconsistent response raises one fixed unconfirmed-outcome warning with **do-not-submit-again guidance**, never interpolated payload/error properties. The sidebar removes its actionable context rather than presenting the contradictory projection or announcing success. There is no automatic retry, follow-up command or invented receipt. Valid success shapes and request path/body/selected-role arguments remain unchanged.

After a confirmed response, a failed `onCommittedChange` is handled separately: **“Review recorded; the wider dashboard could not be refreshed. Do not resubmit the review.”** Recorded context and success feedback remain, no raw refresh error is displayed, and the callback is not automatically repeated. If navigation occurs while a callback already invoked is pending, its later rejection does not contaminate the new selection; this does not cancel that callback.

## Verification

**25 new tests: 23 actual React DOM cases +2 real-handler HTTP contract cases.** Final combined targeted suite62PASS; broad focused313PASS0FAIL0SKIP. The expanded DOM matrix includes missing/false success marker, wrong IDs, pending/opposite decision, missing/duplicate/wrong-claim/pending projection, conflicting committed reference/note/actor, missing identity/reference field, invalid timestamp/non-reviewer role/missing container, incomplete resolved payloads, healthy rejection, parent-refresh failure and navigation during a pending parent refresh. Existing20 lifecycle cases retained; the wrong-claim review assertion now expects the stronger correlation warning, not the old top-level-only warning. Healthy fixtures now include synthetic recorded metadata and independent response/projection objects, matching JSON transport behaviour rather than exploiting shared object identity.

Two additive actual production-handler/real-store HTTP cases exercise approve and reject, actual evidence-count effect/no effect, selected synthetic actor metadata, client checker acceptance and opposite-decision refusal. They use the existing temporary HTTP harness, not the full production auth boot: trusted actor callback is **not authentication/identity/deployed-plane acceptance**. The original17 HTTP tests remain unchanged except the checker import/additive cases. Existing source and historical captures remain historical, not retroactively requalified.

Full `.cache/test-baseline-O4lFWb/summary.json`: **exit2/BLOCKED, 1211 unit PASS / 1 existing media SKIP / 0 FAIL; 100 component PASS; 38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains28 open reviews. Reviewed diagnostic results and source/test/log/protected hashes: [execution evidence](proposal-review-client-confirmation-evidence.json). Exact-head configured CI including synthetic Playwright and bounded implementing-agent review are required before engineering merge, not independent acceptance. No new dependencies, test skips, runtime server routes or authority changes.

## Limits / holds

This is **client success correlation only**, not a cryptographic/durable receipt, idempotency, rollback, recovery authorisation, immutable approved revision, source authentication, full nested schema, concurrency/CAS guarantee or trusted report/court release. A consistently fabricated response could pass. A real action may already have completed even when the response is malformed/lost/refused; refusing success does NOT prove rollback or make resubmission safe. The top-level read and analysis paths are not newly schema-qualified by this checker. Unrelated context records/other panels remain outside it. Static preview's incomplete review response is refused, not converted into a genuine recorded decision or newly qualified preview receipt.

Removing context is only a per-view presentation refusal, **not a persistent uncertainty lock**. Manual refresh, analysis, navigation/role switch/reload/other clients and existing store restart/eviction/new-object paths remain; no UI clear/reset authorises a retry. Existing server503/500 warnings still apply. No cancellation, new timeout, automatic refresh-after-failure or queued action. The local busy guard can remain pending through a slow parent refresh; server action/callback already started is not cancelled by navigation.

Metadata field equality is not independently reviewed authority, verified source provenance or proof that Finance/legal/insurer release conditions are satisfied. The checker does not compare submitted note text to the recorded note (server retains existing trim/truncation rules), UI role hint to recorded role, or source revision/version. It does not change those rules. It does not inspect external state, credentials or connected apps, or perform actual PG/provider/live-data/contact/payment/filing/deployment actions.

No server/store/SQL/schema/ADR/auth/RBAC/releasePolicy/HTTP-handler/PGtransport/ownership/atomicwriter/workspace middleware/network transport/dependency/workflow/deployed-config change. HTTP tests intentionally add the client contract bridge. Persistence/readiness/provenance/feature inventories remain byte-identical, all12 DB gates NOT_ACCEPTED/status/counters/null completion percentages unchanged. All34 features, all stages, prevention/recovery, manager/investigator reports, counsel-reviewed court package, six-month historical then six-month live pilot, independent insurer planes and maps-last remain required. Canonical production implementation awaits named architecture/data-design review; release remains gated by actual rights, processing, recovery, Finance/legal and insurer acceptance.

Rollback component/checker/tests/docs only, not a migration; it reopens false success/misleading follow-up errors, so prefer forward correction. Prepared2026-11-29; host timestamps are execution metadata only. No engineering/shipment completion percentage or ship/payment ETA inferred.

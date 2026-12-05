# Recovery financial position and closure safety

## Bounded full-stack outcome

The existing **in-memory recovery API** now refuses financially unsupported closure and silent post-closure changes. `/recovery` adds an explicitly loaded, signed read-only financial-position panel for an **independent recovery API ID**. It never joins that ID to the core sample recovery case elsewhere on the page.

This is not production persistence, a canonical data-model implementation, a verified bank feed, a completed recovery lifecycle or insurer/Finance acceptance. The existing release policy and all architecture/data-design, legal, source-rights and real-data processing holds remain unchanged. All 34 programme features, prevention, paid-claim recovery, manager/investigator reports, case-specific court package and maps-last hardening remain required.

## Defects reproduced and corrected

The first eight new signed local-HTTP tests ran RED: **0 PASS / 8 FAIL**. They reproduced unsupported recovered closure, arbitrary closure reasons, status-patch bypass, partial/pending allocation closure, mutable closed cases and absence of the signed financial-position endpoint. These are synthetic reproductions, not a report of real customer losses or exposure.

| Control | New current-API behaviour |
| --- | --- |
| Generic status update | Only `open` or `investigating` accepted; closure, approval states, arbitrary values and null rejected before any field assignment. Existing route approval remains separate. This is not a complete state-transition redesign. |
| Closure reason | Exact `recovered` or `written_off` enum. Request-body money cannot fill a recorded balance or create receipts/write-offs. |
| Financial allocation | BigInt accumulation, safe integer output. Pending + recorded-cleared + written-off + unallocated = recorded paid principal. Invalid/overallocated balances fail closed. |
| Recovered closure | No pending receipts, no unallocated principal, no write-off; all recorded principal must be recorded-cleared. Recorded-cleared remains unverified bank cash. |
| Written-off closure | No pending receipts or unallocated principal, and a positive recorded write-off. May include a separately labelled recorded-cleared portion; not full cash recovery. |
| Closed mutations | Existing case mutation handlers reject changes, including patch, evidence, valuation, recommendation, route/action approval, receipts, reconciliation and write-off. No implicit reopening. A reviewed reopening/amendment workflow remains unimplemented. |
| Closure retry | Same reason with a fresh key returns retained case without new closure audit/event/time/actor; conflicting reason rejected. Role/object checks still apply. |
| Historical HTTP replay | Existing safe idempotency can return the original successful pre-closure response snapshot for its original key; it does not execute again or mutate the closed case. Fresh-key mutations are rejected. GET reads current state. |

The prior sample test that closed a partially written-off principal now asserts **422**, then explicitly records the full fictional allocation and asserts successful written-off closure with **zero** recovered amount. No assertion is skipped or removed to conceal the old unsupported closure.

Pending recovery actions may remain held on a financially closed case; no event is dispatched. This increment does not assert complete operational/legal closure, approved mandates, authenticated receipts, original loss allocation, refund/reversal handling, costs/fees, partial bank allocations, durable idempotency or multi-process transactions. Rejected closure/post-closure requests do not add a new denial audit event; complete denial/privileged-access audit remains outstanding. Existing successful closure retains the local hash-chain/event mechanism, not immutable external custody.

## Signed read-only API and UI

`GET /api/v1/recovery-cases/:id/financial-position` requires a token-authenticated session, the existing `view_recovery_case` capability and existing private account/sample-realm and tenant object checks. Anonymous/sample-header-only requests are refused; signed users cannot select a sample-realm or another tenant's record. Summary roles receive the same value-minimal position without payments, bank references, evidence or actors. Successful responses use `Cache-Control: no-store` and do not mutate the case, audit or events.

The response is version 1, `mode: recorded_recovery_position`, with status, point-in-time timestamp and five amount categories:

1. Recorded paid principal.
2. Pending receipts — not cleared.
3. Recorded-cleared receipts — **not independently authenticated bank cash**.
4. Recorded write-off — **not recovered cash**.
5. Unallocated principal — **not verified debt or legal recoverability**.

**Currency is unspecified** because the legacy API does not record it. The panel does not infer ZAR, combine currencies or quote fees/savings. `bank_cash_verified` and `production_ready` are always false. Existing legacy `amount_recovered_cents` and reconciliation `ledger_status: recovered` fields are not renamed in this compatibility-bounded increment; they remain sample-state fields, not verification of real bank cash or fee entitlement.

The new panel makes no initial request and uses no static-preview success simulation. Explicit read fetches only the selected encoded API ID using the existing signed session; the cosmetic client role header grants no rights. It validates response scope, false flags, amount shape, exact BigInt allocation, known statuses and closed-position consistency. Wrong-ID, malformed, unbalanced, denied and failed responses expose no old result. Input edits, request generations and role/unmount cleanup invalidate stale responses, including ID and role round trips. No result, case state or token is newly persisted. There is no receipt/reconciliation/write-off/closure/reopen/report-release input in this panel.

## Execution evidence

[Machine-readable capture](recovery-financial-position-evidence.json) records commands, hashes, results and limits.

- Final focused **48 PASS**: 9 new signed recovery tests, 28 existing recovery tests, 5 new parser/component tests and 6 source-inventory tests.
- Isolated Chromium targeted regression **29 PASS**, including five new panel cases. Covers explicit GET, figures/limitations, permission and response-validation failures, stale ID-round-trip response, mobile390/desktop1440 light/dark bounds and heading contrast >=4.5; not a complete accessibility audit.
- Initial browser run **27 PASS / 1 FAIL**, exposing heading/background contrast 1.2589 in a theme. Root panel switched to semantic surface/ink tokens rather than inverted legacy slate/white classes; unchanged threshold/assertion then passed. Initial log retained.
- Review added a view-role A → B → A regression: initial **1 FAIL** reproduced cached output reappearing. Clearing cached output on role change, as well as invalidating pending requests, fixed it. The final 29-case run covers both cached and pending role-round-trip responses; this prop-transition probe is not server authorisation proof. Focused and full diagnostics reran on the reviewed sources.
- Final full Node24 diagnostic `.cache/test-baseline-lsIxvc`: **exit2 / standing BLOCKED**, 936 unit PASS plus one existing media-model SKIP, 54 components PASS, 38 synthetic acceptance PASS and six invariants. Typecheck, ESLint, licences, non-strict provenance, wording, build, static lock and browser collection PASS. Strict provenance retains 28 open reviews. Collection is not browser execution; targeted execution above does not clear full-product rights/runtime/map holds.
- Actual signed fictional preview, without response stubs: denied recovered close **422**, denied status bypass **400**, unchanged case afterward; browser reads the actual 10000/2000/3000/1000/4000 position with explicit bank/currency limitations and zero page errors. Fixture setup creates fictional API receipts and an independent fictional checker match. Browser navigation retains the existing analytics/events POST; no zero-total-network claim. No real bank data or verified cash.
- Publication CI is pending at evidence capture; successful exact-head CI and bounded engineering review are required before merge. Local preview working-tree checks are not publication/deployment proof. Session date is 2026-11-29; differing host timestamps are retained as host metadata only.

## Compatibility, holds and rollback

These are deliberate fail-closed compatibility changes to the existing synthetic recovery API. Integrations relying on arbitrary patch states, partial financial closure, mutation after closure or fresh-key receipt retries after closure now receive errors. No existing live state was read, migrated or rewritten. Recovery state remains process-local and disappears on restart. The separate legacy core recovery desk, valuations, action/route semantics and financial recognition surfaces are not certified by this change.

Source inventory explicitly re-reviews the API, host component and new component, preserving prior reviews and all 12 unaccepted production DB gates. No authentication/RBAC policy, release policy, proposed schema/migration, dependency, workflow, domain, DNS, secret, deployment or live-data change. Independent insurer planes, portfolio/purpose checks, legal/Finance appointment, processing authority, original-source evidence, backup/recovery and production acceptance remain held. No autonomous pursuit, claimant contact, payment instruction, report clearance, guaranteed detection, court admissibility or commercial payment claim.

Rollback: revert this API/client/tests/additive-inventory/evidence increment in the isolated synthetic environment. No schema/data migration exists. Reverting also restores the documented financial-closure weaknesses; do not use rollback as justification for live operation. All-feature shipment and release blocks remain in force.

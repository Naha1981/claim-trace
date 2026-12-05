# Draft worksheet human follow-up index

## Delivered behaviour

The existing signed-record draft worksheet now includes a consolidated, finding-by-finding **Human follow-up index — draft snapshot**. It appears only after explicit worksheet preparation, on both finding-workspace entry points, and in the existing offline printable DRAFT HTML. It derives from the same parsed same-claim snapshot as the detail view. The JSON download remains the original server response: no computed index is inserted into the API or JSON contract.

This is a read-only report-preparation aid, not a task-management system, completion record, risk ranking, report-release gate or court-submission package. It neither assigns work nor changes the retained review. It has no inputs, checkboxes, completion button, network calls, browser storage or persisted state.

## Follow-up rules

In original worksheet order, list:

| Snapshot observation | Human follow-up |
| --- | --- |
| No primary review | Record an authorised primary review. |
| Finding source changed | Reconcile the current finding with the retained review. |
| Citation unavailable | Check that reference through the authorised source process; do not substitute unrelated evidence. |
| Citation metadata changed | Reconcile current and retained review-time metadata. |
| Citation comparison or review-time metadata absent | Establish citation history; never infer it from current metadata. |
| Review has no citations | Check whether supporting evidence must be cited; absence of citations is not proof evidence does not exist. |
| Primary review requests a source check | Complete the human source check; this snapshot does not record completion. |
| Primary review requests escalation | Arrange human escalation; no claim action is authorised. |
| Independent review requests reconciliation | Resolve through the authorised process; do not mark the original review cleared. |
| Primary review exists but second review is absent | Confirm whether independent review is required and arrange it if applicable; no universal insurer policy is invented. |

Citation entries retain evidence IDs, not free-text allegations in task labels. A single finding or evidence reference can produce multiple entries (for example, unavailable evidence with unknown history). Counts distinguish total follow-up entries from findings with entries; neither count is a number of unique claims, a fraud score or a financial amount.

Explained findings and agreeing second reviews do **not** suppress changed-source, citation or retained source-check follow-ups. A matching, fully reviewed metadata snapshot can have zero index entries, but always displays **not report clearance**. Empty snapshots do not establish absence of issues. Source authentication, custody, completeness, approvals, report requirements and case-specific court requirements remain separate checks.

## Snapshot lifecycle

There is no independent cache or task state. The index shares the existing worksheet lifecycle: a fresh preparation removes the previous output while pending; failed or invalid responses expose no old worksheet/index/download; claim, role and request context changes invalidate the prepared output. Existing late-response and pending HTML-load guards continue to apply. Prepare a fresh worksheet after authorised changes; the index itself cannot complete or reconcile anything.

The browser tests explicitly cover mixed review/source/citation/reconciliation gaps, six entries across two findings, unchanged JSON download, printable HTML parity, no new fixture API writes, mobile/desktop light/dark bounds, fresh empty snapshots, access errors and claim-change clearing. Existing worksheet race, metadata-history, offline HTML and signed-workspace tests are retained.

## Engineering evidence

See [machine-readable execution evidence](worksheet-follow-up-index-evidence.json).

- Initial missing-component test failed as expected (RED).
- Eight new component/projection cases; final focused suite **28 PASS**.
- First export expectation exposed missing exact non-clearance wording for nonempty indexes; the unconditional warning was made explicit. Corrected focused suite passed without removing that assertion.
- Full Node 24 synthetic diagnostic: **927 unit PASS, one existing media-model SKIP, 49 component PASS, 38 synthetic acceptance PASS and six invariants**. Typecheck, ESLint, licences, non-strict provenance, wording, build, static lock and browser collection passed. Overall **exit 2 / BLOCKED** remains correct because strict provenance retains 28 open reviews and the media skip remains a skip.
- Isolated Chromium browser regression: **24 PASS**, including two new index cases. Local alternate Chromium is targeted evidence, not a substitute for exact-head publication CI or full-product acceptance.
- A real signed fictional preview probe exercised unreviewed and reviewed records and the HTML download without API response stubs: zero claim/evidence writes and zero page errors. An initial overbroad zero-all-v1-writes assertion failed on the existing `POST /api/v1/analytics/events` login/navigation telemetry. The final probe explicitly records and permits only that existing telemetry path, rejects other v1 writes, and separately asserts no claim/evidence writes. No product code or telemetry behaviour was changed. This is not a claim of zero total network side effects.
- The final focused run additionally strengthened matching-metadata/no-clearance and valid multi-finding fixture assertions after the full diagnostic; runtime sources did not change. Exact-head CI must still pass before merge.

## Holds and rollback

No server, API, authentication, permissions, persistence, production canonical schema, migration, release policy, dependencies, workflow or infrastructure changes. The source inventory adds the new read-only component and refreshes the existing renderer hash; all 12 production database acceptance gates remain unaccepted. No real insurer data was accessed, and this is not production deployment or processing authority.

The full 34-feature delivery programme, all claims stages, prevention and recovery, manager/investigator reports, case-specific court package, independent insurer planes, financial approval controls and final maps hardening remain in scope. Legal, provenance, architecture/data-design, processing-authority and release holds are not cleared by this increment. Payment or commercial acceptance is not promised.

Rollback: revert the new component and tests, its one inclusion in the existing worksheet renderer, added export/browser assertions, additive inventory review and this evidence/run-log entry. There is no new stored record, imported data or migration to reverse. Existing review history and JSON/API contracts are untouched.

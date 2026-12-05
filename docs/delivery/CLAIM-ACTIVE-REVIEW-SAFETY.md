# Active claim review coherence — bounded pre-payment safety

## Outcome and boundary

The existing synthetic workspace API now prevents ordinary decisions, competing adverse approvals and record-only payment instructions from bypassing an **already active human adverse review**. No automatic hold, decline, reduction, payment stop, bank dispatch or new adverse action is created by these guards. Proposed and rejected actions remain non-binding.

This is a narrow correction to the current JSON/map implementation, not an implementation or acceptance of the held production architecture/canonical schema. It does not complete claim adjudication, legally prescribed transitions, appeal restoration for monetary decisions, durable concurrency or insurer policy. The 34-feature programme, prevention and post-payment recovery, reports/court package, separate insurer planes and maps-last hardening remain required.

## Reproduced gap

Before implementation, the initial nine new signed synthetic HTTP tests returned **2 PASS / 7 FAIL**. Ordinary approval could overwrite active hold/decline/reduction; another adverse approval could replace an active review; inconsistent legacy approved status/amount/approval metadata could permit an instruction. Positive controls already passed: pending/rejected proposals were not automatic holds, and separate holds retained separate appeals. Those positive behaviours are preserved.

A tenth test added during review exercises concurrent competing monetary approvals in the current synchronous Node process. It is not a multi-process/database concurrency proof. A strengthened legacy-metadata case then ran **9 PASS / 1 FAIL**, exposing truthy object/blank actor metadata being treated as independent identity. Bounded string references are now required for both recorded actors; the assertion remains and focused/full/browser checks were repeated.

## Implemented controls

| Operation | Current guard |
| --- | --- |
| Direct `/claims/:id/decision` | Active same-tenant/same-claim reviews, or unresolved `on_hold`/`declined` claim status, return 409 before review/claim/money/note/audit mutation. Ordinary approval and alternate direct decline/reduce proposals cannot replace an active review. Generic adverse proposals can still be recorded for review; they do not apply themselves. |
| `/adverse-actions/:id/approval` | A new approval cannot replace another active review. Compatible independently approved holds can coexist while claim status is `on_hold`, preserving independent appeals. Other active combinations require a reviewed transition instead. The pending proposal remains available for independent rejection; rejected proposals do not alter the claim. |
| `/claims/:id/payment-instruction` | Active hold/decline, multiple/unknown active combinations or inconsistent reduction metadata return 409 before a new instruction. A single active reduction is compatible only when its recorded approval is by someone other than the proposer, is an approve decision, and its safe minor-unit amount equals the current approved amount. Existing amount/cap/state/instruction-integrity checks still run. |
| Appeals | Existing controls remain: overturning one hold does not release another; after the final hold is overturned the claim returns to `under_review`, not paid/automatically approved. Monetary restoration still fails closed pending a separately reviewed transition design. |
| Historical retries | Existing successful HTTP replay may return an earlier approval snapshot, not current permission to pay. A fresh-key decision sees current active reviews; an instruction checks current claim/review state. Replaying does not execute or clear the hold. GET reads current state. |

The active-review scan is scoped to the existing internal tenant and claim identity. It reads recorded `status: active`; it is not authentication of historical source records, a general corrupt-snapshot repair engine or proof of portfolio/purpose entitlement. Unknown/non-active legacy lifecycle states are not reclassified as new adverse actions. No existing review is silently closed, expired, reversed or superseded.

An already-recorded instruction is **not** cancelled or dispatched by an active hold or these guards. If a hold is recorded later, its existing instruction requires separate human reconciliation. No bank interface or money movement exists in this increment.

## Compatibility and regression treatment

This deliberately removes unsafe compatibility: clients cannot use a new ordinary approval or a competing adverse approval to escape an existing active review. They receive `409 ACTIVE_REVIEW_TRANSITION_REQUIRED`, not a fabricated successful resolution. Reviewed monetary amendment/reopening workflows are still missing; these refusals are not completion of those workflows.

The older `workspaceReviewSafety` test used the unsafe ordinary-approval path to build a superseding-state appeal fixture. It now asserts that overwrite is refused and the hold remains. Its earlier assertion that an appeal must not erase inconsistent newer state is retained using an explicitly altered **temporary synthetic legacy snapshot**, then rehydration. This is regression setup, not a runtime data repair, real-data change or permission to rewrite production history.

## Evidence

See [execution capture](claim-active-review-evidence.json) for exact commands, source/protected hashes and final results.

- Final focused **92 PASS**: ten new signed HTTP tests plus existing claim-payment, review, workspace, replay, persistence, v1 endpoint and inventory contracts.
- Existing targeted Chromium browser regression **29 PASS**; no new client runtime/UI or browser test was added in this backend-only increment. Browser execution covers the prior finding/worksheet/preflight/recovery panels, not a new end-to-end adjudication UI.
- Full synthetic diagnostic retains strict provenance BLOCKED and the existing media-model skip; successful bounded checks are not complete product or release acceptance. Exact final counts are recorded in the capture.
- Actual full-server signed HTTP probe with a separate fictional prepayment-preview tenant: maker approval, independent checker hold, retained competing proposal; ordinary approval, competing adverse approval and payment instruction each return **409**, leaving the claim and audit unchanged after the denied requests. Fixture setup intentionally creates fictional records. No API response stubs, real claimant data, bank dispatch or production deployment.
- Publication CI is pending at capture; exact-head successful CI and bounded engineering review are required before merge. A local working-tree preview is not publication/deployment proof.

All runs use the supported Node24 runtime and isolated synthetic/rules-only baseline environment with scheduler off, scratch data and held model/native paths unavailable. Snapshot reload tests are same-process JSON evidence, not crash-safe transactions or independent worker testing. Session date is 2026-11-29; differing host timestamps are retained as metadata, not legal currency.

## Holds, remaining work and rollback

Authentication/RBAC policy, releasePolicy, schema/migrations, dependencies, workflow, deployment, secrets and real-data permissions are untouched. Source inventory explicitly re-reviews the workspace API; all 12 production database gates remain unaccepted. No new persistence fields or backfill. Denials do not add new audit events; complete denial/privileged-access audit remains a held requirement. Existing finish-hook acknowledgement/disk-write, non-fsync, lost-update, snapshot-tamper and source-authentication risks remain.

Architecture/data-design acceptance, source rights, insurer/environment/purpose/processing authority, Finance/legal mandates, portfolio isolation, backup/restore, complete transition/appeal/report/court acceptance and final release remain open. Fraud prevention and recovery are human-reviewed workflows, not guaranteed detection, admissibility, benefit or payment.

Rollback is a reviewed code/tests/additive-inventory/evidence revert in synthetic engineering. No DB migration applies. Do not restore old snapshots, erase reviews or change retry keys to escape a hold. Reverting restores the documented bypasses; it is not a safe live-data fallback. A history-preserving forward fix is preferable.

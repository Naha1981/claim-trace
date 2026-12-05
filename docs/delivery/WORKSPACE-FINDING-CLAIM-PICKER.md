# Signed workspace finding-review claim picker

**Bounded engineering PASS locally; publication-head CI pending; release BLOCKED.** Session date: 2026-11-29 UTC. Host/CI dates are retained as observations, not substituted for the session date. Parent `abde60f0554c96eb389196a3959a0ac2228bb9fc` is PR7's verified merge. All work remains on `arena/d4ca1e25-claim-trace`.

## Delivered

`GET /api/v1/finding-review-claims` requires a signed session and full `view_evidence` access. Subject/tenant come from the signed session, never caller query scope. Returns same-tenant permitted **IDs only**, page/page_size, total_count and has_more, with `Cache-Control: no-store` on success and endpoint errors. No names, policies, amounts, findings, source metadata or foreign-tenant count. An empty tenant remains empty; no sample record substitution.

Optional `q` is a trimmed, case-insensitive ID substring of at most 256 characters without controls. Positive decimal `page` is at most 100000; `page_size` defaults to 10 and is at most 25. Arrays, nested/repeated parameters, unknown query keys and malformed numbers return 400. Lexical ID ordering is deterministic for unchanged state; offset pages are **not a frozen snapshot** across concurrent updates. Same-tenant malformed IDs or map-key/claim-ID mismatch return 409 without repair or partial results. Foreign records are ignored. This read never calls refreshClock, creates audit events or writes persistence.

Case workspace → Documents & evidence now has an explicit on-demand search/list, accessible pagination, errors/retry, honest empty results and selection into the existing review desk. Manual ID entry remains. Selection is a **separate workspace identity**, not a link to the core sample case. Finding history and draft worksheet continue to enforce server identity and permissions. No automatic fetch, preview success or automatic selection.

Client checks response page/count/order/uniqueness/query/ID shape before offering selection. Query edits and role/request changes invalidate pending results; a late response cannot repopulate a changed query. Only in-memory component state is added, not browser storage. Client display checks are not a substitute for server access control.

## Validation and exact commands

Executed with project Node 24.13.0 using `npm exec --yes --package=node-linux-x64@24.13.0 -- node …`. Scratch runners use the existing `baselineEnvironment` synthetic/rules-only environment, fresh disposable local data paths, scheduler off and unavailable held model/native-media paths. Runner source and output digests are retained in [durable evidence](workspace-finding-claim-picker-evidence.json).

- Before implementation: `.cache/second-review-focused.mjs server/workspaceFindingReview.test.ts`, exit 1: **48 tests, 42 pass, 6 fail** (missing endpoint).
- After API implementation: same command, exit 0: **48 pass**, zero failures/skips/TODOs.
- Final focused: `.cache/second-review-focused.mjs server/workspaceFindingReview.test.ts src/components/WorkspaceFindingClaimPicker.test.ts tests/ci-gates/persistence-readiness.spec.ts`, exit 0: **57 pass**, zero failures/skips/TODOs.
- Browser: `.cache/second-review-browser.mjs`, exit 0: **7 pass** (five existing worksheet/second-review cases and two picker cases). Tests exercise denied response/retry, pagination, explicit separate-record selection, empty search and an edited-query late-response race. UI fixtures only; signed authorization is exercised by API HTTP tests. Local alternative scratch Chromium 158 with bundled libraries is not identical to CI's Playwright Chromium; no product dependency change.
- Full diagnostic: `scripts/run-test-baseline.mjs`, exit **2 / BLOCKED**, `.cache/test-baseline-k0sMEz`: typecheck, ESLint (37 inherited warnings, zero errors), dependency licence gate, non-strict provenance, wording, build, static lock and browser collection PASS. Unit **904 total / 903 pass / 1 existing media skip / 0 fail**; component **28 pass**; synthetic acceptance **38 pass / 6 invariants**. Strict provenance BLOCKED with 28 open review items. Browser collection is not execution; only the seven cases above were executed locally in this increment.

Generated acceptance reports and tracked browser screenshots were restored after capturing diagnostic evidence; no generated churn is included. Existing test assertions, workflows, dependencies, runtime environment, release policy and canonical data design are unchanged.

## Engineering review / limits

Server route precedes generic claims routes, uses the existing full-evidence capability and object-scope check, and projects only `claim_id`. It rejects scope overrides, does not refresh clocks and does not touch review/source/Finance state. Source-review inventory hashes updated for the three runtime files (72 sources); all 12 DB acceptance requirements remain NOT_ACCEPTED.

This is discovery in the **existing workspace store**, not production purpose/portfolio/assignment policy closure, canonical identity resolution, original-content authentication, audited dossier access, DB transaction/restart/concurrency acceptance, finding amendment/reconciliation, final manager/investigator report or court submission completion. Read-time scanning/sorting is O(N) over the existing in-process store; bounded response sizes do not make this a production indexed query or rate-limit design. IDs and counts can themselves be sensitive and remain restricted to full same-tenant readers under the existing policy.

Full product/all claims stages/prevention/recovery/maps-last obligations remain. No automatic adjudication/payment/recovery, signature, filing or customer communication. No live data, deployment command, migration, secrets or infrastructure change. All existing rights/native/privacy/legal/Finance/insurer/design/release holds survive. Engineering merge permission is not release or architecture approval; external hosting hooks have not been verified, so a merge must not be described as proof that external hosting cannot react.

## Manual checks / rollback

UI paths above were exercised automatically with synthetic fixtures, not manually signed off by an insurer. Real signed-account/insurer access acceptance, large-portfolio performance and concurrent-list consistency remain unaccepted. Subsequent publication and exact-head CI/merge evidence belong in the PR and follow-up record; never merge failed engineering checks or treat skipped CodeRabbit as review.

Rollback: revert the picker implementation commit on this same branch (and revert any follow-up docs independently if needed). No persisted schema or new records are introduced; manual-ID review remains the prior path. Do not delete or rewrite existing claims/review history. No deployment rollback was performed or authorised.

## Publication review follow-up — role round-trip cache

The seven-test capture above is historical. Final lifecycle review found that role equality hid a cached A page while viewing role B but could expose it again when returning to A. The picker now discards cached pages as well as invalidating pending attempts on role/request changes, requiring a new signed read. No server permission or persistence change.

Added an isolated mounted prop-transition browser probe because the current shell has no view-role switch control. It tests both cached A→B→A and pending A→B→A responses; this is lifecycle evidence, not a signed role-switch acceptance test. The first probe run failed7pass/1fail at its own Vite-prebundle import (`createRoot` default export); corrected harness only. Fixed-source run8pass. Temporarily restoring exact parent picker source with the unchanged corrected test reproduced7pass/1fail (expected no cached selection, received one). Fixed source restored; final focused57pass and final browser8pass/0fail. No assertions removed/weakened.

Final full diagnostic `.cache/test-baseline-dTsTra`, exit2/BLOCKED, repeats903unitpass/1inheritedskip/0fail,28componentpass,38acceptance/6invariants,typecheck/lint/buildPASS,37inheritedwarnings,strictprovenance28BLOCKED. Eight browser cases executed locally; full collection remains not execution. Final source/log hashes, initial probe error, deliberate parent-source regression and final green captures are in `scope_round_trip_followup` in the durable evidence. Initial capture input hashes remain historical, final hashes are separately identified. Publication-head CI still pending at this follow-up capture; merge must use the final head, not the earlier29dcf5d run. All holds above unchanged.

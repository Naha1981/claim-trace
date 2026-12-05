# Independent second review of retained finding reviews

**Bounded engineering implemented; local technical gates PASS; new-head CI pending; release BLOCKED.** Session date2026-11-29UTC. Raw host/CI timestamps report2026-12-05, retained as observations. Parent57a7f5a4082bb920fa8e708f0d3a23a29718dd38; fixed branch arena/d4ca1e25-claim-trace, PR7open. ParentCI47522655001GREEN,CodeRabbitSKIPPED—not review. No PR merge/deploy.

## Implemented behaviour

Adds `POST /api/v1/claims/:claimId/document-findings/:findingId/second-review` to the existing synthetic workspace flow. Requires signed full `raise_indicator` access and same-tenant claim. The original first reviewer cannot self-check. Session identity wins over caller actor/source-verification fields. Full-read-only Legal and summary/unsigned/foreign subjects cannot write; existing history access permissions remain.

A first retained review is required. Supported outcomes are `agree_with_review` and `request_reconciliation`, with nonblank reason≤2000 and explicit unverified acknowledgement. These are human lead-review annotations, **not claim decisions, Finance maker-checker approval, source authentication, independent legal approval or final report release**.

New records require current finding to match the original reviewed snapshot and captured citation hash/class/document references to remain currently usable and unchanged on this claim. Nonempty legacy citations with no historical snapshot, changed or unavailable sources return409—neither outcome bypasses reconciliation. The actual amendment/reconciliation workflow remains required, not silently implemented by overwriting history.

Stores a separate optional `document_finding_second_reviews` collection in existing Claim JSON, bound to original review ID/receipt hash, finding/claim/tenant, signed actor/time/outcome/reason and its own local receipt. First-review row, snapshots, original reason and receipt remain untouched. No new table/store/migration or Prompt8/9 architecture implementation/acceptance. Local recomputable hashes are consistency checks, **not signatures or custody proof**.

One second annotation per first review. Exact actor/trimmed reason/outcome retry—even with a fresh idempotency key or reload—returns original200proof and one audit event. New creation201; changed intent/actor409 rather than overwrite. Once recorded, exact retries may still retrieve the historical annotation after later source changes: this is retrieval, **not a renewed endorsement of current sources**. Original finding/citation warnings still apply. Versioned corrections, third/additional review and full reconciliation remain unfinished.

Validation rejects duplicate/orphaned/altered or self-reviewed retained second history; original receipt must still match its parent. Relevant reads and first/second writes hold409 without repair. Legacy absent collection remains absent, with `second_review:null` in projections. Existing synchronous checks are not multi-process transaction/DB durability. Creation appends one local audit event; existing finish-hook write-after-response limitations remain.

## UI / worksheet

Current Case workspace → Documents & evidence → explicit separate workspace-ID desk. History includes `can_record_second_review` computed from signed server actor, write capability, original-review independence/current-source checks and absence of an existing second review. Role dropdown alone cannot grant it. Form offers both outcomes/reason/acknowledgement; disables pending/saved submission, exposes errors and reloads history after success.

Retained second reason/actor/time/outcome appears alongside the original review in history and DRAFT worksheet/JSON. A reconciliation request remains an alert, not “cleared.” Worksheet parser checks parent/finding/receipt binding, different actor and source-unverified outcome before displaying it. Legacy responses without a second review remain compatible. React escapes values; client checks are display consistency, not independent receipt verification.

Independent core sample/workspace stores are still not automatically linked. No new final-report/court-package claim, source upload/authentication, provider call, approval/signature, sending/filing/payment or claimant action. Worksheet remains disposable/read-only/no-store and retains existing complete-output refusal bounds. History GET now also uses no-store.

## Execution evidence

Workspace restoration initially presented191dirty paths on the base commit. Before editing, fetched the already-published same-branch commit; all820published files matched byte-for-byte with no extra untracked files. `git reset --mixed 57a7f5a4082bb920fa8e708f0d3a23a29718dd38` restored only HEAD/index to the published branch commit; no file contents changed. No branch switch or other-branch push.

Fresh sandbox dependencies installed using `npm ci --ignore-scripts --no-audit --no-fund` (exit0;870packages). Install scripts/native/model downloads deliberately not executed; native runtime is not accepted. Tests run on Node24.13.0 through npm's pinned binary package and existing sanitised baseline environment (fresh temporary synthetic data, no inherited secrets or remote/provider/native execution).

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node .cache/second-review-focused.mjs server/workspaceFindingReview.test.ts
# initial40total:34pass/6newfail,exit1; implementation40pass,exit0
npm exec --yes --package=node-linux-x64@24.13.0 -- node .cache/second-review-focused.mjs server/workspaceFindingReview.test.ts src/components/DocumentFindingReviewsPanel.test.ts src/components/FindingReviewWorksheet.test.ts tests/ci-gates/persistence-readiness.spec.ts
# final67pass/0fail-skip-TODO,exit0
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
# firstzRMeWL and finalHYjYQV:exit2/BLOCKED; all technical gates pass
```

[Durable evidence](finding-second-review-evidence.json) embeds wrapper and raw logs/hashes; recreate the ignored wrapper from its text. Eight new API regressions cover independent signed receipt binding/no first-row or claim changes; self/role/tenant/unsigned denial; exact reload retry and immutable conflicts; input/first-review requirements and disagreement; source/citation/legacy holds; duplicate/orphan/altered second history; server UI eligibility; legacy absence and retained second annotation after later citation change. Four component/parser regressions cover payload controls, server eligibility, escaped disagreement and worksheet parent/independence binding. One Playwright UI fixture covers recording a reconciliation request and retained original/second reasons. Browser mocks do not replace signed backend tests.

First complete capture passed with two newly introduced loose-equality lint warnings; replaced them with explicit null/undefined checks, reran focused/full. Final37warnings are inherited, none suppressed. No type/assertion failure suppressed, no test removed/skipped or threshold relaxed. Final `.cache/test-baseline-HYjYQV`:

| Gate | Actual local outcome |
|---|---|
| Unit | 898total=**897pass,0fail,1existing media skip,0TODO** |
| Component/static render | 25pass |
| Synthetic acceptance | 38pass/6invariants |
| Typecheck / ESLint / build | PASS;37inherited lint warnings |
| Licence pattern / provenance completeness / wording / static lock | PASS—not rights/release approval |
| Strict provenance | BLOCKED,28open reviews,exit2 |
| Browser | 124collected,**0executed locally**;new case awaits CI |

Generated acceptance churn restored. Inventory71source hashes/30browser signals; three changed sources re-reviewed with old/new hashes. P10-R05 finish-hook anchor202→233, same unresolved observation. Twelve NOT_ACCEPTED DB gates and all previous source reviews retained. Release guard, lock/dependencies, canonical proposals, other routes and historical evidence unchanged. No manual browser or real insurer acceptance performed.

## Limits / rollback

Remote current-head CI required before engineering merge; no red-check bypass. This bounded independent annotation is not versioned first/second amendments, complete reviewer mandates/portfolio/purpose controls, source authentication/custody, export audit/disclosure/retention, canonical freeze/multiwriter durability, larger-dossier pagination, all-feature financial/report reconciliation or complete manager/investigator/court documents. Existing design/DB/rights/native/privacy/legal/Finance/independent-plane/insurer/release holds and full-product/maps-last requirements remain. No guarantee of payment, compliance or admissibility.

No production/live import/data/secrets, deployment/DNS, dependency change, migration/reset, source download/model/provider, portal/claimant/beneficiary/payment/recovery demand or filing action. Continue authority is not release/design/processing acceptance.

Reviewed rollback must preserve new second-review rows, receipts and audit events. Prefer forward fixes; older code preserves whole Claim rows but cannot validate/show/enforce independent second history. Do not strip fields, recompute history, clear data or run an unreviewed old writer as a way to erase a recorded disagreement. Downloaded unsealed JSON copies cannot be recalled by a revert. Reconcile dependent changes before removing UI/API; never undo earlier source/history safeguards or inherited routes.

## Browser verification follow-up after first publication

Initial published `de651a1` run47529565261/job145703493608 failed Playwright; unit/components/typecheck/build and other gates passed. API annotations only exit1; raw logs still redirect to an inaccessible host. No red-check bypass/merge. The original local capture above accurately had no browser execution at that time; the following later observations supersede that zero-execution statement, not the historical logs.

Installed **test-only scratch** `@sparticuz/chromium@158.0.0` under ignored `.cache/browser-probe` via npm with ignore-scripts; no product dependency/lockfile change. Browser executable and its packaged AL2023 libraries extracted locally; no model/media/native application install enabled. The first browser attempt could not launch (missing libnspr4); extracting the package's supplied libraries and setting child-only LD_LIBRARY_PATH resolved this infrastructure issue. This is an alternate Chromium local environment, not exact CI runner equivalence or production-native acceptance.

Using the same test file against the local server with fresh synthetic data/provider/native guards: **4pass/1fail**, exit1. The new test timed out at `getByLabel('Second-review outcome', {exact:true})`. Retained accessibility tree showed the named form and combobox present. Replaced only that locator with `getByRole('combobox', {name:'Second-review outcome',exact:true})`, keeping option selection, reason, acknowledgement, POST payload, both retained reasons, reconciliation warning and form-removal assertions. No runtime changes, timeout increases, retry-to-green, skip or deleted assertion. Final focused browser **5pass/0fail**, exit0, including the new second-review test.

Command: `npm exec --yes --package=node-linux-x64@24.13.0 -- node .cache/second-review-browser.mjs`. Driver text, exact scratch package version, launch failure, local failing test, accessibility context, final5pass log and first remote annotations are retained in [browser follow-up evidence](finding-second-review-browser-evidence.json). Driver uses baselineEnvironment plus CT_CHROME/packaged library path and runs `tests/e2e/finding-worksheet.spec.ts --workers=1 --reporter=list`; normal CI is still the full default suite with original reporters/concurrency/retries. **Five locally executed of124collected**, not full local browser acceptance. New-head remote verification remains required; all prior production/design/release holds remain.

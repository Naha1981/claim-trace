# Read-only finding-review worksheet

**Bounded engineering implemented; local technical gates PASS; new-head CI pending; release BLOCKED.** Session date 2026-11-29 UTC. Raw sandbox/Actions timestamps differ (2026-12-05) and are retained only as observations. Parent `a7703198d51b7be470f037490fa34843c9f42351`, active branch `arena/d4ca1e25-claim-trace`, PR7. Parent CI run47519437439 SUCCESS; CodeRabbit SKIPPED, not review. No PR merge/deployment.

## Delivered scope

This extends the existing workspace finding-review flow with a disposable **DRAFT worksheet** for report preparation. It is not the full manager/investigator report, a canonical frozen snapshot, original-source authentication, final insurer report or court-ready submission. All feature contributions and the complete report/court requirements remain required. No Prompt8/9 design acceptance, production repository/migration or reset implementation.

- New `GET /api/v1/claims/:claimId/document-finding-worksheet` requires a signed session and full `view_evidence` access; claim/tenant checks run before data projection. Summary/unsigned/foreign-tenant access refused. Legal full-read access can prepare without review-write permission. Preparation actor comes from session, not request body or role dropdown.
- Existing retained finding/review history is validated, including local receipt hashes and claim/tenant parents. Malformed/orphaned history returns409 without repair. Each item retains current finding, original review reason/actor/time/snapshot/local receipt and exact ordered citations. Changed current finding remains `source_changed`; no re-review/overwrite/adjudication is performed.
- Counts explicitly separate findings, unreviewed, recorded, source-changed and unavailable citation **occurrences**. Current usable same-claim evidence projects only ID/hash/class. Missing, damaged, wrong-ID, other-claim or other-tenant citations keep their original ID with `unavailable` and no replacement metadata. Available metadata does not mean original bytes authenticated or unchanged since review. No citation snapshot existed at review time; one is not fabricated now.
- Empty output explicitly does not verify any document. Every response is `draft_only`, `source_verified:false`, `final_report:false`, `automatic_adverse_action:false`, with limitations describing missing originals, custody, disclosure/legal review, signatures, other feature/financial coverage and persistence.
- Technical bounds:256findings,1024citation occurrences,4MiB serialized worksheet; return413 for complete oversized output, never truncate. These are not approved insurer dossier limits; complete larger-dossier/pagination support remains required. Byte limit is an output guard after serialization, not a general pre-allocation memory/DoS guarantee.
- No clock refresh, new audit event, review mutation, claim/payment decision, persisted report, provider/native call or source download. `Cache-Control:no-store`; JSON is prepared on demand from the existing synchronous process state, not a transactional DB snapshot/custody store. Preparation time is not a source event/review time. Subsequent exports can differ.

## Actual UI entry and independent-store limitation

Code inspection found the older `InvestigatorView` is imported but not mounted by current App; `/investigator` redirects to `/case-workspace`. The previous panel's presence in that old component alone was not current route acceptance. Preserve that component and add the worksheet there for retained compatibility, **and** mount `WorkspaceFindingReviewDesk` in current CaseWorkspace **Documents & evidence** tab.

The current case preview and workspace API use independent stores. The desk therefore requires an **explicit existing workspace claim ID** and labels it a separate record, not an automatic association with the sample case above. It does not create/adopt/link a matching-ID record. No sample success or static-preview mutation simulation substitutes for signed server requests. Editing the ID clears selected history/download immediately; case/role switches remount the desk. This manual workspace selector is not the final unified case/source model.

`FindingReviewWorksheet` prepares only on click, validates response draft/scope/counts/nested display shape, displays reason/original snapshot/conflict/citation warnings and downloads the returned JSON with a fixed DRAFT filename. No HTML/CSV/template execution and no localStorage write. Downloaded case data remains under operator-authorised disclosure/retention requirements; downloading is not sending, signing or filing. Client shape checks are not independent receipt verification. Stale async completions are invalidated on unmount/context change and old claim/role/request data is not rendered under a new context. A failed/retried preparation clears prior downloadable output rather than retaining stale success.

## Executed tests and commands

Initial8new API tests failed (absent endpoint returned non-JSON404), while15existing tests passed:23total/15pass/8fail/exit1. First implementation run22pass/1fail exposed a test-fixture error (private evidence map is not exported); corrected the test to alter/reload a temporary synthetic JSON snapshot, not expose production internals or weaken assertions. Final10new API tests cover read-only complete counts/session actor, source changes/original proof, minimised current citations, unavailable/foreign/damaged references, access roles/tenant/unsigned denial, held orphan history, empty draft,257finding refusal,4MiB refusal and1024accepted/1025refused citation occurrences.

Five component/parser/static-render regressions cover scope/draft/count failures, malformed nested rows/citations, honest empty state, escaped text/original review/conflict warnings, and no automatic SSR fetch/download. These are not browser execution. Existing5review component checks retained. Three Playwright UI-fixture regressions cover on-demand preparation/download content,403/wrong-claim/retry with no stale download, and late completion after workspace-ID switch. Server auth checks use signed local HTTP tests, not browser mocks.

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-finding-review-focused.mjs server/workspaceFindingReview.test.ts
# initial exit1:15pass/8fail; first implementation22pass/1fixturefail; corrected23pass
npm exec --yes --package=node-linux-x64@24.13.0 -- node --stack-size=8000 node_modules/typescript/bin/tsc --noEmit
# initial TS18046 in UI callback narrowing; corrected local const, second exit0
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-finding-review-focused.mjs server/workspaceFindingReview.test.ts src/components/DocumentFindingReviewsPanel.test.ts src/components/FindingReviewWorksheet.test.ts tests/ci-gates/persistence-readiness.spec.ts
# final expanded exit0:41pass/0fail-skip-TODO
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
# final .cache/test-baseline-YWrGRo, exit2/BLOCKED
```

Safe wrapper text, initial/intermediate/final logs and exact input/outcome/protected hashes are embedded in [durable evidence](finding-review-worksheet-evidence.json); recreate the wrapper from that text, not an assumed `/tmp` file. No live data/environment secrets were used. Both full captures passed technical gates; the earlierWBfjga capture had one fewer capacity regression. Final results:

| Gate | Actual result |
|---|---|
| Unit | 881total: **880pass,0fail,1existing media skip,0TODO** |
| Component helpers/static render | 16pass |
| Synthetic acceptance | 38pass/6invariants |
| Typecheck/ESLint/build | PASS;37existing lint warnings |
| Licence pattern/provenance completeness/wording/static lock | PASS, not rights/release acceptance |
| Strict provenance | BLOCKED,28open reviews,exit2 |
| Browser | 122collected,**0executed locally**;3new cases await CI execution |

Generated acceptance churn restored. Current persistence inventory71source hashes/30browser lexical signals: re-review2existing sources, add2newcomponents and previously omitted CaseWorkspace reader. Old/new hashes appended; all existing risk anchors/12NOT_ACCEPTED DB gates remain unchanged. Release guard, lockfile/dependencies, canonical proposals and prior evidence snapshots unchanged. No manual browser acceptance or real insurer workflow was performed.

## Remaining work and rollback

New-head remote CI must pass before engineering merge; no known red check bypass. Current worksheet does not complete versioned review corrections/second review, citation-at-review snapshots, original-document binding/authentication, semantic finding run idempotency, unified core/workspace case identity, export audit, portfolio/purpose authorisation, disclosure/redaction/retention, canonical transactional freeze, larger dossiers/pagination, independent insurer-plane deployment, complete manager/investigator/court documents or signatures. Existing native/rights/privacy/legal/Finance/design/DB/insurer/release holds remain. Full product and maps-last required; no guaranteed payment, compliance or admissibility.

No dependency, schema/migration, live customer storage, DNS, production deployment, secret, portal/provider, claimant/beneficiary, payment/recovery demand or filing action. Engineering changes do not grant processing/release authority.

Rollback: reviewed revert of this bounded endpoint/UI/tests/inventory/docs change; keep existing findings/reviews and earlier route/history untouched. No new server persistence format to roll back. Downloads are external unsealed copies; do not delete operator files/browser storage or claim they were recalled. Do not revert earlier safe review/history changes or remove the inherited annotation route. Preserve later records and prefer forward reconciliation if other changes depend on this endpoint.

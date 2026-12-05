# Preserve review-time citation metadata and expose later changes

**Bounded local engineering PASS; new-head CI pending; release BLOCKED.** Session date2026-11-29UTC; raw sandbox/CI timestamps report2026-12-05 and are observations only. Parent `c252684b55f3dc71c09c1eb7006853219ba5d613`, fixed branch `arena/d4ca1e25-claim-trace`, PR7open. Parent CI47521194200SUCCESS,CodeRabbitSKIPPED—not review. No PR merge or deployment.

## Why / delivered scope

The existing draft worksheet could show current citation metadata but had no review-time evidence snapshot. A valid evidence hash/class could change after review while the finding and reviewer reason stayed the same. Current metadata must not be silently presented as historical corroboration.

New signed reviews on the existing endpoint now capture ordered `citation_snapshots` alongside `evidence_ids`: evidence ID, registered hash, evidence class and optional registered document ID. Capture happens synchronously after the existing same-claim usable-evidence checks. It ignores caller-provided snapshots, excludes descriptions/storage references/original bytes and does not fetch a source. Snapshots are independent primitive-value projections inside the existing local JSON review receipt/hash. No separate store, DB migration, canonical schema/repository or architecture implementation.

History validation requires snapshot length/order/IDs match exact retained citations, valid full SHA-256 metadata/class/bounded document reference, only defined metadata keys, and the original complete local receipt hash. Invalid/reordered history is held409 without repair. These local recomputable hashes detect inconsistency but are **not independent signatures**, original authenticity or custody proof; someone able to replace both record and hashes can defeat them.

Legacy reviews without `citation_snapshots` remain readable and **unchanged**, explicitly “not captured at review time.” Never backfill from current evidence, invent a historical hash or rewrite an old receipt. New zero-citation reviews explicitly capture an empty list. Exact existing review retries retain their original proof/audit rather than capture changed current metadata. Existing review-write/full-read signed permissions, claim/tenant checks, reason/acknowledgement, immutability and inference-only behaviour remain.

Worksheet citations add these comparison states (no change to existing counts or schema version1; additive fields):

- `unchanged_metadata`: current usable same-claim hash/class/optional document reference matches captured values. Hash hex/prefix case differences are normalised for comparison. **Not authenticated bytes.**
- `metadata_changed`: currently usable metadata differs; show current and retained review-time values plus reconciliation warning even if the finding itself is unchanged.
- `unavailable`: current evidence is missing, damaged, wrong ID, other claim or other tenant. No replacement/current metadata disclosed. Retain the historical snapshot, if one was originally captured.
- `not_captured`: current metadata exists but no historical snapshot. Do not assume what was present at review time. Older worksheet responses without comparison fields remain readable with this explicit unknown-history text.

Snapshots compare only recorded evidence ID/hash/class/document-reference fields. Changes to unrecorded source descriptions/type/authority/etc. are not detected; two references with identical metadata do not prove identical originals or lawful source binding. Registered document ID is an unverified registry reference. Changed/legacy/unavailable citations never become verified facts or automatically overwrite a review/claim. Versioned amendments, independent second review, original-source/custody and final report reconciliation remain required.

## UI and disclosure

Current Case workspace → Documents & evidence → explicit workspace-ID desk now displays citation-at-review metadata in retained review details and compares values in the prepared worksheet. Existing old InvestigatorView compatibility integration also benefits; it is still not the mounted main route. No inferred connection between core sample cases and independent workspace records.

Parser checks enforce comparison consistency with retained snapshots/current fields, refuse contradictory “unchanged” labels/substituted snapshots/current metadata on unavailable entries, and preserve legacy response compatibility. Client checks are display-shape/consistency checks, not independent cryptographic verification. React escapes untrusted values. DRAFT JSON download includes retained metadata and comparison states; it is unsealed, not sent/signed/filed. Worksheet remains full-access signed/read-only/no-store with existing256finding/1024citation-occurrence/4MiB refusal bounds; no silent truncation or new final-report claim.

## Tests and commands

Nine new signed synthetic local HTTP/temp-JSON regressions: server-owned minimal snapshots; changed valid metadata and exact reload retry; legacy absence/read-only no backfill; foreign current metadata nondisclosure with historical snapshot retained; malformed/unsupported snapshots with recomputed outer hash; altered snapshot without matching receipt; document-reference changes; case-normalised hashes/explicit empty snapshots; ordered two-citation capture and rejected reordering. Existing evidence tests now expect additive comparison/history fields without weakening their nondisclosure assertions. The capacity fixture explicitly removes snapshots to model legacy receipts before constructing1024/1025references; still accepts1024/refuses1025without truncation.

Five component/parser/static-render regressions: old/new metadata warning; contradictory/replaced/invalid comparison refusal; legacy-unknown rendering; unchanged metadata not authenticity; review-panel captured/legacy rendering and escaping. One new Playwright UI-fixture test checks changed metadata and original values in the current case-workspace UI and both retained in the downloaded JSON. Browser fixtures do not replace signed server access tests.

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-finding-review-focused.mjs server/workspaceFindingReview.test.ts
# initial30total:25pass/5newfail,exit1; implementation30pass/0fail,exit0
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-finding-review-focused.mjs server/workspaceFindingReview.test.ts src/components/DocumentFindingReviewsPanel.test.ts src/components/FindingReviewWorksheet.test.ts tests/ci-gates/persistence-readiness.spec.ts
# final expanded55pass/0fail-skip-TODO,exit0
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
# first6Viijt:exit1,typecheckTS2339; finalIGOCmO:exit2/BLOCKED
npm exec --yes --package=node-linux-x64@24.13.0 -- node --stack-size=8000 node_modules/typescript/bin/tsc --noEmit
# after first type failure:exit0; also confirmed by final full baseline
```

First full baseline caught TS2339: a metadata type predicate narrowed away unrelated response fields. Corrected the predicate to retain its actual record intersection, preserving checks rather than using suppression/any. Initial failed capture retained. Final expanded assertions/source guard rerun; no test removed/skipped or gate weakened. [Durable evidence](review-citation-snapshots-evidence.json) embeds wrapper text,RED/intermediate/final logs,12fullbaseline logs and input/outcome/protected hashes. Recreate safe synthetic wrapper from evidence instead of relying on `/tmp` persistence.

| Final local gate (`.cache/test-baseline-IGOCmO`) | Actual outcome |
|---|---|
| Unit | 890total=**889pass,0fail,1existing media skip,0TODO** |
| Component helpers/static render | 21pass |
| Synthetic acceptance | 38pass/6invariants |
| Typecheck/ESLint/build | PASS;37existing lint warnings |
| Licence pattern/provenance completeness/wording/static lock | PASS—not rights or deployment approval |
| Strict provenance | BLOCKED,28open reviews,exit2 |
| Browser | 123collected,**0executed locally**,new case awaits CI |

Generated acceptance churn restored. Inventory71source hashes/30browser signals; re-review3existing sources with old/new hashes. P10-R05 finish-hook anchor195→202, observation unresolved. Other observations and all12NOT_ACCEPTED DB requirements unchanged; historical reviews/captures and release guard/programme/lock/schema proposals unchanged. No manual browser/real insurer acceptance was performed.

## Limits / rollback

Current-head remote engineering CI must pass before merge. Existing shared-store/whole-object/purpose/portfolio/export-audit/privacy/isolation, durability/multiwriter, rights/native/Finance/legal/records/insurer/design/DB/release holds remain. Metadata snapshots are one report-preparation improvement, not complete feature contributions, authenticated originals, immutable signed disclosure, financial reconciliation, final manager/investigator report or court-ready case-specific package. Full product/maps-last remain required; no payment/compliance/admissibility promise.

No live data/import, source download, model/provider/native activation, new dependency/schema/migration/reset, customer/claimant/beneficiary action, payment/recovery demand, external submission, DNS or deployment. General engineering authority supplies none of those permissions.

Rollback is a reviewed revert of this bounded server/UI/test/inventory/docs change while preserving all existing review rows/snapshots and their receipts. The optional field is additive within existing JSON; do not strip it or recompute old receipts. Prior writer retains whole stored rows but creates new legacy-without-snapshot reviews, so forward correction is preferred; keep the unknown-history label on legacy rows. Downloaded copies cannot be recalled by a code revert. Reconcile later dependent changes and never clear browser/server data to regain a green check.

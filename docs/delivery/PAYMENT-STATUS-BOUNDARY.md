# Conservative source-payment status boundary

## Defect and scope

At base `a1314431f4a5a8a06f07bff9521922539e5b4b8e` (PR35 merge), quick analysis classified every status not in a short rejected/pending list as paid. Blank, unknown, merely approved, reversed and arbitrary labels therefore contributed to supplied-paid totals, findings and recovery candidates. The dummy CSV/Excel reproduced five source-paid rows / R112,000 although only four rows explicitly said paid (R103,000, including a deliberate duplicate). The extra R9,000 had status unknown. These are fictional source-row amounts, not a production incident or proof of bank settlement.

The historical worker already avoided assuming unknown meant paid, but rewrote it to pending. That could fabricate a prevention/open-pending position from uncertainty. This increment corrects the shared status distinction rather than moving the uncertainty from recovery to prevention.

## Contract for newly computed analysis

Case/whitespace/hyphen normalisation is retained. Exact recognised source labels:

| Kind | Labels |
| --- | --- |
| paid | paid, settled |
| rejected | declined, rejected, repudiated |
| pending | pending, open, in_progress, inprogress, under_review, awaiting, awaiting_documents, referred |
| unknown | all other labels, including blank, missing, unknown, approved, authorised/authorized, reversed, cancelled, closed, processing and composite/novel labels |

This is a deliberately bounded evaluation mapping, **not insurer-specific payment semantics or bank verification**. A source merely saying settled can be wrong. Do not infer reversal netting or actual settlement from the label. New aliases need explicit review/tests, never substring matching or optimistic fallback.

- Unknown records and their ingested status values remain in the source rows (existing cell trimming is retained; original bytes remain the exact original); no rewrite to paid/pending or source bytes overwrite. CSV/Excel ingest adds a count-only warning, not the raw unrecognised status text. Status fields remain visible in source/evidence output to the existing scoped reader; this is not general payload redaction.
- Quick analysis adds `summary.unknown_status_claims` and `summary.unknown_status_value_zar`. Values are supplied row amounts, not verified distinct payments; duplicate-row and signed/invalid-amount handling are not redefined here.
- Unknown rows remain available to applicable timing/duplicate/reused-document review rules. They contribute no paid amount, paid-only pattern/outlier population, paid flagged exposure or post-payment recovery candidate. No new authority to act follows from a lead.
- Six-month review adds `overview.unknown` count/value. Portfolio counts/values partition across paid/rejected/pending/unknown; source totals still include all retained rows. Suspicious rows display unknown. Unknown contributes to neither `paid_on_flagged_zar` nor `pending_flagged_zar`; the existing ledger rejects prevention and recovery initiation on unknown status, even with a locally recorded decision. Retrospective triage keeps unknown as class C, not pre-payment A or post-payment B. This is not a new trusted approval ledger.
- Quick intake/leakage screens identify supplied/source-labelled paid values and warn visibly about unknown source amounts. The review panel shows unknown separately and uses “Not recorded in this review” for retained payloads without the new field, not a fabricated zero.
- Historical worker uses the same ingest/classifier without private coercion. Newly generated PDF reports show unknown count/value; XLSX provenance adds those values and an unverified-status notice, and appends payment-status columns to candidates/evidence. Old retained payloads without the field get a not-recorded/reconciliation notice on newly created exports. Existing stored exports still return their old exact bytes.

## No history rewrite / production authority

**Retained job results, stored exports, browser drafts and already-open processes are not migrated, recomputed, overwritten, requalified or accepted by this change.** Historical worker results from the older version can already have status pending/source_status; this increment does not reconstruct or certify them. Export cache remains first-stored-bytes-wins. Source reconciliation and any authorised regeneration require separate review: do not blindly repeat a run, reset state or replace historical evidence as a remedy. No migration or live-data permission.

The classifier does not reconcile conflicting statuses for the same claim reference, inspect immutable bank receipts, net reversals, validate amounts/currency, establish unique settlement identity or fix all mixed-status first-row presentation and row/claim aggregation issues. Those remain explicit financial/release review work, not acceptance manufactured by a narrower mapping. Pending source labels are also unverified and cannot alone establish that money is stoppable. No money command, bank integration, fee entitlement, protected/saved/recovered outcome, payout or legal action is added.

## Verification

- Initial **29 tests: 10 PASS / 19 FAIL**, reproducing15 unknown-label errors plus four summary/report/ingest-warning cases. Known paid/pending/rejected controls pass before correction.
- Final shared-status tests: **30 PASS** including case/spacing controls, raw source immutability, paid/flagged/recovery exclusion, retained leads, four-way portfolio reconciliation, unknown not pending/preventable, ledger refusals, class C triage, no-status/novel-status warnings, review-panel server rendering and retained-payload not-recorded fallback.
- **4 actual HTTP tests** with real CSV/Excel and simple text-PDF parsing, unknown/approved raw status retention, counts/values and missing-status-column behaviour. Mounted routers with local bounded requests, not full auth/workspace or deployed-browser acceptance.
- Historical job control updated: formerly held-pending unknown records now remain unknown with original status/provenance. New worker/source/PDF/XLSX HTTP control verifies mixed paid/settled/pending/unknown/approved/blank, original bytes/hash/one-based source rows, zero verified money outcomes, PDF text, XLSX metadata/status columns and artifact hash. Existing restart/source-chunk integrity/tenant-role/100k-record controls retained.
- **2 dummy-pack tests** generate into an owned temporary directory, check ZIP/public copies, parse CSV/Excel/PDF, confirm six-row CSV/Excel parity and R103,000 source-paid / R9,000 unknown, missing amount and invalid-header controls, plus same-origin download-page links. No real files, provider or network access by generator. All test fixtures close/remove owned state.
- Broad focused **447 PASS / 0 FAIL / 0 SKIP**. Final complete **WmnJRf exit2/BLOCKED: 1297 unit PASS / 1 existing media SKIP / 0 FAIL; 100 component PASS; 38 synthetic acceptance PASS / 6 invariants**. Typecheck/ESLint/licences/non-strict provenance/wording/build/static-lock/E2E collection PASS; strict provenance retains28 open reviews. Full diagnostic results and exact source/test/protected/artifact/log identities in [execution evidence](payment-status-boundary-evidence.json). Initial full run failed only stale source-review hashes, not a runtime test; refreshed review hashes/path inventory do not accept a DB gate. A later incomplete run was stopped to include the final pack tests; only the final complete capture is final evidence.

The updated old assertion blank→paid is explicitly superseded by blank→unknown; historical unknown→pending assertion superseded by unknown separate/original-source retained. No gate waiver or new skip. No actual insurer, bank, external model/provider, production PG, credentials or live document access; React server rendering is not an interactive browser/file-picker test. Exact-head configured CI including synthetic Playwright and bounded implementing-agent review required before autonomous engineering merge, not independent acceptance.

## Dummy testing and hosting

The fictional test pack, its local generator, a same-origin download page `/dummy-testing.html` and [testing guide](DUMMY-DOCUMENT-TESTING.md) are included so fixtures are not dependent on a hidden ZIP attachment. Outputs total only tens of KB, conspicuously synthetic; no real-looking identity/bank credentials. The generator refreshes only its known fictional fixture names under `.cache` and `public/samples/dummy-testing`; dependencies and policies unchanged. The public ZIP is an intentional requested test asset, not runtime user data. Ordinary viewer download/public gateway reachability is **not** demonstrated by local endpoint success.

The user-reported Arena “Sandbox not found” gateway remains unresolved; changing ports did not replace a missing sandbox. Old experimental previews were stopped, not presented as working deployment/recovery. Restoring preview hosting is an Arena infrastructure action, not an app-code fix. No publicly reachable preview, insurer deployment or private production plane is claimed.

## Unchanged holds / rollback

Core store/SQL/schema/ADR/auth/RBAC/actor resolver/model policy/release policy/workspace middleware/PG transport/ownership/atomic writer/analysis-review-context HTTP handlers/dependencies/workflows/deployed configuration unchanged. Historical job routing/storage/leases/idempotency/source-chunk/event/export-integrity lifecycle remains unchanged; only status coercion/derived report content changes. Persistence inventory updates changed source hashes and adds shared status/report source paths; all risks unresolved, all12 DB gates NOT_ACCEPTED. Shipment inventory hash only, status/counters/design/null completion percentages unchanged. Historical captures retained verbatim.

All34 features, all claim stages, prevention/recovery, manager/investigator reports, counsel-reviewed court package, six-month historical then six-month live pilot, independent insurer planes and maps-last remain required. Named architecture/data-design review precedes canonical production implementation. Delegated/revocable authority, money/concurrency, approved immutable snapshots, trusted report/court release, processing/source rights and independent insurer/Finance/legal/release gates remain. No engineering/overall completion percentage, contractual acceptance, ship/payment ETA or promise of maintenance-free operation.

Rollback is code/report/fixture/docs only, no DB migration. It would reopen optimistic paid classification and worker pending coercion; prefer a forward correction. Do not rewrite source or retained results to make numbers match. Prepared2026-11-29; host timestamps are execution metadata only.

## Subsequent bounded conflict guard

The later [same-claim reconciliation hold](PAYMENT-STATUS-CONFLICTS.md) supersedes the above conflict/first-row-status limitation **only for newly computed exact-reference normalized-kind conflicts**. It does not infer transaction chronology or settlement and does not requalify retained results. Other row/claim aggregation, identity, reversal, bank/authority and release limits remain.

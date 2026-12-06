# Production design review 2 — typed approval metadata binding

## Disposition: CHANGES REQUIRED / NOT APPROVED

Scoped technical review by the implementing Arena agent, not independent architecture/security, Finance, insurer, privacy or legal signoff. This extends the [money-linkage review](PRODUCTION-DESIGN-MONEY-REVIEW.md). It does **not** approve ADR003/004/005, the canonical schema, production persistence implementation, real-data processing or release. All twelve production DB gates remain unaccepted; shipment percentages and readiness declarations are unchanged.

## Reproduced gap

The first ten new synthetic tests returned **1 PASS / 9 FAIL** against the old checker. Approval rows had valid UUID/FK/hash syntax, but target existence/type, derived claim, current target digest and consumer meaning were not checked. One illustrative review-decision approval was reused by reconciliation and financial recognition. Hash-shaped text was not a snapshot binding; the checker also accepted an empty validity window and rejected decisions used as approvals.

These are gaps in **offline proposed-design validation**, not proof of an exploited production system or bank transaction. No actual approval, signature, authority, payment or contact is created here.

## Proposed metadata contract now exercised

`canonical-schema.mjs` calls the new local `canonical-approval-review.mjs` **after structural/type/scoped-FK validation succeeds**. Existing financial/linkage errors are retained, not replaced by a generic digest failure.

- Typed target registry: `review_decisions`, `adverse_actions`, `reconciliations`, `financial_recognitions`, `recovery_demands`, `report_artifacts`. Unknown kinds, absent/ambiguous target or cross-insurer target references fail closed.
- Target scope resolves through the actual same-insurer rows: direct claim, review/evidence, receipt/recovery case/investigation, recognition/reconciliation/loss/payment, demand/recovery case, or artifact/snapshot. Claim inconsistencies are rejected; a caller-supplied approval claim does not override that chain.
- A **versioned exact metadata snapshot** binds the target kind, target ID, insurer, derived claim, target model columns and the explicit linked dependency metadata below. Version, status, timestamps, amounts, currency and evidence/hash references are included where present. Changed target/dependency metadata invalidates the current snapshot comparison.
- Each consumer's `approval_id` must identify approval of that exact typed target. One review approval cannot float to a reconciliation, financial recognition or another object ID.
- Active adverse action, cleared reconciliation, every financial recognition, approved/issued demand and released report require a successful `decision: approve` reference. Draft/proposed records are not silently activated. An unconsumed rejection can remain a rejection; it does not grant authority.
- Validity metadata must have `created_at < expires_at`. Recorded use must satisfy `approval.created_at <= use_time < expires_at`, using the consumer's recorded `updated_at` or `created_at` (report-status event time for report use). There is no consultation of the current clock: an old fixture does not become invalid just because time passes. These are recorded-time consistency checks, **not trusted timestamps or live revocation/delegation enforcement**.

### Snapshot serialisation proposal

Domain separator: **`canonical-approval-snapshot-v1`**. The tool SHA-256 hashes UTF-8 JSON with recursively lexicographically sorted object keys. Array order is retained. Rows project the proposed model columns; omitted nullable fields normalise to null. Unknown columns are refused. Numeric/money types are validated by the existing model checks first; BIGINT amounts remain decimal strings, not floating-point numbers.

The only excluded model column is `approval_id`, avoiding target → approval → target circularity. That pointer is independently checked against the exact typed consumer. The digest does not hash or authenticate the approval record itself, its author, delegation string or signatures. It is **local metadata consistency, not a cryptographic approval signature**.

| Target | Explicit dependency metadata included |
| --- | --- |
| Review decision | Claim; evidence row; its source-record and source-batch metadata |
| Adverse action | Claim; linked review decision and its above evidence/source chain |
| Reconciliation | Claim; receipt; bank transaction; both incoming identity rows; recovery case/investigation; receipt/bank source records and batches |
| Financial recognition | Claim; optional reconciliation chain above; optional loss allocation, payment event and loss-source record/batch |
| Recovery demand | Claim; recovery case and investigation |
| Report artifact | Claim; frozen-snapshot metadata and renderer-version row, in addition to target artifact/manifest hashes and references |

This explicit dependency set is **not proof of complete source closure**. For example, all actual original bytes, alias adjudication, historical versions, subject/portfolio grants, report contributions/annexures/signatures and independent readiness checks still need approved storage/command/release design. Changing a string/hash does not establish that the underlying bytes or assertions are authentic.

## Synthetic fixture treatment — no real backfill

The versioned fixture declares `synthetic`, `not_customer_data` and `not_actual_approvals_or_signatures` true. Original illustrative approvals had unrelated sample digest strings and `expires_at == created_at`. They were **re-authored as proposal fixtures**, not treated as historic real approvals: two standalone review metadata rows plus separate reconciliation and recognition rows per insurer (**six total**), explicit nonempty test windows, exact synthetic snapshot hashes and target-specific consumer pointers.

No application store, imported records, signature or customer history is repaired, replaced, inferred or upgraded. The one-time local fixture-authoring helper is not a shipped migration/backfill or authority service. No runtime auto-rehash path exists.

An older positive bank-candidate test mutated the bank row behind an already cleared/approved reconciliation. With binding enabled it correctly failed (**first combined run 36 PASS / 1 FAIL**). The test now creates a **separate synthetic bank candidate, proposed reconciliation and exact candidate metadata approval**, leaving the old cleared records unchanged. Its negative assertion still refuses that mismatched candidate when marked cleared. This preserves the candidate workflow without blessing edits to already bound metadata or weakening the assertion.

## Evidence

See [execution capture](production-design-approval-review-evidence.json) for commands, exits, source/protected hashes, logs and full diagnostic results.

- Initial **10 cases: 1 PASS / 9 FAIL**. Expanded new suite: **17 cases** covering reuse, kind/target/claim, altered digest/version/evidence/bank/amount, exact time boundaries, canonical ordering/nulls, target-ID changes, required active approvals, standalone rejection, registry consumer controls and synthetic-only/unknown-column refusal.
- Final focused new/previous approval/money/model/architecture/persistence/readiness checks: **64 PASS**.
- Actual canonical `--check`: generated SQL/dictionary/ERD for all 63 proposed tables unchanged; **no SQL parser, DB or migration executed**.
- Full reviewed synthetic diagnostic `.cache/test-baseline-EydqzL/summary.json`: **exit 2 / BLOCKED**, **996 unit PASS / 1 existing media-model SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Other captured typecheck/ESLint/licence/non-strict provenance/wording/build/static-lock/E2E-collection checks pass; strict provenance retains **28 open reviews**. An earlier full diagnostic was repeated after explicit amount/scope assertions; reviewed source hashes are captured. Holds are not passed or waived.
- No new local product-browser, live authority, PostgreSQL, bank/source/provider, deployment or real-data test. No app/server/client/UI/schema/SQL/ADR/policy/dependency/workflow change. Exact-head CI and bounded implementing-agent review are required before merge, with final results recorded on the PR.

Tests run with the existing isolated synthetic/rules-only diagnostic environment. Session date 2026-11-29; host timestamps are execution metadata only.

## Remaining blocking design work

1. **Actual command authority and revocation:** authenticated identities, scoped delegation/roles/purpose/portfolio/amount limits, expiry from trusted server time, revocation and reauthorisation inside the committing transaction. Maker/checker inequality, a UUID or `delegation_ref` string is not enough. This increment does not add or claim revocation enforcement. The snapshot alone does not distinguish every command purpose (for example internal artifact review versus external release); command-specific authority must be separately defined and checked.
2. **Immutable historical approval snapshots and migration/version policy:** this checker compares a current proposed fixture with current rows. It does not reconstruct past approved versions after mutable projections change, erase old approvals, or retroactively declare a formerly valid action invalid. Storage/retrieval of immutable approved versions, durable command receipts, serialization-version evolution, supersession/revocation and historic-vs-current checks require a reviewed production contract. No real historic digest is silently regenerated.
3. **Complete financial lifecycle:** reviewed refund/reversal/net outstanding/recognition/alias/currency/allocation policy and locked independent-connection transaction tests remain open. A typed approval cannot justify duplicate principal, over-recognition or money movement.
4. **Trusted final report/court release:** the artifact binding does not supply trusted all-34 feature coverage, original/custody/disclosure/contradiction/financial readiness, actual expert/deponent/counsel signatures or case/forum acceptance. Existing draft fixtures remain drafts. No filing/contact/recovery action is authorised.
5. **Production design and independent proof:** actual architecture/security/Finance/privacy/insurer/legal decisions; independent data-plane resources/keys/roles; actual PostgreSQL scope, atomicity, fail-closed persistence, outbox/restore, operations/security/native/licence/source and final maps-last acceptance. Production schema implementation/migration remains held.

This is another scoped technical review, **not completion of the approval-authority system or of the product**. All 34 capabilities, all claim stages, prevention/recovery, final manager/investigator/court packages, independent insurer planes, historical evaluation/live pilot and maps hardened last before shipment remain required. Ten waiting insurers remain owner-reported demand, not invented profiles, contracts, deployments or accepted deliveries. No time-to-ship/payment estimate is inferred.

Rollback is a reviewed design-tool/test/synthetic-fixture/documentation revert. There is no app/DB/data migration rollback. Do not use the synthetic fixture authoring as a recipe to rewrite real approvals. Reverting removes demonstrated design checks; preserve review/history and prefer a forward fix. All release/rights/processing/Finance/legal/design holds remain.

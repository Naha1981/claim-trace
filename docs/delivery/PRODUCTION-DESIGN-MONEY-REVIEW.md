# Production design review 1 — canonical money linkage

## Review decision: CHANGES REQUIRED / NOT APPROVED

**Follow-on review:** [typed approval metadata binding](PRODUCTION-DESIGN-APPROVAL-REVIEW.md) adds snapshot/consumer checks and re-authors the explicitly synthetic approval fixtures. The fixture-reuse finding below records the prior reviewed state, not an instruction to retain unrelated references. Actual delegated authority, historical snapshot lifecycle and production design remain unapproved.

**Engineering reviewer:** implementing Arena agent. This is a scoped engineering review, not independent architecture/security, insurer, Finance, privacy, legal or court acceptance. Session date 2026-11-29; differing host timestamps are execution metadata only.

The owner authorised continued work along the production-design → durable backend/isolation → complete workflows/reports/court → operations/insurer acceptance → maps-last critical path. That is not approval of unseen ADRs, real-data processing or production deployment. This increment reviews and strengthens **existing design fixture tooling only**. It does not implement the production architecture/schema, run DDL/migrations, provision services or clear DB01.

Reviewed sources: ADR-003/004/005, the 63-table proposed canonical model, existing cross-row/money/approval contracts, generated non-applicable SQL, synthetic relational fixtures and checker. All proposed architecture/model approval flags and all twelve production database acceptance gates remain unchanged and unaccepted. The ten-insurer readiness snapshot therefore remains unchanged too.

## Confirmed design-check gaps and bounded corrections

The first eleven new synthetic counterexample/control tests ran **1 PASS / 10 FAIL** against the old checker. These are failures in a proposed-design checker, **not evidence that a production database or bank transaction was exploited**. No application or real insurer state was used.

| Review finding | Why the old fixture could pass | Added design check |
| --- | --- | --- |
| Unsettled/compensating event counted as paid loss | Loss amount cap used any referenced payment-event amount, including instructions and reversals | A loss allocation must reference `event_kind: settled`. An instruction is not payment; compensation is not a second principal. |
| Same-insurer, wrong-claim recovery | Scoped FKs proved insurer ownership and existence independently, not the whole claim chain | A receipt allocation's receipt → recovery case → claim must equal loss → settled payment → claim. Same insurer alone is insufficient. |
| Cross-currency allocation | Incoming receipt/bank/identity currency checks could all agree while the outgoing paid loss used another currency | Receipt currency must match its allocated settled-payment currency. No inferred FX conversion. |
| Wrong-claim investigation | Recovery case and investigation each pointed to valid same-insurer claims but could be different claims | Recovery case and investigation must identify the same claim. |
| Wrong economic identity cleared | Matching bank/receipt currency and individually valid amounts did not prove canonical economic identity | A `cleared` reconciliation must use the same canonical incoming transaction identity on bank and receipt records. Alias resolution must be separately reviewed first; no automatic merge. A mismatched `proposed` candidate can remain a review candidate, not cleared cash. |
| Unbound/excessive compensation | Reversal rows could omit/self-reference originals, reference instructions/reversals, or point across claim/transaction within one insurer; amounts were not capped against the original | A reversal must name a distinct same-insurer settled original, with the same claim, outgoing transaction and currency. Sum of partial compensations cannot exceed **that original settlement**, even when canonical transaction principal is larger. Exact BIGINT string arithmetic is retained. Ordinary instructions/settlements cannot carry a reversal pointer. |

Four additional review controls bring the new suite to **15 cases**: proposed bank candidate retained but refused on clearing, omitted nullable original pointer preserved, per-original versus aggregate cap, and cross-insurer original rejected by scoped FK validation. Positive split-settlement/partial-compensation fixtures and exact beyond-JavaScript-safe-integer boundaries remain valid. Validation does not mutate the fixture input. During review, the fully compensated BIGINT control was isolated on a separate synthetic payment without a linked loss/recovery chain; it does not assert acceptance of unresolved outstanding-loss netting semantics. The focused and full diagnostics were repeated on that reviewed test setup.

### Explicit limits of these corrections

- These predicates run in the existing **offline JavaScript synthetic fixture validator**. They are not PostgreSQL constraints, triggers, transaction code, locks, role/RLS policies or repository commands. Generated SQL remains unchanged, guarded by `DESIGN_ONLY_NOT_APPROVED` and `ROLLBACK`; no migration was created or executed.
- A synthetically labelled `settled` or `cleared` row is not authenticated payment/bank evidence, delegated Finance authority or a reconciled cash receipt. Matching identities/hashes establish metadata consistency only.
- Same-claim linkage is necessary but not object/purpose/portfolio authority, current reviewer entitlement, source authenticity or full legal recovery authority.
- Reversal linkage/caps do **not** define all refund, chargeback, fee, timing, partial-settlement, outstanding-loss or recognition semantics. Existing loss/history rows are not deleted or silently rewritten when a compensation is recorded. Their current outstanding/recognisable balance still requires an approved compensating allocation/recognition workflow. Do not infer that a historical positive fixture authorises a new recovery/demand/cash claim after reversal.
- A `proposed` reconciliation can retain an unmatched candidate for review, but this checker does not authenticate an actual command that clears it. Its typed approval and evidence must still be designed and independently tested.

## Blocking design review still open

These are **not waived by the new passing tests**:

1. **Typed approval and exact command binding.** The model's approval contract requires authenticated maker/checker, delegation, claim/object/evidence/version/amount/digest/purpose/portfolio binding. The generic `target_kind`/`target_id` representation and current fixture checker do not implement that command-time authority. The existing synthetic fixture reuses a review-decision approval reference on reconciliation; it is illustrative metadata, not valid proof of Finance approval. Actual repository/command contracts, supported target registry, digest/expiry/revocation checks and negative tests are required before approval of this design.
2. **Complete financial lifecycle and concurrency.** Resolve canonical source aliases/collisions and partial/batched settlement semantics; specify net outstanding loss after partial refunds/reversals, allocation/reconciliation correction and recognition authority without destroying history or counting the same economic principal twice. Finance policy decisions are pending. Prove consistent lock order, rollback and independent-connection races on disposable PostgreSQL after design approval. Offline sums are not concurrency proof.
3. **All-feature report and court release binding.** ADR-005 requires all 34 contributions, frozen case/period/purpose, contradictory/exculpatory evidence, independent financial readiness and actual required signatures. The fixture's caller-supplied `required_feature_ids` and string approval/signature references are not an independently trusted release catalogue or authority service. A complete trusted release contract, typed current approvals and artifact/manifest/case/disclosure/signature verification remain necessary. A DRAFT worksheet is not a final report or court submission.
4. **Identity, purpose, portfolio and independent planes.** Dedicated per-insurer services plus composite ownership FKs are recommended, but exact roles, grants, service identities, key lifecycle, subject/purpose/portfolio RLS, worker commit reauthorisation and negative pooled-connection tests are unapproved/unexecuted. No third-party/provider or cross-insurer access is established by a fixture UUID.
5. **Operations, retention and release.** Actual provider/region/resource identities, source/model/licence/native rights, egress/sandbox policy, retention/holds/deletion/restore suppression, capacity/SLO/RPO/RTO, audit/incident/restore/support and exact insurer processing/operational/Finance/legal signoff remain unresolved. No thresholds, statutory periods, signatures, fees or payment dates are invented.

**Required design disposition:** continue the bounded technical review and resolve these contracts with the actual responsible architecture/security, claims/investigation, Finance, Information Officer/privacy, insurer operations and counsel/evidence owners. No owner code-review requirement is imposed on engineering PRs; these are separate design/processing/domain/release authorities. The agent can propose and test technical designs, but cannot impersonate those reviewers or manufacture their decisions. All three ADRs and Prompt9 remain proposed. Production persistence implementation is still held.

## Executed evidence

See [production-design-money-review-evidence.json](production-design-money-review-evidence.json) for exact commands, source/protected hashes, logs and final totals.

- Initial new suite: **11 tests / 1 PASS / 10 FAIL**; retained counterexamples, no skips/TODO waivers.
- Final focused canonical money/model/architecture/persistence/readiness suite: **47 PASS**, including 15 new review cases.
- Actual `node scripts/canonical-schema.mjs --check`: **exit 0**, all 63 proposed tables' generated SQL/dictionary/ERD unchanged. This is a document drift check, not SQL parsing/application or database testing.
- Full synthetic diagnostic `.cache/test-baseline-xHqmgG/summary.json`: **exit 2 / BLOCKED**, **979 unit PASS / 1 existing media-model SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck, ESLint, licence inventory, non-strict provenance, wording, build, static lock and E2E collection pass; strict provenance retains **28 open reviews**. No release success claimed.
- No local product-browser, PostgreSQL, migration, provider, bank, real claim, production deployment or infrastructure test is performed in this design-tool increment. Product runtime/UI/schema/ADRs/acceptance sources unchanged. Exact-head publication CI and bounded engineering review are required before merge; their final results are recorded on the PR, not asserted in this pre-commit capture.

All fixture tests use the existing versioned synthetic data and isolated rules-only diagnostic environment. The long-lived fictional local preview is unrelated to these offline tests; no contact or data-plane action is performed by this increment.

## Critical path, remaining work and rollback

This advances the **production design review**, not finished-product acceptance. It is not completion of Prompt10 or the 34-feature programme. The unchanged readiness record still has zero accepted production DB gates/independent planes and unestablished engineering/overall percentages. Ten waiting insurers remain owner-reported demand; only UMA/Liberty placeholder requirements profiles exist here. No additional identities/contracts/deployments are invented.

After actual design review and resolution, the required sequence remains durable canonical backend + independent insurer resources → all-feature prevention/recovery and manager/investigator/court workflows → operational/security/per-insurer acceptance → **maps hardened last before shipment**. Historical six-month evaluation and later six-month live-pilot capabilities must work at shipment; future outcomes cannot be fabricated. No real data, automated adverse action, beneficiary/payment/recovery/contact/portal action, bank dispatch or filing is authorised.

Rollback is a reviewed design-tool/test/documentation revert, not app/data/DB rollback. It reintroduces the demonstrated fixture blind spots; retain the review record and prefer a forward fix. No schema migration, source snapshot replacement, receipt/history deletion, dependency or production configuration rollback applies. All legal/processing/source-rights/Finance/design/release holds remain.

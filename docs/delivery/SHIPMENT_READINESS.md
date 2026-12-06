# Finished-product shipment readiness — ten-insurer demand

## Direct answer to “out of 100%, how far are we?”

**An honest engineering-completion percentage is not yet established.** There is no accepted, effort-weighted assessment of all current implementations and remaining work. Calling this 70%, 80% or 90% complete would be invented. Do not substitute passing tests, commits, screens or PR counts for product completion.

**Verified shipment acceptance evidenced here: zero.** In that narrow evidence sense, 0 of the owner's 10 waiting insurers has a documented complete production delivery in these inputs. This is **not 0% code built**, and is not a claim about contracts, installations or acceptances outside the repository. There is no per-insurer shipment-acceptance ledger from which to calculate an actual delivered-to-customers percentage. The automated report therefore leaves both engineering and overall shipment percentages **null**, rather than turning absent evidence into a measured project estimate.

The owner now reports **ten insurers waiting**. Existing requirements/design manifests contain **two placeholder profiles: UMA and Liberty**. The other **eight are not profiled in these inputs**. Do not invent identities, contracts or accepted requirements. Extend the reusable product and separate configuration/acceptance records; never treat one deployment, shared keys/data or one insurer's acceptance as delivery to ten insurers. No sales discovery is needed to acknowledge the scope gap.

## Reproducible scorecard

Run from the repository root:

```sh
node scripts/shipment-readiness.mjs --waiting-insurers 10
```

**Expected exit: 2 — BLOCKED/unverified, not a command malfunction.** Invalid/missing/malformed source or unsafe arguments return 1. Only `--help` returns 0. There is intentionally no success path that grants release, even if every input declaration becomes positive. The script reads five fixed local manifests and writes JSON to stdout only; it makes no network call or app/data/approval/deployment change. Shell redirection was used to capture [shipment-readiness.json](shipment-readiness.json). Its source hashes make drift visible; the new test requires the committed snapshot to reproduce exactly.

| Stored acceptance measure | Recorded accepted / required | Meaning — not a code percentage |
| --- | ---: | --- |
| Required capabilities | **0 / 34** | No capability has build-bound complete shipment acceptance recorded in the shipment manifest. Many have working but incomplete/synthetic implementations. |
| Required feature-to-report contributions | **0 / 34** | All-feature final investigator/manager report acceptance is still unrecorded. A DRAFT finding worksheet is not the final report/court package. |
| Production database requirements | **0 / 12** | Current JSON/map/SQLite engineering and local restart tests do not prove canonical transaction, concurrency, RLS, backup/restore or production durability acceptance. |
| Common insurer acceptance criteria | **0 / 13** | Mapping, quality, operations, legal/processing/Finance and other required evidence remains unaccepted in the requirements manifest. These are common criteria, not thirteen fully scoped tasks per customer. |
| Independently accepted insurer data planes | **0 / 2 recorded** | These two are proposed profiles, not proof that UMA or Liberty is installed. The other eight waiting insurers have no profile here. |
| Release-authorised requirement profiles | **0 / 2 recorded** | No approval to ship or process live claims is inferred. A release flag itself would still not be delivery acceptance. |
| Evaluation/pilot stages | **0 / 2** | Neither stage is accepted. At shipment, the six-month historical evaluation and later six-month live-pilot capabilities must work; future pilot outcomes cannot already exist. |

**Do not average or add these denominators.** Capabilities and report contributions overlap; database/plane/stage gates have different effort, dependencies and authority. Zero accepted gates is compatible with substantial engineering work. A small critical blocker can prevent shipment regardless of a high implementation score.

The original feature inventory is retained separately as a **historical, not re-audited classification**: 9 synthetic/sample-only, 19 partial, 1 preview-only, 1 broken, 3 unverified and 1 retired compatibility surface. Later fixes do not automatically rewrite that old audit or certify any feature complete. Retired compatibility behaviour remains required; it is not a scope cut or a request to resurrect a retired standalone page.

## What exists, and what actually sits on the critical path

Recent merged work has strengthened signed human review, evidence/citation metadata, DRAFT worksheets, recorded recovery allocation, pre-payment review coherence and exact-draft notification approval. PR17's captured evidence includes 113 focused and 37 targeted browser passes, a full local diagnostic with 956 unit passes/one existing media skip, 57 component passes and 38 synthetic acceptance cases, plus exact-head CI success. Those results are scoped engineering evidence, not all-feature production or ten-insurer acceptance. This readiness-tool increment has its own execution capture.

| Workstream | Existing evidence / limitation | Required before finished-product shipment |
| --- | --- | --- |
| Production architecture and data model | Proposed design and canonical schema; implementation/design acceptance explicitly withheld | Complete the design review and resolve cross-store transactions, independent planes, authority/lifecycle/financial/report semantics. Continued engineering does not approve this design. No held schema implementation or migration before review. |
| Durable backend and insurer isolation | Multiple existing local stores and guarded synthetic workflows; not one accepted canonical transaction boundary | After design approval, implement and prove authoritative persistence, record/replay/concurrency integrity, per-insurer databases/storage/keys/credentials/deployments, access/purpose boundaries, restore and audit. Prepare each additional insurer without sharing customer data. |
| Complete product and reporting | 34 required capabilities have mixed historical implementation status; DRAFT-only review/worksheet pieces are not final reports | Re-audit current source-to-output vertical slices against each full requirement; finish missing/held/partial behaviours and all reviewed manager/investigator contributions, then case-specific court package workflow, originals/custody/limitations/reconciliation and required human legal/expert signatures. No admissibility guarantee. |
| Prevention, recovery and Finance | Human-review/record-only controls improved; no bank-source authentication or money-movement acceptance | Complete authorised source integration and corrections/appeals, distinct suspected/verified/potential/legal/demanded/reconciled-cash amounts, independent Finance controls, and representative end-to-end scenarios with audited output. No automated adverse action or contact. |
| Rights, security and operations | Provenance/runtime/media/native/provider/operational gaps persist | Resolve source/model/licence lineage; prove complete security/access/restore/incident/observability, installation, performance/volume and support/training/runbooks. Existing blocked or skipped checks remain blocked/skipped. |
| Insurer-specific readiness | Two unapproved placeholder profiles; ten insurers now reported waiting | Record each exact insurer/environment/purpose/authority/mapping/configuration and independently evidenced technical, operations, legal/Finance and stage acceptance. No real data import, secrets, DNS or deployment is authorised by this report. |
| Final hardening | Maps remain explicitly deferred until last | Fix and prove maps **last before shipment**; do not silently drop them or count deferred failures as passes. Re-run complete agreed release scenarios after final changes. |

A real engineering percentage needs a current implementation re-audit and an agreed weighting/definition of done—not acceptance flags copied from old documents. A time-to-ship estimate additionally needs the approved production design, remaining critical path, scope/volume and measured engineering capacity. A payment estimate further needs actual agreed acceptance/payment terms. None is manufactured here.

## Tests and evidence for this increment

See [shipment-readiness-evidence.json](shipment-readiness-evidence.json) for exact commands, exits, hashes and the final diagnostic result. New tests cover denominator/ID consistency, no descoping or deferment, malformed acceptance, explicit/unknown ten-insurer demand, positive declarations never granting release, deterministic read-only output, invalid arguments, repository-local source boundaries and snapshot drift. No product UI/server/schema/release-policy change is made.

- Final focused readiness/requirements/design/inventory contracts: **36 PASS**, including eight new readiness cases.
- Final full diagnostic `.cache/test-baseline-DB1U3C/summary.json`: **exit 2 / BLOCKED**; unit **964 PASS / 1 existing media-model SKIP / 0 FAIL**, components **57 PASS**, synthetic acceptance **38 PASS / 6 invariants**. Typecheck, ESLint, licences, non-strict provenance, wording, build, static lock and E2E collection pass; strict provenance retains **28 open items**.
- Initial full diagnostic `.cache/test-baseline-yShuer`: typecheck failed because JavaScript inferred the nullable waiting-count option as null-only when imported by TypeScript tests. Added the explicit JSDoc number-or-null parameter type; no assertion was weakened. The configured standalone typecheck and repeated full diagnostic pass that check.
- Actual CLI: ten-insurer report **exit 2**, invalid `--promote` **exit 1**, help **exit 0**; output matches the committed snapshot. Local product browser suite was not rerun for this read-only tooling change; no server/client/UI runtime changed. Exact publication-head CI and engineering review are required before merge, with final results in the PR record.

Execution session date is 2026-11-29; differing host timestamps are metadata only, not external chronology, processing authority or legal currency.

The report is fail-closed against incomplete/malformed scope, but **not a signoff authenticator**. Counts are stored declarations only. It neither verifies arbitrary evidence-reference strings nor searches outside these five inputs for actual customer acceptance. It is a visibility tool, not a production gate or a substitute for independent release review.

## Boundary and rollback

No acceptance status, customer record, production configuration, auth/RBAC, release guard, proposed architecture/schema, migration, dependency, workflow, key or secret is changed. All 34 capabilities/all stages/prevention/recovery/report/court/independent-plane/maps-last and rights/design/processing/Finance/legal/release obligations remain. General build continuation is not release or processing permission.

Rollback is a reviewed tooling/tests/documentation revert. There is no data migration or app-state rollback. Reverting removes the reproducible scorecard, not any underlying blocker, acceptance requirement or product history. The latest readiness snapshot is not a right to ship or an externally verified percentage.

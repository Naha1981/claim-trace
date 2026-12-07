# Bounded ledger replay remediation — not a persistence migration

**Two previously failing examples fixed; broader P5-G01 financial conformance and shipment remain BLOCKED.** Prepared **2026-11-29 UTC**, parent `3204782c44f8d145d516a8c14e6c3432bab1bb7d`, fixed branch `arena/d4ca1e25-claim-trace`.

Owner asked to continue building. Architecture/Prompt9 data model still require actual review before Prompt10 production repository/migration implementation. This follow-up instead fixes existing deterministic ledger replay/summary behavior with no DB migration, store replacement, live-data use or invented authority. Every-feature/no-MVP, independent insurer planes and manager/investigator/court-submission delivery remain required.

## What failed and what changed

The P5 requirements suite preserved two actually failing TODOs: a receipt under a new event ID counted **R400 instead of R200**, and a repeated core entry snapshot produced **R180 instead of R90** net cash. These assertions are now normal (non-TODO) regressions, with the same required R200/R90 numeric expectations. Receipt fixtures now provide a separate explicit source transaction identity—the old format did not carry one. Missing-identity legacy events are held, not silently assigned identities or counted from prose.

| Path | Bounded change |
|---|---|
| `src/lib/engine/ledgerIntegrity.ts` | Pure scoped identity partitioner and stable property-order-independent snapshot signature. Identical records count once; conflicting versions all held, no first/last-writer approval/amount selection. No mutation/deletion, DB/network/persistent store or secret use. |
| `claimLedger.ts` | Separate `transaction_ref?: string` for cash/bank stages. Requires nonempty source namespace and transaction ID (`SOURCE:ID`), ≤256 chars, no control characters; trim outer whitespace but retain source case/punctuation. Deduplicate `(stage, transaction_ref)` across event IDs within the caller's scoped review. Claim/amount conflicts hold all versions; conflicting event-ID versions poison affected receipt references rather than being laundered with a new ID. Unknown stages rejected. Existing decision/proof/recorder/state/amount caps preserved. |
| `ledger.ts` | `partitionLedgerSnapshots` groups by existing `entry_id` inside supplied workspace snapshot. Exact repeats counted once in all summary categories including costs/counters; conflicting/missing IDs excluded and surfaced as summary `integrity` diagnostics. No new economic-ID field or DB serialization contract. |
| `ledgerStages.ts` | Lifecycle cash/potential and Rand-found computations use the same snapshot partition, so duplicate amounts do not reappear in adjacent cards after the summary fix. |
| `types.ts` | Additive optional summary integrity result only, preserving existing callers/mocks; not a persisted schema/migration. |
| `ManagerWorkspace.tsx` | Explicit transaction-reference field for receipt/bank stages; rejected/legacy record reasons visible; original browser records retained, no automatic backfill. Accepted-step table includes source reference. Governance snapshot includes rejected events as well as accepted events/totals. |
| `SavingsLedgerView.tsx` | Shows repeated/held snapshot diagnostic counts while retaining original rows. |
| `productRequirements.test.ts`, `claimLedger.test.ts` | Former TODOs become ordinary R200/R90 assertions; synthetic cash/bank test records explicitly include fictional source references. No money-stage or signoff assertion removed. |
| `ledgerIntegrity.test.ts` | Thirteen new scoped replay/snapshot/legacy/conflict/stage/cross-claim/nonmutation/property-order/sample regressions, including explicit test that different core entry IDs are **not** economically resolved by this patch. |

## Identity and compatibility boundaries

- **Not proof-text deduplication.** Equal amounts and identical proof descriptions with different source transaction identities remain separate receipts. Changing event ID/time/recorder/proof cannot rebook the same supplied reference. Keys remain case/punctuation-sensitive because source semantics are unapproved; no speculative case folding or identifier rewriting.
- Same reference across cash and bank stages can occur once in each stage; stages are not summed as realised benefit. Existing aggregate cash ≤ initiated and bank ≤ cash caps still apply. This is **not full receipt-to-bank line allocation, principal cap concurrency or reversal logic**. Partial allocations of a single source transaction need canonical reviewed allocation identities in future work, not inventing suffixes to evade this guard.
- References are **supplied**, not independently resolved or verified. A new source alias can still represent the same real transaction; changing `transaction_ref` can evade this local dedupe. This patch does not establish lawful collection, bank authenticity, Finance authority, actual cash or a trusted canonical identity service.
- Summary deduplication is by **existing entry ID**, not economic identity. Two different entry IDs with the same underlying receipt still need source reconciliation. A regression deliberately expects R180 for two distinct IDs to prevent pretending this unsolved case is fixed. No description/amount heuristic merges legitimate payments.
- Entire conflicting snapshots, including costs, are excluded from computed subsets. Such totals are **incomplete and require review**, not final financial statements or a way to omit liabilities. Summary consumers receive integrity diagnostics, the Savings view displays them, and original row lists remain. Other report/overview consumers still require complete finalisation/hold enforcement as part of the unimplemented report pipeline.
- Legacy browser cash/bank events without `transaction_ref` remain in existing storage/input and rejected-event output; they contribute no cash/bank amount until reviewed against original source records. No automatic reinterpretation, deletion or change to existing data is performed. A form submission that would create a conflict is refused before saving, rather than overwriting existing records. The replay partition holds conflicts when supplied together (e.g. imported/persisted snapshots).
- Sample helper now generates **explicit fictional** references, never claimed actual bank proof. User decisions still are not overwritten by sample steps. No raw identifier, original bytes, existing SQL/sample fixture file or inherited licence removed.
- Calculations remain current number/ZAR replay arithmetic; no claim of canonical BIGINT money, decimal-rate/tax/FX precision, refunds, concurrent transaction safety or database isolation. Existing boolean signoff gates are preserved, not certified as complete authenticated two-person approval. Fees/booking factors unchanged; sample rules are not agreed insurer terms.

**P5-G01 remains PARTIAL**, despite zero TODOs in the final unit run. P5-G02–G06, P6 purpose/subject controls, P7 threats, rights/native/held components, ADR/schema review, real evidence/court/Finance/insurer acceptance and release gates remain. No autonomous payment/repudiation/beneficiary change/contact/demand/portal submission/filing is added.

## Reproducible evidence

### RED, focused and full regression

1. Removed TODO annotations and added explicit fictional receipt identity to the requirements fixture. Ran `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test src/lib/engine/productRequirements.test.ts` before runtime fix — **exit 1**, **10 pass / 2 fail / 0 TODO**: R400≠R200 and R180≠R90. Preserved full RED log/hash in [evidence](ledger-replay-evidence.json).
2. Initial targeted requirements+claim replay after runtime fix — **exit 0**, 24 pass. Added conflict/legacy/lifecycle tests, explicit namespace guard and conflicting-ID receipt-poison guard, then reran final focused and complete regression on final code.
3. Final safe wrapper below — **exit 0**, **46 pass / 0 fail/skip/TODO**, across five files: thirteen new tests, twelve requirement regressions, twelve existing replay/KPI tests, three existing lifecycle tests and six persistence-inventory contracts.
4. `npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — final **exit 2 / BLOCKED**, transient `.cache/test-baseline-MaYucs`. Earlier `.cache/test-baseline-e9nRoh` was superseded after tightening namespace/conflict handling. Final unchanged Prompt4 runner capture embedded unaltered in the remediation evidence; older P5–P10 evidence stays historical.
5. Restored generated acceptance artifacts only: `git restore -- docs/acceptance/TEST_MAP.md docs/acceptance/report` — **exit 0** after fresh acceptance summary captured. Cache/build outputs ignored.

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {baselineEnvironment} from './scripts/run-test-baseline.mjs';
const scratch=fs.mkdtempSync('.cache/ledger-remediation-focused-');
const r=spawnSync(process.execPath,[
  'node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap',
  'src/lib/engine/ledgerIntegrity.test.ts','src/lib/engine/productRequirements.test.ts',
  'src/lib/engine/claimLedger.test.ts','src/lib/engine/ledgerStages.test.ts',
  'tests/ci-gates/persistence-readiness.spec.ts',
],{env:baselineEnvironment(scratch),encoding:'utf8'});
process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');
process.exitCode=r.status??1;
JS
```

Supported Node **24.13.0**, existing diagnostic dependencies, not clean/native install. Safe environment rules-only/stub/scratch, scheduler disabled, inherited provider credentials excluded, native/model paths absent. No external service/browser/private portal/data import executed.

| Final diagnostic | Exit | Result / boundary |
|---|---:|---|
| Typecheck | 0 | PASS |
| ESLint | 0 | 0 errors / 37 existing warnings |
| Licence scanner | 0 | 724 packages pattern-clean, not rights/legal acceptance |
| Provenance completeness | 0 | PASS; 28 open reviews |
| Strict provenance | 2 | BLOCKED |
| Scoped wording | 0 | 103 files, not legal/full-product/court approval |
| Default unit | 0 | **689 = 688 pass / 1 existing media skip / 0 TODO / 0 failures**, 126 files; still PARTIAL |
| Component helpers | 0 | 6 pass / 2 files; no rendering/browser proof |
| Software acceptance | 0 | 38 pass / 6 invariants; not actual insurer/Finance/legal/court signoff |
| Build | 0 | PASS with existing Vite warnings |
| Static lock | 0 | 44 unique IDs, not runtime acceptance |
| Default browser collection | 0 | 119 collected / **0 executed** |

New unit test brings root test files to **144**. New UI is typechecked/built but **not interactively/browser-tested** here. No fresh native install/audit, new dependency, SQL/parser/PostgreSQL/migration/connection/concurrency/restart/restore test, real data/secrets/provider/portal/held model/native runtime, bank/recovery action, production deploy/DNS, Notion lookup or merge. Prior 17 advisory records and 28 rights reviews and fourteen P0/seven P1 threats remain. Maps remain final hardening, not passed or removed.

## Current-source inventory and historical evidence

The live `persistence-readiness.json` source-review hash for `ManagerWorkspace.tsx` is updated with a `subsequent_source_reviews` record retaining old/new hashes and reason. Its caller-local browser persistence boundary and all DB01–DB12 unaccepted gates remain unchanged. **Historical** `prompt10-readiness-evidence.json`, P9 schema and all earlier captures are untouched; their source hashes/totals correctly describe older commits, not the new code. No claim that prior historical evidence hashes match modified runtime sources now.

## Final patch/evidence validation

`python3 /tmp/ct-ledger-remediation-validate.py` — **exit 0**: 46 focused and final 689-unit totals, 126 default/144 root files, **136 diagnostic + 15 outcome hashes**, all 62 current inventory sources (61 unchanged; ManagerWorkspace explicitly re-reviewed with old/new hash), **19 protected backend/schema/programme/release/dependency/historical-evidence hashes unchanged**, **87 local document links**, exact sixteen-file bounded runtime/UI/test/doc patch. No backend/schema/migration/dependency or generated acceptance-snapshot changes. `git diff --check` **exit 0**. Temporary local evidence validator, not a shipped runtime/database/legal acceptance check.

## Manual acceptance, rollback and next step

Manual follow-up: exercise the new field and rejection messages in browser; reload old source-reference-free events and verify source records remain available, held amounts are visible and no finalisation occurs; inspect duplicate/conflicting entries in summary/lifecycle/snapshot exports. Verify current dataset references against source namespaces/IDs through authorised human review. Do not manufacture new references or silently backfill from prose. Actual canonical alias/receipt-bank allocation/reversal/concurrent/approval/retention/court work remains gated and unimplemented.

Rollback: reviewed revert of this bounded commit on the same branch. New `transaction_ref` fields are additive and original browser/source inputs retained; a code rollback must preserve them and must **not** be treated as permission to restore unsafe duplicate cash credit. If any approved downstream use ever occurs, reconcile changed recognised amounts, duplicate/held entries and all exported statements before reverting. No production data was changed here; no DB down migration or external-effect reversal exists.

Next: actual review/remediation of proposed architecture/data model before production Prompt10 repository/migration implementation. Do not label this narrow existing-product fix as schema approval, completed PostgreSQL, closed P5-G01, full-report/court implementation or shipment acceptance. All required product features remain in scope.

## Subsequent exact-cent replay guard

The later [exact-cent local review-ledger increment](LEDGER-EXACT-CENTS.md) supersedes the numeric/ZAR arithmetic limitation above only for `claimLedger.ts` replay and monthly stage rollups: exact internal cents, strict event/ceiling boundaries and public numeric range/roundtrip holds. Public/persisted payloads remain numeric ZAR; no canonical DB money, other-ledger/ROI remediation, approval authority, migration, settlement or production acceptance is implied.

## Subsequent scan-form parity and file-switch guard

The later [scan review-ledger form increment](REVIEW-LEDGER-FORM.md) adds the missing explicit source-reference entry/display to the scan panel (the manager screen already had it), without weakening shared replay requirements. File-name changes reload decisions/events together and clear unsaved drafts through a keyed child. No automatic legacy-reference backfill, content/tenant identity, concurrent storage, source authentication or production approval is implied.

# Existing workspace evidence reference safety

**Bounded engineering PASS; shipment BLOCKED.** Prepared 2026-11-29 UTC (session date) against parent `d7ea0f21f38b62c693e82ddd7f8f3ce83c99c86e`, fixed branch `arena/d4ca1e25-claim-trace`. Raw diagnostic host timestamps report 2026-12-05; preserved verbatim, not used as independent calendar proof. This is existing API hardening, not approval to implement Prompt 10 or the proposed architecture/schema.

## Changes and compatibility

- New evidence requires a prefixed full 64-hex SHA-256 string and membership in the shared classification Set. Inherited-property names are rejected. Uppercase class/hash input remains accepted; classes are normalised. Caller classification (including `verified_fact`) is not an authenticated finding. The API checks syntax, not content bytes.
- Evidence links must reference usable same-tenant/same-claim evidence and an actual claim indicator when supplied. Exact tuple retry, including a fresh key after local JSON reload, returns the original link without another row/audit; first link writes an audit event. Cross-claim reuse requires a separately reviewed workflow, not this endpoint.
- Assessment requires full evidence access. Repeated links/annotations contribute at most once; repeated document IDs count once; recency capped at 100. Property-name sources cannot yield NaN. No hash-presence provenance points: `provenance=0`, `provenance_basis=not_verified_no_points_awarded`. Method `workspace_metadata_heuristic_v2` explicitly reports hash/content verification false, source authentication false, no automatic adverse action and human review required.
- Direct claim decisions, adverse proposals and appeal outcomes validate a unique bounded list of at most 256 same-claim usable evidence IDs. Omission is compatible with an empty list; explicit null is invalid. Empty citations are still allowed: this does not require originals or sufficient proof. Fresh approval rechecks pending proposal citations; unusable legacy citations return 409 without changing the decision. Completed action retries retain original review semantics.
- Decision/proposal/approval audit retains citations. Appeal decision stores them, and fresh-key/reloaded exact retry compares ordered citations along with the original reviewer/outcome/reason. Changed citations cannot overwrite a completed review.
- Existing malformed evidence remains readable, not automatically repaired/deleted. New links/assessments and fresh approvals refuse unusable references. No historical score backfill or claim that old scores are valid.
- Existing workspace and compliance positive fixtures now use full hashes, a real indicator and real same-claim appeal evidence. Compliance explicitly tests truncated-hash rejection. No denial/audit assertions were removed.

## Verification and exact commands

All HTTP/temp-JSON examples use synthetic signed subjects. No live insurer/provider data, model/bank/portal execution or browser interactions. The 18 new regressions are in [workspaceEvidenceSafety.test.ts](../../server/workspaceEvidenceSafety.test.ts).

Initial authoring RED: 13 tests, **0 pass / 13 fail**, exit 1. First patch GREEN: 13/13. Expanded final focused: **140/140 pass**, zero fail/skip/TODO, exit 0. Embedded raw logs, hashes and final baseline capture: [workspace-evidence-evidence.json](workspace-evidence-evidence.json).

Final focused command (heredoc body executed under Node 24):

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs'; import {spawnSync} from 'node:child_process'; import {baselineEnvironment} from './scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap','server/workspaceEvidenceSafety.test.ts','server/claimPaymentSafety.test.ts','server/workedExampleSafety.test.ts','server/workspaceReviewSafety.test.ts','server/workspaceReplaySafety.test.ts','server/workspaceApi.test.ts','server/workspacePersistence.test.ts','server/productStateContract.test.ts','server/signedInScope.test.ts','server/v1bEndpoints.test.ts','server/threatModel.test.ts','tests/ci-gates/persistence-readiness.spec.ts','tests/ci-gates/compliance.spec.ts'],{env:baselineEnvironment(fs.mkdtempSync('.cache/workspace-evidence-focused-')),encoding:'utf8'});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
JS
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

Initial RED used the same wrapper, only `server/workspaceEvidenceSafety.test.ts` and scratch prefix `.cache/workspace-evidence-red-`, before runtime changes and five further tests. It is historical failure proof, not a claim the expanded tests were all authored RED.

First full baseline `.cache/test-baseline-Isrrzm` exited 1: 789 pass / 2 fail / 1 skip. Both failures were older compliance positive fixtures using `sha256:abcd1234`; corrected fixtures and added explicit short-hash rejection, then reran focused and full diagnostics.

Final `.cache/test-baseline-iRGuOR`: **exit 2 / BLOCKED**, not release approval:

| Gate | Result |
|---|---|
| Unit | 792 total: 791 pass, 0 fail, 1 existing media/runtime skip, 0 TODO |
| Component helpers | 6 pass |
| Synthetic acceptance | 38 pass, 6 software invariants |
| Typecheck / ESLint / build | PASS; 37 existing lint warnings |
| Licence pattern / provenance completeness / wording / static lock | PASS, not rights/runtime approval |
| Strict provenance | BLOCKED, exit 2; 28 open reviews |
| Browser | 119 collected, **0 executed** |

Generated acceptance report churn was restored. [Persistence inventory](persistence-readiness.json) appends parent old/new workspace source hashes and relocates its existing finish-hook risk anchor. All 12 DB acceptance requirements stay NOT_ACCEPTED. Protected programme, release guard, dependencies/lock, original evidence store, architecture/schema and previous evidence captures remain unchanged.

## Remaining risks and required work

The retained score still trusts caller source/class labels and document counts; legacy numeric fields named `source_reliability` and `corroboration` are metadata heuristics, **not independent corroboration, proof weight or fraud truth**. No source/document-byte binding, original verification, immutable custody, expert opinion, legal admissibility or report/court acceptance is supplied. Claim-level score remains the last assessed item, not an accepted case aggregation. Broader snapshot validation, future-dated metadata policy and source taxonomy remain open. Local audit is not tamper-proof evidence.

Shared global maps/unsigned scope and broader readers/agents/privacy/scheduler wiring remain unresolved; this does not establish independent UMA/Liberty planes. JSON finish-hook acknowledgment/disk window, no fsync or multiwriter transaction, real restart/concurrency/restore acceptance and production repository/migration work remain gated on actual architecture/data review. Existing payment/appeal lifecycle and full Finance maker-checker authority remain incomplete; P5-G01 PARTIAL. No threat or rights record closed. Previous native/media/provenance/legal/privacy/insurer/release holds remain; maps are last before shipment, not passed or dropped. Full product/every feature and manager/investigator/case-specific court submission requirements survive unchanged; no MVP or admissibility guarantee.

## Manual actions and rollback

Owner reviews this separate commit in PR 7; no merge performed. Require actual architecture/data-model review before production persistence implementation, authorised insurer/legal/Finance review and verified original/custody/report acceptance before shipment. No deployment, DNS, secret, claimant contact, payment/recovery demand or filing occurred.

Prefer a reviewed forward fix. Before reverting, stop writers and preserve/review an authorised snapshot plus citation/audit metadata; never run an older writer that drops appeal citations or expose the former abbreviated-hash/link behavior. A code rollback cannot undo decisions, verify evidence, repair legacy rows or justify destructive data reset. Do not execute migrations/reset/live repair under this engineering permission.

# Existing workspace evidence/document metadata binding

**Bounded fix PASS; shipment BLOCKED.** Prepared 2026-11-29 UTC (session date), parent `024fab718f30ecd7a0b7589303afe42b82fffade`, branch `arena/d4ca1e25-claim-trace`. Raw diagnostic host timestamps use 2026-12-05 and are preserved without asserting independent calendar proof. This follows [evidence-reference hardening](WORKSPACE-EVIDENCE-REMEDIATION.md); it is not architecture/data-model approval or Prompt 10 production implementation.

## Implemented boundary

Previously `/evidence` accepted arbitrary `document_id` values without resolving the document or comparing its claimed digest. A syntactically valid evidence hash could therefore accompany a missing, wrong-claim or conflicting document reference.

- When supplied, `document_id` must be a nonblank/control-free string of at most 256 characters. Null is not omission. Invalid shape returns 400.
- The reference must resolve to **exactly one** registration in the evidence claim's document array. Missing, other-claim, foreign-tenant or duplicate/ambiguous registrations return generic 422 `EVIDENCE_DOCUMENT_REVIEW_REQUIRED`, without disclosing the referenced record. No foreign-record search is performed.
- The registration must have full SHA-256 metadata matching the evidence's full claimed hash. Registered digest metadata may be bare or prefixed and case-insensitive; new evidence still requires a prefix. Missing/malformed/different registered digests are held. This compares metadata, not bytes.
- The shared existing usability guard now rechecks this binding for new evidence links/assessments and citations in direct decisions, adverse proposals, fresh pending approval and appeal outcomes. Stale legacy bindings are rejected (409 for assessment/link/persisted pending approval; 422 for new citations) without repairing/deleting history. Existing completed adverse-review retry semantics remain unchanged; HTTP same-key replay still returns the historical response snapshot, not current verification.
- New evidence audit retains the supplied document ID. Assessment adds `document_reference_check` as `not_supplied` or `same_claim_matching_claimed_digest`; hash/content verification and source authentication stay false, provenance stays zero. No metadata match earns new score points.
- Omission remains supported for metadata-only evidence; empty citations remain allowed under the earlier rules. No mandatory originals requirement is implied. Legacy records remain readable; no backfill, historical score repair or new schema/table/migration.

The ordinary workspace integration fixture now registers an actual same-claim document with a full claimed hash instead of asserting nonexistent `doc_01H`. Existing denial and audit checks remain.

## Reproducible verification

New [workspaceDocumentBinding.test.ts](../../server/workspaceDocumentBinding.test.ts): 12 signed synthetic local HTTP/temp-JSON cases. Initial authoring RED: **2 pass / 10 fail**, exit 1. Runtime patch GREEN: **12 pass**, exit 0. The two initial passes were valid/omitted-reference compatibility checks. Final focused suite **152 pass / 0 fail / 0 skip / 0 TODO**, exit 0. Its positive case also checks retained audit reference, reload, accepted citation and explicitly unverified assessment flags.

Exact focused command (initial RED/GREEN used the same wrapper with only `server/workspaceDocumentBinding.test.ts`; final command below includes regression suites):

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs'; import {spawnSync} from 'node:child_process'; import {baselineEnvironment} from './scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap','server/workspaceDocumentBinding.test.ts','server/workspaceEvidenceSafety.test.ts','server/claimPaymentSafety.test.ts','server/workedExampleSafety.test.ts','server/workspaceReviewSafety.test.ts','server/workspaceReplaySafety.test.ts','server/workspaceApi.test.ts','server/workspacePersistence.test.ts','server/productStateContract.test.ts','server/signedInScope.test.ts','server/v1bEndpoints.test.ts','server/threatModel.test.ts','tests/ci-gates/persistence-readiness.spec.ts','tests/ci-gates/compliance.spec.ts'],{env:baselineEnvironment(fs.mkdtempSync('.cache/document-binding-focused-')),encoding:'utf8'});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
JS
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

Execution used `/tmp/ct-document-binding-focused.mjs`, an equivalent wrapper taking that exact file list from argv; the wrapper text and commands are embedded in [durable evidence](workspace-document-binding-evidence.json). Synthetic roots are fresh, no inherited data paths or production service execution. Temp files are removed by the tests.

Final full diagnostic `.cache/test-baseline-cVhTLO`, **exit 2 / BLOCKED**:

| Gate | Actual result |
|---|---|
| Unit | 804 total = **803 pass, 0 fail, 1 existing media/runtime skip**, 0 TODO |
| Component helpers | 6 pass |
| Synthetic acceptance | 38 pass; 6 software invariants |
| Typecheck / ESLint / build | PASS; 37 existing lint warnings |
| Licence pattern / provenance completeness / wording / static lock | PASS, not rights/runtime clearance |
| Strict provenance | BLOCKED, exit 2, 28 open reviews |
| Browser | 119 collected, **0 executed** |

Generated acceptance report churn restored. Current [persistence inventory](persistence-readiness.json) appends parent old/new source hashes and relocates its existing finish-hook risk line; all 12 DB01–DB12 acceptance requirements remain NOT_ACCEPTED. Protected programme/release guard, dependencies/lock, original-content store, architecture/schema, earlier regressions and previous evidence artifacts remain unchanged. Structured evidence captures exact commands/exits, raw logs and source/outcome/protected hashes. No browser/manual insurer acceptance performed.

## Explicit limits and required follow-up

A matching hash entered twice by a caller does not prove possession, content authenticity, actual document origin, independent corroboration, expert reliability, custody or admissibility. This change does not bind workspace references to the separate evidence-originals store or validate its bytes. Document registration/initial claim document payload validation, caller-chosen initial IDs, source authenticity, storage-reference controls, full snapshot validation and accepted document lifecycle remain required work; this patch does not endorse those paths as production-safe. No global document-ID uniqueness or cross-insurer sharing is established. Ambiguous same-claim IDs are held, not repaired.

The metadata heuristic still trusts caller labels and document counts. It is not proof weight or fraud truth; case-level aggregation and legacy score remediation remain open. Wider shared-map/unsigned object scope, readers/agents/privacy/scheduler wiring and independently isolated UMA/Liberty planes remain unresolved. Local audit is not tamper-proof custody. Response-finish/disk acknowledgment window, fsync/transactions, independent-worker concurrency, real restart/restore, canonical repositories and migrations remain unaccepted and gated on actual architecture/data review.

Full Finance two-person authority, complete payment/appeal/reversal lifecycle, canonical reports/originals and case-specific court submission remain required/incomplete; P5-G01 stays PARTIAL and no threat/rights record is closed. Previous native/media/provenance/privacy/legal/insurer/release holds remain. Full product/every feature, manager/investigator reporting and six-month paid-claims evaluation followed by six-month live pilot remain the delivery contract, not an MVP. Maps remain last before shipment, neither passed nor dropped.

## Manual actions and rollback

Owner reviews the separate commit in PR 7; no merge performed. Actual architecture/data-design review is needed before Prompt 10 production implementation. Require exact insurer/environment/purpose processing authority and completed privacy/Finance/legal/release controls before real data or shipment. No live import, secret/provider/bank/portal use, claimant action, recovery demand, filing, deploy or DNS change occurred.

Prefer a reviewed forward fix. Stop writers and preserve/review authorised snapshots and audit/citation metadata before rollback. Do not re-enable an older writer that ignores new checks or strips retained citations. Reverting code does not repair document registrations, verify content or undo decisions; no destructive reset, migration or automatic history repair is authorised.

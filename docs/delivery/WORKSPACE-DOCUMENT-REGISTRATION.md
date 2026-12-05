# Existing workspace document registration safety

**Bounded engineering PASS; shipment BLOCKED.** Prepared 2026-11-29 UTC (session date), against parent `5807b51f978199422772b8162c441ab9e7e8198c` on `arena/d4ca1e25-claim-trace`. Raw diagnostic host timestamps report 2026-12-05; retained verbatim, not independent calendar proof. This follows [document-binding checks](WORKSPACE-DOCUMENT-BINDING.md). No architecture/data-model approval or Prompt 10 production implementation is inferred.

## Implemented changes

The initial claim route previously spread caller document objects over a generated ID. It accepted malformed batches, arbitrary stored fields, caller IDs and unverified `uploaded_by`. Append also accepted coerced types and arbitrary hash/storage metadata. Rejected writes could refresh the clock through the shared claim getter before validation.

- Shared metadata validation now covers initial claim documents and append registrations. `document_type` is a nonblank, control-free string of at most 256 characters. Optional `storage_reference` has the same technical bound; it remains an opaque caller reference, not dereferenced or authenticated.
- Optional `sha256_hash` must be a full 64-hex digest, bare or prefixed, case-insensitive. Absence is supported; explicit null/malformed types are invalid. Original supplied spelling is retained; this patch does not normalise every downstream hash consumer.
- Supplied `document_id` is rejected rather than allowed to override a server-issued reference. New records are constructed from an explicit field projection; arbitrary fields cannot become persisted tenancy/authenticity metadata.
- Existing `uploaded_by` records the authenticated/session registration actor, ignoring a body-supplied actor on both routes. This proves neither actual upload of bytes nor real-world identity/mandate. Initial registration is covered by the existing `claim.created` audit, append by existing actor-bound `claim.document_added`.
- The entire initial batch is validated before claim/document insertion. Omission means an empty list; null/non-arrays/malformed entries fail 400 without partial claim creation. At most 256 registrations are accepted initially; append at capacity returns 409 without eviction/deletion. This is a conservative technical hold, **not an accepted insurer dossier-size policy**; larger-dossier handling remains required review/work, not silently excluded from the full product.
- Append checks existing document-array structure, bounded IDs/types and duplicate IDs before mutation. Malformed/ambiguous registries and generated-ID collision return 409 for review. It does not repair legacy records or claim full snapshot validation. Existing malformed optional hashes/storage metadata are not automatically rewritten.
- Append defers clock refresh until after input/registry/collision checks succeed. Rejected registration leaves claim state, documents and success audit unchanged, including an overdue clock. Successful document completion still starts the existing clock once; subsequent accepted registration does not reset it. Other routes retain their previous refresh semantics.

There is no original-content upload, storage fetch, source authentication, custody attestation, legal conclusion or extra score point. Existing same-key response replay remains a historic response snapshot, not fresh verification. New keys still register distinct documents: no semantic duplicate-original or cross-process idempotency claim.

## Regression and compatibility evidence

New [workspaceDocumentRegistration.test.ts](../../server/workspaceDocumentRegistration.test.ts): initial 14 signed synthetic local HTTP/temp-JSON cases, **2 pass / 12 fail**, exit 1. After patch: **14 pass**, exit 0. Added one generated-ID collision case after that authoring run: **15 new cases total**, not all authored RED. Final focused **168 pass, 0 fail/skip/TODO**, exit 0.

Existing workspace and death-corroboration positive fixtures now use full claimed hashes instead of abbreviated/nonhex placeholders. The prior binding test deliberately persists malformed historical digest metadata into a temporary snapshot before reload; new registration no longer has to accept invalid metadata to exercise the legacy guard. No denial/clock/corroboration assertions were removed.

Exact final focused invocation used the following wrapper, saved as `/tmp/ct-document-registration-focused.mjs` (retained scratch prefix is only a directory label):

```js
import fs from 'node:fs'; import {spawnSync} from 'node:child_process'; import {baselineEnvironment} from '/home/user/claim-trace/scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap',...process.argv.slice(2)],{cwd:'/home/user/claim-trace',env:baselineEnvironment(fs.mkdtempSync('.cache/document-binding-focused-')),encoding:'utf8'});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
```

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-document-registration-focused.mjs server/workspaceDocumentRegistration.test.ts server/workspaceDocumentBinding.test.ts server/workspaceEvidenceSafety.test.ts server/claimPaymentSafety.test.ts server/workedExampleSafety.test.ts server/workspaceReviewSafety.test.ts server/workspaceReplaySafety.test.ts server/workspaceApi.test.ts server/workspacePersistence.test.ts server/productStateContract.test.ts server/signedInScope.test.ts server/v1bEndpoints.test.ts server/deathCorroborationApi.test.ts server/threatModel.test.ts tests/ci-gates/persistence-readiness.spec.ts tests/ci-gates/compliance.spec.ts
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

Initial RED/GREEN used the same wrapper with only `server/workspaceDocumentRegistration.test.ts`, before the fifteenth case and fixture updates. Recreate the wrapper from the embedded text rather than relying on `/tmp` persistence. [Durable evidence](workspace-document-registration-evidence.json) embeds RED, initial GREEN, final focused TAP, baseline logs, exact commands/exits and hashes.

Final `.cache/test-baseline-HwiV61`, **exit 2 / BLOCKED**:

| Check | Actual outcome |
|---|---|
| Unit | 819 total: **818 pass, 0 fail, 1 existing media/runtime skip**, 0 TODO |
| Component helpers | 6 pass |
| Synthetic acceptance | 38 pass, 6 software invariants |
| Typecheck / ESLint / build | PASS, 37 existing lint warnings |
| Licence pattern / provenance completeness / wording / static lock | PASS, not rights/native/runtime clearance |
| Strict provenance | BLOCKED, exit 2; 28 open reviews |
| Browser | 119 collected, **0 executed** |

Generated acceptance report churn restored. The current [persistence inventory](persistence-readiness.json) appends old/new parent workspace hashes and relocates its existing finish-hook risk anchor. All 12 DB requirements stay NOT_ACCEPTED. Protected programme, release guard, dependencies/lock, original-content store, architecture/schema and previous evidence artifacts remain unchanged. No browser/manual insurer acceptance was performed.

## Remaining work and limits

Registration is metadata, not verified originals, lawful collection, actual content possession, independent corroboration, custody or court admissibility. Binding to the separate evidence-originals store and verified bytes remains open. Source taxonomy, storage-reference authority/credential policy, real user mandates and original/document lifecycle remain incomplete. No global ID uniqueness, cross-insurer sharing or economic duplicate identity is established. Shared sequential ID/replay/snapshot behavior is not a transactional production identity service. Capacity and legacy holds need reviewed operator/larger-dossier workflows, not destructive reset or silent data loss.

Wider initial claim/required-document payload validation, whole-snapshot shape validation, shared-map/unsigned scope, reader/agent/privacy/scheduler isolation and actual independently isolated UMA/Liberty deployments remain open. The metadata strength heuristic and legacy/case-level score handling are not accepted proof weights. JSON response-finish/disk acknowledgment window, fsync/transactions, multiworker concurrency and real restart/restore acceptance remain unimplemented/unaccepted; architecture/data review is still required before production repositories/migrations.

P5-G01 remains PARTIAL; full Finance maker-checker authority and payment/reversal/appeal lifecycle remain incomplete. No threat or rights record closed. All previous native/media/provenance/privacy/legal/insurer/report/court/release holds remain. Full product/every feature, manager/investigator reports, case-specific court submission and six-month paid-claims evaluation followed by six-month live pilot remain required, not an MVP. Maps remain last before shipment, not passed or dropped.

## Manual actions and rollback

Owner reviews this separate commit in PR 7; no merge performed. Obtain actual architecture/data-model review before Prompt 10 production persistence, and exact insurer/environment/purpose processing authority plus Finance/legal/privacy/release controls before real data or shipment. No secret/provider/bank/portal use, live import, claimant contact, payment/recovery demand, filing, deployment or DNS change occurred.

Prefer reviewed forward remediation. Stop writers and preserve authorised snapshots, actor/citation/audit metadata before rollback. An older writer can reintroduce caller IDs, arbitrary fields or spoofed upload actors; do not silently expose it. Reverting code neither verifies originals nor reverses decisions or repairs retained legacy metadata. No destructive reset, live repair or migration is authorised.

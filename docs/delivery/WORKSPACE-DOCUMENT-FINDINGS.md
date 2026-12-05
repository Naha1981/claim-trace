# Existing document-findings input and claim-fact integrity

**Bounded engineering PASS; shipment BLOCKED.** Prepared 2026-11-29 UTC (session date), parent `17896c9601a1ac9323adf342a66d08024f2430f6`, fixed branch `arena/d4ca1e25-claim-trace`. Raw diagnostic host timestamps report 2026-12-05; preserved, not independent calendar proof. This is existing API hardening, not architecture/data-model approval or Prompt 10 production implementation.

## Discovery and implemented scope

There is a findings-generation endpoint, **not a completed-finding review workflow**. No review status, reviewer signoff or immutable review decision is invented here. That required human review/report workflow remains incomplete.

Previously callers could override claim date facts through nested spreads, submit signature facts for arbitrary claim IDs, and invoke this write endpoint using indicator-view access. Malformed nested fields could throw or produce meaningless comparisons; empty input could record a no-checks result. Repeated signature registrations inflated comparison counts, and historical signature conflicts unrelated to the target input could be attached to another claim.

Changes to `POST /claims/:claimId/document-findings`:

- Requires full `raise_indicator` capability. View-only executive/compliance/legal roles cannot generate persisted findings through their read permissions. Existing object/tenant authorization is preserved. Read/list policies elsewhere are unchanged.
- Defers clock refresh until input, retained facts, registry and check execution succeed. Rejected input/registry cases leave findings, registry and success audit unchanged, including an overdue clock. Successful runs retain existing clock-refresh behavior; they do not hold, decide or pay a claim.
- Requires at least one supported nonempty check input. Date/serial sections need bounded labels and actual check fields; supplied dates must be real `YYYY-MM-DD` dates. Nested metadata shape/type errors return 400 rather than coercion or partial result insertion.
- Date facts use the retained target claim's date of death and submitted timestamp. Caller-supplied `claim_id`, `claim_date_of_death` or `claim_submitted_at` cannot overwrite these. Missing/unusable retained facts needed for the comparison return 409 instead of creating a conflict against an empty claim date.
- New signature facts must have full SHA-256 metadata, bounded claim/doctor identifiers, optional bounded name, at most 256 unique tuples, and must describe the target claim. Wrong-claim references return generic 422 without lookup/disclosure of the referenced record. Stored signature facts are projected and hash-normalised; arbitrary extra fields are not retained.
- Cross-claim signature comparison uses same-tenant registry entries with valid existing claim parents. Only hashes in the **current request** participate. Exact claim/doctor/digest tuples are deduplicated before comparison, including across repeated prior registrations, so repeated runs do not increase the comparison count. This is not evidence of independent sources or genuine signatures.
- Malformed same-tenant registry signatures/parent references/perceptual metadata hold a new run with generic 409, without deleting/repairing history. Whole-snapshot validation and a reviewed operator reconciliation workflow remain open.
- Statement balances/transactions must be signed safe integer cents. Lists are bounded at 4,096 transactions; running arithmetic and stated-minus-computed difference must remain safe integers. Negative debit/balance values remain supported. No statement authenticity, bank reconciliation or cash recognition is supplied.
- RGBA input requires positive safe integer dimensions, at most 65,536 pixels, exact buffer length and integer bytes 0–255 before the engine allocates its grayscale buffer. PDF input requires canonical base64, a `%PDF-` header and at most 1 MiB decoded bytes. Neither is complete parsing, sandbox/security assurance or source verification. Existing HTTP body limits may be lower.
- New API findings are labelled `inference`, not `verified_fact`. Response method `caller_supplied_document_checks_v2` reports `content_hash_verified:false`, `source_authenticated:false`, `human_review_required:true`, `automatic_adverse_action:false` and an explicit limitation. The pure engine and its existing outputs for other callers are unchanged; old findings/classifications are not backfilled.

Technical input limits are defensive bounds, not accepted insurer dossier/media limits. Supported larger-file/statement processing, controlled batch workflows and operator holds remain required work, not silently excluded functionality. Fresh-key reruns still append another run/findings/registry entry; comparison deduplication does **not** provide semantic run idempotency or bounded lifetime registry size. Existing same-key HTTP replay is a historical response snapshot, not current verification.

The old API fixture now registers each claim's full signature digest through that claim's own route before testing a cross-claim lead. Perceptual/PDF/date/serial/statement, neutral wording, audit and tenant-denial assertions remain intact.

## Verification and exact commands

New [workspaceDocumentFindingsSafety.test.ts](../../server/workspaceDocumentFindingsSafety.test.ts): initial 14 signed synthetic local HTTP/temp-JSON cases, **1 pass / 13 fail**, exit 1. Patched initial set: **14 pass**, exit 0. Expanded to **16 new cases**, adding unrelated-signature-context and cross-tenant checks; these two are not claimed authored RED. Final invalid multi-section case also checks an overdue clock remains untouched.

Final focused **209 pass, 0 fail/skip/TODO**, exit 0. Wrapper saved as `/tmp/ct-document-findings-focused.mjs`:

```js
import fs from 'node:fs'; import {spawnSync} from 'node:child_process'; import {baselineEnvironment} from '/home/user/claim-trace/scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap',...process.argv.slice(2)],{cwd:'/home/user/claim-trace',env:baselineEnvironment(fs.mkdtempSync('.cache/document-binding-focused-')),encoding:'utf8'});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
```

The retained scratch prefix is only a directory label. Recreate the wrapper from text if `/tmp` is absent. RED/GREEN used only `server/workspaceDocumentFindingsSafety.test.ts` before the two expansions/compatibility fixture change. Final commands:

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-document-findings-focused.mjs server/workspaceDocumentFindingsSafety.test.ts server/documentFindingsApi.test.ts src/lib/engine/docForensics.test.ts server/workspaceRequiredDocuments.test.ts server/pprClock.test.ts server/workspaceDocumentRegistration.test.ts server/workspaceDocumentBinding.test.ts server/workspaceEvidenceSafety.test.ts server/claimPaymentSafety.test.ts server/workedExampleSafety.test.ts server/workspaceReviewSafety.test.ts server/workspaceReplaySafety.test.ts server/workspaceApi.test.ts server/workspacePersistence.test.ts server/productStateContract.test.ts server/signedInScope.test.ts server/v1bEndpoints.test.ts server/deathCorroborationApi.test.ts server/threatModel.test.ts tests/ci-gates/persistence-readiness.spec.ts tests/ci-gates/compliance.spec.ts
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

Final `.cache/test-baseline-iwft9q`, **exit 2 / BLOCKED**:

| Check | Actual outcome |
|---|---|
| Unit | 848 total = **847 pass, 0 fail, 1 existing media/runtime skip**, 0 TODO |
| Component helpers | 6 pass |
| Synthetic acceptance | 38 pass, 6 software invariants |
| Typecheck / ESLint / build | PASS; 37 existing lint warnings |
| Licence pattern / provenance completeness / wording / static lock | PASS, not rights/native/runtime clearance |
| Strict provenance | BLOCKED, exit 2; 28 open reviews |
| Browser | 119 collected, **0 executed** |

[Durable evidence](workspace-document-findings-evidence.json) embeds RED/GREEN/final focused TAP, wrapper/commands, final baseline logs and hashes. Generated acceptance report churn restored. The current [persistence inventory](persistence-readiness.json) appends parent old/new workspace hashes; its existing finish-hook risk anchor is unchanged. No new persisted schema/table/migration; all DB01–DB12 remain NOT_ACCEPTED. Protected programme/release guard/dependencies/original-content store, pure forensic engine, clock helper/earlier requirements and previous evidence artifacts remain unchanged.

## Open requirements and safety limits

A caller can still assert document contents, hashes, doctor identities and labels. These are untrusted inputs, not authenticated originals, lawful collection, independently corroborated facts, verified identity, expert testimony, custody or court admissibility. There is no binding from this endpoint to registered document IDs or verified evidence-original bytes, no completed-review lifecycle, signed expert report or accepted case-level evidence aggregation. No-finding output means only that these limited checks produced no finding—not that a document is genuine, complete or safe. Similarity/hash/checksum/date/arithmetic leads need source review and innocent explanations.

Legacy findings/classes and registry entries remain retained, not automatically promoted, repaired or adopted. Global registry growth, semantic repeated-run behavior, broader malformed-snapshot validation, source/document authority, privacy/proportionality and source-method/version attestations remain open. Wider shared-map/unsigned scope, read/list/agent/privacy/scheduler policies and independently isolated UMA/Liberty planes remain unresolved. No blanket tenant-plane isolation or forensic robustness claim.

JSON response-finish/disk acknowledgment window, fsync/transactions, multiworker consistency, real restart/restore and production repositories/migrations remain gated on actual architecture/data-model review. Existing template/deadline rules remain unapproved/unvalidated insurer/legal policy. P5-G01 remains PARTIAL; full Finance maker-checker authority and complete payment/reversal/appeal lifecycle remain incomplete. No threat or rights record closed. Prior native/media/provenance/privacy/legal/insurer/report/court/release holds remain. Full product/every feature, manager/investigator and case-specific court submission, six-month retrospective then six-month live pilot remain required, not an MVP. Maps stay last before shipment, neither passed nor dropped.

## Manual actions and rollback

Owner reviews the separate commit in PR 7; no merge performed. Obtain actual architecture/data-model review before production persistence and exact insurer/environment/purpose processing authority plus method/source/Finance/legal/privacy/release acceptance before real data/shipment. No external model/native/portal/bank provider or secret use, live import, claimant contact, payment/recovery demand, filing, deployment or DNS change occurred. PDF/image checks here use synthetic JavaScript buffers only.

Prefer reviewed forward remediation. Stop writers and preserve authorised findings, registry, replay and audit snapshots before rollback or future reconciliation. Do not delete legacy registry entries, reset clocks, relabel old findings or activate an older writer silently. Code rollback cannot verify originals, undo decisions, establish admissibility or create missing human reviews. No destructive reset, live repair or migration is authorised.

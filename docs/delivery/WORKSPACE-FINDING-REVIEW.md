# Signed document-finding reviews and investigator panel

**Bounded full-stack addition PASS; shipment and merge readiness BLOCKED.** Prepared 2026-11-29 UTC (session date), parent `2cfb00db947f549bed6553ec048cd0a4c8d002c6`, fixed branch `arena/d4ca1e25-claim-trace`. Raw host/remote CI timestamps use 2026-12-05 and are preserved, not independent calendar proof. No architecture/data-model approval or production database implementation is inferred.

## Updated owner authorisation and merge decision

The owner now explicitly authorises creating PRs and merging them without requiring a non-developer code review. This supersedes earlier owner-only engineering merge instructions. The agent handles technical review/checks; it must not fabricate legal, insurer, Finance, rights, production-release or architecture/data-design approval. No guarantee of payment, commercial acceptance or South African insurance compliance is made.

Only PR 7 was open when inspected. Its parent-head CI [test job](https://github.com/Naha1981/claim-trace/actions/runs/47515382134/job/145659634800) concluded FAILURE; mock-data-generator succeeded and CodeRabbit was skipped. The job's unit-test step failed; browser checks were in progress on the initial inspection. Check annotations confirm an exit-1 failure but do not identify the failed assertion. Log download redirects to a host unavailable from this sandbox; no bypass or signed download URL is retained here. Root cause remains unknown, not presumed to be maps or fixed by these local passes. No merge command was issued against that red check. New-head CI must be checked separately after publication; local diagnostics do not erase the remote failure.

This merge permission does not authorise deployment/DNS, live data, unapproved schema/production repositories or external customer/financial actions. Earlier delivery log statements requiring owner code review are historical, superseded for engineering merges only.

## Implemented API and UI

Previously document findings could be generated but had no human-review workflow. This addition records a **human lead annotation**, not an adverse-action approval or authenticated finding.

- Signed session required for both new endpoints. GET `/claims/:claimId/document-finding-reviews` requires full `view_evidence`; POST `/claims/:claimId/document-findings/:findingId/review` requires full `raise_indicator`. Unsigned/sample role headers alone cannot use this workflow. Existing tenant/object checks remain. This does not establish genuine human mandate or wider subject/purpose/insurer-plane isolation.
- A finding must resolve uniquely on the target claim. Missing/wrong-claim references are not adopted; duplicate/malformed retained findings or history are held for reconciliation. New reviews require a supported outcome, nonblank reason up to 2,000 characters, explicit `acknowledged_unverified:true`, and optional bounded unique same-claim usable evidence citations.
- Outcomes: `needs_source_check`, `explained`, `escalate_for_review`. None approves/declines/holds/pays a claim, verifies a source, contacts a claimant or creates a recovery demand. Empty citations remain supported and are disclosed; no sufficiency/mandatory-originals claim.
- Review stores actor from the signed session, time, claim/tenant/finding IDs, ordered citations, an original finding snapshot, snapshot hash, `source_verified:false` and a local receipt digest. Caller-supplied reviewer/verification fields are ignored. Local hashes check consistency only; they are recomputable, not signatures, independent custody or trusted external attestations.
- One retained review per finding. Same actor/outcome/trimmed reason/citations/current source exact retry, including fresh key after JSON reload, returns the original receipt/time with one audit event. Different intent/actor/source is 409, not overwrite. This is not a completed versioned correction/second-review lifecycle; controlled amendments/reconciliation remain required work.
- Read history labels unreviewed, recorded or `source_changed`, retaining the original review/snapshot. A source change cannot silently rebind the old review. Malformed/tampered/orphaned/duplicate review history is held 409 without auto-repair/deletion. Citations are checked against current usable evidence on a fresh write; read history remains a historical record, not current evidence verification.
- Review read/write deliberately does not refresh clocks. Findings, claim status and money remain unchanged. Local `claim.document_finding_reviewed` audit links finding/snapshot/review/receipt IDs and citations. Existing same-key HTTP replay remains a historical response snapshot, not a current-source check.
- Additive optional `document_finding_reviews` in existing JSON claim objects; absent legacy collection reads unreviewed without mutation. No new production table/schema/migration. Technical 10,000-finding/review hold prevents unchecked collection shape; supported larger dossiers, pagination and reviewed operator/correction workflows remain incomplete, not excluded from the full product.

[DocumentFindingReviewsPanel.tsx](../../src/components/DocumentFindingReviewsPanel.tsx) is wired into the existing [investigator case view](../../src/components/InvestigatorView.tsx). It loads history using same-origin API requests, displays neutral finding text/innocent explanations/source-check guidance, collects outcome/reason/citations/acknowledgement, and shows retained reviewer/reason/time/original summary/hash. Changed source shows a reconciliation warning rather than an edit form. Permissions come from server `can_record_review`, not the role dropdown. Loading/error/no-findings states are distinct; untrusted text is React-escaped. A successful POST is reported separately from subsequent history reload. Case/role switching discards stale read results.

This is a bounded working UI/API path, **not** the complete insurer review/report/court feature or evidence acceptance. Browser interactions, keyboard/device behavior and real insurer users were not exercised here. Signed-in authorisation wiring, role provisioning and broader host/object scope remain acceptance work; unsigned demonstrations receive a sign-in requirement rather than a fake success.

## Exact verification

New server tests: initial **12 fail / 0 pass**, exit 1 against the missing endpoints. Patched initial 12 pass, exit 0. Expanded to **15 signed synthetic HTTP/temp-JSON cases**, adding unsigned denial, server-derived UI permission and orphan-history holds. New component tests: **5 pure-helper/static React rendering cases**, not browser interactions. Final focused **229 pass, 0 fail/skip/TODO**, exit 0.

Wrapper `/tmp/ct-finding-review-focused.mjs` (recreate from text if temporary files are absent):

```js
import fs from 'node:fs'; import {spawnSync} from 'node:child_process'; import {baselineEnvironment} from '/home/user/claim-trace/scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap',...process.argv.slice(2)],{cwd:'/home/user/claim-trace',env:baselineEnvironment(fs.mkdtempSync('.cache/document-binding-focused-')),encoding:'utf8'});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
```

RED/initial GREEN used only `server/workspaceFindingReview.test.ts`, before the three additional cases/UI tests. The retained scratch prefix is only a label. Final commands:

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-finding-review-focused.mjs server/workspaceFindingReview.test.ts src/components/DocumentFindingReviewsPanel.test.ts server/workspaceDocumentFindingsSafety.test.ts server/documentFindingsApi.test.ts src/lib/engine/docForensics.test.ts server/workspaceRequiredDocuments.test.ts server/pprClock.test.ts server/workspaceDocumentRegistration.test.ts server/workspaceDocumentBinding.test.ts server/workspaceEvidenceSafety.test.ts server/claimPaymentSafety.test.ts server/workedExampleSafety.test.ts server/workspaceReviewSafety.test.ts server/workspaceReplaySafety.test.ts server/workspaceApi.test.ts server/workspacePersistence.test.ts server/productStateContract.test.ts server/signedInScope.test.ts server/v1bEndpoints.test.ts server/deathCorroborationApi.test.ts server/threatModel.test.ts tests/ci-gates/persistence-readiness.spec.ts tests/ci-gates/compliance.spec.ts
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

Final `.cache/test-baseline-GZIOfb`, **exit 2 / BLOCKED**:

| Gate | Actual result |
|---|---|
| Unit | 863 total: **862 pass, 0 fail, 1 existing media/runtime skip**, 0 TODO |
| Component helpers/static render | 11 pass (includes 5 new tests) |
| Synthetic acceptance | 38 pass; 6 software invariants |
| Typecheck / ESLint / build | PASS; 37 existing lint warnings |
| Licence pattern / provenance completeness / wording / static lock | PASS, not rights/native/runtime approval |
| Strict provenance | BLOCKED, exit 2; 28 open reviews |
| Browser | 119 collected, **0 executed locally** |

[Durable evidence](workspace-finding-review-evidence.json) embeds raw RED/GREEN/focused TAP, wrapper/commands, final baseline logs, hashes and the parent CI check/annotation observation. Generated acceptance report churn restored. Current [persistence inventory](persistence-readiness.json) appends parent old/new API/investigator hashes, adds the panel as a new reviewed source (66 current hashes), and relocates the existing finish-hook risk anchor. All 12 DB requirements remain NOT_ACCEPTED. Prior evidence artifacts and protected programme/release guard/dependencies/original-content store/pure forensic engine/clock helper remain unchanged.

## Remaining acceptance and rollback

No original-document binding, forensic validation, actual reviewer mandate/delegation, separation-of-duty acceptance, versioned corrections, signed expert/counsel report, immutable external custody or court admissibility. A reason saying “explained” does not establish a legitimate claim, verified evidence or fraud finding. Full report/court workflow and case-level evidence aggregation remain required. Older generated findings/classes remain as recorded; this feature does not backfill or promote them. Historical source/citation changes need review, not silent repair.

Wider shared-map/unsigned/read/agent/privacy/scheduler isolation, independent UMA/Liberty planes, malformed whole-snapshot validation and lifetime storage remain open. JSON finish-hook acknowledgement/disk window, fsync/transaction, multiwriter concurrency, real restart/restore and canonical production repositories remain gated on actual architecture/data-model review. Existing document/deadline templates remain unapproved/unvalidated insurer/legal policy. P5-G01 PARTIAL; full Finance maker-checker authority and payment/reversal/appeal lifecycle remain incomplete. No threat/rights record closed. Existing native/media/provenance/privacy/legal/insurer/report/court/release holds remain. Full product/every feature, six-month paid-claims evaluation then six-month live pilot, and maps last before shipment remain required—not an MVP or admissibility/payment guarantee.

Engineering merge is authorised, but a known failing CI check was not overridden. Agent must investigate the remote failure/obtain green current-head evidence before merging; passing synthetic local checks alone does not clear it. External insurer/Finance/legal/architecture decisions require actual qualified authority, not owner code review. No deployment/DNS/live import/secrets/customer-bank/portal/model action, claimant communication/payment/recovery demand or filing was performed. No new workflow was manually dispatched; ordinary existing PR CI remains separate from local diagnostics.

Prefer reviewed forward correction. Preserve authorised finding/review/citation/audit/replay snapshots before rollback. Older writers must not drop review arrays or expose mutable/unbound annotations. Code rollback cannot remove a real review, undo decisions, verify originals or establish lawful deadlines. No destructive reset, migration, silent review deletion or live repair is authorised.

# Existing workspace required-document template integrity

**Bounded engineering PASS; shipment BLOCKED.** Prepared 2026-11-29 UTC (session date), parent `914ec7daaf73787e6456a6eeb769cb35b64891c6`, fixed branch `arena/d4ca1e25-claim-trace`. Raw diagnostic timestamps report 2026-12-05 and are retained, not independent calendar proof. This follows [document registration safety](WORKSPACE-DOCUMENT-REGISTRATION.md); it is not architecture/data-model approval, production persistence implementation or legal compliance certification.

## Defects and implemented boundary

The public claim route previously treated caller `required_documents` as a replacement. An empty list could vacuously start a clock without documents; malformed non-arrays silently fell back to defaults. The template lookup could return inherited object properties instead of an array. Omitted requirements shared the actual mutable template array across claims.

- Supplied requirements must now be a nonempty, unique array of at most 256 nonblank/control-free document-type strings, each at most 256 characters. Null, non-arrays, duplicate or malformed values return 400 before claim insertion. Omission remains supported.
- Supplied values are **additions** to the existing built-in template, not a replacement. The stable union starts with template entries and must fit the same 256-entry technical bound. No caller can erase the built-in baseline via this field. A bespoke override/removal workflow is not implemented or approved by this patch.
- Claim type used for template selection must be a bounded string; invalid types return 400 `INVALID_CLAIM_TYPE`. New claim types are stored trimmed/lowercase. Known template selection is case/outer-whitespace insensitive. Unknown names retain the existing `claim_form` fallback, not proof that this is the right policy for a real insurer/product.
- Template lookup uses own properties, so `constructor`, `__proto__` and `toString` cannot resolve inherited members. Each call returns an independent list. Newly created claims no longer share requirement arrays.
- The completeness helper rejects empty/malformed required sets instead of vacuous truth. It still compares document-type metadata only, not original content, document sufficiency or accepted evidence.
- Document append validates the persisted requirement shape and inclusion of the current built-in baseline **before** registering a document or refreshing the clock. Malformed/weakened legacy requirements return 409 `DOCUMENT_REQUIREMENTS_REVIEW_REQUIRED`; records are retained, not silently repaired or rewritten. This hold also applies to already-started legacy clocks; it does not correct their historical deadline.
- A valid full set starts the existing modeled clock once. Further valid registration/reload retains the original start/deadline and one start audit. Existing deadlines, pause/business-day constants, calendar and escalation calculations are unchanged.

The earlier registration positive fixture now supplies the funeral baseline plus its requested extra form before asserting a started clock. Its clock/audit/reload assertions remain; it no longer relies on replacing the baseline with a single form.

## Scope warning: not an accepted deadline policy

The built-in `funeral`/`death` and default lists were already present; retaining them is a consistency guard, **not a determination that those documents or the two-business-day modeled deadline are legally required or sufficient**. No authoritative legal/regulatory source or insurer product schedule was obtained. Caller-added requirements can still postpone the modeled start; authority to add requirements, necessity/proportionality, actual receipt/sufficiency, product-specific deadlines and exceptions remain unreviewed/unimplemented policy work. Do not use this patch to justify requesting unnecessary documents, delaying a lawful deadline or refusing a claim.

Technical 256-entry/256-character bounds are not an accepted insurer dossier policy. Larger/exception workflows and controlled requirement changes remain required work, not silently excluded from the full product. Existing started/legacy clocks and scheduler/read/report paths are not backfilled or reconciled here; they may still reflect earlier metadata. The module-exported configuration is not a versioned, signed insurer policy. No template approval, legal clock guarantee, adjudication or autonomous contact/payment action is supplied.

## Exact verification

New [workspaceRequiredDocuments.test.ts](../../server/workspaceRequiredDocuments.test.ts): 13 signed synthetic HTTP/temp-JSON and pure-helper cases. Initial authoring **1 pass / 12 fail**, exit 1; first patch **13 pass**, exit 0. Final assertions additionally check a specific invalid-claim-type error. Final focused **189 pass, 0 fail/skip/TODO**, exit 0, including the existing calendar/clock, registration, evidence, review, payment, replay and persistence gates.

The execution wrapper `/tmp/ct-required-documents-focused.mjs` contains:

```js
import fs from 'node:fs'; import {spawnSync} from 'node:child_process'; import {baselineEnvironment} from '/home/user/claim-trace/scripts/run-test-baseline.mjs';
const r=spawnSync(process.execPath,['node_modules/tsx/dist/cli.mjs','--test','--test-reporter=tap',...process.argv.slice(2)],{cwd:'/home/user/claim-trace',env:baselineEnvironment(fs.mkdtempSync('.cache/document-binding-focused-')),encoding:'utf8'});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
```

The retained scratch prefix is only a label. Recreate this wrapper from text if `/tmp` is absent. Initial RED/GREEN used only `server/workspaceRequiredDocuments.test.ts` with this same wrapper. Final commands:

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-required-documents-focused.mjs server/workspaceRequiredDocuments.test.ts server/pprClock.test.ts server/workspaceDocumentRegistration.test.ts server/workspaceDocumentBinding.test.ts server/workspaceEvidenceSafety.test.ts server/claimPaymentSafety.test.ts server/workedExampleSafety.test.ts server/workspaceReviewSafety.test.ts server/workspaceReplaySafety.test.ts server/workspaceApi.test.ts server/workspacePersistence.test.ts server/productStateContract.test.ts server/signedInScope.test.ts server/v1bEndpoints.test.ts server/deathCorroborationApi.test.ts server/threatModel.test.ts tests/ci-gates/persistence-readiness.spec.ts tests/ci-gates/compliance.spec.ts
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

Final `.cache/test-baseline-trutRO`, **exit 2 / BLOCKED**:

| Check | Actual result |
|---|---|
| Unit | 832 total: **831 pass, 0 fail, 1 existing media/runtime skip**, 0 TODO |
| Component helpers | 6 pass |
| Synthetic acceptance | 38 pass; 6 software invariants |
| Typecheck / ESLint / build | PASS; 37 existing lint warnings |
| Licence pattern / provenance completeness / wording / static lock | PASS, not rights/native/runtime approval |
| Strict provenance | BLOCKED, exit 2; 28 open reviews |
| Browser | 119 collected, **0 executed** |

An earlier full run `.cache/test-baseline-1oMhEP` had the same totals before the error-code refinement; the final run above is the capture for current inputs. No failed run or skipped suite is presented as a pass. [Durable evidence](workspace-required-documents-evidence.json) embeds RED/GREEN/final focused TAP, exact wrapper/commands, final baseline logs, hashes and holds. Generated acceptance report churn restored.

The current [persistence inventory](persistence-readiness.json) appends parent old/new hashes for workspace API and the previously omitted clock-template helper, now 65 current sources instead of 64. The helper is included in workspace source paths; the existing finish-hook risk anchor remains valid/unchanged. No new persisted field/table/schema/migration; DB01–DB12 remain NOT_ACCEPTED. Prior evidence captures and protected programme/release guard/dependencies/original-content store/architecture/schema remain unchanged.

## Remaining engineering, acceptance and rollback

Original-content-store binding, actual document authentication/custody, full input/snapshot validation, case-level score interpretation, shared-map/unsigned/read/agent/privacy/scheduler scope and independent UMA/Liberty data planes remain open. JSON finish-hook disk window, no fsync/transaction/multiworker guarantee, real restart/restore and canonical production repositories/migrations remain gated on actual architecture/data-model review. This is not database acceptance.

P5-G01 remains PARTIAL; actual Finance maker-checker mandate and complete payment/reversal/appeal lifecycle remain incomplete. No threat or rights review closed. Previous native/media/provenance/privacy/legal/insurer/report/court/release holds remain. Full product/every feature, manager/investigator reports, case-specific court submission and six-month paid-claims evaluation followed by six-month live pilot remain required, not an MVP. Maps stay last before shipment, not passed or dropped.

Owner reviews the separate commit in PR 7; no merge performed. Require actual architecture/data-model review before Prompt 10 implementation and exact insurer/environment/purpose processing authority plus policy/Finance/legal/privacy/release acceptance before real data/shipment. No live import, secret/provider/bank/portal use, claimant contact, payment/recovery demand, filing, deploy or DNS change occurred.

Prefer reviewed forward remediation. Preserve authorised snapshots, existing requirements, clock history and audits before rollback or a future policy transition. Do not reset clocks, replace legacy requirements or delete records as an automatic repair. An older writer can again erase baselines/share arrays; do not expose it silently. Code rollback cannot establish the correct legal deadline, undo decisions or verify originals. No migration/destructive reset/live repair is authorised.

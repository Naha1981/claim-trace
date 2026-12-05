# Prompt 8 — Architecture, all-feature reporting and court-deliverable verification

**Bounded design/contract-test outcome complete as a review candidate. ADR approval, target implementation, court/insurer acceptance and shipment: BLOCKED.** Prepared **2026-11-29 UTC**, parent `4ab307d83e3a4a491da0b2271a724b7059ba3bd3`, branch `arena/d4ca1e25-claim-trace`. Host timestamps labelled 2026-12-05 remain raw metadata, not the trusted session date.

## Owner scope and implementation gate

Latest owner instruction: **every feature must be built; not an MVP; full-stack production day-one claims-stage product for prevention/review and recovery; all features contribute to claims-manager/investigator final reports; include a court-ready submission document**. This strengthens the earlier six-month paid-claims evaluation → six-month live pilot / no deferred deliverables requirement. It does not invent missing insurer mappings, legal sources, case facts, signatures, court admissibility, commercial terms or live-data authority.

Prompt 8 explicitly says **do not implement until the ADR is reviewed**. This outcome therefore designs the complete architecture and testable report/court contracts, but does not refactor production code, run migrations, provision infrastructure, implement the target report engine or declare legal readiness. General encouragement is not approval of unseen proposed ADRs. The review gap is explicit, not hidden as completed implementation. All features remain required; missing/held capabilities block shipment, not silently reduced to MVP scope.

## Deliverables and source grounding

| File | Purpose |
|---|---|
| [TARGET_ARCHITECTURE.md](TARGET_ARCHITECTURE.md), [target-architecture.json](target-architecture.json) | Proposed modular monolith, 12 modules, 2 fully independent data-plane templates, constrained non-PII control plane, dedicated-vs-shared database decision, 10 data flows, 20 legacy-store dispositions, 34 feature/report contributions, 8 unexecuted migration/rollback stages |
| [ADR-003](../adr/ADR-003-production-modular-monolith.md) | Modular monolith with isolated workers, module/transaction/outbox boundaries; no premature microservices or reduced functionality |
| [ADR-004](../adr/ADR-004-dedicated-insurer-data-planes.md) | Dedicated database service/project per insurer plus independent app/config/object/keys/secrets/queue/backup/log/network/identities; ownership/RLS defence in depth, costs/operations/restore/scale and actual region/transfer unknowns |
| [ADR-005](../adr/ADR-005-report-and-court-evidence-pipeline.md), [REPORT_EVIDENCE_CONTRACT.md](REPORT_EVIDENCE_CONTRACT.md) | All-feature contribution/coverage ledger, immutable canonical reviewed snapshot, manager report, investigator dossier and counsel-reviewed case-specific court-submission document/bundle with evidence/custody/methods/financial/signature/disclosure gates |
| `SHIPMENT_ACCEPTANCE.md`, `shipment-requirements.json` | Existing six-month/day-one contract strengthened with no-MVP/full-product/all-features/report/court requirements; 34 dispositions required, no silent descoping; still unaccepted |
| `tests/ci-gates/architecture.spec.ts` | Six new design-completeness/authority-boundary tests, automatically in default unit glob; not runtime architecture or court-admissibility tests |
| [prompt8-evidence.json](prompt8-evidence.json) | Exact fresh diagnostic/RED/focused/acceptance evidence, outcome/input/reviewed-source/log hashes and protected files |
| `README.md`, `AUTONOMOUS_RUN.md` | Owner scope, current position, explicit proposed-ADR implementation gate and remaining holds |

Read the preserved programme; feature/store inventory; schemas; `server/{store,workspaceIsolation,durableApiState,durableMirror,historicalAuditJobs,enterpriseOperations,dataPaths,modelPolicy}.ts`; `src/lib/engine/legalPack.ts`; backup tool; existing ADRs and topology record; prior threat/privacy/requirements evidence. JSON references all feature/store source paths. Related source hashes are preserved in evidence; source comments/table headings claiming compliance/readiness are not independent acceptance. Existing legal-pack sample text/legal deadlines and blank signature blocks are **not** a court-ready signed case submission.

No runtime TS/TSX source, schema/SQL/migration, package/lock/workflow, source programme, protected release guard, original licence, customer data or infrastructure changed. No new dependency/native install, real-data/secret/account use, external legal/Notion/provider probe, AI/media/browser/portal runtime, filing/service/claimant contact, payment/recovery, DNS/deployment or merge. No authoritative court source, case, deponent/expert/counsel signature or insurer approval supplied. Region/resource/transfer/fee/volume/SLO/RPO/RTO/cost values remain unverified; no cloud price or capability fabricated.

## What is specified, not implemented

- Dedicated independent UMA/Liberty app, workers/config, database service/project, encrypted objects, keys, secrets, queue, logs, backup, network and service identities. Every resource identifier and actual region/transfer acceptance stays null; no provisioning occurred.
- Modular ownership and scoped transaction/outbox/job contracts. Current mixed stores are not declared canonical; no fallback-to-files live architecture or financial repricing/migration. Every future tenant-owned table needs explicit insurer/audit ownership and tested database constraints/roles/RLS beyond frontend filters. Shared DB/service split not authorised.
- All 34 feature capabilities required and mapped to manager/investigator report contributions. Evidence-producing features contribute reviewed propositions/leads; control/backup/MFA/navigation/operations features contribute scoped attestations, not guilt. Per-case not-applicable needs reason/authority and cannot hide an unbuilt feature.
- Case/forum-specific court document/bundle requires actual originals/authority/custody, source/fact/allegation/inference/hypothesis separation, contradictory/exculpatory material and representations, methods/versions/limits/reproducibility, unique financial reconciliation, correct annexure/pagination/redaction/disclosure and actual required human/deponent/expert/counsel signatures. Missing/tampered/unapproved/unsigned material cannot finalise. **No automatic filing or admissibility guarantee.** Counsel must supply exact applicable sources/templates/procedure; no legal interpretation invented.
- Eight stages have entry/exit proof, rollback and null approval/executed false. Review precedes schema, synthetic infrastructure, reconciliation, all-feature/report/court acceptance and independently authorised historic/live stages. Detailed canonical schema/ERD/indexes are Prompt 9 design, not started here.

## Exact tests and fresh results

Supported **Node 24.13.0**, not default Node 22. Full/final-focused children use unchanged allowlisted `baselineEnvironment`: synthetic/rules-only/stub, scratch storage, scheduler off and absent FFmpeg/model; no inherited provider secrets. Existing diagnostic node_modules used, not a fresh clean/native install.

### Authoring/focused checks

1. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/architecture.spec.ts` before design/source flags existed: **exit 1**, 6 tests / 6 failures (5 missing architecture JSON; full-product shipment flag undefined). Expected authoring RED; log summary/hash preserved.
2. Same command after design: **exit 0**, **6 pass / 0 fail/skip/TODO**.
3. Final allowlisted focused wrapper below: **exit 0**, **9 pass / 0 fail/skip/TODO**: six new design tests plus three previous threat/shipment contract regressions against strengthened shipment data. Full TAP/hash in evidence.

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { baselineEnvironment } from './scripts/run-test-baseline.mjs';
const scratch = fs.mkdtempSync('.cache/prompt8-focused-');
const r = spawnSync(process.execPath, [
  'node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap',
  'tests/ci-gates/architecture.spec.ts', 'tests/ci-gates/threat-model.spec.ts',
], { env: baselineEnvironment(scratch), encoding: 'utf8' });
process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
process.exitCode = r.status ?? 1;
JS
```

These tests assert design completeness, source existence, all-feature mapping and false/null approval/authority boundaries—not actual independent environments, a functioning report renderer, all-feature runtime or court acceptance. No old failure removed or weakened.

### Fresh safe diagnostic capture

`npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — **exit 2 / BLOCKED**, 12 captured checks, raw directory `.cache/test-baseline-tccz3G` (transient). Runner is unchanged Prompt 4 tooling; original `prompt: 4` raw report is embedded **unaltered** as `diagnostic_capture` in the Prompt 8 evidence wrapper. Historical P3–P7 reports are snapshots, not overwritten/relabelled.

| Check | Exit | Fresh result / limitation |
|---|---:|---|
| Typecheck | 0 | PASS |
| ESLint | 0 | 0 errors / 37 existing warnings |
| Licence-pattern check | 0 | 724 packages clean under scanner, not rights clearance |
| Provenance completeness | 0 | PASS / 28 open reviews |
| Strict provenance | 2 | **BLOCKED** |
| Scoped UI wording check | 0 | 103 files clean; not legal/template or whole-product wording approval |
| Unit (expanded exact command in JSON) | 0 | **658 = 655 pass / 1 skip / 2 TODO / 0 ordinary failures**, 123 files; PARTIAL |
| Component helper subset | 0 | 6 pass / 2 files, not browser rendering |
| Software acceptance harness | 0 | 38 pass / 6 invariants; overlaps unit, not insurer/legal/court or original 50-item human signoff |
| Build | 0 | PASS with existing Vite chunk/mixed-import/config-loader warnings |
| Static lock IDs | 0 | 44 unique IDs present, not runtime gates |
| Default Playwright collection | 0 | 119 collected / **0 executed**; no device/flakiness/render proof |

The two P5 economic-dedup TODO assertions still actually fail; media-model conditional remains skipped. P7 narrow privacy denial remains covered without pretending broader access closure. No gate/CI/skip policy weakened; unchanged runner remains PARTIAL/BLOCKED. No fresh native/audit/browser/enterprise/penetration/model/ASR/portal execution; 17 prior advisory package records and 28 rights reviews remain unresolved. Historical acceptance generated churn was restored after fresh summary capture into evidence. All generated caches/build artifacts remain ignored.

New architecture test adds one discovered root file: **141** total. Default unit includes it automatically. Association: all 34 capability/source/report requirements and 20 store dispositions, not proof those features contribute to real reports yet. Existing P4 map remains a historical snapshot, not silently refreshed as completed coverage.

### Final evidence/patch validation

`python3 /tmp/ct-p8-validate.py` — **exit 0**: checked 3 unapproved ADRs, 12 modules, 2 independent plane templates/12 resource categories, 10 flows, 20 store dispositions, 34 required feature/report contributions, 8 unexecuted stages, exact focused/unit totals, **94 local document links**, 141 root test files and **133 diagnostic + 12 outcome + 135 unchanged reviewed-source hashes**. Confirmed protected programme/release/lock unchanged, reviewed source/schema unchanged against parent, exact thirteen-file design/test patch and restored acceptance churn. `git diff --check` **exit 0**. Temporary local assertion script, not another shipped runtime/test suite.

## Acceptance, rollback and continuation

Manual steps: actual owners review ADR-003/004/005 and complete feature/report/court contract; confirm independent planes/authority/regions/provider contracts, canonical financial/state/ownership/migration rules, report evidence/counsel source/signature requirements, measured workload/cost/operation/restore plan and residual P4–P7 risks. No MVP/scope-cut exception inferred from missing components. Resolve held rights/native/model/browser integrations lawfully; map failures fixed last before shipment. Obtain independent exact insurer/environment/purpose and release permissions before historic input, and separate live-pilot approval after evaluation.

Rollback is a reviewed revert of this additive design/test/shipment-scope/log commit on the same fixed branch. No actual data/schema/configuration/runtime/financial state or external effect needs reversal. Do not reset history, delete existing schemas/data/licences, weaken the release policy or silently remove the owner's full-product/court requirement when revising a proposal. An alternative architecture requires explicit recorded decision and tests, not an implicit scope reduction.

Work stays in owner-review PR #7, separately committed, not merged. **Prompt 9 canonical data-model design is next, not started. Architecture remains proposed until actually reviewed; no architecture implementation/migration authorised by these test passes.** Court-ready case output remains a required future implemented-and-accepted ship deliverable, not a current generated document, legal opinion or promised court outcome.

# Prompt 5 — Requirements/domain verification and continuation record

**Bounded documentation/regression outcome: complete as a review candidate. Product/release and full requirements conformance: BLOCKED.** Prepared **2026-11-29 UTC**, parent `f13f9bf534d2d4dce7a6a2d2bb2a155ef358cf0b`, branch `arena/d4ca1e25-claim-trace`. The host labels raw run artifacts 2026-12-05; those timestamps are preserved as host metadata, not substituted for the trusted session date. No owner, insurer, Finance, legal or privacy acceptance has been fabricated.

## Scope and change inventory

The owner's subsequent “Continue building” authorised this bounded **documentation and tests** continuation after Prompt 4, not live feature work or waiver of its baseline/rights/release tasks. Maps remain the owner's final-step deferral, not passed. Prompt 6 and later are not started in this outcome.

| File | Purpose |
|---|---|
| [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md) | Source-grounded actors, two workflows, target data/authority boundaries, insurer-specific acceptance and non-goals |
| [DOMAIN_GLOSSARY.md](DOMAIN_GLOSSARY.md) | Distinct source/review/payment/appeal/recovery namespaces, evidence/consent/audit terminology, ten financial definitions/formulas and current-ledger compatibility |
| [insurer-requirements.json](insurer-requirements.json) | Documentation-only review contract: **2** independent unapproved profiles, **28** source concepts each, **17** TBD settings each, **13** acceptance criteria, **10** money/dedup definitions, **6** open decisions |
| `tests/ci-gates/product-requirements.spec.ts` | Four document-contract checks: no release/runtime authority, unmapped separate insurers, complete financial/source/acceptance references and unresolved gaps |
| `src/lib/engine/productRequirements.test.ts` | Twelve money tests: ten passing existing-behaviour regressions plus **two failing desired-contract TODO assertions** for P5-G01 |
| `server/productStateContract.test.ts` | Four synthetic in-process existing-state regressions: creation, reviewed reduction, held-claim appeal and undispatched instruction |
| [prompt5-evidence.json](prompt5-evidence.json) | Exact fresh diagnostic results/commands/input and log hashes, acceptance summary, focused TAP evidence, protected-source hashes; no cache dependency to read the outcome |
| `README.md`, `AUTONOMOUS_RUN.md` | Programme position/continuation and unchanged release holds |

No production TS/TSX source, runtime config, package manifest/lock, workflow, source programme, original licence, existing test assertion, customer record, deployment, DNS or release policy was changed. Tests use clearly marked synthetic names/amounts and local in-process HTTP only. The local test harness is not a user-facing server. No model/media/browser runtime or held portal component was run, and no new dependency/native installation was attempted.

### Source-grounding/manual inspection

Read `src/lib/engine/{ledger,ledgerStages,claimLedger,types,rules,sixMonthReview,insurerProfiles,consent,deathCorroboration,vault}.ts`, `src/lib/document-intelligence/ledgerBridge.ts`, `server/{savingsLedger,workspaceApi,recoveryApi,rbacMatrix}.ts` and adjacent tests/schema/inventory. Related existing source paths are recorded in the contract. The new glossary distinguishes expected acceptance from current behaviour instead of silently “fixing” several competing financial representations. Actual UMA/Liberty field names, mappings, products, policy clauses, dates, currencies, roles, fee terms and data-plane identifiers remain **TBD/null**, not mock-profile defaults.

No fresh external/Notion read, legal-source lookup, live import, authenticated bank evidence, real insurer workbook or human signoff was obtained for this step. The previous source inventory's evidence labels remain qualified, not independently reconfirmed here.

## Tests and exact evidence

Use Node **24.13.0**; the workspace default Node 22 is not the supported runtime. The diagnostic runner strips inherited application/provider secrets/configuration, forces synthetic/rules-only/stub mode and scratch storage, disables the scheduler, points FFmpeg/media weights to absent files, and only collects browser tests. It uses the existing diagnostic `node_modules`, **not a fresh clean/native install**.

### Authoring and focused checks

1. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/product-requirements.spec.ts` before the contract existed: **exit 1**, 4 failures for missing `insurer-requirements.json` (expected authoring RED).
2. The same command after writing the contract/docs: **exit 0**, 4 pass, 0 fail/skip/TODO.
3. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test src/lib/engine/productRequirements.test.ts server/productStateContract.test.ts`: **exit 0**, 16 tests = 14 pass, **2 TODO**, 0 ordinary failures/skip. TODO assertions actually fail; do not report “16 pass”.
4. Final focused invocation below: **exit 0**, **20 tests = 18 pass / 2 TODO / 0 ordinary fail / 0 skip**. Both TODOs still fail as expected. Exact TAP output and hash are persisted in `prompt5-evidence.json`.

Final focused invocation (the outer Node wrapper keeps the allowlisted synthetic environment):

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { baselineEnvironment } from './scripts/run-test-baseline.mjs';
const scratch = fs.mkdtempSync('.cache/prompt5-focused-');
const r = spawnSync(process.execPath, [
  'node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap',
  'tests/ci-gates/product-requirements.spec.ts',
  'src/lib/engine/productRequirements.test.ts',
  'server/productStateContract.test.ts',
], { env: baselineEnvironment(scratch), encoding: 'utf8' });
process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
process.exitCode = r.status ?? 1;
JS
```

### Fresh diagnostic regression capture

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

**Exit 2 / BLOCKED**, 12 captured checks, raw directory `.cache/test-baseline-DsP8W1` (transient). The runner's original report schema still says `prompt: 4` because it is the unchanged Prompt 4 tooling; it is embedded **unaltered** under `diagnostic_capture` in the Prompt 5 evidence wrapper, not relabelled as a different clean baseline.

| Check | Exit | Exact fresh result and boundary |
|---|---:|---|
| TypeScript `npm run lint` | 0 | PASS |
| ESLint `npm run lint:eslint` | 0 | 0 errors / **37 existing warnings**; unchanged warning count |
| `node scripts/check-licenses.cjs` | 0 | 724 installed-package licences clean under scanner; not rights clearance |
| `node scripts/check-provenance.mjs` | 0 | Completeness PASS; **28 open reviews** |
| `node scripts/check-provenance.mjs --strict` | 2 | **BLOCKED**, not a waived gate |
| `node scripts/check-wording.cjs` | 0 | 103 scoped files clean; not a claim all prose/legal wording is accepted |
| Unit (expanded exact invocation in JSON) | 0 | **634 = 631 pass / 1 skip / 2 TODO / 0 ordinary failures**, 118 files; PARTIAL |
| Component helper tests | 0 | **6 pass**, 2 files; not browser component rendering |
| `npm run test:acceptance` | 0 | **38 pass / 6 invariants**, overlaps unit suites; not insurer acceptance or the missing original 50-item human pack |
| `npm run build` | 0 | PASS with existing Vite chunk/mixed-import/config-loader warnings |
| `node scripts/check-lock.mjs` | 0 | 44 unique locked IDs present statically; not all runtime gates |
| Playwright `test --list --reporter=json` | 0 | **119 default tests collected, 0 executed**; no flakiness/device/render result |

The existing media-model conditional test remains skipped because no approved real weight/runtime was supplied. The **two new TODOs are specified unmet requirements**, not disabled old tests, hidden ordinary failures or passed safety controls. The unchanged baseline runner classifies skip/TODO totals as PARTIAL and returns overall exit 2. No gate code or CI status handling was weakened. Nine enterprise browser tests were collected in Prompt 4 only, **not freshly recollected/executed here**. No audit/install was rerun; the **17 npm advisory package records** (including 1 critical) remain the prior unresolved evidence, not a new clean scan.

Acceptance outputs under `docs/acceptance/TEST_MAP.md` and `docs/acceptance/report/` were generated by the fresh command, their fresh summary captured in the Prompt 5 evidence, then restored to avoid unrelated timestamp/timing churn. Historical Prompt 4 JSON/maps remain snapshots, not silently overwritten with these counts.

### Test-to-requirement supplement

The historical Prompt 4 map indexes 133 root test files. This outcome adds three files, making **136 discovered root files**, with these supplemental associations (association is not comprehensive coverage):

- `src/lib/engine/productRequirements.test.ts` → core financial ledger, six-month/paid-claim review and document sandbox fee basis; F-01–F-10 are specified but only the named deterministic subsets are tested. AC-FIN-01 remains unmet because of the TODOs.
- `server/productStateContract.test.ts` → claims workspace / adverse-action / held-claim appeal / undispatched payment subset; not authenticated live roles, complete state graph or bank execution.
- `tests/ci-gates/product-requirements.spec.ts` → insurer-config/documentation contract, not actual storage/identity isolation or approved field mapping.

### Final evidence/patch validation

`python3 /tmp/ct-prompt5-validate.py` **exit 0**: asserted all 12 captured checks, exact focused/unit totals, 136 discovered root files, 48 local delivery-document links, **128 diagnostic input hashes plus 9 outcome-file hashes**, focused TAP/log-excerpt hashes, unchanged programme/release-policy/lock hashes, restored acceptance outputs and the exact ten-file bounded patch. This was a temporary local assertion script, not an additional shipped product or test suite. `git diff --check` **exit 0**. Rechecked the active branch and open PR #7 head; no branch switch or merge.

## Unmet contracts and follow-up owners

All six gap IDs remain **OPEN**; owner functions below identify required review, not a named person's completed signoff.

| ID | Observed gap | Required next evidence / owner function |
|---|---|---|
| **P5-G01** | Same receipt with new event IDs: expected R200 once, existing replay reports **R400**. Duplicate legacy entry snapshots: expected R90 net once, current summary reports **R180**. Savings descriptive dedupe is not a universal payment identity. | Finance/data engineering: insurer-scoped canonical outgoing-payment/loss/incoming-receipt identities, aliases, allocations, corrections/reversals and cross-surface tests. Do not dedupe solely by evidence text, which can describe legitimate multiple receipts. |
| **P5-G02** | Gross/net labels, estimated avoided spend and fee/cost arithmetic differ across existing ledgers; Class B D1 remains pending. | Separate UMA/Liberty Finance/commercial approvals and reconciliation/migration design; preserve historical values, no double-cost subtraction or silent repricing. |
| **P5-G03** | Helper names/booleans and synthetic demo-header tests do not prove independent authenticated Finance/Forensics/legal authority or real bank matching. | Identity/security/Finance actor-bound evidence, approval limits, receipt matching and negative object/portfolio/purpose tests. |
| **P5-G04** | No authorised UMA or Liberty mapping/workbook/legal-entity/configuration/reviewer/release acceptance supplied. | Each insurer data owner/privacy/compliance function: separate signed exact entity, purpose/environment, mappings/rules/locale/roles and isolated acceptance evidence. |
| **P5-G05** | Open-string/API amount/linkage/state guards and appeal reversal are incomplete across surfaces. Tested on-hold restoration does not establish restoration of declines/reductions, repeat/closed transitions or claimant/action linkage. | Claims/appeals/API engineering: approved transition graph, finite/integer/range/entitlement validation, all appeal outcomes, replay/linkage/authority negatives and one reconciled source of truth. |
| **P5-G06** | Existing clean/native/browser/security-advisory/rights/human/release gaps remain. | Release/QA/rights/product owners: close applicable P4 tasks without hidden skips or held execution; insurer approvals independent. Maps fixed last, not marked passed now. |

## Manual steps before claiming acceptance

1. Owner reviews this candidate and the unresolved financial/state conflicts; decide the canonical ledger/state architecture before any affected implementation or migration.
2. Obtain two independently authorised **UMA and Liberty** mapping/rule/product/locale/reviewer/fee/authority workbooks, signed versions and synthetic positive/negative fixtures. Do not insert customer data into this branch or a shared diagnostic plane.
3. Have Finance/data engineering close P5-G01 and agree P5-G02; prove negative duplicate/new-ID/import/overlap/reversal scenarios without erasing history. Remove TODO status only after the actual contracts pass and are reviewed.
4. Independently validate live identity, maker-checker, legal/financial approval, bank evidence, appeal/linkage and audit/restore paths. This outcome's synthetic checks do not replace that acceptance.
5. Close applicable P4/native/advisory/rights/browser/human tasks under exact authority; retain the protected release guard. No deployment/live-data/domain change follows from this PR or general build approval.

## Rollback and continuation

The bounded change is additive documentation/tests plus two delivery-log edits. Revert only this outcome's commit on the same mandated branch via a reviewed follow-up; do not reset branch history or delete existing source/customer data. No schema/data migration, live configuration or bank/contact action needs rollback. Generated build/cache directories remain ignored and are not deliverables. Preserve source-programme, release-policy, root lock and historical Prompt 3/4 evidence hashes.

**Next programme topic is Prompt 6**, the South African privacy/insurance **engineering** control register, not legal advice. It has not been started or promised as an unattended run. Baseline and provenance holds survive documentation progress; do not proceed into held runtime or live functionality without the relevant remediation/authority decision. Work remains in owner-review PR #7 on the current branch; no merge is authorised here.

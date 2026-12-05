# Prompt 6 — Verification, blockers and compliance-review handoff

**Bounded documentation/test outcome: complete as an unapproved review candidate. Legal/insurer acceptance, control conformance and release: BLOCKED.** Prepared **2026-11-29 UTC**, parent `1200be432ad8a25cec0221f389fc7be2cb0f6fb5`, branch `arena/d4ca1e25-claim-trace`. Host artifact timestamps labelled 2026-12-05 remain raw metadata, not the trusted session date.

## Scope and delivered files

Following the owner's “Continue”, completed the next numbered **Prompt 6 engineering register**, not a legal opinion, threat-model implementation or privacy certification. No runtime source, config, dependency/lock, workflow, release guard, historical evidence, policy/contract, customer record, deployment or DNS changed. Synthetic tests only; no secret/account use, legal/Notion lookup, live import, regulator/claimant message, bank action, model/media/portal/browser runtime or held-component installation/execution. Prompt 7 is not started.

| File | Deliverable |
|---|---|
| [PRIVACY_CONTROLS.md](PRIVACY_CONTROLS.md) | Control-to-feature matrix, per-purpose inventory summary, source limitations, human review/representations/correction requirements and release holds |
| [privacy-controls.json](privacy-controls.json) | **17** controls / **34** minimum testable acceptance requirements; **14** purposes with separate UMA/Liberty assessments; **6** legal/source requests, **12** open legal questions, **6** open engineering gaps; all unapproved |
| [PRIVACY_LEGAL_QUESTIONS.md](PRIVACY_LEGAL_QUESTIONS.md) | Specific compliance-owner source requests, inherited legal-string caveats, applicability questions, required evidence and handoff checklist |
| `tests/ci-gates/privacy-controls.spec.ts` | Five contract tests for required families, complete per-purpose fields, independent unapproved insurer assessments, source/owner gaps and held high-impact processing |
| `server/privacyControlContract.test.ts` | Three passing synthetic existing-behaviour regressions and **one actually failing desired-contract TODO** for same-tenant subject access |
| [prompt6-evidence.json](prompt6-evidence.json) | Fresh unchanged-runner capture, hashes, focused TAP including failing TODO, fresh acceptance summary and evidence/source manifest |
| `README.md`, `AUTONOMOUS_RUN.md` | Programme position and preserved previous blockers |

The JSON is **documentation-only**, not a runtime compliance/configuration file. Every purpose records categories, subjects, source, intended recipient, proposed access functions, candidate processor, human owner function, and independently null/unaccepted lawful basis, retention schedule, approved grants/recipients, processor agreements, hosting region and transfer locations for UMA and Liberty. Null transfer locations means **unknown**, not no transfers. No named approver or human assignment has been invented.

## Source review and legal boundaries

Inspected `server/{popiaApi,releasePolicy,modelPolicy,workspaceApi,recoveryApi,evidenceOriginals,rbacMatrix,auth}.ts`, existing privacy/claims/model/isolation/evidence tests, internal ADRs, incident plan, deployment description and prior requirements/inventory. All controls carry existing source/test paths; these are evidence of code/design, not authoritative law or accepted enforcement. Relevant source hashes are in `prompt6-evidence.json`.

No authoritative legal text/version/applicability was supplied or independently verified here. LS-01–LS-06 therefore remain **AWAITING_AUTHORITATIVE_SOURCE_AND_REVIEW** with official source/excerpt/interpretation null. The owner pack requests current official POPIA/instrument/guidance sources plus applicable insurer and executed operator/Finance instruments. This records work for the responsible functions; it does not claim they have been contacted, agreed or supplied the sources. In particular:

- Do not treat hardcoded sample retention periods, legal section labels, incident notification language or PPR clock constants as approved law.
- Do not infer prior-authorisation applicability/exceptions or transfer legality from an ADR, token/hash, region label, endpoint approval reference or provider name.
- Meaningful human review includes evidence, authority, explanations, representations and corrections; a click is not self-certification. No model score may trigger adverse/payment/contact/recovery actions.
- Cross-responsible-party identifier linking and significant automated-decision applicability require Information Officer/legal assessment. **Cross-insurer matching/training remains prohibited/disabled here** even if a future assessment exists.

## Exact tests and diagnostic results

Supported Node **24.13.0** used through `npm exec`; not default Node 22. Existing diagnostic `node_modules` used, **not a fresh clean/native install**. Final focused and full diagnostic children used the unchanged allowlisted `baselineEnvironment`: synthetic/rules-only/stub, fresh scratch data, scheduler off, absent FFmpeg/model paths, no inherited provider secrets/configuration. Browser tests were **collected only**.

### Authoring/focused checks

1. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/privacy-controls.spec.ts` before the JSON existed: **exit 1**, five failures for missing register, expected authoring RED.
2. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/privacy-controls.spec.ts server/privacyControlContract.test.ts`: **exit 0**, 9 tests = **8 pass / 1 failing TODO**, no ordinary failure/skip.
3. Final focused wrapper below: **exit 0**, same **8 pass / 1 failing TODO**. Exact TAP and hash are persisted in the evidence JSON. This TODO is **not a pass**, a hidden old assertion or proof of accepted access control.

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { baselineEnvironment } from './scripts/run-test-baseline.mjs';
const scratch = fs.mkdtempSync('.cache/prompt6-focused-');
const r = spawnSync(process.execPath, [
  'node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap',
  'tests/ci-gates/privacy-controls.spec.ts', 'server/privacyControlContract.test.ts',
], { env: baselineEnvironment(scratch), encoding: 'utf8' });
process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
process.exitCode = r.status ?? 1;
JS
```

### Fresh regression capture

`npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — **exit 2 / BLOCKED**, 12 captured checks in `.cache/test-baseline-0GFHZh` (transient). Original runner schema `prompt: 4` is retained **unaltered** under `diagnostic_capture` in the Prompt 6 evidence wrapper; no historical report relabelled or replaced.

| Check | Exit | Fresh result / limit |
|---|---:|---|
| Typecheck | 0 | PASS |
| ESLint | 0 | 0 errors / 37 existing warnings |
| Licence-pattern scanner | 0 | 724 packages clean under existing pattern rule, not rights clearance |
| Provenance completeness | 0 | PASS / 28 open reviews |
| Strict provenance | 2 | **BLOCKED** |
| Scoped UI wording scanner | 0 | 103 files clean; not legal wording approval |
| Unit (expanded command in JSON) | 0 | **643 = 639 pass / 1 skip / 3 TODO / 0 ordinary failures**, 120 files; PARTIAL |
| Component helpers | 0 | 6 pass in 2 files, not browser rendering |
| Software acceptance harness | 0 | 38 pass / 6 invariants; overlaps unit; not insurer/legal or original 50-item human acceptance |
| Build | 0 | PASS with existing Vite chunk/mixed-import/config-loader warnings |
| Static lock presence | 0 | 44 unique IDs present, not all runtime gates |
| Default Playwright collection | 0 | 119 collected / **0 executed**, no flakiness/device/render proof |

Three TODOs comprise the **two preserved Prompt 5 duplicate-posting failures plus this new P6-G03 privacy failure**. The existing media model/runtime case remains skipped. Unchanged runner classifies skip/TODO results PARTIAL and returns overall exit 2. No gate/assertion/skip/CI configuration was weakened. Enterprise collection, fresh audit/native install, legal/rights verification and human insurer signoff were not performed; **17 prior advisory package records**, 28 provenance reviews and all applicable P4/P5 holds remain unresolved. Maps remain owner-deferred to final hardening, historically failing, not green.

Fresh acceptance summary is embedded in the evidence JSON. Only generated `docs/acceptance/TEST_MAP.md` and `docs/acceptance/report/` churn was restored afterward; no unrelated user changes were discarded. Prompt 4/5 snapshots remain unchanged.

### Test-to-control supplement

The two added test files take discovered root test files from 136 to **138**. Historical Prompt 4 map remains a snapshot. Associations are not comprehensive coverage:

- `server/privacyControlContract.test.ts` → privacy requests/breach drafts (P6-C06/C11/C12). Passing subset: key/type/subject/reason validation, cross-tenant resolution/list isolation, human-work/deletion-not-performed boundary, unsent breach draft and denied beneficiary alert creation. **Not** verified requester, retention execution, regulatory timing, authenticated subject authority or complete deletion/notification.
- `tests/ci-gates/privacy-controls.spec.ts` → register structure (P6-C01–C17 and P6-P01–P14), source/owner and per-insurer unknowns. **Not** actual data-plane isolation, legal applicability or live control acceptance.

### Final evidence/patch validation

`python3 /tmp/ct-p6-validate.py` — **exit 0**: checked 17 controls/34 acceptance requirements, 14 purposes/28 independent unapproved assessments, 6 source requests/12 questions/6 gaps, exact focused/unit totals, 56 local delivery-document links, 138 discovered root test files, **130 diagnostic + 8 outcome + 44 reviewed-source hashes**, embedded focused TAP/log-excerpt integrity and unchanged protected sources against the parent commit. Confirmed exact nine-file bounded patch and restored generated acceptance churn; `git diff --check` **exit 0**. This was a temporary local assertion script, not an additional shipped runtime or test suite.

## Open release-blocking decisions/gaps

| ID | Gap and required closure |
|---|---|
| P6-G01 | Official/versioned legal/instrument source pack and separate purpose-specific insurer/Information Officer decisions missing. LS-01–LS-06 and Q01–Q12 remain open; not safe to invent interpretations. |
| P6-G02 | No complete cross-surface purpose/authority/minimisation/retention/hold/deletion/derived-copy/backup restore-suppression implementation. Approved instructions plus end-to-end canary/negative evidence required. |
| **P6-G03** | **Synthetic same-tenant exposure reproduced:** unrelated beneficiary reads another subject's rights request through `/popia/view`. Expected `false`, actual `true` in the desired-contract TODO. Must enforce scoped subject/object/portfolio/purpose grants on every affected read/export/replay path and prove authenticated negative cases before real data. Tenant-only filtering and UI masking are insufficient. No internet-facing exploitation, real subject or live environment was tested. |
| P6-G04 | Actual hosting/support/CDN/log/backup/provider locations, operator contracts and transfer/key/isolation acceptance unknown; each insurer requires independent topology/contract/legal and technical evidence. |
| P6-G05 | Explanations/meaningful review/representations/correction/appeal restoration and financial/state control gaps remain across surfaces; close P5-G01–G06 as applicable with actor-bound and outcome-specific tests. |
| P6-G06 | Sample rights/incident/conduct/retention language is not verified applicability or operational fulfilment. Need owner-approved procedures/exercises and earlier native/rights/advisory/browser/human gates; map deferral is not a waiver. |

## Review, rollback and continuation

Next manual actions: nominate actual independent UMA/Liberty accountable reviewers; supply the authoritative/source and contractual packs; resolve exact purpose/entity/role/basis/category/notice/retention/rights/conduct/prior-authorisation/transfer questions; review the privacy exposure and earlier state/Finance gaps; implement approved controls in separately bounded tested changes. Do not remove TODO status or record acceptance until actual engineering contracts pass and independent reviewers accept the relevant scope. No real data is authorised by either a document or a synthetic test result.

Rollback: revert only this bounded additive documentation/tests and the two delivery-log edits through a reviewed follow-up on the current branch; do not reset branch history or remove existing product/licence/evidence. No data/schema migration, live config or external side effect needs reversal. Protected release-policy, programme and root-lock hashes remain unchanged. Generated caches/builds stay ignored.

Work stays as a separate commit in owner-review PR #7. No merge/deploy approved here. **Prompt 7 — threat model — is next, not started or promised as an unattended job.** Existing holds survive further documentation progress.

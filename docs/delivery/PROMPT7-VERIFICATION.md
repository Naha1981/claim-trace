# Prompt 7 — Threat-model evidence, narrow privacy fix and shipment handoff

**Bounded threat-model/test outcome complete as a review candidate; one narrow privacy exposure fixed. Overall security/control/insurer acceptance and shipment: BLOCKED.** Prepared **2026-11-29 UTC**, source parent `83179326f2c61b42e67db2b3fc2d1836ee17c2a3`, branch `arena/d4ca1e25-claim-trace`. Raw host dates labelled 2026-12-05 remain metadata, not the trusted session date. No security certification, legal opinion, insurer acceptance or payment promise.

## Owner clarification and scope

The owner clarified the intended evaluation: insurer's **past six months of already-paid claims**, then a **six-month live-claims pilot**, with **all deliverables immediately available at shipment**. Captured this as an acceptance requirement, not permission to process real historical/live data now or an accepted commercial contract. All agreed capabilities and operational/reporting package must work on day one; actual future pilot outcomes/cash cannot be fabricated at shipment.

Completed Prompt 7's source-grounded threat model, prioritised blocking risks, sandbox/egress/support requirements and highest-risk synthetic tests. Also fixed the **specific P6 beneficiary/summary privacy overview exposure** with a narrow deny/full-capability change after RED tests; this is defensive remediation, not live feature work, architectural refactoring or full P6-G03 closure. All broader baseline/rights/legal/Finance/identity/state holds remain.

| File | Change |
|---|---|
| [THREAT_MODEL.md](THREAT_MODEL.md), [threat-model.json](threat-model.json) | Attackers/assets, 7 trust boundaries, **21 risks (14 P0 / 7 P1)**, at least 42 testable risk acceptance requirements, 3 proposed sandbox profiles, decompression/egress/queue/least-privilege/audit/approval requirements and proposed 30-minute break-glass contract; no risk fully closed |
| [SHIPMENT_ACCEPTANCE.md](SHIPMENT_ACCEPTANCE.md), [shipment-requirements.json](shipment-requirements.json) | Two six-month stages, no deferred-deliverable substitution, honest measurement protocol and **34 inventoried capability dispositions**, all awaiting explicit scope/evidence acceptance |
| `server/popiaApi.ts` | Detailed privacy responses require full capability (not limited/summary); tenant-wide overview no longer accepts own-claim capability; existing administrator overview remains via its existing management capability |
| `server/privacyControlContract.test.ts` | Prior desired-contract TODO becomes ordinary passing denied-overview regression **after actual fix**; historical P6 evidence preserved |
| `server/threatModel.test.ts` | Six attack-path regressions: signed-in low/summary privilege denial and forged headers; cross-tenant/rejected-token scope; scoped payload-bound replay; originals tamper/wrong-org/path; safe declared ZIP-size spoof; zero-provider-fetch denied configuration/injection branches |
| `tests/ci-gates/threat-model.spec.ts` | Three document/manifest contracts for attack coverage, residuals and unapproved sandbox/support/shipment requirements |
| [prompt7-evidence.json](prompt7-evidence.json) | Fresh diagnostic and focused TAP evidence, RED summary, acceptance summary, outcome/source/log hashes and protected-file hashes |
| `README.md`, `AUTONOMOUS_RUN.md` | Current outcome, owner's clarified delivery requirement, partial fix and unchanged blockers |

No dependency/lock/workflow/programme/licence/release-policy change, native install, schema/data migration, secret/account use, real record import, external network attack, model/media/portal/browser runtime, regulator/claimant contact, payment/recovery effect, deployment/DNS or merge. No held agent component executed. Existing in-process tests use local ephemeral HTTP only; not a user-facing server. Prompt 8 not started or approved.

## Narrow fix, authority and residual risk

New signed-in synthetic tests first showed **200 instead of required 403** for an unrelated beneficiary's tenant-wide overview and an executive's detailed rights list. `popiaApi.ts` now requires `accessOf(role, capability) === 'yes'` for its detailed responses; overview uses `view_claim_indicators` or `manage_users`, not `view_own_claim`. Role/tenant from a valid token wins over forged demo/tenant headers in the tested `attachSignedInScope` composition. Invalid token returns 401 without demo fallback. Existing claims-manager/compliance views remain tested; full-capability reviewers are **not** thereby proved to have correct subject/portfolio/purpose scope.

The old P6-G03 test's TODO was removed only after the denial contract passed. It is not deleted, skipped or converted to accept the leak. The new response intentionally denies a tenant-wide administrative view instead of pretending to implement a complete beneficiary-specific rights API. Existing masking metadata and request submission flows remain. Summary projections need a separately designed minimised endpoint; full response must not be returned on summary access.

**P6-G03 / P7-R03 remains PARTIAL**, not closed: complete reviewer subject/object/portfolio/purpose grants, all detailed lists/downloads/exports, request/appeal linkage, access/fulfilment/deletion and deployed authentication require further evidence. Historical P6 JSON/report still records the real earlier failure and old source hashes; this report is the later narrow-fix overlay, not a rewrite of that audit.

No proof of fraud-detection accuracy, comprehensive injection/SSRF protection or bank/Finance authority comes from these tests. Fake fetch no-call assertions cover only specified blocked branches, not a network sandbox. The tiny ZIP central-directory fixture allocates **no actual decompression bomb**, parses no malicious workbook and does not exercise all archive cases. Worker threads are not OS isolation. Existing P5 duplicate-posting TODOs remain unmet.

## Exact commands and fresh results

All final checks used supported **Node 24.13.0** through `npm exec`, not the workspace's default Node 22. The unchanged safe diagnostic child environment is allowlisted: synthetic/rules-only/stub, fresh scratch storage, scheduler off, deliberately absent FFmpeg/model; no inherited provider secrets. Existing diagnostic node_modules used, **not a fresh clean/native installation**.

### RED → GREEN and focused checks

1. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test server/threatModel.test.ts` before the fix: **exit 1**, 6 tests = **4 pass / 2 fail**, exact failures 200 vs 403 for beneficiary overview and executive rights list. RED log hash/summary persisted; test title for the replay case later clarified without changing its assertions.
2. `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test server/threatModel.test.ts server/privacyControlContract.test.ts server/popiaApi.test.ts` after fix: **exit 0**, **11 pass / 0 fail/skip/TODO**.
3. Final focused allowlisted wrapper below: **exit 0**, **14 pass / 0 fail/skip/TODO** (includes 3 new register/manifest tests). Full TAP/hash embedded in evidence.

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node --input-type=module - <<'JS'
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { baselineEnvironment } from './scripts/run-test-baseline.mjs';
const scratch = fs.mkdtempSync('.cache/prompt7-focused-');
const r = spawnSync(process.execPath, [
  'node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap',
  'server/threatModel.test.ts', 'tests/ci-gates/threat-model.spec.ts',
  'server/privacyControlContract.test.ts', 'server/popiaApi.test.ts',
], { env: baselineEnvironment(scratch), encoding: 'utf8' });
process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
process.exitCode = r.status ?? 1;
JS
```

### Safe diagnostic regression

`npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs` — **exit 2 / BLOCKED**. Twelve captured checks, transient raw directory `.cache/test-baseline-XGnUVB`. The unchanged runner's original `prompt: 4` schema is embedded unaltered under `diagnostic_capture` in the Prompt 7 evidence wrapper; no historical baseline relabelled.

| Check | Exit | Fresh result and limits |
|---|---:|---|
| Typecheck | 0 | PASS |
| ESLint | 0 | 0 errors / 37 existing warnings |
| Licence-pattern scan | 0 | 724 packages clean under existing scanner; not rights clearance |
| Provenance completeness | 0 | PASS / **28 open reviews** |
| Strict provenance | 2 | **BLOCKED** |
| Scoped UI wording | 0 | 103 files clean, not legal/whole-product wording acceptance |
| Unit expanded command | 0 | **652 = 649 pass / 1 skip / 2 TODO / 0 ordinary failures**, 122 files; PARTIAL |
| Component helper subset | 0 | 6 pass / 2 files; not browser rendering |
| Software acceptance | 0 | 38 pass / 6 invariants; overlapping unit suites, not insurer or original 50-item human signoff |
| Build | 0 | PASS with existing Vite chunk/mixed-import/config-loader warnings |
| Static lock IDs | 0 | 44 unique IDs present, not all runtime gates |
| Default Playwright collection | 0 | 119 collected / **0 executed**; no flakiness/device/render proof |

The two remaining TODOs are P5's actually failing economic-duplicate contracts. The existing real media-model case remains skipped. Safe runner still marks skip/TODO totals PARTIAL/overall BLOCKED; no gate/skip/CI policy weakened. No fresh audit/native/browser/model/enterprise/portal/penetration/hosted run or independent insurer acceptance; 17 prior advisory records remain unresolved. Maps stay deferred to final hardening **before shipment**, not waived.

Fresh acceptance summary captured in evidence, generated `docs/acceptance/TEST_MAP.md` and `docs/acceptance/report/` churn restored; previous P3–P6 evidence snapshots unchanged. New two-file test supplement brings root discovered tests to **140**. Six new attack-path tests and three contract tests join default unit glob automatically; the converted prior privacy TODO adds a pass but not another test. Counts are not added again as separate coverage.

### Final evidence/patch validation

`python3 /tmp/ct-p7-validate.py` — **exit 0**: 21 risks (14 P0/7 P1), 42 risk acceptance requirements, 7 boundaries/3 unapproved sandbox profiles, 34 unaccepted capability dispositions, exact focused/unit totals, **66 local document links**, 140 discovered root test files, **132 diagnostic + 11 outcome + 60 reviewed-source hashes**, focused/RED/log integrity and unchanged protected sources against the parent commit. Confirmed exact twelve-file bounded patch and restored acceptance churn. `git diff --check` **exit 0**. Temporary local validation script, not another shipped runtime/test suite.

## Open risk closure and shipment actions

1. Review all **14 P0 / 7 P1** rows and sandbox/support proposals; nominate actual scoped remediation/acceptance owners per insurer. These priorities are engineering judgements, not exploitability scores or accepted risk waivers.
2. Fix live-boundary identity/subject/portfolio/state/approval gaps, connector/worker/browser/model egress and OS isolation; prove limits and negative effects. Address durable mirror TLS/hash/secret-copy/consistent restore risks before real data. Parameterised query examples do not establish all-query/RLS security.
3. Close existing rights/native/advisory/browser/Finance/financial dedup/legal/source/retention/transfer/restore/human gaps. No held dependency/runtime can count as a delivered ship feature without lawful reproducible acceptance.
4. Obtain independent UMA/Liberty scope, mapping/authority, data-plane, evaluation protocol and commercial/technical acceptance. All 34 manifest dispositions remain unaccepted; required missing functions block shipment rather than becoming unapproved pilot development work. Actual future reports/results remain evidence-driven, not fabricated at day one.
5. For six-month evaluation, prove record/amount coverage and adjudication denominators/unknowns without labels leaking into evaluation or summing overlapping findings. Establish measured volumes/capacity and agreed pilot metrics; no accuracy, recovered-cash, fee or payment guarantee.

## Rollback and continuation

Revert this bounded commit via a reviewed follow-up on the same fixed branch if necessary; no reset/history rewrite, root deletion, customer migration or external-effect rollback. Reverting reopens the known privacy exposure: keep synthetic-only release guard and block any real-data use. Do not casually restore the unsafe overview in a live plane. Proposed numeric sandbox limits are documents only, not changed runtime limits. No price/history/Finance values altered.

Protected release policy, source programme and root lock hashes remain unchanged. Work goes as a separate commit in owner-review PR #7, not merged. **Prompt 8 target architecture review is next, not started; no major refactor before review.** All ship/live holds remain visible; a paper threat model or local green test is not “secure” or “ready to get paid”.

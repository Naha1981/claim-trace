# Preserve unit-test failures and expose actionable CI diagnostics

**Bounded tooling PASS; remote unit failure still undiagnosed; merge/release BLOCKED.** Session date 2026-11-29 UTC, parent `cfe90c900af7a181aa867dfedb8eccd5decaa533`, branch `arena/d4ca1e25-claim-trace`. Raw host/CI timestamps report 2026-12-05 and are retained, not independent calendar proof.

## Why this change

PR 7's latest parent-head [CI test job](https://github.com/Naha1981/claim-trace/actions/runs/47516618246/job/145663475585) failed again in the unit/integration/fuzz/CI-gate step. Remote typecheck, lint, component helpers, synthetic acceptance, browser step and build reported success; generator succeeded and CodeRabbit was skipped. A successful remote browser step does not supply assertion totals, current UI-specific coverage, maps/legal/native clearance or release acceptance. The accessible annotations report exit 1, not the failed test. Raw log download redirects to an unreachable host; the public job page has no usable test log. No access restriction or red check was bypassed.

Local reproduction without `CLAIMTRACE_DATA_MODE`, `CLAIMTRACE_MODEL_MODE` or `CLAIMTRACE_SAMPLE_MODEL_STUB` still passed. It retained temporary synthetic storage and deliberately unavailable FFmpeg/model paths, so it is **not an exact recreation of the installed GitHub runner** and does not disprove the remote failure. Root cause remains unknown—not guessed to be environment, maps, flakiness or fixed by local results.

## Implemented behavior

[run-ci-unit.mjs](../../scripts/run-ci-unit.mjs) now drives the existing CI unit step:

- Enumerates every existing `npm test` glob, retaining pattern order and sorting each pattern's matches like shell expansion. Tests assert equal coverage to the existing baseline enumerator. Unsupported/dynamic arguments, overlapping patterns or unmatched suites fail closed rather than silently drop tests.
- Runs the existing `tsx --test` suite with TAP reporting. Does not override assertions, concurrency, runtime/provider/data/model flags, skip decisions or the release guard. It invokes Node/tsx directly, not the npm lifecycle shell; no claim of complete runner equivalence is made.
- Streams stdout/stderr to the normal log and `.cache/ci-unit/unit.tap`; writes structured totals, failed test names/safe source locations, child status, signal and wrapper result to `summary.json`. Does not parse/publish raw assertion bodies as annotations.
- Publishes up to 50 GitHub failure annotations with bounded test names and safe repository-relative test locations. Full output remains in the artifact. Test console output is untrusted: workflow-command processing is disabled with a fresh token during streaming and resumed before escaped reporter annotations. Unsafe paths/annotation properties are omitted.
- Preserves a nonzero child exit, including the tested deliberate exit 7. Null exit, missing/zero/inconsistent/cancelled totals cannot become green. A zero-exit suite with existing skips/TODO remains `PARTIAL` with a warning, not release approval; this retains earlier CI exit semantics while exposing the limitation.
- Streams full output to disk; caps in-memory parsing at 32 MiB and fails closed if trustworthy final totals cannot be established. Child/log/infrastructure failures cannot manufacture a pass. Artifact I/O is local diagnostics, not product persistence or a custody store.

The existing workflow replaces only its unit invocation with `node scripts/run-ci-unit.mjs` and adds a three-day synthetic unit diagnostic artifact using the existing artifact action. Unit failure remains a failing gate—no `continue-on-error`, assertion deletion, retry-to-green, relaxed threshold, forced model stub, dependency install change or provenance waiver. Existing later gates are still attempted after a successful install. No workflow was manually dispatched; ordinary PR CI follows a push.

No application route/UI/model/production schema/runtime data path was changed. This is a diagnostic improvement, **not a fix for the unknown remote test assertion**. If the next failure is a runner infrastructure/parser failure rather than a test assertion, the annotation explicitly says totals/failure details are unavailable instead of inventing a test cause.

## Tests and executed commands

Eight new tests in [ci-unit-diagnostics.spec.ts](../../tests/ci-gates/ci-unit-diagnostics.spec.ts): suite enumeration/rejection, nested TAP/source parsing, unsafe locations, workflow-command escaping, exit/totals guards, controlled failed child/artifacts, skipped PARTIAL child, workflow retention/no-error-bypass. These were not all authored RED against an older implementation. The deliberate negative child emits one synthetic failure and exits 7; the test asserts that failure remains 7 with saved TAP and an annotation.

Focused command uses the previously recorded safe synthetic wrapper [from the finding-review report](WORKSPACE-FINDING-REVIEW.md):

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-finding-review-focused.mjs tests/ci-gates/ci-unit-diagnostics.spec.ts tests/ci-gates/test-baseline.spec.ts
```

Final focused: **14/14 pass**, zero fail/skip/TODO, exit 0. Two intermediate full captures failed typecheck (`TS2322`) because the fake output sink was inferred as a full Node stdout stream. The final fix declares the actual write-only output contract and makes the stub return/accept appropriate values; it does not suppress typechecking or remove assertions. Intermediate `.cache/test-baseline-8UAS36` and `06oQVQ` typecheck logs are retained in durable evidence. A standalone typecheck passed before the final full rerun.

Local final wrapper verification was run with this driver (`/tmp/ct-ci-diagnostics-driver.mjs`), with the three mode flags removed while still blocking native/model execution and using fresh synthetic storage:

```js
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {baselineEnvironment} from '/home/user/claim-trace/scripts/run-test-baseline.mjs';
const env=baselineEnvironment(fs.mkdtempSync('.cache/ci-unit-current-'));for(const k of ['CLAIMTRACE_MODEL_MODE','CLAIMTRACE_SAMPLE_MODEL_STUB','CLAIMTRACE_DATA_MODE'])delete env[k];env.PATH=path.dirname(process.execPath)+':'+env.PATH;
const r=spawnSync(process.execPath,['scripts/run-ci-unit.mjs'],{env,encoding:'utf8',maxBuffer:32*1024*1024});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;
```

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-ci-diagnostics-driver.mjs
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

Recreate wrappers from embedded evidence text rather than depending on `/tmp`. Final direct wrapper: **870 pass / 1 existing skip / 0 fail/TODO**, exit 0, explicitly `PARTIAL`. Final full `.cache/test-baseline-FnqS80`: **exit 2 / BLOCKED**:

| Gate | Actual local result |
|---|---|
| Unit | 871 total: **870 pass, 0 fail, 1 existing media/runtime skip**, 0 TODO |
| Component helper/static render | 11 pass |
| Synthetic acceptance | 38 pass, 6 software invariants |
| Typecheck / ESLint / build | PASS, 37 existing lint warnings |
| Licence pattern / provenance completeness / wording / static lock | PASS, not rights/native/runtime approval |
| Strict provenance | BLOCKED, exit 2; 28 open reviews |
| Browser | 119 collected, **0 executed locally** |

[Durable evidence](ci-unit-diagnostics-evidence.json) records current inputs/outcomes/protected hashes, local logs, controlled failure source, intermediate typecheck failures and parent CI observation. Generated acceptance churn restored. The 66-source runtime persistence inventory and all 12 NOT_ACCEPTED DB requirements are unchanged. Engineering merge permission remains in force, but no known failed check was overridden and no merge is represented as production release.

## Next action, limits and rollback

Push this reporting change; inspect new-head annotations and job conclusions. Fix a reproducible failing assertion/root cause without weakening coverage. Until identified, do not mark the remote problem resolved or merge merely because local tests pass. Owner code review is not required; agent technical review/checks remain required. Remote runner/native/dependency/environment/scheduling differences remain possible hypotheses, not findings.

All full-product/report/court/independent insurer-plane, actual Finance/lifecycle, architecture/data-design, DB, privacy/legal/provenance/native/insurer/release holds remain; no threat/P5-G01 closure or payment/compliance guarantee. Maps remain last before shipment, not passed/dropped from a remote step label. No product deployment, DNS, live import, credentials/provider/bank/portal/model use or customer financial action locally. No new dependency, migration, held-model installation or destructive reset.

Rollback is limited to reverting the CI invocation/reporter/artifact wiring after preserving needed synthetic diagnostics. It does not justify deleting or ignoring a failing assertion. Original unit command must remain a failing gate on nonzero exit. No product data migration or repair is needed/authorised by this tooling change.

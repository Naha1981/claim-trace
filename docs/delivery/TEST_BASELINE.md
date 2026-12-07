# Prompt 4 — Repeatable diagnostic test baseline

**Outcome: baseline tooling/capture complete; overall gate BLOCKED.** No feature work or Prompt 5 started. Passing synthetic diagnostics are not a security certification, insurer acceptance, legal clearance, clean native installation or release approval.

- Trusted session/audit date: **2026-11-29 UTC**. The sandbox clock labels captured output 2026-12-05; that raw timestamp is preserved as host metadata, not substituted for the trusted date.
- Parent source: `54f6b82275d31e4983b6ad95ae11376e794fc591`, active branch `arena/d4ca1e25-claim-trace`. Checks ran against the uncommitted bounded Prompt 4 patch. The [evidence JSON](test-baseline.json) records that dirty state and hashes of 125 runner/test/configuration inputs; it does **not** claim a clean application checkout was certified.
- Test-to-feature map: [readable index](TEST_FEATURE_MAP.md), [structured map](test-feature-map.json): 133 discovered root test files, 34 capabilities, explicit suite-purpose associations and four dedicated-coverage gaps.
- Reproducible entry point: `node scripts/run-test-baseline.mjs` on Node 24.13.0. It captures all selected checks even when one fails; it cannot report a release-green result.

## 1. What changed

1. Added the diagnostic runner, without changing package manifests/locks or application behaviour. It expands the **existing** `npm test` globs, adds the six component-helper cases omitted from default commands, runs the existing static/build/acceptance gates and collects default browser cases without launching a browser.
2. Added six regression tests covering inherited credential/target removal, TAP totals, failure/skip/empty-suite handling, preservation of unit globs, the CI contract and honest feature-map gaps. No existing assertion, skip, lock, compiler setting or model threshold was weakened.
3. Updated main CI to attempt every existing diagnostic gate after a successful dependency installation, even if an earlier gate fails. Added the existing component-helper suite, a 30-minute job timeout and short-lived synthetic browser-report artifacts. Failures remain failures; no `continue-on-error`. Existing normal installation and E2E remain configured, not silently replaced by diagnostic installation or test collection.
4. Added this baseline/report map and updated the continuation ledger. No dependency fix, native hook, browser/model download, portal session or customer-data operation was performed. The two manual synthetic executor workflows were inspected, not dispatched or cleared.

## 2. Freshly executed checks

Final complete runner command:

```sh
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
```

**Exit 2 is intentional: evidence captured, unresolved reviews/skips/runtime holds remain.** A check failure instead causes exit 1. All child command arrays, exits, log digests, elapsed times and output excerpts are in `test-baseline.json`. Full logs and generated datasets remain transient under `.cache`, not Git. The final run was `.cache/test-baseline-adUyKp`; the earlier run `.cache/test-baseline-dybui8` is superseded as the final baseline, with its authoring error retained below.

| Check (runner ID) | Exact command, or expansion rule | Exit | Fresh result |
|---|---|---:|---|
| Typecheck | `npm run lint` | 0 | PASS |
| ESLint | `npm run lint:eslint` | 0 | 0 errors, **37 existing warnings** |
| Licence-pattern gate | `node scripts/check-licenses.cjs` | 0 | 724 production packages; no banned-pattern matches; not source/model/binary clearance |
| Provenance completeness | `node scripts/check-provenance.mjs` | 0 | Complete register, **28 open reviews** |
| Strict provenance | `node scripts/check-provenance.mjs --strict` | **2** | BLOCKED by those reviews, not green |
| Wording | `node scripts/check-wording.cjs` | 0 | Clean, 103 UI sources; not a Markdown lint result |
| Unit/integration/fuzz/CI gates | `node node_modules/tsx/dist/cli.mjs --test --test-reporter=tap` plus all files expanded from `package.json`'s unchanged `test` script | 0 | **614 total: 613 pass, 0 fail, 0 cancelled, 1 skip, 0 todo** across 115 files |
| Component helpers | `node node_modules/tsx/dist/cli.mjs --test --test-reporter=tap src/components/FirstRunChecklist.roleline.test.ts src/components/QueueControls.test.ts` | 0 | **6/6 pass**, no skip, across two files |
| Acceptance harness | `npm run test:acceptance` | 0 | **38 PASS, 0 FAIL, 0 BLOCKED; 6/6 software invariants**; mapped suite executions overlap unit tests |
| Build | `npm run build` | 0 | Vite build succeeds; large-chunk, mixed-import and future native-config-loader warnings retained |
| Static lock presence | `node scripts/check-lock.mjs` | 0 | 44 distinct numbered IDs present; **not** browser/release-lock execution |
| Default browser collection | `node node_modules/@playwright/test/cli.js test --list --reporter=json` | 0 | **119 cases / 15 files collected; 0 executed** |

The skipped unit case is `server/mediaCheck.test.ts`: “mediaCheckEvidence: a solid-colour png scores without throwing when the model is present”. No model was present, loaded or inferred. Invalid-byte/unavailable-path and threshold/spec tests do not certify decoding, video generation or media-detection quality.

Additional commands/results:

| Command/check | Exit | Evidence and limits |
|---|---:|---|
| Focused new tests: `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/test-baseline.spec.ts` | 0 | 6 pass, no skip; also included in the 614-test run, not additive |
| Fresh diagnostic install: copy unchanged root `package.json`/`package-lock.json` into `.cache/prompt4-install/`, then `env -i HOME="$HOME" PATH="$NODE24_BIN:/usr/local/bin:/usr/bin:/bin" npm ci --ignore-scripts --prefix .cache/prompt4-install` | 0 | Added 870 / audited 877 packages; **no hooks**, no native or clean-source acceptance. The full test run used the existing root diagnostic installation, not this temporary dependency tree. |
| `env -i HOME="$HOME" PATH="$NODE24_BIN:/usr/local/bin:/usr/bin:/bin" npm audit --json --prefix .cache/prompt4-install` | **1** | 17 registry advisories: 1 low, 10 moderate, 5 high, 1 critical. No automatic fix. |
| Seed-42 generator twice; `diff -r .cache/prompt4-generator/a .cache/prompt4-generator/b` | 0 | Identical three synthetic files; exact arguments and output hashes in evidence JSON |
| Additional enterprise browser collection (recipe below) | 0 | **9 cases / one file collected; 0 executed**; outside default `testDir` |
| PyYAML 6.0.2 transient syntax validation of `.github/workflows/*.yml` | 0 | All three parse. Not GitHub runtime validation. Parser installed only into `.cache/prompt4-yaml`, not project dependencies. |
| Evidence/document validation | 0 | 12 captured check records, 133 root file mappings, 34 capabilities, seven auxiliary entry points, 31 local Markdown links, all 125 input hashes and exact nine-file patch scope verified |
| Non-synthetic caller refusal: `CLAIMTRACE_DATA_MODE=live node scripts/run-test-baseline.mjs --plan` (Node 24 wrapper used) | 1 | Expected refusal before commands run; not a passed live-data mode |
| `git diff --check`; protected-file hashes | 0 | Release policy, root lock and supplied programme unchanged |

### Authoring RED and correction

- Before the runner existed, focused tests exited 1 (missing module). After implementation, the original five tests passed.
- The added CI-contract test then exited 1 against the old workflow; the bounded CI changes made all six pass.
- The first full capture exited 1: two TypeScript inference errors in the newly added environment helper's inferred return shape. A `Record<string, string>` JSDoc return type fixed that new tooling defect; no compiler check or assertion was removed. The **whole** final diagnostic sequence was rerun: results above. This is not a hidden pre-existing product failure.

## 3. Environment and safety assumptions

The runner allowlists inherited `PATH`, `HOME` and temporary/system-directory variables only, then prepends its own Node binary directory. Provider/API credentials, database URLs, remote `CT_URL`, caller `NODE_OPTIONS`, model/FFmpeg overrides and deployment settings are not inherited by child commands. It fixes synthetic/rules-only mode and uses a fresh temporary `NAHASHIELD_DATA_DIR` rather than the existing evaluation workspace.

It points FFmpeg and media inference at deliberately unavailable paths, and refuses to run if the default media model exists (the conditional test independently checks that default location). It does not install, remove, substitute or execute the held binaries/weights. These diagnostics exercise unavailable/fail-closed and deterministic paths; they cannot validate the native/media path.

This is **not an OS network sandbox**: injected mock fetchers, local test fixtures and absent provider credentials are assumptions, not a certification of impossible egress. Browser/runtime commands, QA agents, live map probes and portal workflows are excluded. No actual `.env` values, insurer keys or customer data were read into the report. Synthetic fixture credentials are not real insurer identity or approval.

The existing acceptance harness writes generated `docs/acceptance/TEST_MAP.md` and report payloads. The fresh summary was copied into the baseline evidence before those known generated files were restored to their entry state; do not confuse the retained historical acceptance directory with the new run. The runner itself does not automatically discard those outputs: inspect/diff them before restoring on another checkout, especially if the caller had edits.

## 4. Three different packs — not interchangeable

| Record | Verified repository evidence | What it does not establish |
|---|---|---|
| “Act as the pilot contact” / commercial **50-scenario** assessment | `lawrenceChecks.ts`/its unit suite, `tests/e2e/checks.spec.ts`, rules and sample-control surfaces implement portions. The full original numbered 50-case document is not present in the inspected checkout. The supplied decision record reports an earlier 48/50 split, with **43 requiring the owner's voice** and **50 explicit owner signoff**. | No new 48/50 or 50/50 result is claimed, no missing original scenarios invented, and software harness passes cannot supply those two human decisions. |
| Repository **38-entry** acceptance map | `tests/acceptance/packMap.ts` documents authored/recovered provenance; the original owner list was not supplied. Runner invokes overlapping automated suites plus six in-process API invariants. Freshly 38 pass, 6/6 invariants. | Not the separate commercial 50-case checklist, real provider operation, live speech evaluation, legal compliance or insurer/Finance signoff. “Finance-ready” endpoint wording is not acceptance. |
| Release-lock register | `docs/LOCKED.json` has **45 numbered rows, 44 unique numbers, plus 21 additional rows = 66 lock rows**. `check-lock.mjs` checks source integrity; `gate:lock`/`gate:promote` run browser tests and promotion logic. | Static presence is not 66 freshly passed checks. Runtime gates were not run in Prompt 4. Prior proof remains RED: 64/66, Property existence and Address verification (v13 PASS) unexpected. |

## 5. Browser, device, skip and flakiness coverage

`playwright.config.ts` defaults to a local `127.0.0.1:3100` server, synthetic model stub, scheduler off and Nominatim map mode. `CT_URL` disables server startup and can target a remote address; the diagnostic runner does **not** propagate it. No public preview/deployment test was run.

- Default collection: 119 cases in 15 files, one unnamed default Playwright project, default desktop Chromium selection. `retries: 0`; no Firefox/WebKit/project device matrix. Collection executed **zero browser cases**. Collection JSON marks unexecuted cases skipped; those counters are not runtime skips, passes or flaky results.
- Extra suite: `tests/browser/enterprise-workflows.spec.ts` contains nine tests, including 390px/1440px light/dark layout cases and synthetic named-user review. It is **not discovered** by default `testDir: tests/e2e`. Its synthetic login prerequisites must be provisioned in an isolated test environment before adding runtime CI coverage. No synthetic identity was added to an actual user store.
- Historical last full E2E: **113 pass / 2 fail / 4 skip**, not rerun here. Prior lock suite: **49 pass / 2 fail / 1 skip**; promotion proof: **64/66 RED**. The owner deferred both map failures to final hardening, not permission to label them fixed or remove the assertions.
- Existing conditional skips: two Nominatim/Overpass reachability checks; one `FAKE_MIC` engine-start check; one `CT_SPOKEN` WAV/ASR check. The latter's source explicitly warns that recognised text is not stable. Typed voice commands prove routing only.
- Flakiness is **not measured** by one diagnostic pass. No retries/repeat-browser execution occurred; zero collection failures cannot be claimed as zero flaky runtime cases. Build/load/soak and maximum-size multi-tenant stress remain outside these results.

Reproduce the extra **collection only**, without launching any browser:

```sh
mkdir -p .cache
cat > .cache/prompt4-enterprise.config.mjs <<'EOF'
import config from '../playwright.config.ts';
import path from 'node:path';
export default { ...config, testDir: path.resolve('tests/browser') };
EOF
node node_modules/@playwright/test/cli.js test -c .cache/prompt4-enterprise.config.mjs --list --reporter=json
```

## 6. Dependency advisory findings — review, not exploitability claims

The fresh install/audit returned **17** advisory package records. Full registry-returned titles/URLs/ranges, installed versions and proposed fix metadata are in `test-baseline.json`. Registry data is an execution-time snapshot, not independently verified chronology. Transitive parent records can reflect the same underlying issue; these are not 17 independently demonstrated exploits.

| Severity | Installed package(s) | Tracking / handling |
|---|---|---|
| Critical | `cross-spawn@7.0.6` | P4-ADVISORIES: registry describes Windows command/argument-injection conditions. Linux diagnostic success does not establish Windows safety or remove the record. |
| High | `@grpc/grpc-js@1.9.16`, Firebase parent packages (`firebase@13.4.0`, Firestore/compat), `websocket-driver@0.8.1` | P4-ADVISORIES: trace actual production/build reachability and supported compatible fixes. Registry proposes some major-version changes; do not run `npm audit fix --force` blindly. |
| Moderate / low | Ten moderate and one low records, including dependency/tooling chains | Review full recorded set, dependency scope, exposure and regression plan. No blanket dismissal because a dependency is transitive/dev-only. |

No dependency or licence metadata was changed to get a green result. The existing licence-pattern gate's clean output does not address these advisories or the separate 28 provenance reviews.

## 7. Remediation tasks and gate decision

These task IDs are the tracking/remediation references required by Prompt 4. They are local engineering tasks, not fabricated GitHub issues or completed approvals.

| Task | State / owner function | Required evidence to close |
|---|---|---|
| P4-NATIVE | BLOCKED — build/release engineering | Cleared reproducible ordinary `npm ci` on a clean checkout, actual native binaries/builds/notices, same-source tests and artifact identity. Fresh `--ignore-scripts` install is insufficient. Earlier native install environment failures are preserved, not relabelled passed. |
| P4-RIGHTS | BLOCKED — owner / rights reviewer / engineering | Resolve Prompt 2 PROV-01–05 and all relevant review entries; no name/current-upstream licence assumption or feature deletion. |
| P4-MAPS | DEFERRED/RED — final-hardening engineering | Reproduce/fix Property existence (`features.spec.ts`) and Address verification (`tenant.spec.ts`); preserve live-provider distinction, browser assertions and gate evidence. |
| P4-BROWSER | BLOCKED — QA/release engineering | Cleared isolated browser/helper binaries and execution authority; fresh E2E/lock/promote with exact source, no remote live data, failures/skips/repeats recorded. A collection-only run cannot close this. |
| P4-ENTERPRISE | OPEN — QA / identity engineering | Dedicated collection/configuration decision for nine omitted enterprise browser tests, synthetic actor fixtures, isolated data root, actual negative approval/restart/layout execution. No hidden skip or weakened assertions. |
| P4-HUMAN | NOT RUN — product owner / insurer reviewers | Original 50-scenario checklist reconciliation; owner microphone/voice result and explicit personal signoff, then separate exact UMA/Liberty acceptance. Neither typed commands nor WAV simulation satisfies this. |
| P4-ADVISORIES | OPEN — dependency/security engineering | Applicability/ancestry analysis of 17 advisory package records, reviewed compatible fixes and regression/reproducibility evidence. No blind force-update. |
| P4-FLAKE | NOT MEASURED — QA | Repeatable isolated runs with browser/device matrix and repeat/flake results after holds clear; no unsupported zero-flake claim. |
| P4-WARNINGS | OPEN — engineering | Review 37 existing ESLint warnings, large chunks, mixed import and future Vite config-loader compatibility warning without hiding diagnostics. |
| P4-AUXILIARY | BLOCKED / NOT RUN — QA / runtime owners | Reconcile nonportable staging import fixtures and placeholder test script, isolate runner tests, establish approved QA-agent and k6 prerequisites; see seven auxiliary entries in the test map. Do not run inherited or credentialed executors to fabricate coverage. |
| P4-CI | LOCAL STRUCTURE VERIFIED, remote run not claimed — engineering | Review independent-gate/timeout/artifact workflow changes and inspect a real Actions run; no auto-dispatch of held manual executor workflows. |

**Gate decision:** the baseline is understood and reproducible as a **diagnostic capture procedure**, but the clean-checkout/native/runtime/insurer baseline is **not passed**. No feature work or Prompt 5 has started. Maps stay last; rights, security and release holds remain independently binding.

## 8. Reproduce safely on a clean checkout

Use the reviewed Prompt 4 commit on the mandated branch, with Node **24.13.0** and no customer data, `.env`, remote targets or held model installation. Review the runner before execution. The commands below are diagnostic only, and still require the ordinary dependency-source review appropriate to the environment.

```sh
node --version  # must be the pinned project-compatible Node 24 runtime
npm ci --ignore-scripts  # diagnostic; deliberately NOT the normal/native install gate
node scripts/run-test-baseline.mjs
# Expected current exit: 2 (BLOCKED), not a release-green exit 0.
# Evidence: the newly printed .cache/test-baseline-*/summary.json and logs.
```

If the host has Node 22, the exact wrapper used here is `npm exec --yes --package=node-linux-x64@24.13.0 -- ...`. The runner prepends its own Node directory for npm children. A clean source/native/binary baseline has **not** been reproduced by this session; P4-NATIVE is open. Do not call this procedure a certified clean production build.

Generator recipe, matching the inspected CI job (run twice with `--output-dir` set to `a` and `b`, then recursive diff):

```sh
python3 scripts/generate_test_data.py --seed 42 --tenants 2 --claims 200 --duplicate-claims 10 --duplicate-policies 5 --mule-accounts 5 --shared-agents 5 --shared-devices 5 --shared-addresses 5 --innocent-controls 20 --cross-insurer-cases 5 --output-dir .cache/prompt4-generator/a
```

## 9. Rollback and preserved boundaries

Revert only the bounded Prompt 4 tooling/CI/evidence commit after review. There is no database migration, customer-data import, dependency/lock update or deployed feature to roll back. Do not reset the whole branch, remove tests/locks, clear provenance reviews, change `server/releasePolicy.ts`, or execute historical DNS/deployment rollback commands. Acceptance-generated outputs were restored separately after copying fresh evidence.

Protected SHA-256 values remain:

- `server/releasePolicy.ts`: `d835be6863ae9eeccca8959e5224075ec598d6c338277851f4fd4ce01c8322f2`
- `package-lock.json`: `dd5f1b1017124dda2ab55b6007434b5108574ea60ad70b951ef7b2bacb745518`
- `docs/delivery/BUILD_PROGRAMME.md`: `e1b3695ad6f97a3d0a58d13b842cdfed9639c6406c1fc35629d0c32577f8f95b`

No merge, deployment, secrets/provider use, live insurer import, real microphone recording, portal Submit, claimant contact, payment or recovery demand was performed. UMA/Liberty data planes and exact lawful-purpose/environment authorities were not invented. Build authorisation is not release approval.

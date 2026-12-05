# Prompt 1 remediation 02 — reconcile baseline regressions without hiding blockers

**Overall gate: BLOCKED. No Prompt 2 work.** The owner authorised autonomous sequential continuation, not bypassing failed gates. See [autonomous execution rules](AUTONOMOUS_RUN.md). This report supplements, rather than rewrites, the [original baseline](BASELINE.md) and [deep-link fix](PROMPT1-REMEDIATION-01.md).

## Scope and evidence for changing test expectations

An uncapped run on the prior deep-link fix selected **118 tests: 105 passed, 9 failed, 4 skipped**, exit **1**. No test was stopped by a failure-count cap. Seven failures reflected source changes already merged before this remediation:

| Recorded source change | Stale assertion | Reconciled check |
|---|---|---|
| `9cfc7db252b9538f437c24c618e24e0a467e824e`: rename Claims to Claims queue | Exact old Claims button in desktop and mobile navigation | Exact Claims queue button; retain URL, active-state, collapsed-width and mobile-dismissal assertions |
| `701ac3a4d2ff1264bcfe282696c8b69c51c6ba93`: merge Manager into Value's role switch, rename heading | Value overview on `/manager` | Assert redirect to `/`, Claims manager role selected, Six-month book heading, then the original claim-to-SIM/RICA flow |
| `61e20c5f9c86b4652cd82da7a430fbd34b5bd0db`: consolidate AI tools into AI agents tabs | AI chat sidebar button under the old group | Navigate using the current AI agents menu then chat tab, retaining actor attribution, body-replacement, SIM/RICA and real-file-chooser assertions; add explicit legacy chat/activity/browser redirect coverage |
| Recorded grouped navigation in `src/components/LayoutShell.tsx` | Arbitrary minimum 43 buttons, actual 38, preventing all destination checks from running | Pin every current label/path independently in `navigation-contract.ts`; compare the entire actual menu, click every expected destination, then issue every typed voice command from a different page and assert its independently expected path |
| `54a96554288ad41feed8d9b24dbc720f4ab4e2f4`: align practice ledger with the workspace seed | Hardcoded recovered R50,000 in two PDF/board checks | Independently sum bank-matched seeded entries plus the R30,000 sample case; assert that total on statement and board, exactly one case posting, R30,000 row amount, bank-match text and outstanding two-person Finance signatures |

The current synthetic fixture contributes R201,500; the sample case contributes R30,000; the expected combined **fictional** balance is R231,500. This is not real recovered cash, insurer evidence or Finance signoff. Expected arithmetic does not call the production `totals()` helper or read an expected amount from the output under test. The PDF-related checks still inspect the companion server statement rendered on screen, not an independent extraction from the PDF binary; do not overstate their coverage.

The exact menu contract is not generated from the running UI. Source was inspected when authoring it, and later deletions, duplicates, renames or wrong destinations must fail. Three new Node tests pin its count/uniqueness/local paths, check all name resolutions, and refuse command phrases containing approve/reject/pay/send/hold/delete. Real speech accuracy is not proven by typed-command tests.

**No application/server implementation, seed, dependency version, map adapter or release policy was changed in this follow-up.** Existing live-map tests and their assertions remain intact. No skips, retries or timeout increases were added. Test titles and `docs/LOCKED.json` remain unchanged.

## Changed files

- `tests/e2e/enterprise-shell.spec.ts`: exact renamed Claims queue selectors.
- `tests/e2e/features.spec.ts`: verify the intentionally consolidated Manager role view.
- `tests/e2e/tenant.spec.ts`: current AI navigation and stronger synthetic recovery reconciliation.
- `tests/e2e/voice-mic.spec.ts`: exact menu and independently expected click/typed-voice paths; remove fixed 150 ms waits and same-page false-positive risk.
- `tests/e2e/navigation-contract.ts`: separately pinned 38-destination contract.
- `tests/e2e/navigation-deep-links.spec.ts`: retain legacy chat/activity/browser tool reachability after consolidation.
- `tests/ci-gates/navigation-contract.spec.ts`: three contract/safety tests.
- `.gitignore`: exclude disposable `.cache` dependency-install probes; no install artifacts or binaries committed.
- `docs/delivery/README.md`, `AUTONOMOUS_RUN.md`, this report: authorisation, evidence, stop conditions and PR limitation.

## Commands and results

All commands ran at repository root. Host Node is 22.22.3; execution uses Node 24.13.0 via the wrapper below. Tests still use the earlier diagnostic dependency installation, **not** a verified clean native installation. Logs named below are ephemeral `/tmp` files; this report records their durable results.

### Browser commands

All browser commands used this exact environment prefix, with the individual isolated data directory specified below:

```sh
DISABLE_HMR=true LD_LIBRARY_PATH=/tmp/ct-browser-libs/lib CT_CHROME=/tmp/chromium NAHASHIELD_DATA_DIR=/home/user/claim-trace/.data/DIRECTORY CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only
```

| Directory | Command after environment prefix | Exit | Result |
|---|---|---:|---|
| `autonomous-baseline-red` | `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run test:e2e` | 1 | 118 total; 105 passed, 9 failed, 4 skipped |
| `autonomous-nav-green` | `npm exec --yes --package=node-linux-x64@24.13.0 -- npx playwright test tests/e2e/enterprise-shell.spec.ts tests/e2e/voice-mic.spec.ts tests/e2e/navigation-deep-links.spec.ts tests/e2e/features.spec.ts tests/e2e/tenant.spec.ts --workers=1 --grep 'sidebar collapses\|executive board\|every menu\|claim shows the extra\|audit actor\|consolidated AI'` | 0 | 7 passed, no skips |
| `autonomous-recovery-green` | `npm exec --yes --package=node-linux-x64@24.13.0 -- npx playwright test tests/e2e/tenant.spec.ts --workers=1 --grep 'recovery desk closing\|recovery desk state survives'` | 0 | 2 passed, no skips |
| `autonomous-baseline-final` | `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run test:e2e` | 1 | 119 total; 113 passed, 2 failed, 4 skipped; 5.6 minutes |

A static-check failure found that `toSorted()` is outside this repository's configured TypeScript library target. The test was changed to copying then `sort()` rather than expanding the application's language target. A further full browser run and both local release-gate scripts were executed after this compatibility correction; their final evidence is recorded in the completion section below.

### Static, unit, build and software acceptance

| Command | Exit | Result |
|---|---:|---|
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/navigation-contract.spec.ts` | 0 | 3 passed |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test tests/ci-gates/delivery-baseline.spec.ts tests/ci-gates/navigation-contract.spec.ts` | 0 | Final 6 passed, no skips; release guard and honest evidence classification preserved |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run lint` (initial) | 2 | Test-only `toSorted()` library-target errors; corrected without changing tsconfig |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run lint` (rerun) | 0 | Typecheck passes |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run lint:eslint` (including final new tests) | 0 | 0 errors, 37 warnings |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm test` (initial) | 0 | 600 total; 599 passed, 1 skipped |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm test` (with new contract tests) | 0 | 603 total; 602 passed, 1 skipped |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run build` | 0 | Build passes; large-chunk and mixed-import warnings remain |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run test:acceptance` | 0 | 38 passed; 6/6 software invariants, not customer/Finance acceptance |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run check:licenses` | 0 | 724 production packages scanned; not a complete provenance/legal clearance |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run check:wording` | 0 | 103 files scanned |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test server/mapsApi.test.ts src/lib/maps/externalLinks.test.ts` | 0 | 10 passed; deterministic synthetic API contracts, data-gap labels, evidence hashing, draft-only proof request and tenant readback controls; not live OSM proof |

### Clean-install recheck without TLS bypass

```sh
mkdir -p .cache/prompt1-clean-install
cp package.json package-lock.json .cache/prompt1-clean-install/
NODE_OPTIONS=--use-system-ca npm exec --yes --package=node-linux-x64@24.13.0 -- npm ci --prefix /home/user/claim-trace/.cache/prompt1-clean-install
```

Exit **1**. Using the installed system CA removed the earlier certificate-verification message but did not make required download endpoints reachable. Canvas prebuild installation failed with `Client network socket disconnected before secure TLS connection was established`; node-gyp fallback attempted Node 24.13.0 headers from `nodejs.org` and failed with `ECONNRESET`. TLS verification was not disabled. The working dependency tree and lockfile were not replaced by this isolated probe. This environment cannot currently prove a clean native install; use a permitted clean CI/development runner with the required package/native/browser download access. Do not remove native checks or convert skipped model/media runtime checks into passes.

## Remaining environmental and acceptance blockers

The two full-browser failures are unchanged live-service-dependent checks:

1. `features.spec.ts`, `map and building check and address check load`: live geocoding cannot provide the expected building-footprint result here.
2. `tenant.spec.ts`, `found address shows a SHA-256 evidence record and a street-level photo link`: live geocoding does not yield the evidence result here.

Four browser checks are skipped by their existing conditions: live address data, absent OSM-outline live data, real Vosk model with fake microphone, and recorded-WAV speech transcription. The unit suite still has one existing model/runtime skip. They are **not passes**. No real microphone or owner voice/independent human checker evidence is claimed.

Native installation/media runtime, authoritative production routing/served commit, unresolved historical provenance references, insurer isolation/privacy/Finance/DR approval and controlled live-data authorisation remain open as recorded in the original baseline. Test reconciliation alone does not satisfy those controls. `npm run test:all` was not executed as a combined command; its components were run separately and the failing E2E component prevents a combined pass claim.

## Final full-browser and local release-gate completion

The final sequential process completed with exit **1**. It ran these commands in order, with the browser environment prefix above and fresh isolated synthetic roots for each:

| Directory | Command | Exit | Result |
|---|---|---:|---|
| `autonomous-baseline-verified` | `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run test:e2e` | 1 | **119 total: 113 passed, 2 failed, 4 skipped**, 5.3 minutes |
| `autonomous-lock` | `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run gate:lock` | 1 | Static list: 44 numbered locked tests present; browser selection: **52 total, 49 passed, 2 failed, 1 skipped**, 2.8 minutes |
| `autonomous-promote` | `PROOF_OUT=/tmp/ct-autonomous-promote-proof.json npm exec --yes --package=node-linux-x64@24.13.0 -- npm run gate:promote` | 1 | **GATE RED, 64/66 locked tests passed** (44 numbered plus additional locked checks); `Property existence` and `Address verification (v13 PASS)` returned UNEXPECTED |

No deployed target or `CT_URL` was supplied. These scripts only tested the local synthetic server; no promotion/deployment occurred. The two failures in each run were the unchanged live-map checks described above. No tests remained unrun due to a failure cap. The copied [local gate proof](remediation-02-gate-proof.json) preserves the actual RED result and all 66 locked outcomes.

The gate script records Git HEAD `461c371d` because the remediation tests were still uncommitted at execution. Its proof describes that working-tree test run, **not** a clean committed final build or a verified served production bundle (`served_bundle_has_commit` is null). Do not use it as release approval. The sandbox proof timestamp follows the sandbox clock; chronology caveats in the original baseline remain applicable.

`server/releasePolicy.ts` and `package-lock.json` remain byte-identical to the earlier baseline: SHA-256 `d835be6863ae9eeccca8959e5224075ec598d6c338277851f4fd4ce01c8322f2` and `dd5f1b1017124dda2ab55b6007434b5108574ea60ad70b951ef7b2bacb745518`, respectively. `docs/LOCKED.json` is unchanged. Generated tracked acceptance/browser artifacts were restored rather than committed.

**Decision: bounded stale-test reconciliation PASS; entire Prompt 1 BLOCKED.** Prompt 2–44 remain NOT STARTED, not queued as an unattended background build. Next safe steps are a permitted clean runner for native/runtime and live-service checks, independent review of the remaining baseline/provenance/production-boundary evidence, and insurer-specific controls before any live processing. Do not weaken the live-map checks, disable TLS verification, remove the release block or infer customer approval to make progress appear green.

## Review and rollback

- Manual review: independently inspect mobile/desktop Claims queue navigation, consolidated AI tabs, Manager role redirect and sample cash/Finance-signature distinctions. Typed commands are not evidence of speech recognition accuracy.
- Owner review stays in PR #7 while it is open; no merge is performed by this agent. The fixed session branch prevents separate concurrent PRs into `main` for every prompt.
- Rollback: revert this bounded follow-up commit after review. Changes affect tests, documentation and a disposable-cache ignore only; there is no migration, customer-data write or infrastructure rollback. Preserve the earlier deep-link fix unless separately reverting it.
- There is no deployment, DNS/domain change, real insurer import, external submission, claimant contact, payment or recovery demand. No secrets were used for external services.
- The agent must stop at the unresolved gate rather than claim an unattended background build of Prompts 2–44. The owner's authorisation remains recorded for later sequential work once blockers can be resolved safely.

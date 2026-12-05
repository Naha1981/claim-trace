# Prompt 1 — Protected delivery baseline

**Outcome: BLOCKED. No product features or production changes in this step.**

This report supersedes earlier test totals **for this baseline revision only**. It is not insurer acceptance, a security certification, or permission to upload real documents. The supplied [programme](BUILD_PROGRAMME.md) and its one-prompt/one-gate/stop workflow are recorded in [the delivery log](README.md). Prompt 2 has not started.

## 1. Source of truth and work protected

| Item | Observation |
|---|---|
| Repository | `Naha1981/claim-trace`; origin `https://github.com/Naha1981/claim-trace.git` |
| Fixed delivery branch | `arena/d4ca1e25-claim-trace`; no branch created/switched/renamed |
| Entry revision | `ca4676a` (previous implementation); entry working tree clean |
| PR #4 | GitHub reports MERGED, not merely open. This does not prove a production deployment. |
| Fetched `origin/main` / new baseline | `20619385917b77512dcca051877d1050ba8353ee` |
| Synchronisation | `git fetch origin main --tags`, then `git merge --ff-only origin/main`; 47 commits brought forward on this same branch, no cherry-picks or history rewrite |
| Newer work preserved | Account sign-in/reset/onboarding, account/workspace Postgres mirroring, role-scoped upload reads, media checker, video summary, D3 graph, navigation/layout changes and lockfile fixes |
| History boundary | `git rev-parse --is-shallow-repository` = `true`; 49 reachable commits after fetch. Integrity/provenance conclusions do not cover unavailable history. |
| Integrity | `git fsck --full --no-reflogs` exit 0, 14 dangling blobs. No prune, GC or destructive cleanup performed. |
| Known-good production build | **Unverified.** No fully green current-main release or production commit established. The earlier branch's partial test record is not a production known-good point. |
| Remote publication | No push, PR, deployment or tag created by this baseline step. |

Full machine-readable metadata and hashes: [`baseline.json`](baseline.json). The programme copy is byte-for-byte identical to the attachment (SHA-256 `e1b3695ad6f97a3d0a58d13b842cdfed9639c6406c1fc35629d0c32577f8f95b`).

**Clock discrepancy:** session assessment date is 29 November 2026; the supplied programme labels itself 5 December 2026 and the sandbox clock emitted `2026-12-05T01:31:02Z`. Preserve those source labels rather than invent a consistent chronology. An authoritative release/audit clock must be confirmed before recording insurer acceptance.

## 2. Recorded features/commits checked without importing anything

- `930e3fed` resolves to `930e3fedd7c34e1b4b7787516b72b54b92ca8dbe`, present in fetched main. Media checker code exists at `server/mediaCheck.ts`; this is not proof of model accuracy or deployed model availability.
- `rollback/pre-fmc` resolves to `373e02e661434a98fd2f42d732f45d9d07b300e1`, present in fetched main and matching the supplied rollback reference.
- `8fe0b24` was absent from fetched history; the GitHub commit API also returned HTTP 422, “No commit found”. Preview merge/deployment status for that exact revision is **unverified**. No cherry-pick attempted.
- Later video commits `894e3ca8aed3e5e6ffb9d00fd0e47ed11ba1e35b` and `96a03032b8012865b1c2bbc9d74d0bf6f4842442` are in fetched main, along with `server/videoSummary.ts`. The latter commit adds bearer authentication to the video fetch. Source presence is not actual render/playback/deployment evidence.
- D3/Fabric dependency and graph changes are present in main. Their feature/provenance audit belongs to later prompts; no accuracy or licence certification added here.
- The Notion decision record could not be read: the Notion connector reports **disconnected**. The owner can connect Notion in Arena or attach an export. The attached programme is preserved but not represented as the full Notion record.

## 3. Production boundary: unresolved, no changes authorised

The programme records `insurance-god-eye-view` as the public site's source. In contrast, `docs/ops/domain-front-door.md` historically records a Cloudflare `nahalabs-app-proxy` front door to a Railway origin and says the old globe repository remained on another worker URL. These records conflict about the current topology.

This repository contains production-domain references in docs, browser tests, verification scripts and map-source validation. It also contains:

- `render.yaml`: Node web service + managed Postgres reference; `npm install && npm run build`; no dedicated UMA/Liberty configuration or proved persistence/DR plan.
- `render.test.yaml`: explicitly nonpersistent synthetic test service, legacy branch reference and **Node 22**, conflicting with required Node 24.
- `.github/workflows/ci.yml`: Node 24.13.0; lint, dependency licence, wording, tests, acceptance, E2E and build.
- `scripts/deploy-pages.sh`: static preview script that creates/rewrites a separate preview-pages branch/worktree and pushes. **Not executed**, including because Arena work must remain on this session's branch.
- Historical domain/rollback instructions. **Not executed.** Added prominent holds in the two relevant docs without deleting their history.

No DNS, Cloudflare, Railway, Render or other production target was modified. A known origin URL in an old document is not proof of its current source commit. Obtain an owner-confirmed topology/build inventory before preparing a cutover.

## 4. Runtime, installation and baseline gates

The package engine is `>=24.13.0 <25`; `.nvmrc` and CI select 24.13.0. Default sandbox Node is **22.22.3**, npm **10.9.8**. All checks below used the existing npm lockfile with Node 24.13.0 via:

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- <command>
```

Do not mistake npm's inherited user-agent string for the child runtime: a direct runtime probe reported `process.version = v24.13.0`.

### Clean install is not established

`npm ci --no-audit --no-fund` **failed, exit 1** at native `canvas`: the prebuilt download could not verify its certificate, then the fallback build failed fetching Node 24 headers (`ECONNRESET` to nodejs.org). This sandbox has an outbound-host allowlist. No certificate-validation or TLS-security bypass was used. The exact cause on a customer/CI host must be assessed separately: GitHub CI metadata reports its install succeeded.

A separately labelled diagnostic install, `npm ci --ignore-scripts --no-audit --no-fund`, succeeded with 870 packages. It intentionally does **not** prove native binaries are installed:

- importing `canvas` is unavailable;
- `ffmpeg-static`'s JavaScript module loads but its referenced executable does not exist;
- no system ffmpeg was found;
- the media model is absent and its model-dependent test skips.

Tests that inspect video slide specifications are not video encoding/MP4 playback tests. Do not ship the diagnostic installation as a working media environment.

### Initial source-revision results

Exact invocations, exit codes and counts are retained in [`baseline-checks.json`](baseline-checks.json). Temporary raw logs are `/tmp/ct-p1-*.log` in this sandbox; they are not durable release artifacts. No credentials or real claim documents were used.

| Check | Result |
|---|---|
| Focused existing `server/modelPolicy.test.ts` | PASS: 3/3; release guard continues to reject non-synthetic mode |
| `npm run lint` | PASS, exit 0 |
| `npm run build` | PASS, exit 0; large bundle and ineffective dynamic-import warnings remain |
| `npm test` before added baseline checks | **PARTIAL**, exit 0: 594 total, **593 passed, 0 failed, 1 skipped** |
| `npm run test:acceptance` | PASS, exit 0: 38 software-map checks, 6/6 harness invariants; not insurer or commercial acceptance |
| `npm run check:licenses` | PASS, exit 0: 724 production packages scanned; not a full provenance/legal audit |
| `npm run check:wording` | PASS, exit 0: 103 files scanned; narrow scanner |
| `node scripts/check-lock.mjs` | PASS, exit 0: 44 locked entries present; not execution of the full lock gate |
| Browser suite, initial environment | FAIL, exit 1: 9 passed, 6 failed, 1 interrupted, 99 not run; stale preview HMR port collision caused WebSocket page errors |
| Browser suite, corrected environment | **FAIL**, exit 1: **83 passed, 6 failed, 3 skipped, 23 not run** of 115, with an explicit six-failure stop cap |
| `npm run test:all` | NOT RUN as a combined command; constituents checked individually, no combined-pass claim |
| `npm run gate:promote` | BLOCKED / NOT EXECUTED: release baseline not green, no approved target, no release approval |
| `npm run gate:lock` | NOT EXECUTED in full; standalone lock-list preflight only |

The first browser run was environment-confounded: the older local preview occupied HMR port 24678. Stopped that stale local preview and reran with `DISABLE_HMR=true`, one worker and a fresh synthetic data root. Those WebSocket failures disappeared; other failures remained. Disabling development HMR is a test-environment setting, not removal of assertions.

Corrected browser command:

```bash
DISABLE_HMR=true \
LD_LIBRARY_PATH=/tmp/ct-browser-libs/lib \
CT_CHROME=/tmp/chromium \
NAHASHIELD_DATA_DIR=/home/user/claim-trace/.data/programme-prompt1-e2e-clean \
CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only \
npm exec --yes --package=node-linux-x64@24.13.0 -- \
npm run test:e2e -- --workers=1 --max-failures=6
```

`/tmp/chromium` and its library directory were available in this sandbox from the earlier synthetic browser check; they are not repository/deployment assets or a guarantee of clean-machine reproducibility. On a properly provisioned test host, install Playwright's supported Chromium/dependencies and omit those two override variables. Use a **new**, isolated synthetic data root for each comparison.

### Browser failures to remediate, not conceal

| Task | Observed result | Treatment |
|---|---|---|
| BASE-002a | Sidebar collapse test times out looking for a button named exactly “Claims” | Compare changed navigation/accessibility semantics with the locked product requirement; do not merely delete or weaken the test |
| BASE-002b | Executive 390px test times out on the same navigation locator | Mobile navigation and financial-state path must be retested after the requirement/test reconciliation |
| BASE-002c | Claim extra-checks test cannot find “Value overview” at `/manager` | New route/layout and existing test diverge; establish the intended customer path and test it end-to-end |
| BASE-002d | Address check cannot obtain the expected building-footprint response | External map host is unavailable under sandbox restrictions. Requires approved connected-host test plus explicit unavailable-state coverage; not a successful lookup |
| BASE-002e | “Open documents” voice route loses `#workforce-tools`, arriving at `/ai-agents` | Reproduce hash/deep-link preservation through legacy route redirects |
| BASE-002f | Sample recovery PDF expected bank-matched R50,000 but reported R231,500 | Current workspace-derived sample ledger and hardcoded test amount differ. Needs independent source-to-ledger reconciliation; neither change an expected amount blindly nor describe this fictional amount as actual cash |

Skipped browser checks in this bounded run: live open-address data; fake-microphone real Vosk loading/listening; missing-OSM-outline wording. The unit skip is `mediaCheckEvidence: a solid-colour png scores without throwing when the model is present`. Unrun checks after the failure cap are not passes. No inference is made about whether remaining tests would pass.

### Remote main CI is already red

[GitHub run 47461072028](https://github.com/Naha1981/claim-trace/actions/runs/47461072028), at exactly the fetched main revision, reports failure in “Playwright e2e (local server, synthetic data only)”. Earlier install/typecheck/ESLint/licence/wording/unit/acceptance steps succeeded there; its build step was skipped. Hosted raw-log download failed under this sandbox's network restriction, so exact hosted failure assertions are **not** asserted to be the same as the local failures above.

## 5. Repository hygiene / secret screening

A limited scan of **569 tracked UTF-8 text files** for selected private-key, GitHub-token, AWS-access-ID, Google-API-key and Slack-token patterns found one API-key-shaped value in `firebase-applet-config.json`. Values are deliberately not copied here. This is browser-imported Firebase client configuration (`src/lib/firebase.ts`), not established evidence of an exposed private server credential. An owner must review API restrictions, quotas and Auth/Firestore security rules. No key was exercised, changed, rotated or sent externally. No full-history/entropy/secret-store scan or security certification is claimed.

No private credential filename appeared in the limited filename-pattern check. `.env.example` is tracked; local `.env*` files are ignored. `.data`, dependency/build outputs and model files are ignored. Some browser/acceptance reports, screenshots, voice archives, OCR data and vendor assets are already tracked. Preserve their history; inventory their provenance in later prompts. Do not commit new generated reports or test/runtime data as proof of readiness.

Acceptance/browser runs regenerate tracked baseline reports. Those incidental changes are restored after extracting the truthful new baseline summary; no customer/source work is discarded. Raw browser screenshots are synthetic-only scratch artifacts; the manual reproductions and exact failure locations above are the retained evidence for this step.

## 6. Blocker register and decisions needed

| ID | Blocker / next safe action | Required owner |
|---|---|---|
| BASE-001 | Reproduce normal locked install on an approved build host with valid CA chain, native prerequisites and allowed downloads; verify actual canvas/ffmpeg/model runtime. Do not ship an ignore-scripts install as complete. | Engineering/build operator |
| BASE-002 | Resolve the six bounded browser failures above and remote-main E2E failure, then rerun the full suite without early stop. Classify actual product defects versus obsolete expectations using approved requirements. | Engineering + product owner |
| BASE-003 | Supply Notion connection/export; locate recorded `8fe0b24` or correct its repository/ref; reconcile feature and decision history. Shallow history limits provenance. | Product/repository owner |
| BASE-004 | Confirm actual domain → front door → origin → repo → exact served commit and known-good rollback target. No surprise production change. | Product + infrastructure owner |
| BASE-005 | Supply an approved local media-model test artifact/manifest and validated connected integration environment; resolve skips and record rendering/accuracy limitations. | Engineering + model/data owner |
| BASE-006 | Review the tracked Firebase client-key restrictions and backend rules; perform an approved broader secret/security audit. No unproved “secret leak” or certification claim. | Security/project owner |
| BASE-007 | Reconcile Node 22 test-deployment blueprint with Node 24 runtime and native binary plan; define durable data root/backup architecture separately for each insurer. | Engineering/operations |
| BASE-008 | Establish authoritative audit/deployment time and reconcile source-document/date labels. | Delivery/operations owner |

No feature work or step 2 was started. The baseline step has safely exposed the issues, but its required gate is **BLOCKED** until remediation/evidence is reviewed. The response to missing production controls is to implement and verify them in order, not rename a demo, remove warning text or disable the live-data guard.

## 7. Files changed and tests added in this step

- `docs/delivery/BUILD_PROGRAMME.md`: preserved supplied programme.
- `docs/delivery/README.md`: permanent working agreement and step ledger.
- `docs/delivery/BASELINE.md`: this report, failures and remedial tasks.
- `docs/delivery/baseline.json`: immutable source/branch/runtime/guard metadata and limited-screening findings without secret values.
- `docs/delivery/baseline-checks.json`: machine-readable command results; distinguishes process exit from acceptance, diagnostic install and skips.
- `docs/PROMOTE.md`, `docs/ops/domain-front-door.md`: warning only; historical instructions retained but not authorised for execution.
- `tests/ci-gates/delivery-baseline.spec.ts`: documentation provenance, honest skipped/unexecuted result classification, and preserved live-data refusal checks. No product/runtime code changed.

Run the new focused tests with:

```bash
npm exec --yes --package=node-linux-x64@24.13.0 -- \
npx tsx --test tests/ci-gates/delivery-baseline.spec.ts server/modelPolicy.test.ts
```

Final post-documentation checks: **6/6 focused tests passed**; TypeScript and build exit 0; full automated suite **597 total, 596 passed, 0 failed, 1 skipped**; acceptance harness **38 passed, 6/6 software invariants**. Exact entries are in `baseline-checks.json`. These results do not cure the installation, browser or authority blockers.

## 8. Reproduction and rollback

For installation, start from this baseline revision on an approved host, select Node 24.13.0 and run the unmodified `npm ci`, then the commands in `baseline-checks.json`. Do not upload real documents to reproduce any check. For the navigation failure, open the synthetic `/manager` flow and follow the Claims/extra-checks path; for the deep-link failure, use the typed voice command “open documents” and inspect whether the target anchor survives the route redirect.

This step applies no database migration, deployment, DNS change or customer-data operation, so no production rollback is needed. The pre-step local revision `ca4676a` is retained in history/reflog; no reset or switch was performed. `20619385917b77512dcca051877d1050ba8353ee` is the source reference for reverting **only** the docs/test changes from this step if requested. Do not revert the 47 newer main commits to “fix” the baseline, and do not treat either revision as a proved production rollback artifact. After a future reviewed baseline commit, use its explicit revert commit rather than resetting shared history.

**Stop:** obtain owner review and remediation authority for Prompt 1. Do not silently begin Prompt 2 or a production deployment.

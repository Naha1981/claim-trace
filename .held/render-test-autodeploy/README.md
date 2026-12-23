# Held change (not applied, not in git)

Owner's decision, 17 Dec 2026: this stays **off `main` and out of every pull request until the
January reset of GitHub Actions minutes**. `main` stays exactly what is deployed, one change at a
time. The files are kept untracked in `.held/`, and a local pre-commit hook refuses commits that touch
them or add `autoDeployTrigger`. Keep the patch current, so January is a one-line decision:
`git apply --check .held/render-test-autodeploy/render-test-autodeploy-checksPass.patch`.
If the sandbox is replaced, recover both files from commit 6c0c3df36c80d8267c7e539f5df3a0eaae904b81
(`docs/ops/held/`), which GitHub still serves by its full id.

## `render-test-autodeploy-checksPass.patch`: claimtrace-test deploys itself after CI passes

**Status: held until the January reset, whether or not the patch is ready.** GitHub Actions has used
its included minutes until 1 January. While checks cannot run, "After CI Checks Pass" would block
every deploy rather than gate it, and "On Commit" would ship unchecked code, so neither is switched on
before then. Until then:
- Before each merge, run the full test suite and every gate locally, and put the numbers in the pull
  request.
- After the merge, the owner deploys by hand and posts the build id from `/api/health`. A merge is
  unfinished until that build id is posted.

**What it changes:**
- `render.test.yaml` and `docs/ops/render-evaluation.proposed.yaml`: `autoDeploy: false` becomes
  `autoDeployTrigger: checksPass` (Render's current field; `autoDeploy` is deprecated).
- `tests/ci-gates/render-blueprints.spec.ts` and `render-evaluation.spec.ts`: they now require
  `checksPass` for the test copy only, keep `autoDeploy: false` for every other blueprint, and refuse
  `commit` or `autoDeploy: true` anywhere.

`render.insurer.yaml` is not touched. The insurer's service stays on deliberate releases: never below
`83ed5b1`, the disk means deploys are not zero-downtime, and the insurer knows when changes land.

**Apply (in January, as its own merge):**
1. On a branch of its own: `git apply .held/render-test-autodeploy/render-test-autodeploy-checksPass.patch`, then all CI gates
   (`node node_modules/tsx/dist/cli.mjs --test tests/ci-gates/*.spec.ts`; 479 of 479 passed when
   prepared).
2. Merge, then deploy by hand once more and confirm the build id.
3. In Render: `claimtrace-test`, Settings, Auto-Deploy: **After CI Checks Pass**. If the service is
   linked to a Blueprint, the sync applies the same value from the file.

**The checks Render will wait for.** These are the check runs GitHub attaches to a commit on `main`
(seen on the merges of #98, #99 and #100). All four must finish `success`:

| Check | Workflow | What it covers |
|---|---|---|
| `test` | ClaimTrace CI | Typecheck, ESLint, licence, dependency audit, provenance, wording, unit, integration, fuzz and CI-gate tests, component tests, acceptance pack, Playwright end-to-end, production build, production memory budget. About 15 to 18 minutes |
| `postgres-integration (16)` | ClaimTrace CI | Isolation and restart tests on PostgreSQL 16 |
| `postgres-integration (17)` | ClaimTrace CI | The same on PostgreSQL 17 |
| `mock-data-generator` | ClaimTrace CI | The seed-42 sample generator is deterministic |

Render treats `success`, `neutral` and `skipped` as passed. **No deploy** happens if any check fails,
if a job is not started (as when minutes run out), or if the commit has no checks at all (for
example a `[skip ci]` merge). Each of those fails safe, but silently: the site stays on the old build.

**Not gates for Render:**
- CodeRabbit runs on pull requests only.
- Pages runs on another branch.
- The Security workflow (CodeQL, gitleaks, trufflehog, semgrep, trivy and osv-scanner) is switched
  off because it failed on every run. If it is switched back on, its jobs join the required set
  automatically. Switched on unfixed, it blocks every deploy.

**What these checks do not prove:**
- Render's build runs `npm run build`, which also runs `scripts/install-browser.mjs`; CI does not. If
  that step fails on Render, the build fails and Render keeps the old version: no outage, no deploy.
- No check talks to the live site. Run `node scripts/post-deploy-check.mjs <url>` after a deploy that
  matters, and confirm the build id.

**Minutes.** One CI run uses about 21 to 23 billed minutes (`test` alone is 15 to 18). A merge costs
about 45: one run on the pull request, one on `main`. Every extra push to an open pull request costs
another run. If the minutes run out mid-month, deploys stop silently again, so keep confirming the
build id after each merge.

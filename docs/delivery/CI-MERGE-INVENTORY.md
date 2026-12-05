# CI merge-checkout inventory reconciliation

**Root cause reproduced; local technical gates pass; remote verification pending.** Session date 2026-11-29 UTC. Raw host/Actions timestamps report 2026-12-05 and are retained as observations, not calendar authority.

## Diagnosis and bounded correction

Diagnostic commit `1dbfcd0` produced actionable annotations on [run 47518635862](https://github.com/Naha1981/claim-trace/actions/runs/47518635862), job `145669749450`: two failing tests in `tests/ci-gates/persistence-readiness.spec.ts`, source hash reproducibility (line 34) and browser-storage lexical inventory (line 43). Typecheck, ESLint, licence-pattern/provenance-completeness/wording, components, acceptance, Playwright, build, generator and artifact retention steps succeeded. This is step status, not remote assertion totals or legal/release clearance. Raw logs/artifact downloads still redirect to inaccessible hosts (EOF); no bypass attempted. The synthetic unit artifact was successfully retained by Actions for three days; annotation results were retrieved through the normal API.

The PR merge checkout `495ceedc3172ea1ca8ff0f53b733f463613cfc8e` differs from branch head `1dbfcd0` by exactly three files: App adds the `/annotate` import/render, routes registers it, and EvidenceAnnotator is added. They come from inherited main `e851e6c`, included in base `9a0a75a`. Branch-only local tests did not see these main-only changes. No native/provider/concurrency hypothesis is needed to explain these reproduced failures. Earlier failed runs lacked assertion details; do not retroactively claim their complete failure set is proven.

Merged current main into the **same active branch** using `git merge --no-ff origin/main`; local merge commit `963ce9193aec646a6091241387932783924fb792`. No branch switch, PR merge or deployment. Preserved the inherited feature byte-for-byte as the PR merge checkout would see it; no existing source route/UI removed.

Before updating inventory, focused persistence tests reproduced **4 pass / 2 fail**, exit 1, with exact assertion details: App hash mismatch and missing EvidenceAnnotator browser-storage signal. After manual source review, inventory changes:

- Re-reviewed App import/render and route registration; append old/new hashes rather than deleting checks.
- Add EvidenceAnnotator source hash, browser surface mapping and `localStorage` lexical signal.
- Record its actual storage semantics: `ct-annotate-drafts`, up to ten canvas JSON drafts including image data, case labels/timestamps, shared per-origin key with no tenant/user scope. Mutable/deletable copies; no source authentication, custody seal, server report inclusion, trusted approval or approved retention. Live insurer data remains unauthorised; copy/sealed-original UI language is not independent evidence of a seal.
- Current inventory: 68 source hashes, 30 browser signals. Historical captures retain prior counts. All risk anchors and all 12 NOT_ACCEPTED database requirements unchanged. No architecture/design acceptance or Prompt10 production implementation.

This corrects stale source-review data after reconciling inherited main, **not an application-runtime fix or weakened assertion**. No test removed, skipped, mode-forced or threshold relaxed. No dependency, release-policy, schema, migration, production data, secret, provider or live integration change.

## Commands/results

```bash
git fetch origin main refs/pull/7/merge
git fetch origin 495ceedc3172ea1ca8ff0f53b733f463613cfc8e
git diff HEAD 495ceedc3172ea1ca8ff0f53b733f463613cfc8e -- src
git merge --no-ff origin/main -m "Reconcile current main annotation workspace on active branch"
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-finding-review-focused.mjs tests/ci-gates/persistence-readiness.spec.ts
# exit 1; 4 pass / 2 fail, before inventory correction
npm exec --yes --package=node-linux-x64@24.13.0 -- node /tmp/ct-finding-review-focused.mjs tests/ci-gates/persistence-readiness.spec.ts tests/ci-gates/ci-unit-diagnostics.spec.ts tests/ci-gates/test-baseline.spec.ts
# exit 0; 20 pass / 0 fail-skip-TODO, after correction
npm exec --yes --package=node-linux-x64@24.13.0 -- node scripts/run-test-baseline.mjs
# exit 2, overall BLOCKED; capture .cache/test-baseline-XukkgV
```

Safe focused wrapper text and all logs are embedded in [durable evidence](ci-merge-inventory-evidence.json); no reliance on `/tmp` persistence. Full final baseline: **871 unit = 870 pass / 1 existing media skip / 0 fail-TODO**, 11 component checks, synthetic acceptance 38 / 6 invariants. Typecheck, lint (37 existing warnings), build, licence-pattern, provenance completeness, wording and static lock pass. Strict provenance remains BLOCKED (28 open reviews); 119 browser tests collected, **0 executed locally**. Generated acceptance churn restored. Full-baseline exit 2 remains accurately BLOCKED, not converted to release acceptance.

## Limits and rollback

New-head remote CI is required before any engineering merge. Existing rights/native/privacy/legal/Finance/independent-plane/design/DB/report/court/insurer acceptance holds and full-product/maps-last requirements remain. No claim of payment, legal compliance, admissibility, release readiness or complete browser/annotation acceptance. Engineering PR/merge permission does not waive failed checks or approve production architecture.

Forward inventory reconciliation is preferred. Reverting only inventory while keeping `/annotate` intentionally restores these two failing checks. Never delete the inherited feature or weaken the exact scan/hash assertions to make checks green. If runtime rollback is independently required, coordinate the three inherited source files and inventory in a reviewed change, preserving browser drafts and source/history; do not blindly clear localStorage. No runtime data was read or changed during this work.

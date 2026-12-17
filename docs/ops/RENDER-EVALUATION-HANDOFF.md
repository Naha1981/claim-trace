# Existing Render evaluation service: inspected, not deployed

## Target identified by the owner

Public application: **https://claimtrace-test.onrender.com/**. Service name is inferred from the URL and repository template (`claimtrace-test`); actual Render service ID, owner/workspace, linked repository, plan, deployed commit, region, storage bindings and dashboard access have **not** been verified. No credential is requested or stored here.

Read-only public inspection returned:

- `/` rendered the ClaimTrace application, explicitly describing fictional/synthetic records and a visitor sample workspace. No sign-in or private records were accessed.
- `/api/health` returned `status: ok`, `service: nahashield`, `build_id: B_7ckpDJ`, `db_mode: local-persistent`, `durable_storage.enabled: true`, `connected: true`, `files_synced: 366`, `login_on: true`, and `residency_region: demo-render-synthetic-only`.
- `/dummy-testing.html` rendered the main financial/sample dashboard, **not** the new “ClaimTrace dummy-document testing” download page. This is consistent with a **SPA fallback** or routing/deployment mismatch, not proof that the latest fixture page exists. A200 response alone is insufficient. The fetch returned rendered text, not a raw response header/build-file capture.

These are point-in-time public responses, **not** an authenticated configuration audit or proof of durability, restoration, region residency, access enforcement, build identity or production readiness. `build_id` is not a verified Git SHA. In particular, the response's durable mirror flags do not establish transactional PostgreSQL persistence or independent insurer isolation.

The public service is reachable from this inspection; that does not prove every user/browser path or upload works. No upload, analysis, job, sign-in, audit-refresh command or other mutation was sent to this shared service. The separate Arena “Sandbox not found” gateway was not repaired by finding a Render URL.

## Repository correction

**Update (17 Dec 2026): the live site is behind `main`.** `https://claimtrace.nahalabs.co.za` is served by the
Render service `claimtrace-test`: `https://claimtrace-test.onrender.com/api/health` reports the same `build_id`
(`Fjv7Ezqh`) and the same figures. That build is older than PR #98 (its health reply has no `data_storage` field),
so PRs #98 to #100 are merged but not live. The old copy comes from Render itself, not a cache in front of it:
Render's own address serves it, and the server sends app pages and `/api/health` with `Cache-Control: no-store`.
The cause is `autoDeploy: false`, and there is no deploy hook. To publish: Render dashboard, service
`claimtrace-test`, **Manual Deploy, Deploy latest commit** (branch `main`). Then confirm `/api/health` shows a
`build_id` other than `Fjv7Ezqh` and the page source contains "did not finish loading".

**Update (12 Dec 2026):** `render.test.yaml` now matches the proposal below: Node 24.13.0, `branch: main`, locked `npm ci`, `autoDeploy: false`, synthetic and rules-only modes, sign-in on, scheduler off, and a generated auth secret instead of an external-model key prompt. `render.yaml` describes the separate paid evaluation stack (`nahashield-web` plus a PostgreSQL database). A CI check (`tests/ci-gates/render-blueprints.spec.ts`) keeps every root blueprint on these settings. **If `claimtrace-test` is linked to `render.test.yaml` with Blueprint sync, the next sync will apply these settings and restart it.** Data on that free service is not kept across restarts either way.

The text below records the earlier state, when `render.test.yaml` still specified Node 22 and an old feature branch. A **new, non-applied** `docs/ops/render-evaluation.proposed.yaml` template specifies:

- Node24.13.0; `npm ci --include=dev && npm run build`; `npm start`. Development dependencies are needed for the existing build and runtime `tsx` start command.
- `branch: main`, `autoDeploy: false`; no automatic deployment or alternate branch push. This session still works and pushes only on its tracked Arena branch; main here is the post-merge deployment source, not a workspace branch switch.
- `CLAIMTRACE_DATA_MODE=synthetic`, `CLAIMTRACE_MODEL_MODE=rules_only`, `NAHASHIELD_LOGIN=on`, `NAHASHIELD_SCHEDULER=off`.
- Existing template's free plan, sample org identifier and synthetic region label retained. No infrastructure, database/disk, paid plan, model API key or production credentials provisioned.

This template is **not a snapshot of live dashboard settings**. The public health response already differs from the old comments claiming no persistence. The repository does not establish whether the service is Blueprint-managed or manually configured. The new proposal file is not a deployment action or a change to the existing Blueprint. If the existing service uses Blueprint auto-sync, changing its linked template may update/restart it: confirm that setting and the source file before any actual configuration change. Do not claim a repository edit proves deployed settings.

Final complete local diagnostic **xugxNV exit2/BLOCKED:1302unitPASS1existingmediaSKIP0FAIL100componentPASS38syntheticacceptancePASS6invariants**. Typecheck/ESLint/licences/non-strictprovenance/wording/build/staticlock/E2EcollectionPASS; strict28open. Broad452PASS0FAIL0SKIP. Exact commands/source/protected/log identities: `docs/delivery/render-evaluation-handoff-evidence.json`. No new skip or acceptance waiver.

Five local fixed-shape source-contract tests cover version/CI alignment, locked build/source/manual deploy, policies/no secret placeholders, unchanged declared plan/no provisioning and handoff limits. They are not a full YAML/Render schema validator or an actual remote deployment test. Standard build and synthetic tests remain required; tests do not accept production gates.

## Controlled update of this existing evaluation service

An operator with access to the **Render dashboard** must perform the external actions. Arena has no connected Render deployment tool for this session. No Render API/deploy-hook credential is requested, printed, read or called.

1. Identify the exact existing web service behind the supplied domain. Check linked repository is `Naha1981/claim-trace`, existing deploy branch and current deployed Git SHA. Record those identifiers privately in the operator's release record. Do not assume the template proves them.
2. **Do not recreate** the service or blindly apply/reconcile a Blueprint. Do not change plan/region/database/disk/data-root/identity/auth-secret bindings as part of this code update. Preserve existing source and runtime records. Establish a verified backup/recovery plan for the current synthetic state before any restart. Free/local/mirrored storage may not survive a restart; a health flag is not restore evidence. If persistence or rollback behaviour is unclear, stop and obtain that review first.
3. Keep sign-in and existing auth secrets. **Do not disable sign-in**, rotate secrets, delete accounts/state, register fabricated approvals or reset stores to get a green screen. Confirm rules-only/synthetic mode and scheduler-off settings are intentionally selected for this evaluation. Do not configure real insurer feeds, model egress, bank connections or live processing.
4. Wait for the handoff/proposal PR to merge and exact-head CI to finish. Select the final merge commit from that PR, not an unreviewed branch head or arbitrary “latest”. In Render, use **Manual Deploy → Deploy a specific commit** if supported for this service. Check the displayed SHA is the intended merged code. If the dashboard cannot select an exact commit or applying Node/build changes would deploy another revision, stop and resolve that with the operator; do not mutate main/history or disable gates to force it.
5. Set/confirm the supported Node24.13.0 and locked build command in the existing service settings where needed. Configuration changes may restart/deploy a service: review the dashboard's action before saving. Follow the operator's approved deployment/backup ordering. Preserve other reviewed bindings. Do not enable auto-deploy just to trigger a release.
6. After the operator deploys, verify the Render-reported Git SHA, build logs and successful health check. The random health build ID alone does not identify the revision. Inspect the browser build footer where present and compare against the selected SHA; investigate a mismatch.
7. Open `/dummy-testing.html`. It must show **ClaimTrace dummy-document testing**, visible ZIP/CSV/Excel/PDF links and fictional-data warnings—not the main dashboard. Download and inspect the CSV/PDF and ZIP file signatures/content; a200 login page or SPA fallback is not a valid download. Use the same origin and keep auth in place.
8. In an authorised test account and isolated synthetic workspace, exercise dummy intake and historical review following `docs/delivery/DUMMY-DOCUMENT-TESTING.md`. Confirm six CSV/Excel rows, four source-labelled paid rows / R103,000 (including the deliberate duplicate), one unknown / R9,000 and one pending / R12,000; simple PDF two records / R43,000. These are supplied-row expectations, not distinct bank debits or verified savings. Test role denial and separation without using real records. Do not run uncertain commands again just to infer an outcome.
9. Record actual pass/fail, commit, selected role, fixture, storage/backup/restore evidence and outstanding issues. Stop on access/persistence/integrity failures. Rollback of application code is not rollback of already recorded data or jobs; do not overwrite retained source/results/exports.

**Do not upload real historic or live insurer documents.** Historical records are personal/financial data too. This build still refuses non-synthetic data mode. Removing that refusal, changing an environment string or declaring a profile approved would not implement the missing controls.

## Release distinction

This is an update proposal for the owner's existing **evaluation** service, **not a production handover** or replacement for the all-feature product requirement. No deployment was executed, publicly deployed SHA attested, data migration run, backup verified or insurer accepted by this change. Both existing `render.yaml` and `render.test.yaml` remain unchanged to avoid unintended Blueprint auto-sync or storage/environment reconciliation. Neither is an approved production provisioning plan.

All34 features, prevention/recovery, all claim stages, investigator/manager reports, counsel-reviewed court package, six-month retrospective then live pilot and independent insurer planes remain required, with maps-last hardening. Named architecture/data-design review and production authorisation/financial/concurrency/privacy/rights/report-release/restore/operations/Finance/legal/insurer acceptance remain unaccepted. More than10 interested insurers is acknowledged demand, not a reason to invent configuration or sign-off. This document does not revisit commercial payment terms.

No working private insurer plane, uptime/SLO/restore guarantee, completion percentage or maintenance-free handover is asserted. The next external dependency is an authorised operator updating the verified Render service with the exact reviewed commit, not another app preview port. Prepared2026-11-29; observations are point-in-time tool responses, not a deployment certificate.


## Follow-on owner-reported startup failure

The owner subsequently reported PR37 merge4ab1774 built but failed mirror startup while old builde851e6c stayed live, with only mirrorURL configured/noexplicitCA/nocoreDATABASE_URL/Node22. Prior GET observations above are historical, not a successful deployment attestation. See [redacted startup diagnostics and exact mirror URL contract](MIRROR-STARTUP-DIAGNOSTICS.md). Do not unset the configured mirror, change storage/namespace/sign-in secrets or force local fallback to get a new build running. The new patch supplies stage-only errors; it does not inspect/repair the real mirror or infer its failure cause from the older generic message.

## Subsequent owner update

Owner reports “render is fixed” and requests continued product building. This is an owner-reported operational update, not an independently verified deployed SHA, restore/root-cause diagnosis, storage/rights/plane acceptance or live-data permission. No agent deployment, provider configuration, storage/namespace or sign-in secret change followed this update. Continue bounded product engineering without changing Render settings; historical startup evidence remains unaltered.

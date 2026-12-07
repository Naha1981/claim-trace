# ClaimTrace Forensic Intelligence Desk

**Status: implemented synthetic-evaluation foundation, not insurer production acceptance.** This is part of the existing ClaimTrace application at `/forensic-desk`, with the existing navigation, claim store, accounts, workspace isolation and financial ledger. It is not a separate application or an automatic fraud engine. The earlier implementation plan records the inspection and phased choices.

## What works

1. Sign in as a named investigation role; open the signed workspace; select an existing claim and record a necessary, lawful purpose. The display-role selector and bootstrap access code alone cannot grant Desk access.
2. Preserve an authorised UTF-8 `.txt` or text-layer PDF original, view extracted information and processing history, and download an integrity-checked exact original. Limits: 1MiB per original, 8 documents per investigation, 10 PDF pages, 64,000 extracted characters. PDF parsing runs in a separate child process, one concurrent job, 384MiB V8 heap and 15-second deadline; application fetch is disabled and inherited environment stripped. This is **not an OS sandbox** or total RSS limit. Apply container/network/process/volume controls before untrusted production documents. Scanned-image OCR is not added here; the existing Document Intelligence module and its separately reviewed PDF.js/Tesseract path remain available. No fake OCR success.
3. Run purpose-authorised public **FindME** searches after operator approval. Only a public GitHub username is accepted. Actual unmodified upstream `check_username` function AST and pinned catalogue are executed via isolated Python IPC. ClaimTrace owns canonical GitHub-only transport (no arbitrary URLs, redirects, cookies, credentials, private accounts or broad CLI). Five-second transport / 512KiB response / three-second classifier limits; 10 searches per actor/scope/hour and bounded concurrency. A 200 response is only `POSSIBLE_PROFILE / UNVERIFIED`, never identity verification. HTTP errors/challenges/TLS failures are inconclusive. No returned page body is retained. Username and canonical source URL are retained within the encrypted investigation.
4. Record notes, review exact permitted record-reference links and source dates, and inspect explainable indicators with innocent explanations. Missing dates remain unknown. Shared providers and multiple policies can be legitimate. No protected traits, names/surnames or facial matching are used as fraud predictors. The lightweight relationship panel is not a probabilistic identity-resolution model.
5. Propose an `UNVERIFIED` finding with supporting and contradictory document/search references. A **different** authorised reviewer explicitly chooses `CORROBORATED`, `CONFIRMED`, `CONTRADICTED` or `INCONCLUSIVE`, with reason. The actual pinned NahaLabs SDK tool barrier binds immutable result digest, source revision, 15-minute expiry and named reviewer; durable pre-effect and outcome audit must succeed before the target status is published. Sources include claim/evidence revisions, documents, notes, public searches, research and other findings. No automatic SDK approval prompt bypass: the authenticated explicit review request is the human action, and the server independently validates its exact binding. Stale, self-authored, expired, cross-scope and replay requests fail closed.
6. Export a JSON evidence report separating original evidence, extraction, notes, public leads, possible links, findings and financial categories. This is a traceable report, not a court-ready signed bundle or legal opinion. Suspected exposure uses the host claim amount. Authorised held amounts, established fraud, actual recoveries and verified savings remain **unknown/null**, not zero, and cannot be created by this Desk. Use the existing independently reviewed financial ledger. No claim rejection, delay, repudiation, payment or adverse-action endpoint is supplied.
7. Optional Last30Days technical research uses the **actual upstream stdlib date-window utility** plus a clearly identified ClaimTrace retrieval adapter for fixed public FindME/Last30Days/SDK GitHub commit topics only. Five requests/hour, bounded response/time. This is **not** the complete upstream social-search, credential discovery, multi-provider/cloud synthesis suite, and is not claimant research. Arbitrary text/topics cannot be exported. Public commit titles are untrusted data, not instructions or verified findings.

## Run locally (synthetic only)

Use Node24 (CI project version24.13.0) and Python3 on PATH. Normal existing installation is `npm ci`; no Python package installation or new npm dependencies are required. Keep the default model mode rules-only.

```sh
npm ci
npm run build
CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only NODE_ENV=production npm start
```

Use the existing supported named-account setup (or local synthetic test fixture below). No shared demo password is created by the application. Configure a stable existing authentication secret through deployment secret management, not source control. `NAHASHIELD_DATA_DIR` must point to protected persistent local storage. Keep TLS and deployment access protection enabled. The current release policy explicitly refuses non-synthetic data modes; an approval reference cannot override it.

FindME is disabled until `CLAIMTRACE_FINDME_PUBLIC_APPROVAL_REF` contains a non-secret reviewed operational purpose/source record. This setting is not legal clearance. Every search still needs an explicit per-investigation authorisation checkbox. Do not enter claimant information into the synthetic build. If Node reports a certificate error, repair system CA trust (this sandbox required Node24 `--use-system-ca`); never disable TLS verification.

Last30Days requires public `api.github.com` connectivity; FindME requires `github.com`. No upstream repository is auto-updated at startup. Exact commits, MIT notices and SHA-256 manifests are in `vendor/findme` and `vendor/last30days`. Broad upstream requirements, shells, install hooks, ten-thread CLI, 412-site catalogue expansion, login/private scraping and credential discovery are **not** enabled. Re-review changes before repinning. Repository metadata/activity is not an assessment of future maintenance or security.

## Offline field capture

Online, open the signed workspace, select Field capture, prepare/unlock its scope with a unique offline passphrase (14+ characters), and choose **Prepare offline app shell**. This works from a production build served over HTTPS (localhost is a browser secure-context exception), not a static preview pretending to have an API or an unbuilt Vite shell. Record the existing investigation UUID before leaving coverage.

Reopen `/forensic-desk` offline, choose the previously prepared opaque scope, unlock and save notes. Only static same-origin build assets and a generic shell are cached. API responses, credentials, documents, reports, external resources and model assets are not cached by the field worker. IndexedDB payloads use PBKDF2-SHA256/310,000 iterations, random salt, AES-256-GCM, per-record IV and scope-bound AAD. Keys are memory-only, cleared on hidden tab/account change/unmount/explicit lock. Browser auth storage is the existing application mechanism, not the encrypted note queue; this work does not certify the whole browser against XSS or endpoint compromise.

On reconnection sign in to the **same** named scope, unlock and choose **Reconcile & upload notes**. Web Locks serialize same-scope tabs; unsupported serialization fails closed. Before sending, the queue durably marks a record `uncertain`. A lost response is reconciled against a scoped server receipt before resend. Matching digest/actor/scope receipts make duplicate submissions idempotent. Only acknowledged records can be removed using the UI. No approvals, money instructions or claim effects are queued. Queue limit100 records; server receipts2000 per workspace. Corruption, wrong key, quota failures and mismatched receipts are held, never silently reset. Browser eviction, device loss or forgotten passphrases can lose unsent evidence; there is no recovery key service. Managed devices, passphrase policy and operator custody procedures are required.

## Storage, audit, access and retention

`forensic-desk.sqlite` is a local transactional adjunct, not the production canonical claims database. Payloads are AES-256-GCM encrypted with scope-bound AAD and random IV; WAL/FULL SQLite commits persist state and hash-chained audit together. A random 32-byte sidecar `.key` is created mode0600; missing key for an existing database, corruption or tamper fails closed. This key beside the database is **not** KMS, separate trust-domain protection or a defence against full host compromise. Back up and restore database/WAL/key consistently, protect volumes and access, and test disaster recovery. Hash integrity does not establish truth/authenticity. Audit is not externally anchored immutable/WORM evidence.

Investigations expire after30 days and reads/changes are then denied pending compliance purge. Named compliance/insurer-admin can purge investigation content; minimal audit and anti-replay receipts remain. Purging is an explicit operation, not an automatic scheduler, and backups/device copies require separate retention/deletion processes and legal-hold policy. Capacity:100 investigations,500 notes per investigation,100 findings,12MiB serialized state/10,000 audit events per workspace. Reaching capacity fails closed; a reviewed archival/export/deletion and scaling design is still required. Limits in the application process are not distributed rate limiting.

If a post-effect SDK audit fails, the finding stays `REVIEW_PENDING_AUDIT`, **not confirmed**. Do not blindly replay; preserve the incident/audit snapshot and seek reviewed reconciliation. A reconciliation endpoint and externally durable long-term audit pipeline are not supplied. A finding review never authorises a claim or financial effect. The separate existing claim-run model-narrative hold remains unchanged.

## Synthetic scenarios and model verification — honest holds

The screen includes five fictional exercises corresponding to the owner's Eastern Cape2021, Durban2021, KZN2025, insurer2022 and Durban2012 allegation descriptions, with no real personal information. They exercise the actual deterministic analysis, unknown dates, innocent explanations and separate money categories. **Independent primary-source verification of those historical descriptions is pending**: this environment's network access is restricted, and no historical news/court source was retrieved. They are not labelled documented historical cases, verdicts or evidence the tools would have detected them. Provide reviewed public primary documents/URLs for that remaining work.

Run `node scripts/local-model-doctor.mjs` to observe host architecture, memory/cgroup limits and runtime presence. Expected current exit2 means **blocked**, not success. This host observation found 2 logical CPUs, about3.85GiB RAM and no `llama-server`/`ollama` on PATH. No reviewed weights/runtime, actual model completion, throughput, cold-start or denied-egress test was available. No model is downloaded, started or silently replaced by a hosted proprietary/free-tier service. Before enabling `local_sdk`, provision reviewed FOSS runtime/weights with licence and byte hashes inside the approved boundary, deny egress/telemetry, and test real completions, resource bounds, cancellation, unavailable behavior and exact-result approval through the real adapter/audit sink on target hardware. A configured URL, doctor report or HTTP fixture is not inference proof.

## Repeatable checks

```sh
npm run lint
npm run lint:eslint
npm test
npm run check:licenses
npm run build
node scripts/run-forensic-e2e.mjs
node scripts/local-model-doctor.mjs # exit2 until separately provisioned/verified
```

The browser runner starts its own production server on port3791 with isolated disposable synthetic data and two named synthetic accounts, no actual operator environment or external searches/models. Install an approved Playwright browser separately; optionally set `CT_CHROME` to an existing browser binary. It proves the real UI/API/document path, mobile width, actual browser IndexedDB/Web Locks encryption, offline reload/new-tab unlock, lost-response reconciliation and two-user exact SDK review. It does not establish every browser/version, full browser restart/device reboot, power-cut recovery or insurer acceptance. `server/forensicDesk.test.ts` executes pinned upstream classification and date code with controlled HTTP responses, actual PDF.js and encrypted SQLite; a separate live public `octocat` classifier smoke test returned an unverified possible profile. Tests and review evidence are detailed in the delivery report.

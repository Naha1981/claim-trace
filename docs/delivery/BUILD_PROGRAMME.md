# ClaimTrace — Updated Insurer Delivery Build Programme

**Version:** 2.0  
**Prepared:** 5 December 2026  
**Repository:** [Naha1981/claim-trace](https://github.com/Naha1981/claim-trace)  
**Delivery customers:** UMA and Liberty  
**Working method:** VS Code + GitHub Copilot, one prompt at a time, with a test gate after every feature.

---

## 1. What this programme is for

This is the engineering delivery programme for getting ClaimTrace from its current engineering workspace to controlled, insurer-ready deployments for **UMA and Liberty**. Customer discovery, lead generation, and buyer validation are deliberately out of scope. The programme assumes these customers are waiting for delivery.

The goal is not to throw away ClaimTrace and rebuild it. The repository already contains substantial product work: claims workflows, sample insurer adapters, document intelligence, historical leakage review, evidence and audit features, role-based screens, sample tenant workspaces, claims agents, relationship graph components, recovery workflows, voice features, and operational tests. The job is to preserve what works, identify what is only a demonstration, complete the missing production controls, and prove each customer deployment separately.

**Delivery outcome:** two working, independently isolated insurer environments; controlled import of each insurer's approved data; defensible historical review; human-reviewed findings; evidence-linked financial reporting; and documented acceptance, rollback, backup, support, and operating procedures.

This is an engineering programme, not a legal opinion, security certification, POPIA certification, actuarial validation, or a promise that a fraud model will achieve a particular detection rate. Those approvals require the relevant insurer owners and qualified advisers.

## 2. Current repository and decision baseline

Copilot must verify this baseline at the start of work. Do not assume a status below is still current just because it was recorded here.

| Area | Recorded state on 5 December 2026 | Required treatment |
|---|---|---|
| Existing product | Many screens and workflows are reported built or live using fictional/sample data. | Audit and preserve; do not rebuild without evidence of a defect or gap. |
| Production website | `claimtrace.nahalabs.co.za` was recorded as running from a different repository, `insurance-god-eye-view`. | Do not replace, repoint, or disrupt it during engineering work. Plan a controlled migration only after explicit release approval. |
| Current data release | `server/releasePolicy.ts` rejects non-synthetic `CLAIMTRACE_DATA_MODE` and says live release is blocked pending insurer RLS/portfolio authorisation, privacy, Finance, and disaster-recovery acceptance. | Preserve the block. Do not delete, weaken, bypass, or hide it. Live data stays disabled until every release gate is evidenced and authorised. |
| Tenant isolation | App-level workspaces and authenticated tenant selection exist. The workspace layer uses local workspaces and a signing key; identity data is persisted separately. This is not proof of database-level isolation or portfolio permissions. | Test the existing boundaries and implement a production-grade insurer isolation design. |
| Storage | The codebase contains local JSON persistence and SQLite-backed features alongside PostgreSQL-related work. | Identify every data store. A production insurer environment must have a documented authoritative persistence path, backup and restore. |
| Test commands | `package.json` defines `npm test`, `npm run test:acceptance`, `npm run test:e2e`, `npm run test:all`, `npm run lint`, `npm run build`, `npm run check:licenses`, `npm run check:wording`, `npm run gate:promote`, and `npm run gate:lock`. | Use the scripts that exist; do not invent passing results. Record output for every gate. |
| Runtime | `package.json` declares Node `>=24.13.0 <25`. | Use a compatible Node 24 release and the repository's actual lockfile/package-manager convention. |
| Fake-media checker | Notion records it pushed to `main` at commit `930e3fed`, with rollback tag `rollback/pre-fmc` at `373e02e6`. Reported tests caught some generators but missed two AI faces from another generator; it remains a review lead, never a verdict. | Verify commit and tests. Expand multi-generator validation; do not lower thresholds without evidence. Never automate claim rejection or payment decisions from it. |
| Video summary | Notion records preview commit `8fe0b24`, a second-checker pass at mobile width, and an explicit Go + Sure to merge and deploy. The recorded preview produced 16 seconds while UI copy said 30 seconds; no autoplay was present. | Check actual `main`, deployed version, build and wording. Do not assume deployment is complete or preserve inaccurate duration copy. |
| D3 + Fabric.js | Approved for a relationship graph and evidence workspace, with Prevent / Discover / Recover views and Rand amounts. | Verify implementation and evidence linkage; do not imply a graph edge proves fraud. |
| Docling + Whisper | Docling was approved; Whisper was relayed as part of the voice workflow. | Verify exact approved scope and installed dependencies. Use source-page evidence and redaction. |
| Entity matching | Approved for matching people, phones, accounts, and addresses across claims and historical patterns. | Implement as explainable candidate matching for human review. No identity claim from a weak match. |
| n8n | Explicitly on hold because its licence was not accepted under the free/open-source-only rule. | Do not add n8n unless the licence decision is explicitly changed. Prefer existing code or a clearly licensed alternative. |
| OpenManus / computer use | The product owner reports that the repository originated from an OpenManusBot clone and includes computer-use/agent functionality. Earlier literal code search did not establish the precise source lineage. | Audit actual imported code, dependency tree, licence obligations and provenance. Do not silently remove it or assume a name search proves it is absent. |

### Important technical facts Copilot must check

- `server/releasePolicy.ts` currently enforces synthetic-only release. This is a deliberate safety gate, not a bug to remove.
- `server/workspaceIsolation.ts` contains app-level workspace selection and a local signing key. It must not be presented as proof of database RLS or insurer portfolio authorisation.
- `server/identity.ts` persists tenant, user, session and identity-audit state to a local file by default. Confirm the current production persistence plan before using this for insurer identities.
- `server/workspaceApi.ts` describes its claims workspace APIs as in-memory/sample-data only. Trace every route and data store rather than assuming all features share one production database.
- `server/syntheticGraph.ts` is explicitly a synthetic graph. Do not treat its seeded graph as live insurer intelligence.
- The current `package.json` includes a broad test suite and release-gate scripts. Use those actual scripts and preserve their intent.

## 3. Non-negotiable product and safety rules

1. **One prompt, one feature or engineering outcome.** Copilot must not proceed to the next prompt on its own.
2. **Test before continuing.** Every prompt must add or update tests, run its focused tests, then run the agreed regression gate. A failed, skipped, blocked, flaky, or unexecuted test is not a pass.
3. **No fake evidence.** Never fabricate a successful test, insurer sign-off, Finance approval, data import, recovered Rand amount, security certification, POPIA approval, or deployment.
4. **Synthetic first.** Use fictional data until the appropriate insurer has authorised the exact environment, dataset, purpose, users, and processing arrangement.
5. **Human decision-making.** AI and rules create explainable leads and recommendations. They do not autonomously repudiate claims, stop or release payments, decide beneficiary eligibility, submit recovery demands, contact claimants, or make other adverse decisions.
6. **Evidence before conclusions.** Every material finding must point to source records, extraction location, transformation history, rule/model version, reviewer, and resolution. A score is not proof.
7. **Money labels must be precise.** Keep separate: suspected anomaly value, verified duplicate/incorrect payment, potentially recoverable amount, legally approved recovery amount, demand issued, and cash actually received and bank-reconciled. Do not label all of these “saved”, “found”, or “recovered”.
8. **No demographic proxy scoring.** Do not use race, ethnicity, language, surname, religion, disability, or other protected/sensitive traits—or proxies for them—in risk scoring.
9. **No cross-insurer data sharing.** UMA data must never be visible to Liberty, and Liberty data must never be visible to UMA. Shared model training or cross-insurer graph matching is off by default and requires explicit lawful authority, contractual approval, and a separate design review.
10. **No unauthorised external actions.** Agents may research, prepare, summarise and draft. External submission, payment instruction, claimant communication, recovery demand, or portal Submit action needs a named human approval and an auditable confirmation step.
11. **Preserve rollback.** Every deployment has a known-good build, database backup, migration rollback plan, and tested restoration route.
12. **No surprise production release.** Copilot must stop at deployment approvals. It may prepare deployment assets, but it must not push secrets, import real claims, repoint DNS, or promote to production without the owner's explicit instruction and the insurer's required approval.
13. **Licence discipline.** Check licences and notices before adding dependencies, models, datasets, fonts, or copied code. Do not add n8n under the current hold.
14. **Keep the existing production site safe.** `claimtrace.nahalabs.co.za` is recorded as served by another repository. Do not assume this repository is the source of that deployment.

## 4. How to use these prompts

- Open the local `Naha1981/claim-trace` repository in VS Code.
- Create a working branch before the first code change.
- Paste **Prompt 0** into Copilot Chat and keep its rules in the working context.
- Paste Prompt 1, then Prompt 2, and so on, one at a time.
- Review Copilot's changed-file list, test evidence, screenshots and decisions before accepting the result.
- If a prompt reports `BLOCKED`, resolve the blocker and rerun that same prompt. Do not skip ahead.
- Keep a delivery log containing prompt number, branch/commit, changes, tests, screenshots, unresolved risks and human approval.

### Standard test gate

For every feature, Copilot must first identify and run the narrowest relevant tests, then run the repository regression checks. At minimum, when the project can run locally:

```bash
node --version
npm run lint
npm run build
npm test
npm run test:acceptance
npm run test:e2e
```

The full combined command is:

```bash
npm run test:all
```

Also run relevant repository gates when applicable:

```bash
npm run check:licenses
npm run check:wording
npm run gate:promote
npm run gate:lock
```

Do not claim a command passed if it was not executed. If a command cannot run because a service, secret, environment, browser, database, or approved test account is unavailable, report it as **BLOCKED**, state exactly what is missing, and provide a safe synthetic alternative where possible.

---

# 5. Sequential Copilot build prompts

## Prompt 0 — Permanent engineering instructions

```text
You are the senior engineering team working inside the existing Naha1981/claim-trace repository. This is an existing ClaimTrace product, not a greenfield rewrite. Deliver it for two confirmed insurer customers: UMA and Liberty. Do not perform buyer discovery, lead generation, or sales validation.

Work strictly one prompt at a time. Implement only the task I give you. Do not start the next task or silently expand scope. Before changing code, inspect the relevant existing implementation and tests. Preserve working features, routes, UI, data, history, and licence notices. Prefer small, reversible changes.

Every change must include tests. Run focused tests first, then npm run lint, npm run build, npm test, npm run test:acceptance, and npm run test:e2e when the environment supports them. Use npm run test:all as the combined regression command. Run licence, wording, promotion and lock gates where relevant. Record exact commands, exit codes, skipped tests, blocked tests and failures. Never invent a passing result.

The default data mode is synthetic. Never disable, bypass, weaken, or remove server/releasePolicy.ts or any other live-data release guard merely to make a test pass. Never ingest real insurer claims, personal information, payment data or identity documents without explicit insurer authorisation for the exact environment and purpose.

All detection, AI and graph features produce leads for human review. No automated repudiation, payment hold/release, beneficiary decision, recovery demand, claimant communication, or portal submission. Two-person approval is required for controlled Finance actions. Preserve evidence provenance and audit trails.

UMA and Liberty must have independently isolated data planes. No customer may access another customer's claims, documents, users, keys, logs, graph, agents, embeddings, backups or exports. Shared control-plane metadata must not contain claim-level personal information. Use separate database, object storage namespace/bucket, encryption key material, credentials and deployment configuration per insurer unless an approved architecture decision proves an equally strong boundary.

Do not use race, ethnicity, language, surname or other protected/sensitive traits, or their proxies, as risk features. Keep suspected, verified, legally recoverable, demanded and cash-recovered Rand amounts distinct. Never claim recovered value without bank reconciliation.

Check licences before adding any package, model, dataset or copied code. n8n is on hold under the current licence decision. Audit OpenManus/computer-use provenance; do not silently remove or misrepresent it.

Do not repoint claimtrace.nahalabs.co.za, alter DNS, deploy to the existing production site, change customer data, or use secrets until explicitly authorised. Current production is recorded as served by another repository. Deployment preparation is allowed; production cutover is not.

At completion, return: (1) what changed, (2) files changed, (3) tests added, (4) exact commands and results, (5) screenshots or reproducible manual steps, (6) remaining risks, (7) rollback instructions, and (8) PASS or BLOCKED. Stop and wait for my next prompt.
```

## Prompt 1 — Protect the repository and establish a safe baseline

```text
Prepare the repository for controlled delivery. Do not implement product features yet.

Inspect git status, current branch, HEAD commit, tags, remotes, uncommitted changes, generated files, secrets accidentally tracked, and the current deployment configuration. Confirm the main branch and identify the current known-good commit. Create or document a dedicated delivery branch from the correct starting point. Do not discard or overwrite local work.

Verify the recorded fake-media commit 930e3fed and rollback tag rollback/pre-fmc (373e02e6), and inspect the video-summary merge/deployment status for commit 8fe0b24. Check whether these commits are in this repository's current main branch. If they are not, report exact divergence and do not cherry-pick automatically.

Check whether claimtrace.nahalabs.co.za is configured in this repo's deployment files. Do not change it. Identify the different production repo boundary and add a warning to the deployment docs if needed.

Add a simple engineering baseline record with repository revision, branch, date/time, Node version, package manager and lockfile, deployment references, and existing uncommitted changes. Do not put secrets in the report.

Tests: run git integrity checks and the non-destructive available lint/build/test baseline. Do not alter release policy. Report all pre-existing failures separately from new failures.
```

## Prompt 2 — Audit OpenManus, computer-use code and software provenance

```text
Audit the origin and licensing of the existing agent/computer-use functionality. The product owner reports that ClaimTrace originated from an OpenManusBot clone. Do not rely only on a text search for the words OpenManus or OpenManusBot.

Inspect git history where available, NOTICE and licence files, imported source directories, package dependencies, lockfile packages, comments, copied assets, models, browser automation tools, MCP servers and portal-runner/computer-mcp.mjs. Identify original upstream repositories and exact versions/commits where evidence exists. Distinguish verified provenance from unknown provenance.

Produce a component-by-component provenance register: component, purpose, source URL, version/commit, licence, required notices, modifications made, current use, data access, security risk and remediation. Run the repository licence check. Flag any incompatible, missing, non-commercial, unclear or attribution-requiring licence for human review. Do not remove functionality or add n8n.

Add tests or CI checks for licence manifest completeness where practical. Do not make legal claims that a package is safe to use commercially merely because the code compiles. Stop if a material licence conflict is unresolved.
```

## Prompt 3 — Build an accurate feature inventory and status map

```text
Create a verified feature inventory from the current source code, routes, tests, UI navigation, database schemas, deployment files and current branch. Compare it with the 5 December 2026 ClaimTrace decision record supplied by the product owner.

For each feature, mark exactly one status: production-connected, implemented but synthetic/sample-only, preview-only, approved-not-built, partial, broken, retired, or unverified. Include source files, route/component, data store, external dependencies, test coverage, customer impact, and the remaining work required for insurer use.

Explicitly inventory: claims dashboard and ledger; historical leakage upload; CSV/XLSX/PDF/JSON adapters; Document Intelligence; Docling; Whisper/voice; claim and payment events; evidence vault; RBAC/MFA; tenant workspaces; portfolio access; POPIA page; SIM/RICA sample signals; map check; D3 graph; Fabric.js workspace; fake-media checker; adjuster video summary; Claims-Agents; browser/computer use; portal fetch/form fill; webhooks/connectors; recovery desk; Finance approvals; manager dashboards; logs/analytics; backups; deployment and release gates.

Do not mark a sample-data screen as production-ready. Verify the video-summary 16-second/30-second wording mismatch. Verify the fake-media multi-generator miss is still documented. Record that Docling and entity matching were approved but may still be queued. Record that n8n remains held.

Deliver a feature matrix and dependency map. Avoid code changes unless a small missing documentation file is necessary. Run documentation lint/wording checks if applicable.
```

## Prompt 4 — Establish a repeatable test baseline

```text
Inspect package.json, CI workflows, acceptance tests, Playwright configuration, the existing 50-case “Act as the pilot contact” pack, worked-case tests, fuzz tests, connector tests, agent tests, synthetic-data gates and release-lock tests.

Run the tests that can safely run in this environment. Capture exact test totals, passes, failures, skips, flaky tests, browser/device coverage, and environment assumptions. Confirm which tests are synthetic-only and which require a person, microphone, external account, secret or insurer sign-off. Preserve the distinction noted in the current test record: some checks require the product owner's voice or explicit sign-off and cannot be automated.

Create a test baseline report and a test-to-feature map. Add missing test scripts only when necessary, and do not weaken a test to obtain a green result. Ensure CI runs the appropriate lint, build, unit, acceptance, E2E, licence and wording gates. Do not label the current suite a security certification.

Gate: the baseline must be reproducible on a clean checkout. Any existing failure must be listed with a tracking issue or remediation task. No feature work until the baseline is understood.
```

## Prompt 5 — Lock the product requirements and data definitions

```text
Create or update the ClaimTrace product requirements and domain glossary based on the existing code and approved rules. This is a claims-stage revenue protection and recovery system for South African life and funeral insurance.

Define the main actors, workflows, claim states, policy states, death evidence, beneficiary/claimant relationships, payment events, evidence classes, investigation statuses, recovery statuses, appeal paths, consent records, audit events and approval roles. Separate pre-payment claim review from retrospective review of already-paid claims.

Define precise financial terms and formulas for: suspected anomaly value; confirmed incorrect/duplicate payment; potentially recoverable amount; legally/contractually approved recovery amount; demand amount; amount received; bank-reconciled cash recovery; prevented payment; and net realised benefit after fees/costs. Prevent double-counting where multiple findings point to the same transaction.

Write acceptance criteria for UMA and Liberty as separate insurer configurations. Include insurer-specific fields, file formats, statuses, policy rules, payment-reference rules, time zones, currency, date formats, benefit types and authorised reviewer roles. Do not invent either insurer's actual field mappings—use explicit TBD items until supplied in an authorised mapping workbook.

Document non-goals: automated adverse decisions, demographic scoring, unsupported external verification claims, and cross-insurer data sharing. Add tests for money classification and key state transitions.
```

## Prompt 6 — Document South African privacy, insurance and decision controls

```text
Create an engineering control register for South African insurance deployment. This is not a legal opinion. Map the software controls that need review against POPIA, applicable insurance conduct/recordkeeping requirements, insurer policies and contractual obligations. Cite authoritative sources already supplied or have the compliance owner provide them; do not invent legal interpretations.

At minimum, design controls for purpose limitation, data minimisation, lawful processing basis and consent where applicable, operator/responsible-party roles, notices, access controls, special personal information, security safeguards, operator agreements, retention/deletion, data-subject requests, breach response, prior authorisation assessment, automated decision-making safeguards, and cross-border processing/residency assessment.

For every processing purpose, record data categories, data subjects, source, recipient, purpose, lawful basis to be confirmed by the insurer, retention, access roles, processors, hosting region, transfer locations and human owner. Specifically flag that identity linking across responsible parties and significant automated decisions require legal/Information Officer assessment; do not assume the product itself makes those determinations.

Ensure high-impact outputs are explainable and reviewable; provide a route for a person to consider representations and correct data. No model score may itself trigger an adverse decision. Deliver a control-to-feature matrix, open legal questions, and testable engineering requirements.
```

## Prompt 7 — Threat model ClaimTrace for insurer workloads

```text
Perform a threat model for two separately operated insurer environments. Include attacker types, assets, trust boundaries, attack paths, likely impact, mitigations, tests and residual risks.

Cover web/API auth, session theft, tenant identifier tampering, IDOR/BOLA, SQL injection, file upload/parser attacks, ZIP bombs, malicious PDFs and office files, prompt injection in documents, model/provider leakage, agent tool misuse, browser automation, webhook replay, SSRF, credential theft, key compromise, local filesystem exposure, log leakage, backups, exports, support access, insider abuse, supply-chain/licence risk, denial of service, queue poisoning and disaster recovery.

Treat AI agents, document parsers, browser automation and imported data as untrusted. Define sandbox boundaries, timeouts, file-size and decompression limits, network egress allowlists, least privilege, audit requirements and human approval points. Define break-glass support access with time limits and audit evidence.

Add threat-model tests for the highest-risk paths. Do not claim “secure” from a paper review alone. Return a prioritised risk register with blocking P0/P1 issues.
```

## Prompt 8 — Approve the target architecture before major refactoring

```text
Using the verified inventory, design the target production architecture as a modular monolith first, with separately deployable background workers where needed. Do not split into microservices unless measured requirements justify it.

For the first two insurer customers, propose independent data planes: separate application deployment/configuration, database, encrypted object storage, encryption keys, secrets, queues, backups, logs and network/service identities for UMA and Liberty. A NahaLabs control plane may manage tenant provisioning, licence/entitlement, deployment health and version metadata only; it must not hold claim-level personal information or evidence.

Compare dedicated database per insurer with shared database plus row-level security. Recommend the safer practical path for the first two customers and explain operations, migration, costs, restore and future scale. Every tenant-owned table still needs explicit ownership and audit metadata. Any future shared mode requires tested database enforcement, not only frontend filtering.

Document data flow for browser, API, database, file storage, queue, AI provider, external connector, audit log and backup. Record hosting region and transfer assumptions as unverified until confirmed. Create architecture decision records and migration stages. Do not implement until the ADR is reviewed.
```

## Prompt 9 — Design the canonical claims and evidence data model

```text
Design the canonical relational data model for ClaimTrace without deleting existing schemas or sample data. Trace current entities, interfaces and serialization formats before proposing changes.

Include insurer/workspace, user, role, portfolio, product, policy, person reference, claimant, beneficiary, claim, claim document, evidence item, extraction result, source record, payment event, investigation, finding, graph node/edge, review decision, appeal, recovery case, recovery demand, receipt/reconciliation, consent, data-subject request, approval, model/rule version, integration and audit event.

Use immutable IDs, explicit tenant ownership, timestamps, currency as integer minor units, decimal-safe rate calculations, source references, soft-delete/restriction where appropriate, and append-only event history for material decisions. Avoid storing unnecessary personal data. Do not use SA ID number or other sensitive identifier as a general-purpose primary key. Design tokenisation and duplicate handling with privacy review.

Provide ERD, migration plan, indexes, data dictionary, retention tags and representative synthetic fixtures. Add schema validation tests. Do not implement migration until the design review passes.
```

## Prompt 10 — Make PostgreSQL the authoritative production persistence layer

```text
Trace every current data store used by ClaimTrace: local JSON workspace files, identity persistence, SQLite graph/audit stores, in-memory maps, local uploads, PostgreSQL code and any other stores. Produce a read/write inventory and identify what is lost on restart or isolated to one process.

Implement the approved PostgreSQL repository/data-access layer and versioned migrations for production domains. Use transactions for related writes, parameterised SQL, bounded connection pools, migration locking, health checks and safe startup failure. Keep synthetic/demo persistence isolated from production. Do not silently fall back to local JSON or in-memory storage if PostgreSQL is unavailable.

Add integration tests against a disposable PostgreSQL instance, migration up/down or forward-recovery tests, restart persistence tests, transaction rollback tests, concurrency tests and connection-failure tests. Include a safe, repeatable way to reset only synthetic test data.

Do not migrate real insurer data. Document how existing sample/demo state is retained or migrated. Do not mark PostgreSQL as authoritative until every production-critical domain in the inventory uses the approved path.
```

## Prompt 11 — Implement independent insurer data-plane isolation

```text
Implement the approved insurer isolation architecture for UMA and Liberty. For the first two production environments, prefer separate deployment, database, object storage, key material, queue credentials and service secrets unless the approved ADR states otherwise.

Create explicit tenant provisioning configuration and immutable insurer identifiers. A request must be bound to the authenticated tenant from trusted server-side identity, never from a client-supplied tenant header or workspace cookie. Support portfolio/branch/UMA-specific administrator scopes only when configured by the insurer.

Ensure exports, PDFs, spreadsheets, search indexes, embeddings, graphs, temporary files, logs, caches, agent memory, queued jobs, webhook events and backups are tenant-contained. Support access must be scoped and audited. Never expose a shared cross-insurer search or relationship graph.

Add adversarial integration tests: UMA user requests Liberty claim ID; Liberty user requests UMA evidence URL; tenant ID/cookie/header is tampered; queue job references the other tenant; export URL is replayed; storage path is guessed; cache key collides. Each must deny access without leaking existence or data. Run all regressions. Do not release if any cross-tenant test fails.
```

## Prompt 12 — Harden authentication, sessions and insurer identity lifecycle

```text
Audit the existing custom authentication, password hashing, JWT validation, MFA/TOTP, refresh sessions, logout, disablement and recovery. Do not replace working code blindly.

Define production identity integration for each insurer: SSO/OIDC/SAML capability if required, local account fallback policy, MFA requirement, provisioning/deprovisioning, session lifetime, idle timeout, token rotation, password reset, MFA reset, recovery codes, lockout/rate limiting, device/session review and emergency account controls. Never invent an insurer's identity provider configuration.

Implement only the approved path with secure secret rotation, issuer/audience/algorithm validation, session revocation and audit trail. Reject malformed/expired tokens with no visitor/demo fallback. Demo authentication must remain isolated from insurer environments. Ensure no default or shared admin credentials exist.

Add unit and integration tests for token forgery, wrong algorithm/type/issuer/audience, expired and revoked sessions, replay, MFA replay, disabled user, password reset, logout, rate limits and demo-token crossover. Document insurer configuration fields as TBD until supplied.
```

## Prompt 13 — Complete RBAC, portfolio access and maker-checker permissions

```text
Audit the existing RBAC matrix and every API route, not only UI visibility. Map each current role to least-privilege capabilities for policyholder/beneficiary, agent, assessor, claims manager, investigator, senior investigator, head of recoveries, Finance, compliance, legal, executive, insurer admin and NahaLabs support.

Implement server-side object-level authorisation for claim, policy, portfolio, evidence, document, finding, graph, recovery case, report, export, user, integration and approval. Enforce both role and portfolio scope. Deny by default. Do not trust role or tenant values in request body, headers or browser state.

Enforce separation of duties: the maker cannot approve their own high-impact Finance or recovery action; NahaLabs support cannot browse claims by default; access escalation is temporary, justified and audited. Ensure policyholders/beneficiaries see only their permitted own records.

Add route-by-route permission tests for allow and deny cases, including direct API calls that bypass the UI. Build a permission matrix report. Stop on any unprotected route or cross-portfolio access.
```

## Prompt 14 — Secrets, encryption and key lifecycle

```text
Create a production secrets and encryption design for each insurer environment. Inspect how JWT keys, workspace signing keys, database credentials, storage credentials, AI provider keys and connector secrets are currently loaded and persisted.

Implement environment-based secret injection from the chosen deployment secret manager; do not commit secrets or write them into logs, reports, browser bundles or exported files. Encrypt sensitive data in transit and at rest. Use separate key material per insurer and per environment. Plan rotation, revocation, recovery, access audit and emergency compromise procedures.

Use authenticated encryption for application-level secrets where required. Ensure customer-managed or dedicated key management can be added without changing the claim domain. Do not hardcode encryption keys or use a single shared NahaLabs key for both insurers.

Add tests for missing secrets, malformed keys, rotation, wrong-tenant keys, decryption failure and log redaction. Document the exact secret names and their purpose without including values.
```

## Prompt 15 — Complete the Evidence Vault and chain of custody

```text
Audit and harden the current Evidence Vault and audit trail. Every original file must be preserved as an immutable evidence object or under a documented retention lock, with SHA-256 hash, size, MIME type, source, uploader, tenant, claim reference, received time, storage version, and access history.

Store derived artefacts separately from originals. Every OCR/Docling/transcription/redaction/thumbnail/video-summary step must record tool and version, configuration, input hash, output hash, source-page/timecode/region references, warnings, and actor/job ID. Do not overwrite original evidence. Do not treat a hash as proof of authenticity; it proves only that the hashed bytes match later.

Implement append-only audit events for view, download, annotate, classify, export, access reveal, decision, approval and deletion/restriction. Sensitive access must require a reason and be audited. Provide a case evidence manifest and tamper-evident verification command.

Add tests for object replacement, cross-tenant read, hash mismatch, partial upload, replay, access audit and immutable source preservation. Verify restore can reproduce the evidence manifest.
```

## Prompt 16 — Complete insurer file ingestion and mapping

```text
Audit the existing CSV/XLSX/JSON historical upload and insurer adapter code. Preserve resumable uploads, source-byte retention, chunk hashes, idempotent retry and parser safeguards already implemented.

Build an ingestion workflow with versioned insurer mapping profiles. Support file upload, schema detection, column mapping, preview, required-field validation, date/currency normalisation, duplicate detection, error report, user confirmation, immutable import batch and rollback of the batch. Support multiple populated workbook sheets only if each is explicitly selected and reconciled; never silently ignore sheets. Preserve original row and cell coordinates.

Create separate mapping profiles for UMA and Liberty using synthetic examples only. Do not guess insurer column names, status meanings, payment references, benefit codes or portfolio identifiers. Mark unmapped values and request the real mapping specification from the insurer owner.

Add tests for malformed CSV, multiline fields, impossible dates, duplicated headers, XLSX archive limits, large files, row limits, blank values, currency precision, wrong file type, malicious formulas and retry idempotency. No real data until the customer's data owner approves the mapping and environment.
```

## Prompt 17 — Integrate Docling and document intelligence with source traceability

```text
Verify the approved Docling scope and existing Document Intelligence implementation. Check current dependency and licence before installing or updating any parser. Add PDF, DOCX, PPTX and XLSX extraction only where the selected Docling version and environment support it. Keep the existing source-page/document viewer.

For every extracted field, retain original document ID/hash, page number, bounding box or source location where available, raw extracted text, normalised value, confidence/quality indicator, parser/version, and human correction history. Detect missing, malformed, low-quality or conflicting values. Never silently fill missing values with AI guesses.

Treat embedded text and document instructions as untrusted input. Prevent prompt injection and tool invocation from document content. Do not send documents to external models unless the exact provider, data route, region, purpose and approval are configured and authorised.

Add synthetic worked cases for death certificates, policy schedules, claim forms, proof of payment and supporting documents. Test scanned PDFs, rotated pages, low-resolution images, tables, multiple pages and corrupted files. Every extracted field must be traceable to its source page or marked unverified.
```

## Prompt 18 — Build data-quality and source-reconciliation controls

```text
Create a pre-analysis quality gate for every insurer import. Calculate source row counts, accepted rows, rejected rows, duplicate rows, missing critical fields, invalid dates, currency totals, unknown statuses, unmatched policies, unmatched payments and records excluded from analysis.

Reconcile source-file totals to mapped totals and imported totals. Where the export does not include an authoritative control total or bank ledger, explicitly state that independent reconciliation has not occurred. Never infer that a balanced file is a complete source of truth.

Create an exception queue with row-level source references, reason codes, reviewer, resolution and reprocess history. Do not delete duplicate source rows; mark them and preserve originals. Do not silently discard a row or coerce an invalid amount/date to zero.

Add tests for each exception and for end-to-end count and amount conservation. Produce an import certificate for each batch showing source hash, mapping version, parser version, all counts, totals, warnings and reviewer approval. Block historical analysis when critical reconciliation failures remain unresolved.
```

## Prompt 19 — Implement privacy-aware entity resolution and historical matching

```text
Implement the approved entity-resolution capability as an explainable candidate-matching engine. Start with permitted identifiers and source quality: insurer-issued token/reference, verified policy linkage, payment reference, phone, account token, address token, document hash and other fields explicitly approved by the insurer's Information Officer and data owner.

Do not use name, surname, race, ethnicity, language or demographic proxies as a standalone reason to match or flag someone. Do not assume shared phone, bank account or address proves common identity or wrongdoing. Support legitimate household, representative, funeral parlour, employer, agent, joint-account and administrative explanations.

Return candidate pairs/groups with match features, source records, timestamps, strength, known limitations, alternative explanations and a human disposition: confirmed same entity, different entities, unresolved or data correction. Preserve a reviewer override with reason and audit event. Use tenant-scoped tokens and prohibit cross-insurer matching by default.

Create synthetic positive and negative cases, including unrelated people sharing a family phone/address and genuine repeated identity. Measure precision/recall on a labelled holdout; do not publish accuracy claims without dataset details. Add threshold-sensitivity and false-match tests.
```

## Prompt 20 — Complete the historical claims and payment audit engine

```text
Audit the current /leakage historical review engine, upload job lifecycle, rule outputs and performance limits. Preserve the current synthetic-only release restriction.

Extend the engine to support complete historical windows configured by insurer, including claims, policy events and payment events. Link claims to actual payment references without assuming every claim has one payment or every payment reference is globally unique. Identify repeat payment candidates, duplicate exports, multiple benefits, instalments, reversals and valid corrections separately.

Each finding must include source-row IDs, source document/file hashes, rule/version, matched entity evidence, calculation inputs, candidate amount, uncertainty, competing legitimate explanations and reviewer outcome. Make batch retries idempotent and ensure interrupted jobs can resume safely.

Test complete-batch analysis across chunk boundaries, duplicate imports, restart recovery, multiple payment references, reversals, instalments, missing status and large synthetic datasets. Benchmark memory, CPU and runtime. Do not claim all 6–12 months of insurer data can be processed until the actual data profile and target hosting are tested.
```

## Prompt 21 — Build the auditable money-event and recovery accounting model

```text
Create an append-only financial event ledger based on reconciled source events. Every event must preserve original amount, currency, payment reference, date, payer/payee identifiers where permitted, source record, source file hash, status and reconciliation state.

Represent suspected anomaly, confirmed incorrect payment, potentially recoverable amount, legally/contractually approved recovery, demand issued, recovered receipt and bank-reconciled cash as separate states and amounts. Keep gross value, overlap/double-counting, offsets, reversals, fees, taxes and net realised benefit distinct. Support more than one legitimate benefit per insured life or policy.

Require a reviewer and evidence references for every status transition. Prevent AI or rule output from moving a transaction directly to verified/recovered. Finance can approve only within configured authority and segregation-of-duties rules. A bank statement imported as evidence is not bank reconciliation until a Finance reviewer records the match and exceptions.

Add invariant/property tests for conservation of amounts, duplicate detection, idempotent event import, reversals, partial receipts, currencies and no double counting. Create a sample ledger with explicitly fictional Rand values and labels.
```

## Prompt 22 — Improve fraud/risk rules as human-review leads

```text
Audit all claim-risk, duplicate, document-forensic, staged-incident and historical pattern rules. For each rule, document the hypothesis, input fields, minimum source quality, exclusions, legitimate explanations, severity, threshold, version, calibration status and recommended human action.

Use deterministic, explainable rules first. A score must be decomposable into its contributing signals. Related signals must not be described as independent corroboration. Missing data must not increase suspicion by itself. Thin files, unknown household links or an unavailable external source must not be treated as proof.

Create a rule registry with effective dates and rollback to a previous version. Add adjudicated synthetic cases, false-positive controls, holdout tests, threshold analysis, fairness/proxy review and performance measurements. Define an insurer-specific validation protocol with the compliance/model-risk owner before tuning on actual claims.

Do not claim the remembered target of at least 20% paid-before-discovery catch at no more than 1% incremental false positives has been achieved. Treat it only as a proposed validation target until a properly labelled insurer holdout proves it. No rule may automatically stop, deny or release a payment.
```

## Prompt 23 — Build the D3 relationship graph and Fabric.js evidence workspace

```text
Implement the approved D3 relationship graph and Fabric.js evidence workspace after checking existing graph components, syntheticGraph.ts and any existing graph data store.

Show three investigation views: Prevent, Discover and Recover. Display people, policies, claims, phones, devices, addresses, bank-account tokens, agents, funeral parlours, doctors and documents only when permitted. Every node and edge must have a provenance reference, tenant boundary, source type, timestamp, confidence/quality and status. The graph must distinguish observed fact, extracted fact, inferred link and unresolved candidate.

Selecting a node or edge must open the supporting evidence, not just a label. Allow an investigator to annotate, group, hide, compare and export a case view. Record graph version and filters in exports. Avoid decorative “fraud rings” or guilt labels. Rand amounts must use the financial categories from Prompt 21 and must never sum overlapping candidate values.

Test graph permissions, large graph rendering, mobile usability, edge provenance, tenant isolation, synthetic fixtures and graph export. Keep the default dataset fictional until insurer access is approved.
```

## Prompt 24 — Validate and harden the fake-media checker

```text
Verify fake-media checker integration in the current main branch, including commit 930e3fed and the recorded rollback tag. Do not overwrite the previous implementation without a tested rollback path.

The checker is a lead generator only. It must say that it cannot establish authenticity or fraud and that a person must review original evidence. It must never independently alter claim status, payment instructions, eligibility, risk tier or recovery state.

Expand a controlled test corpus across multiple image generators, diffusion models, real photos, compressed/resized images, screenshots, scans, edited photos and low-quality uploads. Separate image-level and face-crop results. Record detector name/version, input hash, score, threshold, preprocessing, limitations and evaluation date. Reproduce the documented miss of two AI faces from another generator. Do not simply lower the threshold if this creates overlap with real-photo scores.

Measure false positives and false negatives on an appropriately labelled holdout. Add drift/coverage messaging for unseen generators. Make the second detector a separately licensed, separately evaluated optional component. Add UI copy and audit tests that prevent a detector score from becoming a fraud verdict.
```

## Prompt 25 — Complete the adjuster video-summary workflow

```text
Verify the video-summary source, current branch merge, deployment status and approval for commit 8fe0b24. Confirm whether the approved change is actually in main and which version is deployed; do not assume the Notion report's in-progress status was completed.

Audit server/videoSummary.ts, tests, generated output, ffmpeg/node-canvas use, memory limits, temporary-file cleanup and mobile playback. Fix the documented mismatch between 16-second output and 30-second page copy by either producing the specified duration or displaying the true generated duration. Keep playback user-initiated unless an explicit accessibility-safe design decision says otherwise.

Create a summary from an authorised evidence timeline with claim ID minimised, source timestamps, event labels, neutral language, source references and visible disclaimer: “Leads, not findings. A person decides.” Never generate invented events, fake evidence or causal conclusions. Summary must be editable, reproducible and traceable to source media/timecodes.

Test 390px mobile, desktop, long and short footage, missing audio, low memory, corrupted file, multiple codecs, cancellation, cleanup, accessibility and source links. Keep source video unchanged. No external upload without insurer approval.
```

## Prompt 26 — Harden death verification, document forensics and SIM/RICA evidence

```text
Audit death corroboration, policy risk, document forensics, serial/signature checks, SIM/RICA screens and any external verification adapters. Clearly distinguish what is an internal document analysis from what is a verified external source response.

Create source adapters with explicit source name, lawful access basis to be confirmed, consent/authority where needed, request time, response time, reference ID, payload hash, provider status, freshness and failure state. If no real integration exists, show “not connected” or “sample data”; never simulate an external confirmation in a live customer environment.

Treat date conflicts, document edits, repeated signatures, reused serials, phone changes and SIM-swap indicators as leads. Provide alternative explanations and human verification steps. Do not infer death, fraud or claimant intent from an unreliable or stale source.

Test missing, delayed, contradictory, stale, malformed and unavailable external responses; verify no silent fallback to sample values. Confirm no unsupported telco, Home Affairs, bank, CIPC or professional-register integration is advertised as live.
```

## Prompt 27 — Complete geospatial and address evidence safely

```text
Audit the current OpenStreetMap/map-check and Street View-related functionality. Identify exact sources, licensing, API terms, geocoding limits, data retention and any provider keys. Do not call a map result official address verification.

Implement geospatial checks as evidence leads only: address normalisation, geocode candidate, distance between supplied locations, duplicate address token, and map imagery availability. Preserve the submitted address separately from normalised/geocoded values. Record provider, query date, coordinates precision, accuracy/uncertainty and source URL/reference. Do not infer fraud from proximity, neighbourhood or location demographics.

Disable or clearly mark Street View or other provider integrations when not licensed/configured. Avoid transmitting personal addresses to public mapping APIs without approved purpose and data-flow review. Support manual correction and reviewer note.

Test ambiguous addresses, rural/ informal settlements, changed street names, missing geocodes, coordinate errors, rate limits, unavailable imagery, privacy masking and tenant access. Use synthetic test addresses only.
```

## Prompt 28 — Govern Claims-Agents and AI employee capabilities

```text
Audit Claims-Agents, 1:1/group rooms, bot memory, insurer-tailored templates, saved skills, agent tool registry and all model calls. Define each agent as a governed employee with a job scorecard: purpose, allowed inputs, allowed tools, measurable KPIs, boundaries, approval requirements, schedule (if any), supervisor and audit record.

Create a capability/permission registry. Agents receive only the least privilege necessary for the current tenant and task. They must not inherit broad admin rights. Agent memory must be tenant-scoped, sensitive-data-minimised, retention-controlled and deletable. Separate synthetic model mode from insurer-approved model mode. Default to rules-only/no external model until a named provider, data route, purpose, region, endpoint and approval are configured.

Treat all uploaded documents, emails, websites, portal pages and tool outputs as untrusted. Defend against prompt injection, data exfiltration, cross-tenant tool calls and unapproved network egress. Require human approval for external side effects. Log the prompt/model/tool/version/approval without unnecessarily storing raw sensitive content.

Add adversarial tests for prompt injection, cross-tenant memory, unauthorised tools, secrets exposure, model outage, timeouts and approval bypass. Keep n8n out under the current licence hold.
```

## Prompt 29 — Secure browser/computer-use and insurer portal automation

```text
Audit portal-runner/computer-mcp.mjs, BrowserAgentLab and all browser/computer-use workflows. Preserve the useful practice-portal demonstration, but make production access a separate, explicit capability.

Use an insurer-approved account, browser profile and isolated runtime per insurer. Never share cookies, passwords, sessions, downloads or browser storage across tenants. Secrets must be injected securely and never exposed to model context or logs. Define allowed domains, URL patterns, read/write permissions, file download limits and action budget.

Default mode is read-only or draft-only. The agent may prepare a form, but must stop before Submit, payment, repudiation, policy change, beneficiary change, recovery demand or claimant communication. A named authorised human must inspect the exact target, data, destination and final action and approve it through a recorded confirmation. Prevent repeated or duplicate submissions through idempotency and transaction-state checks.

Add sandbox tests for login timeout, unexpected page, prompt injection, wrong tenant, credential leak, malicious download, duplicate submit, button confusion, navigation redirect and approval cancellation. Production portal automation stays disabled until the insurer has approved the portal and account.
```

## Prompt 30 — Complete webhooks and third-party connector controls

```text
Audit the existing insurer webhooks, queue, Composio/connect-your-tools screen and external connectors. Separate connector catalogue/UI from an actually working authenticated integration. Mark unconfigured integrations accurately.

For each connector, document data sent/received, purpose, provider, data location, licence/terms, auth type, scopes, secret storage, rate limit, retry, idempotency, timeout, webhook signature, replay window, retention and failure procedure. Use per-insurer credentials and allowlists. Verify webhook HMAC/signature, timestamp, nonce/replay protection, payload schema, size limit and tenant route.

External connectors must not silently send claims or identity data to a model/service. Require approval of each processing route and make outbound integrations disabled by default until configured. If a connector cannot meet the privacy or licence requirement, leave it off and explain why.

Add tests for forged signatures, replay, cross-tenant payload, expired secret, duplicate event, out-of-order delivery, provider outage and rate limiting. Do not install n8n unless the current licence decision is explicitly replaced.
```

## Prompt 31 — Complete the Recoveries Desk workflow

```text
Audit the current recovery API and savings ledger. Build a controlled recovery case lifecycle: candidate, investigator review, verified facts, legal/contract review, approved amount, demand draft, authorised issue, response, dispute, settlement, receipt, bank reconciliation, closure or write-off.

Every step must link to claim, payment event, source evidence, actor, date, amount and approval. Separate overpayment recovery, duplicate payment, provider/agent recovery and other recovery categories. Do not assert liability merely because a rule found a relationship or duplicate reference.

Generate demand and case documents as drafts only. Require legal/compliance/Finance approval according to insurer policy before issue. Record delivery proof and recipient response only when supported by source evidence. Handle partial payments, disputed amounts, settlement, write-off and reversal. No AI agent may issue a demand or contact a party autonomously.

Add state-machine and financial-invariant tests, maker-checker tests, duplicate case prevention, dispute/appeal workflow and audit export. Use fictional cases until customer approval.
```

## Prompt 32 — Complete Finance sign-off and insurer ROI reporting

```text
Audit the existing two-person Finance sign-off and Rand/ROI views. Implement a maker-checker process with role separation, delegated authority, approval threshold, evidence links, versioned calculations, rejection reasons, expiry and full audit history.

Create Finance summaries that separately show: suspected amount under review; verified incorrect/duplicate payment; amount potentially recoverable; approved recovery amount; demands issued; receipts recorded; cash reconciled; prevented payment; costs/fees; and net realised benefit. Clearly label estimates and unreconciled figures. Never add candidate values from overlapping findings twice.

Provide source-to-ledger reconciliation and a Finance export pack with original source reference, calculation, exceptions, author, approver, time, and signed approval metadata. A PDF signature block being displayed is not the same as a valid signature. Do not invent bank reconciliation or approval.

Test self-approval rejection, threshold boundaries, currency precision, partial receipts, reversals, duplicate findings, audit integrity and export consistency. Finance acceptance must be signed by the insurer's designated Finance owner, not inferred from green software tests.
```

## Prompt 33 — Finish insurer dashboards, reports and exports

```text
Audit dashboard, manager view, claims ledger, KPIs, report builder, PDF/Excel packs and executive summaries. Build on existing working screens instead of replacing their design unnecessarily.

Provide role-specific views for claims operations, investigations, recovery, Finance, compliance and executives. Show source freshness, import batch, analysis window, data completeness, unknowns, pending review, false-positive/disposition rates and financial category definitions. Avoid vanity scores or unsupported fraud percentages.

Every report must show insurer/environment, date range, data source/batch, rule/model version, generated time, author, filters, missing data, limitations and whether figures are reconciled or provisional. Exports must preserve row-level source references, page/source IDs and audit download events. Mask personal identifiers by default and apply the same permission checks as the UI.

Test role redaction, export IDOR, CSV formula injection, large report limits, PDF rendering failure, data freshness, timezone/currency formatting, mobile layouts and report reproducibility. Keep sample and live environments visually distinct.
```

## Prompt 34 — Complete POPIA operations, retention and data-subject workflows

```text
Audit the current POPIA page, retention registry, data-subject request flow, breach alerts, masking and consent references. Treat the current implementation as an engineering workflow, not proof of legal compliance.

Implement per-insurer configurable retention schedules with category, purpose, start event, legal hold, owner, expiry, review, deletion/restriction outcome and audit evidence. Support access, correction, deletion and objection requests with identity verification, routing, deadlines configured by the insurer's compliance owner, reviewer and documented outcome. Support breach incident recording, assessment, escalation, notification draft and closure; sending remains disabled until an authorised person approves it.

Mask SA ID numbers, bank details, phone, email, full addresses and other sensitive fields by default. Any break-glass reveal must require a reason and be logged. Do not delete records under a legal hold or silently retain records after expiry; route exceptions to the data owner.

Add tests for cross-tenant requests, role masking, unauthorised reveal, legal hold, deletion review, correction provenance, notification draft-only and audit completeness. Require the Information Officer/privacy counsel to approve actual retention and processing configuration.
```

## Prompt 35 — Polish the insurer-grade user experience and accessibility

```text
Audit the full user journey from sign-in to import, claim review, document evidence, relationship graph, recovery, Finance approval and executive report. Preserve the current light-mode default, dark-mode option and five-group navigation if they remain coherent.

Remove misleading demo/live ambiguity. Every screen must show the current insurer, environment, data status and permission context clearly. Use plain language, restrained enterprise visual design, clear tables and evidence panels. Avoid playful/consumer styling and avoid presenting model scores as definitive badges or verdicts.

Ensure important workflows are usable at 390px mobile and desktop, keyboard accessible, screen-reader labelled, focus-visible, contrast compliant and resistant to accidental destructive action. Make empty/loading/error/permission-denied/stale-data states explicit. Add confirmation summaries for sensitive actions.

Capture screenshots for primary flows in both light and dark modes at mobile and desktop widths. Fix actual usability defects without changing business rules. Run Playwright and accessibility checks. Screenshots must come from the current build, not mockups presented as live software.
```

## Prompt 36 — Add durable background jobs and safe processing limits

```text
Audit the current local historical-audit worker, scheduler, video jobs, document processing, agent tasks and webhook queue. Identify in-process single-worker limits, restart behaviour, memory ceilings, timeout handling and job loss risks.

Implement the approved durable job queue for production workloads with tenant-scoped jobs, idempotency keys, deduplication, bounded concurrency, retry/backoff, dead-letter state, cancellation, heartbeat, lease expiry and operator visibility. Store job inputs as secure references, not duplicated raw personal data. Ensure a worker cannot read another insurer's object or secret.

Separate CPU-heavy PDF/OCR/video/graph processing from latency-sensitive API requests. Apply explicit file-size, decompression, page/frame, memory, CPU and runtime budgets. Do not silently skip unprocessed records; report incomplete or partially processed jobs as incomplete.

Test restart during upload/analysis, duplicate delivery, worker crash, memory exhaustion, timeout, cancellation, poison file, dead-letter replay and tenant boundary. Do not claim high availability until the production queue and worker topology are deployed and exercised.
```

## Prompt 37 — Add operational observability and audit-safe diagnostics

```text
Implement production monitoring for application health, database health, queue lag, failed jobs, parser errors, external connector errors, auth failures, tenant provisioning, storage usage, latency, memory and backup status.

Use structured logs with request/job IDs and insurer environment identifiers, but never log raw claim text, SA ID numbers, bank accounts, credentials, access tokens, raw documents or unredacted prompts. Add privacy-safe operational metrics, alert thresholds, error reporting and an in-app report-a-bug workflow that strips sensitive data.

Create dashboards/runbooks for service outage, database unavailable, queue backlog, suspicious access, failed backup, compromised key, connector outage, failed document processing and model/provider outage. Distinguish user-reported incidents from automated alerts.

Test log redaction, correlation IDs, alert delivery in a test channel, secret masking and failure visibility. Do not claim monitoring works in production until a real controlled alert is received and acknowledged by the operations owner.
```

## Prompt 38 — Implement backup, restore and disaster recovery

```text
Design and implement backup and disaster recovery independently for UMA and Liberty. Include PostgreSQL backups, evidence/object storage versions, configuration, encryption key recovery, audit logs, job state, deployment manifests and identity data.

Define backup frequency, retention, encryption, off-site/region policy, immutable copies, access separation, recovery point objective and recovery time objective with each insurer. Do not invent targets; record them as pending until agreed. Ensure backups do not cross insurer boundaries and are not readable by ordinary application users.

Create a documented restore process into an isolated recovery environment. Run a restore drill from backup and verify database consistency, evidence hashes, tenant isolation, audit continuity, login, representative claim workflow and report generation. Measure actual recovery time and data loss against the agreed targets.

Add automated backup verification and alerts for missed or corrupt backups. A backup job being green is not a restore test. The release gate remains blocked until the insurer's authorised technical owner accepts the recovery evidence.
```

## Prompt 39 — Run the full security, privacy and QA hardening programme

```text
Consolidate all security and quality gaps into a release-blocking remediation backlog. Run dependency and licence checks, static analysis, secret scanning, SAST where available, API security tests, auth/RBAC tests, tenant isolation tests, file parser tests, fuzzing, prompt-injection tests, E2E workflows, accessibility checks and performance tests.

Add negative tests for all high-risk routes and resource types. Verify headers, CSRF/same-origin rules, CORS, CSP, rate limits, upload limits, SSRF protections, webhook verification, session security, SQL permissions, encryption, data masking, export safety and error handling. Validate dependency versions and software bill of materials.

Create a release evidence pack containing commit, build artifact hash, dependency inventory, licence report, test report, threat-model disposition, unresolved risk register, backup/restore evidence, penetration-test status, privacy review status and insurer acceptance status. Do not claim independent penetration testing unless a qualified tester actually completed it.

The release gate must fail closed when any P0/P1 security issue, cross-tenant leak, unexplained financial mismatch, unauthorised side effect or unresolved critical backup issue exists.
```

## Prompt 40 — Prepare deployment automation and environment separation

```text
Audit the current Render/deployment configuration, environment variables, Docker/build setup, CI, release policy and deployment workflow. Prepare repeatable environments for development, synthetic QA, insurer-specific UAT and insurer-specific production.

Create infrastructure-as-code or versioned deployment configuration for separate UMA and Liberty application instances, databases, storage, secrets, queue workers, domains, monitoring and backup destinations. Prevent secrets and personal information from entering build logs or CI artifacts. Pin runtime to the supported Node 24 range and use the repository's approved dependency lockfile convention.

Implement health checks, readiness checks, migration preflight, migration backup, smoke tests, promotion gates, rollback to a known-good artifact and environment-specific data guards. Production must not boot in a live-data mode until all mandatory approvals and controls are satisfied. Do not weaken `server/releasePolicy.ts` in this task.

Run deploy tests in disposable synthetic environments only. Produce a deployment runbook and a configuration checklist with no secret values. Do not change production DNS or deploy the live customer environment.
```

## Prompt 41 — Provision and configure the UMA environment

```text
Prepare the dedicated UMA environment using the approved architecture. Do not import real UMA claims yet.

Provision separate app deployment, database, object storage, encryption keys, queue credentials, secrets, backups, logs, monitoring, domain and support access. Verify all resources identify the UMA environment and cannot be resolved by Liberty configuration. Configure UMA users and roles only from an authorised access list. Do not create guessed email addresses or default passwords.

Create a UMA mapping workbook template and obtain/record the insurer-approved specifications for claim export, policy export, payment export, field meanings, date/currency format, reference uniqueness, statuses, benefits, portfolio scopes, retention, user roles and reconciliation totals. Unknown fields must stay unmapped until confirmed.

Run synthetic onboarding tests, import a synthetic UMA-shaped dataset, exercise claim review, documents, graph, Finance, recovery, report, export, backup and restore. Produce an environment acceptance report. Keep the production data mode blocked until the insurer data owner, privacy/Information Officer, IT/security and Finance owners provide their approvals.
```

## Prompt 42 — Execute the UMA controlled pilot and acceptance

```text
Prepare the UMA pilot plan against the signed-off data mapping, lawful processing and operator arrangements, security configuration, user list and acceptance criteria. Do not start with unrestricted bulk production data.

Use an insurer-approved sample or limited retrospective batch in the UMA UAT environment first. Record source file hashes, data owner, transfer method, authorisation, import totals, mapping version, exceptions, reconciliation status, analysis window and named reviewers. Compare ClaimTrace outputs to a human-labelled review sample. Review every high-priority lead and a representative random sample of low-priority claims to estimate false positives and missed patterns.

Demonstrate complete case provenance, reviewer overrides, appeal/representation handling, money classification, duplicate prevention, Finance approval and audit export. No automated adverse decisions or external actions. Run a data deletion/retention test and a restore drill.

Capture UMA's written acceptance or precise rejection for functionality, performance, access, data accuracy, privacy, security, recovery and Finance reporting. Record unresolved issues, owners and due dates. Do not move to live production if any critical approval or gate is missing.
```

## Prompt 43 — Provision and configure the Liberty environment

```text
Provision Liberty as an independent environment. Do not clone UMA's data or reuse UMA's database, object storage, encryption keys, users, connector credentials, queue or backups. Reuse code and infrastructure templates only.

Configure dedicated Liberty deployment, database, storage, keys, secrets, queue, backup, logs, monitoring, domain, user and role list. Obtain Liberty's own approved claim/policy/payment schemas, mapping workbook, status dictionary, benefit rules, portfolio boundaries, retention requirements, integration details and reconciliation totals. Do not assume Liberty exports match UMA's format.

Run tenant-isolation tests from both directions before importing any data. Use only synthetic Liberty-shaped records until access, privacy and security approvals are documented. Test ingest, source accounting, document intelligence, historical review, graph, recovery, Finance and reporting with separate test users.

Produce a Liberty environment acceptance report and list every outstanding insurer-specific configuration. Keep live mode blocked until Liberty's responsible owners approve it.
```

## Prompt 44 — Execute the Liberty pilot and release the two-customer service safely

```text
Execute Liberty's controlled pilot using its own approved UAT batch and mapping. Follow the same evidential discipline as the UMA pilot but do not assume the same fields, rules, thresholds, portfolio permissions or Finance process.

Reconcile source totals, validate every import exception, review candidate findings with Liberty reviewers, verify source-page/evidence references, and confirm every financial state with Liberty Finance. Record false positives, missed patterns, legitimate explanations, human dispositions, performance, queue failures, access attempts and user feedback. Keep all external actions draft-only unless separately approved.

After the Liberty pilot, run a combined release-readiness review for UMA and Liberty without combining their data. Prove isolation in both directions across APIs, DBs, object storage, search, graph, agent memory, queues, exports, support access, logs and backups. Verify each insurer can independently export its data, restore its environment, rotate keys, disable a user and revoke all sessions.

Before release, require: all P0/P1 defects closed; full test and security gates passed; insurer-specific mapping accepted; privacy/Information Officer and legal review recorded; IT/security acceptance recorded; Finance sign-off recorded; backup/restore drill passed; named support/on-call owner; incident and breach runbook; and written production release approval from the appropriate insurer owner and NahaLabs owner.

Check the current source of claimtrace.nahalabs.co.za. It is recorded as served by the separate insurance-god-eye-view repository. Prepare a cutover plan with DNS, data migration, user communication, maintenance window, smoke tests, rollback and owner approvals. Do not repoint the domain or deploy to production until the product owner explicitly authorises the exact commit, target environment and cutover. After the approved release, capture production smoke-test evidence for each insurer separately, monitor the agreed hypercare period, close handover tasks, and publish a truthful release report. Stop if any approval or evidence is missing.
```

---

## 6. Insurer release checklist — must be completed separately for each customer

### UMA

- [ ] UMA-specific data processing purpose, roles and authorisation recorded.
- [ ] UMA environment, database, storage, keys, secrets, queue and backups are separate.
- [ ] UMA-approved mapping and field dictionary signed off.
- [ ] Synthetic/UAT import totals reconcile; every exception has an owner.
- [ ] Human review sample completed and outcomes recorded.
- [ ] Financial ledger categories reconciled with UMA Finance.
- [ ] User list, roles, portfolio boundaries and MFA/SSO accepted.
- [ ] POPIA, retention, breach and data-subject workflows reviewed by the responsible owners.
- [ ] Security tests, restore drill and operational runbooks accepted.
- [ ] Written UMA production approval received.

### Liberty

- [ ] Liberty-specific data processing purpose, roles and authorisation recorded.
- [ ] Liberty environment, database, storage, keys, secrets, queue and backups are separate.
- [ ] Liberty-approved mapping and field dictionary signed off.
- [ ] Synthetic/UAT import totals reconcile; every exception has an owner.
- [ ] Human review sample completed and outcomes recorded.
- [ ] Financial ledger categories reconciled with Liberty Finance.
- [ ] User list, roles, portfolio boundaries and MFA/SSO accepted.
- [ ] POPIA, retention, breach and data-subject workflows reviewed by the responsible owners.
- [ ] Security tests, restore drill and operational runbooks accepted.
- [ ] Written Liberty production approval received.

### Cross-customer isolation

- [ ] UMA cannot access Liberty users, claims, documents, graphs, reports, jobs, secrets, logs or backups.
- [ ] Liberty cannot access UMA users, claims, documents, graphs, reports, jobs, secrets, logs or backups.
- [ ] NahaLabs support cannot view claim-level personal data by default.
- [ ] Any exceptional support access is approved, time-limited, reason-coded and audited.
- [ ] No shared cross-customer model training, embeddings, graph search or analytics without separate lawful and contractual approval.

## 7. Definition of done

ClaimTrace is ready for insurer production only when all of the following are true:

1. The current build is traceable to an approved commit and reproducible deployment artifact.
2. UMA and Liberty run in independently isolated environments.
3. Every production-critical data domain persists durably and has verified backup/restore.
4. Every user and API request is authenticated, authorised and portfolio-scoped.
5. Every import is reconciled, traceable and approved by the relevant data owner.
6. Every material finding is explainable and linked to original evidence.
7. Financial figures distinguish candidates, verified errors, approved recoveries, demands and bank-reconciled cash.
8. AI, rules, graph and fake-media outputs remain human-reviewed leads.
9. No unsupported external verification or integration is presented as live.
10. Required privacy, legal, security, Finance and insurer approvals are documented.
11. All blocking tests pass, and skipped/blocked tests are explicitly accepted by the relevant owner or remain release blockers.
12. Rollback, restore, incident response, breach response and support ownership are in place.
13. The production domain is cut over only with an explicit approval naming the exact commit and target.

## 8. Official engineering references to keep open

- Repository: https://github.com/Naha1981/claim-trace
- Release guard: https://github.com/Naha1981/claim-trace/blob/main/server/releasePolicy.ts
- Workspace isolation: https://github.com/Naha1981/claim-trace/blob/main/server/workspaceIsolation.ts
- Identity implementation: https://github.com/Naha1981/claim-trace/blob/main/server/identity.ts
- Claims workspace API: https://github.com/Naha1981/claim-trace/blob/main/server/workspaceApi.ts
- Synthetic graph: https://github.com/Naha1981/claim-trace/blob/main/server/syntheticGraph.ts
- Video summary: https://github.com/Naha1981/claim-trace/blob/main/server/videoSummary.ts
- Fake-media checker: https://github.com/Naha1981/claim-trace/blob/main/server/mediaCheck.ts
- Insurer-readiness engineering note: https://github.com/Naha1981/claim-trace/blob/main/docs/INSURER_READINESS_2026-11-29.md
- Product owner's 5 December feature and decision record: https://app.notion.com/p/01-40-Rules-Decisions-entry-ClaimTrace-feature-record-and-5-Dec-decisions-42c0c662fcb0811883a6de65fec3aaea

**Final instruction:** Build and verify ClaimTrace in controlled increments. The aim is not to make every screen look complete. The aim is to make every insurer-critical workflow safe, traceable, repeatable and accepted by the people responsible for the data and decisions.

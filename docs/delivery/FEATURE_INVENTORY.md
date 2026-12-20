# Prompt 3 — Verified feature inventory and dependency map

**Documentation outcome: PASS after the checks in §8. Product/release readiness: BLOCKED.** This is a source/branch inventory, not a live-system certification. No product code, dependencies, release policy, customer records, infrastructure or held component was changed or executed for this outcome.

## 1. Scope and evidence boundary

- Audit date: **2026-11-29 UTC**. Source snapshot: `649b06287872207cf5996e46c8128abdc6feb864`, branch `arena/d4ca1e25-claim-trace`.
- Machine-readable companion: [feature-inventory.json](feature-inventory.json). It carries the complete source/test paths, data-store references, decisions, impact, dependencies and remaining insurer work for every row below.
- Inspected `src/routes.ts`, `src/App.tsx`, navigation shell, API mounts/startup, tests, store implementations, `db/migrations`, `render.yaml`, CI and held-asset provenance. Registered routes are grouped into capabilities, not counted as independent finished features. All **48** registered base routes are covered; prefix children inherit their capability, not automatic readiness.
- `git fetch origin main` succeeded. Fetched `origin/main`: `9a0a75ac6347e61d5d88ce856fdfe42572531a81`; `git rev-list --left-right --count HEAD...origin/main` returned `3 2`. No merge, cherry-pick, branch switch or imported main code. This is a diverged branch, not a claim to contain all main features.
- Comparison source: [owner-supplied ClaimTrace feature/decision record](https://app.notion.com/p/01-40-Rules-Decisions-entry-ClaimTrace-feature-record-and-5-Dec-decisions-42c0c662fcb0811883a6de65fec3aaea). Read selected initial and amendment sections listed in JSON, including A2/A5/A6/A14–A18. This was **not a complete-page audit**. A18 pagination reached the page end; intermediate unneeded sections were not all re-read.
- The supplied document labels events **5 December 2026**, which is later than this session date. Preserve those supplied labels as record identifiers; do not infer that those events are independently current, authorised or deployed. Reports relayed by other agents are evidence of a claim, not this audit reproducing it.
- No public-domain/provider checks, credentials, live feeds, microphone/ASR, Docling/model download, media render or portal/computer execution. No insurer signoff obtained. Current served domain/repository/SHA remains unresolved.

## 2. Status rules

Each capability has exactly one of the programme statuses. Status is bounded to the named capability in **this branch**, not an entire product or external preview. `partial` means code exists but material integration/control/runtime gaps remain; `unverified` includes an externally reported capability missing here or a held integration without clearance. `production-connected` requires actual authorised deployment/data-path evidence and is assigned to **zero** rows. Neither `implemented but synthetic/sample-only` nor `preview-only` is permission to release.

| Status | Capabilities |
|---|---:|
| production-connected | 0 |
| implemented but synthetic/sample-only | 9 |
| preview-only | 1 |
| approved-not-built | 0 |
| partial | 19 |
| broken | 1 |
| retired | 1 |
| unverified | 3 |

Total: **34 capabilities**. Not every permitted status must be used. In particular, do not mislabel n8n approved merely because the taxonomy lacks a held status.

## 3. Feature matrix

Paths and tests are in the detailed cards in §4. The JSON is the canonical structured matrix; these cards expose the same data for review. Existing tests are **coverage references, not newly executed passes**.

| ID / capability | Exactly one status | Current routes | Customer boundary |
|---|---|---|---|
| `dashboard-ledger` — Claims dashboard and savings ledger | implemented but synthetic/sample-only | `/`; `/claims`; `/savings-ledger`; `/rand-found`; `/value-board` | Useful demonstrator; seeded amounts are not insurer savings, debts or customer acceptance. |
| `historical-upload` — Historical leakage upload and durable jobs | partial | `/leakage`; `/retro-audit` | Exposure leads aid retrospective triage; awaiting-decision amounts are not recoveries. |
| `file-adapters` — CSV / XLSX / PDF / JSON intake adapters | implemented but synthetic/sample-only | `/intake` | Demonstrates heterogeneous sample ingestion; PDF/OCR ambiguity and rejected rows need human review. |
| `document-intelligence` — Document Intelligence reviewed sample packs | implemented but synthetic/sample-only | `/document-intelligence` | Review/provenance pattern is demonstrable, not live arbitrary-document ingestion. |
| `docling` — Docling runtime integration | partial | No separate registered base route | Cannot promise on-demand arbitrary document parsing through Docling. |
| `voice` — Voice commands and local Vosk path | partial | `/voice` | Typed command success cannot certify microphone/ASR correctness; replies remain drafts. |
| `whisper` — Whisper standalone transcription | preview-only | No separate registered base route | Do not advertise separate-preview transcription as merged or insurer-approved current functionality. |
| `claim-payment-events` — Claim and payment outcome events | partial | No separate registered base route | Prevents a demo total being represented as cash, but multiple stores need reconciliation. |
| `evidence-vault` — Evidence vault, originals and chain verification | partial | `/vault` | Supports provenance review; no evidentiary admissibility or certified WORM claim. |
| `rbac-mfa` — RBAC, identity and MFA | partial | `/login`; `/settings` | Auth controls are implemented but require end-to-end assurance across all API families. |
| `tenant-workspaces` — Tenant workspaces and durable isolation | partial | `/tenant` | Software scoping is not independent insurer infrastructure isolation. |
| `portfolio-access` — Portfolio access grants | partial | No separate registered base route | A tenant-scoped screen is not proof that all portfolio subscopes and aggregate exports are safe. |
| `popia` — POPIA, consent and compliance workflows | partial | `/consent`; `/compliance` | Compliance information/drafts must not be represented as completed regulatory duties. |
| `sim-rica` — SIM/RICA and telecom sample signals | implemented but synthetic/sample-only | `/sim-rica` | Flags need verification; no automated adverse claim decision. |
| `maps` — Address/map checks and public preview | broken | `/map-check`; `/address-verification` | Cannot promise accepted live map/Street View behaviour; sample/provider fallback is not a passed live check. |
| `d3-graph` — D3 relationship graph | implemented but synthetic/sample-only | `/network` | Relationship edges are illustrative leads, not verified associations. |
| `fabric-evidence` — Fabric.js evidence annotation workspace | unverified | No separate registered base route | Known integration gap: users on this branch do not have the recorded annotation workspace. |
| `entity-resolution` — Entity resolution / cross-claim matching | implemented but synthetic/sample-only | No separate registered base route | Useful lead triage, not a verified identity or cross-insurer fraud conclusion. |
| `fake-media` — Fake-media photo/video checker | partial | No separate registered base route | Known cross-generator false negatives make cleared/authentic claims unsafe; score is a lead only. |
| `video-summary` — Adjuster video summary | partial | `/case-workspace` | Variable slide length contradicts fixed-duration promise; metadata/spec tests are not render/playback proof. |
| `claims-agents` — Claims-Agents and AI operations | partial | `/ai-agents`; `/connected-agents`; `/ai-chat`; `/ai-ops` | Synthetic leads and task plans require review; no autonomous claim/payment/contact authority. |
| `workforce-alias` — Retired workforce route | retired | `/workforce` | Old links continue to reach chosen tools rather than losing intent. |
| `browser-computer` — Browser/computer-use execution | partial | `/browser-agent` | Demo plans are not a licensed, safe insurer portal automation deployment. |
| `portal-fetch-fill` — Portal fetch / form-fill practice | partial | No separate registered base route | Can demonstrate preparation, never unattended submissions or claimant contact. |
| `tools-connectors` — Webhooks, tools, insurer connectors and schedules | partial | `/tools` | Configuration templates do not mean live connected insurers, Composio or external action permissions. |
| `n8n` — n8n workflow integration | unverified | No separate registered base route | No n8n workflows or licence clearance may be promised. |
| `recovery` — Recovery desk and legal routing | partial | `/recovery` | Potential/legal/demanded/reconciled cash remain separate; no automatic legal action. |
| `finance` — Finance approvals, reconciliation and operational drafts | partial | `/finance`; `/bank-reconciliation`; `/inquiries`; `/legal-escalation`; `/dispatch`; `/document-studio`; `/risk-radar` | Supports controlled synthetic Finance review; no invoice entitlement or payment execution proved. |
| `manager` — Manager, investigator and reporting dashboards | implemented but synthetic/sample-only | `/manager`; `/investigator`; `/reports`; `/ops`; `/needs-ok`; `/owner` | Demonstrates workflow without claiming accepted savings or active operational service. |
| `logs-analytics` — Logs, analytics, incidents and bug reporting | partial | No separate registered base route | Operational review possible; cannot promise a staffed service or privacy-safe full telemetry without inspection. |
| `backups` — Evaluation backups and optional durable mirror | partial | No separate registered base route | Useful evaluation rollback evidence, not a customer RPO/RTO guarantee. |
| `deployment-release` — Deployment topology, release gates and insurer acceptance | unverified | No separate registered base route | No production-connected feature can be substantiated in this audit. A merge/build is not release approval. |
| `checks-labs` — Rules, forensic and acceptance labs | implemented but synthetic/sample-only | `/checks`; `/rule-checks`; `/document-forensics`; `/case-desk`; `/acceptance` | Useful training and test coverage; no automatic repudiation. |
| `worked-cases` — Worked-case examples and navigation | implemented but synthetic/sample-only | `/see-worked-case-example` | Demonstration only; not real cases or insurer references. |

## 4. Source, coverage and insurer-work cards

### dashboard-ledger — Claims dashboard and savings ledger

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/components/OverviewLedgerView.tsx`, `src/components/ClaimsPreviewView.tsx`, `src/components/SavingsLedgerView.tsx`, `src/lib/engine/ledger.ts`, `src/lib/engine/ledgerStages.ts`, `server/savingsLedger.ts`, `server/store.ts`.
- **Data-store boundary:** `core` (see §5).
- **External dependencies:** React/Recharts; Express; optional pg.
- **Current behaviour:** API-backed core store starts from synthetic seed; ledger controls distinguish potential value, protected payment and bank-reconciled cash. Empty new workspaces do not inherit sample claims.
- **Coverage references:** `server/savingsLedger.test.ts`, `src/lib/engine/ledgerStages.test.ts`, `src/lib/engine/engine.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Useful demonstrator; seeded amounts are not insurer savings, debts or customer acceptance.
- **Remaining for insurer use:** Reconcile multiple ledger/event surfaces; identity-bound maker/checker and insurer accounting acceptance; exact authorised data plane.
- **Decision-record reconciliation:** Record calls dashboard/ledger live with sample data; connected local persistence is not production connection.
- **Requires:** `tenant-workspaces`, `claim-payment-events`

### historical-upload — Historical leakage upload and durable jobs

**Status:** partial
- **Route/component/API source:** `src/components/HistoricalAuditUpload.tsx`, `src/components/RetrospectiveLeakageView.tsx`, `src/components/RetroAudit.tsx`, `server/historicalAuditJobs.ts`, `server/historicalAuditWorker.mjs`, `server/retrospectiveLeakage.ts`, `src/lib/engine/leakageEngine.ts`.
- **Data-store boundary:** `historical`, `core` (see §5).
- **External dependencies:** Node 24 node:sqlite; worker threads/process; file adapters.
- **Current behaviour:** Read-only analysis and durable synthetic audit jobs coexist with explicit signed-in sample storage. Do not conflate discarded in-memory analysis with job persistence or optional claim storage.
- **Coverage references:** `server/historicalAuditJobs.test.ts`, `server/retrospectiveLeakage.test.ts`, `src/lib/engine/retroAudit.test.ts`, `tests/e2e/historical-audit.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Exposure leads aid retrospective triage; awaiting-decision amounts are not recoveries.
- **Remaining for insurer use:** Job lifecycle/load/failure assurance, retention and original-byte chain; authorised insurer mapping, review and outcome acceptance.
- **Decision-record reconciliation:** A18 later says history already exists, 80/80 synthetic rows and planted clusters, API-only builder run. Original queued language is superseded as a report, not independent current acceptance.
- **Requires:** `file-adapters`, `evidence-vault`

### file-adapters — CSV / XLSX / PDF / JSON intake adapters

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/components/IntakeView.tsx`, `server/claimsFileParse.ts`, `server/documentClaimsParse.ts`, `server/uploadStore.ts`, `server/insurerIntake.ts`, `src/lib/engine/claimsFileIngest.ts`, `src/lib/engine/insurerProfiles.ts`.
- **Data-store boundary:** `core`, `historical` (see §5).
- **External dependencies:** exceljs; pdfjs-dist worker; tesseract.js and OCR assets; adm-zip; JSON/CSV mapping.
- **Current behaviour:** Parsers/mappings and mock profiles exist. Sample store route requires sign-in, caps 500 stored rows and 10MB; extraction is not authoritative claim/payment truth.
- **Coverage references:** `server/claimsFileParse.test.ts`, `server/documentClaimsParse.test.ts`, `server/uploadStore.test.ts`, `src/lib/engine/claimsFileIngest.test.ts`, `src/lib/engine/insurerProfiles.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Demonstrates heterogeneous sample ingestion; PDF/OCR ambiguity and rejected rows need human review.
- **Remaining for insurer use:** Pin OCR assets/rights; malicious-file/resource controls; insurer field and amount/date reconciliation with rejected-row accounting.
- **Decision-record reconciliation:** Record describes sample adapters; no live insurer feed or supported-format completeness inferred.
- **Requires:** `tenant-workspaces`

### document-intelligence — Document Intelligence reviewed sample packs

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/components/document-intelligence/DocumentIntelligenceReview.tsx`, `src/data/document-intelligence/sample.json`, `src/lib/document-intelligence/rules.ts`, `src/lib/document-intelligence/ledgerBridge.ts`.
- **Data-store boundary:** `browser` (see §5).
- **External dependencies:** React; bundled JSON and page images.
- **Current behaviour:** Bundled three-document fields and image previews; session-only review/edit/export; explicit zero verified money and no live vault/ledger posting. Fee sandbox checkboxes are not real approvals.
- **Coverage references:** `src/lib/document-intelligence/documentIntelligence.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Review/provenance pattern is demonstrable, not live arbitrary-document ingestion.
- **Remaining for insurer use:** Authenticated reviewer receipts and corrections; parser service integration; originals retention; vault/ledger linkage only after accepted controls.
- **Decision-record reconciliation:** A14 reports Docling sample UI deployed, builder-run CLAIMED not DONE-CONFIRMED. Source confirms precomputed pack UI, not connected Docling runtime.
- **Requires:** `docling`, `dashboard-ledger`

### docling — Docling runtime integration

**Status:** partial
- **Route/component/API source:** `document-lab/parse.py`, `src/data/document-intelligence/sample.json`, `src/lib/document-intelligence/ledgerBridge.ts`.
- **Data-store boundary:** `browser` (see §5).
- **External dependencies:** Python Docling experiment; unresolved Python/model pins (PROV-02/03).
- **Current behaviour:** Experiment and precomputed outputs exist; current Express intake does not invoke a pinned Docling service. A source adapter label alone is not a runtime connection.
- **Coverage references:** None established for this branch capability. No dedicated current-branch executable coverage established for this capability; source/decision inspection only.
- **Customer impact:** Cannot promise on-demand arbitrary document parsing through Docling.
- **Remaining for insurer use:** Reproducible Python/model lock, notices, isolation, extraction provenance and connected service tests under cleared rights.
- **Decision-record reconciliation:** A2 approval/queue and A14 later sample/deploy claim both retained; neither proves insurer runtime acceptance. No parser/model executed in this audit.
- **Requires:** No feature-to-feature prerequisite asserted; global release holds still apply.

### voice — Voice commands and local Vosk path

**Status:** partial
- **Route/component/API source:** `src/components/VoiceMic.tsx`, `src/components/VoiceCommandPanel.tsx`, `src/lib/voice/voskTranscriber.ts`, `src/lib/voice/piiRedact.ts`, `server/voiceStore.ts`.
- **Data-store boundary:** `voice`, `browser` (see §5).
- **External dependencies:** getUserMedia/AudioContext; vendored Vosk; speech model assets.
- **Current behaviour:** Current microphone path uses Vosk, not Whisper. Typed commands and redacted draft replies exist; server draft map is memory-only and send_disabled.
- **Coverage references:** `src/lib/voice/voice.test.ts`, `src/lib/voice/voiceFailure.test.ts`, `server/voiceCommands.test.ts`, `server/voiceApi.test.ts`, `tests/e2e/voice-mic.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Typed command success cannot certify microphone/ASR correctness; replies remain drafts.
- **Remaining for insurer use:** Cleared pinned ASR assets; real microphone/language/noise evaluation; permissions/failure UX and privacy verification, retention policy.
- **Decision-record reconciliation:** Original record says 22 commands and live-mic/signoff outstanding. Historical synthetic tests do not substitute for the owner microphone test.
- **Requires:** `rbac-mfa`

### whisper — Whisper standalone transcription

**Status:** preview-only
- **Route/component/API source:** `src/lib/voice/voskTranscriber.ts`, `src/routes.ts`, `package.json`.
- **Data-store boundary:** `browser` (see §5).
- **External dependencies:** Reported separate-preview @huggingface/transformers and whisper-tiny.en; CDN/ONNX assets not verified here.
- **Current behaviour:** No /transcribe route or Whisper package integration in this branch. A15 reports e98e601 in claim-trace-fmc-preview with timestamped JFK sample; builder-run only.
- **Coverage references:** None established for this branch capability. No dedicated current-branch executable coverage established for this capability; source/decision inspection only.
- **Customer impact:** Do not advertise separate-preview transcription as merged or insurer-approved current functionality.
- **Remaining for insurer use:** Inspect exact preview source/lock/model and licence; controlled integration with identity/privacy review and independent audio evaluation.
- **Decision-record reconciliation:** A2 queued approval updated by A15 preview claim, which still awaited named merge/live approval. No preview commit imported.
- **Requires:** `voice`

### claim-payment-events — Claim and payment outcome events

**Status:** partial
- **Route/component/API source:** `src/lib/engine/claimLedger.ts`, `src/lib/engine/sixMonthReview.ts`, `server/workspaceApi.ts`, `server/recoveryApi.ts`, `server/savingsLedger.ts`.
- **Data-store boundary:** `core`, `workspace-api`, `recovery-memory` (see §5).
- **External dependencies:** Express; deterministic event arithmetic.
- **Current behaviour:** Claim/check/decision APIs and separate event-ledger replay, recovery receipt and savings views exist. Events distinguish initiated, received and reconciled; no live bank feed proved.
- **Coverage references:** `src/lib/engine/claimLedger.test.ts`, `src/lib/engine/sixMonthReview.test.ts`, `server/workspaceApi.test.ts`, `server/recoveryApi.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Prevents a demo total being represented as cash, but multiple stores need reconciliation.
- **Remaining for insurer use:** Canonical payment/claim identity and immutable actor-bound event provenance; bank reconciliation and two-person acceptance across surfaces.
- **Decision-record reconciliation:** Historical record describes existing money controls; code presence does not prove bank verification.
- **Requires:** `rbac-mfa`

### evidence-vault — Evidence vault, originals and chain verification

**Status:** partial
- **Route/component/API source:** `src/components/EvidenceVaultView.tsx`, `server/evidenceOriginals.ts`, `server/store.ts`, `src/lib/engine/vault.ts`, `db/migrations/002_evidence_originals.sql`.
- **Data-store boundary:** `core`, `originals` (see §5).
- **External dependencies:** Filesystem; SHA-256; optional pg.
- **Current behaviour:** Hash-chain metadata plus original byte storage and sealed derivative paths exist. A hash checks integrity, not authenticity; local chain is not external immutable storage.
- **Coverage references:** `server/evidenceOriginals.test.ts`, `server/vaultWorm.test.ts`, `src/lib/engine/vault.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Supports provenance review; no evidentiary admissibility or certified WORM claim.
- **Remaining for insurer use:** Per-insurer keys/storage and retention/holds, malware controls, access receipts, signed manifests and independently tested restore/export.
- **Decision-record reconciliation:** Record vault live refers to sample feature, not accepted insurer evidence custody.
- **Requires:** `tenant-workspaces`, `rbac-mfa`

### rbac-mfa — RBAC, identity and MFA

**Status:** partial
- **Route/component/API source:** `server/auth.ts`, `server/identity.ts`, `server/apiIdentity.ts`, `server/rbacMatrix.ts`, `src/components/LoginView.tsx`, `src/components/SettingsView.tsx`.
- **Data-store boundary:** `identity` (see §5).
- **External dependencies:** Node crypto/TOTP; optional Google auth.
- **Current behaviour:** Legacy role auth and versioned identity/MFA coexist; session scope and reviewer guards exist. Demo-mode roles are not real insurer identity evidence.
- **Coverage references:** `server/auth.test.ts`, `server/identity.test.ts`, `server/rbacMatrix.test.ts`, `server/signedInScope.test.ts`, `server/reviewerGate.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Auth controls are implemented but require end-to-end assurance across all API families.
- **Remaining for insurer use:** Mandatory deployment authentication/MFA policy, session revocation/rotation, secrets handling and complete object-level negative access testing.
- **Decision-record reconciliation:** Reported role checks do not constitute deployed insurer IAM acceptance.
- **Requires:** No feature-to-feature prerequisite asserted; global release holds still apply.

### tenant-workspaces — Tenant workspaces and durable isolation

**Status:** partial
- **Route/component/API source:** `server/workspaceIsolation.ts`, `server/workspaceApi.ts`, `server/store.ts`, `server/identity.ts`, `src/components/TenantLab.tsx`, `db/migrations/001_initial_schema.sql`.
- **Data-store boundary:** `core`, `workspace-api`, `identity` (see §5).
- **External dependencies:** Filesystem JSON; pg optional; RLS schema.
- **Current behaviour:** Workspace-scoped core JSON and separate workspace API JSON; optional original-store Postgres path falls back to file on errors. RLS policies exist in migration, not proof of active enforcement.
- **Coverage references:** `server/workspaceIsolation.test.ts`, `server/workspacePersistence.test.ts`, `server/emptyWorkspace.test.ts`, `tests/e2e/tenant.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Software scoping is not independent insurer infrastructure isolation.
- **Remaining for insurer use:** UMA/Liberty separate deployment/data plane/keys/credentials/storage/queues/backups; fail-closed persistence policy and accepted RLS/session checks.
- **Decision-record reconciliation:** A17 reports tenant-isolation synthetic check, builder-run only. Do not generalise to separate insurer deployments.
- **Requires:** `rbac-mfa`

### portfolio-access — Portfolio access grants

**Status:** partial
- **Route/component/API source:** `src/lib/engine/tenantAccess.ts`, `server/rbacMatrix.ts`, `server/workspaceApi.ts`.
- **Data-store boundary:** `workspace-api`, `identity` (see §5).
- **External dependencies:** Role/object scope enforcement.
- **Current behaviour:** Role/object scope helpers exist; insurer portfolio entitlement hierarchy and complete per-query enforcement have not been independently established.
- **Coverage references:** `src/lib/engine/tenantAccess.test.ts`, `server/rbacMatrix.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** A tenant-scoped screen is not proof that all portfolio subscopes and aggregate exports are safe.
- **Remaining for insurer use:** Explicit grants/expiry/revocation; portfolio-scoped reads/exports/background tasks and cross-portfolio negative tests.
- **Decision-record reconciliation:** No product-owner acceptance of live portfolio grants established.
- **Requires:** `tenant-workspaces`

### popia — POPIA, consent and compliance workflows

**Status:** partial
- **Route/component/API source:** `src/components/ConsentDeskView.tsx`, `src/components/ComplianceAuditView.tsx`, `server/popiaApi.ts`, `src/lib/engine/popia.ts`.
- **Data-store boundary:** `core`, `popia-memory` (see §5).
- **External dependencies:** Consent and retention policy metadata.
- **Current behaviour:** Consent UI and DSR/breach APIs exist; DSR/breach maps are memory-only. Consent gates are software controls, not a lawful-authority determination.
- **Coverage references:** `server/popiaApi.test.ts`, `tests/ci-gates/compliance.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Compliance information/drafts must not be represented as completed regulatory duties.
- **Remaining for insurer use:** Durable case/retention/legal-hold handling, insurer operator terms and purpose authority, incident execution evidence and data-subject acceptance.
- **Decision-record reconciliation:** Record POPIA controls are not a legal/compliance certification.
- **Requires:** `tenant-workspaces`, `rbac-mfa`

### sim-rica — SIM/RICA and telecom sample signals

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/components/TelecomRiskPanel.tsx`, `server/telcoApi.ts`, `server/telecomRisk.ts`, `src/lib/engine/simRules.ts`.
- **Data-store boundary:** `telco`, `core` (see §5).
- **External dependencies:** Mock telecom/RICA signals; no live provider verified.
- **Current behaviour:** Sample signal/rule paths support review, not operator identity assertions or lawful interception.
- **Coverage references:** `server/telcoApi.test.ts`, `server/telecomRisk.test.ts`, `src/lib/engine/simRules.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Flags need verification; no automated adverse claim decision.
- **Remaining for insurer use:** Provider agreements/authority, data minimisation, signal quality and innocent-control evaluation with expiry/provenance.
- **Decision-record reconciliation:** Historical sample capability remains sample-only.
- **Requires:** `popia`

### maps — Address/map checks and public preview

**Status:** broken
- **Route/component/API source:** `src/components/PublicMapPreview.tsx`, `src/components/AddressVerificationView.tsx`, `server/mapsApi.ts`, `src/lib/maps/externalLinks.ts`.
- **Data-store boundary:** `maps` (see §5).
- **External dependencies:** MapLibre worker; external map/geocoding/tile providers.
- **Current behaviour:** Existing map/API implementation retained; two last recorded browser failures remain RED. Owner explicitly deferred map repair to final hardening.
- **Coverage references:** `server/mapsApi.test.ts`, `tests/e2e/features.spec.ts`, `tests/e2e/noon-fixes.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Cannot promise accepted live map/Street View behaviour; sample/provider fallback is not a passed live check.
- **Remaining for insurer use:** Final-step provider/browser tests, keys/quotas/privacy/terms and worker/CSP failure recovery; do not erase deferred failures.
- **Decision-record reconciliation:** Historical eight-point live-check claim does not override later local browser RED evidence.
- **Requires:** `tenant-workspaces`

### d3-graph — D3 relationship graph

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/components/RelationshipGraph.tsx`, `src/components/ForceGraph.tsx`, `server/syntheticGraph.ts`, `src/data/graphSnapshot.ts`.
- **Data-store boundary:** `browser` (see §5).
- **External dependencies:** d3; synthetic-graph API; bundled fallback.
- **Current behaviour:** Read-only sample graph and fallback snapshot; zero live connectors is explicit.
- **Coverage references:** `server/syntheticGraph.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Relationship edges are illustrative leads, not verified associations.
- **Remaining for insurer use:** Per-edge source/confidence/consent/expiry, insurer scope and explainability; no cross-insurer matching without exact authority.
- **Decision-record reconciliation:** Original D3 approval/queue superseded in this branch by sample implementation.
- **Requires:** `entity-resolution`

### fabric-evidence — Fabric.js evidence annotation workspace

**Status:** unverified
- **Route/component/API source:** `package.json`, `src/routes.ts`, `src/App.tsx`.
- **Data-store boundary:** `browser` (see §5).
- **External dependencies:** fabric declared in package; fetched main component absent from branch.
- **Current behaviour:** No EvidenceAnnotator.tsx or /annotate in this branch. Fetched origin/main e851e6c adds those three source changes; dependency declaration alone does not enable annotation.
- **Coverage references:** None established for this branch capability. No dedicated current-branch executable coverage established for this capability; source/decision inspection only.
- **Customer impact:** Known integration gap: users on this branch do not have the recorded annotation workspace.
- **Remaining for insurer use:** Review and integrate the exact main patch on current branch when authorised by gates, preserve original bytes; independently test reload/export, crop alignment and tenant-bound drafts.
- **Decision-record reconciliation:** A16 reports Go sure, main e851e6cc, second-checker 5/5 and DONE-CONFIRMED, with 340px crop issue. Fetched git corroborates patch presence on main, not availability on this branch. No cherry-pick performed.
- **Requires:** `evidence-vault`

### entity-resolution — Entity resolution / cross-claim matching

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/lib/engine/crossClaimMatching.ts`, `server/workspaceApi.ts`, `src/lib/engine/leakageEngine.ts`.
- **Data-store boundary:** `workspace-api` (see §5).
- **External dependencies:** Deterministic matching; consent gates.
- **Current behaviour:** Existing matching engine/API uses sample claim facts and human-review/innocent-explanation controls. A recommended hold is not an executed hold.
- **Coverage references:** `src/lib/engine/crossClaimMatching.test.ts`, `tests/fuzz/cross-claim-fuzz.spec.ts`, `server/workspaceApi.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Useful lead triage, not a verified identity or cross-insurer fraud conclusion.
- **Remaining for insurer use:** Insurer calibration and fairness controls, authorised salted/tokenised linkage and scoped provenance; no demographic/proxy risk.
- **Decision-record reconciliation:** A2 approved/queued; A17 later says already present and synthetic consent/duplicate checks builder-run. Preserve both stages; current source confirms sample implementation.
- **Requires:** `tenant-workspaces`, `popia`

### fake-media — Fake-media photo/video checker

**Status:** partial
- **Route/component/API source:** `server/mediaCheck.ts`, `src/lib/engine/mediaCheckTypes.ts`, `src/components/CaseWorkspaceView.tsx`.
- **Data-store boundary:** `core`, `originals`, `media-files` (see §5).
- **External dependencies:** onnxruntime-node; mutable external model identity; FFmpeg decode; PROV-03/04/05 holds.
- **Current behaviour:** CPU scoring path and no-signal/failure handling exist. No model or media native runtime executed for Prompt 3. Low score does not establish authenticity.
- **Coverage references:** `server/mediaCheck.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Known cross-generator false negatives make cleared/authentic claims unsafe; score is a lead only.
- **Remaining for insurer use:** Immutable weight provenance/rights, cleared decoder binary; multi-generator sensitivity/false-positive report and safe wording, memory/time limits.
- **Decision-record reconciliation:** A5 explicitly records TWO AI faces missed: 0.006 and 0.056; real-photo score 0.003; earlier 8/8 limited to tested generators. Wider test/wording gate remains unresolved, not reproduced this session.
- **Requires:** `evidence-vault`

### video-summary — Adjuster video summary

**Status:** partial
- **Route/component/API source:** `server/videoSummary.ts`, `src/lib/engine/videoSummarySpec.ts`, `src/components/CaseWorkspaceView.tsx`.
- **Data-store boundary:** `media-files`, `core`, `originals` (see §5).
- **External dependencies:** canvas; ffmpeg-static; DejaVu fonts; PROV-04 distribution hold.
- **Current behaviour:** Mounted /api/claims rendering route and UI exist. Spec duration is 12 + optional 4-second leads + 2.5 seconds per photo (max six), hence 12–31 seconds; leads/no photos gives 16. UI still says 30-second.
- **Coverage references:** `server/videoSummary.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Variable slide length contradicts fixed-duration promise; metadata/spec tests are not render/playback proof.
- **Remaining for insurer use:** Resolve duration contract/copy; native render/playback/resource/error checks after clearance; access/retention and insurer acceptance.
- **Decision-record reconciliation:** A6 records separate-preview 16-second h264 builder and second-checker playback. Current source explains 16/30 discrepancy; this audit did not generate a video.
- **Requires:** `evidence-vault`, `fake-media`

### claims-agents — Claims-Agents and AI operations

**Status:** partial
- **Route/component/API source:** `src/components/AIAgentsView.tsx`, `src/components/ClaimsAgentSidebar.tsx`, `server/agentsApi.ts`, `server/workforce.ts`, `src/lib/engine/claimsAgents.ts`.
- **Data-store boundary:** `agents`, `core` (see §5).
- **External dependencies:** Model/tool routing; optional external models; no credentials used.
- **Current behaviour:** Team/chat/task/proposal surfaces coexist; /ai-ops redirects to /ai-agents/ops, /ai-chat to /ai-agents/chat and /browser-agent to /ai-agents/browser. Legacy null body is not a broken standalone screen. Saved proposals/runs do not imply external actions executed.
- **Coverage references:** `server/agentsApi.test.ts`, `server/workforce.test.ts`, `tests/agent/agentTask.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Synthetic leads and task plans require review; no autonomous claim/payment/contact authority.
- **Remaining for insurer use:** Rights clearance for inherited agents, scoped credentials/tool allowlists, injection and irreversible-action gates, complete route reconciliation.
- **Decision-record reconciliation:** Claims-Agents/automatic-tester historical descriptions are not current autonomous operational approval.
- **Requires:** `rbac-mfa`, `tools-connectors`

### workforce-alias — Retired workforce route

**Status:** retired
- **Route/component/API source:** `src/routes.ts`, `src/App.tsx`, `src/lib/engine/legacyWorkforceRoute.test.ts`.
- **Data-store boundary:** `browser` (see §5).
- **External dependencies:** Local redirect only.
- **Current behaviour:** Known legacy alias resolves to /ai-agents preserving query/hash and Back navigation; source history retained.
- **Coverage references:** `src/lib/engine/legacyWorkforceRoute.test.ts`, `tests/e2e/navigation-deep-links.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Old links continue to reach chosen tools rather than losing intent.
- **Remaining for insurer use:** Keep regression coverage and retired-route compatibility; do not reintroduce a duplicate active workspace.
- **Decision-record reconciliation:** Preserves prior product entry points while reflecting consolidated navigation.
- **Requires:** `claims-agents`

### browser-computer — Browser/computer-use execution

**Status:** partial
- **Route/component/API source:** `src/components/agentOps/OpenMausBotWorkspace.tsx`, `server/openmausbotMcp.ts`, `server/agentsApi.ts`, plus the separate legacy `src/components/BrowserAgentLab.tsx`, `server/hostedExecutor.ts`, `portal-runner/computer-mcp.mjs` and `portal-runner/executor-http.mjs`.
- **Data-store boundary:** insurer-specific OpenMausBot workspace/worker plus ClaimTrace's tenant-scoped `agents` audit metadata (see §5).
- **External dependencies:** Official OpenMausBot CLI/MCP runtime and the insurer's separately provisioned computer/browser; legacy Playwright/Chromium runner remains separate and subject to PROV-01.
- **Current behaviour:** ClaimTrace now connects server-side to an insurer-owned OpenMausBot MCP endpoint for health, bot listing/creation, insurer-configured model selection, per-bot conversations, task creation/switching, task dispatch and bounded wait/status results. The default AI Agents route uses that real runtime client. The old BrowserAgentLab practice screen is no longer rendered in the insurer-facing execution route. The MCP connection does not provision a computer, browser profile, connected-app grants or approval rules. Task dispatch is default-deny and requires both insurer model-policy and task-enable flags.
- **Coverage references:** `server/openmausbotMcp.test.ts`, `server/agentsApi.test.ts`, `tests/e2e/openmausbot-workspace.spec.ts`. Source tests are added in this branch but have not yet been run here; automated test existence is not insurer acceptance.
- **Customer impact:** A configured insurer can use its own OpenMausBot bots and conversations from ClaimTrace and open its real workspace for computer/browser/routine administration. Until an insurer endpoint, CLI, paired token, computer, browser, model and permissions are configured and accepted, the status remains not configured/not reachable; no simulated browser is shown.
- **Remaining for insurer use:** Per-insurer runtime deployment, secure pairing/token rotation, private network/HTTPS, computer and browser provisioning, allowlisted destinations, minimum-necessary data transfer, operator/hosting approval, approval-grant verification, evidence capture, audit review and end-to-end insurer acceptance. Resolve the legacy portal-runner ancestry/licence separately.
- **Decision-record reconciliation:** The new connector calls the public OpenMausBot MCP interface; it does not establish that the old portal-runner was cloned from OpenMausBot or clear its inherited source rights. No Enterprise code is bundled.
- **Requires:** `claims-agents`

### portal-fetch-fill — Portal fetch / form-fill practice

**Status:** partial
- **Route/component/API source:** `src/components/FetchDataPanel.tsx`, `src/components/HostedExecutionPanel.tsx`, `portal-runner/approval-security.mjs`, `portal-runner/seal-to-vault.mjs`.
- **Data-store boundary:** `portal-files`, `core` (see §5).
- **External dependencies:** Staging portal; Playwright; held inherited execution assets.
- **Current behaviour:** Practice portal / fetch / form task structures and approval checks exist. No live insurer portal session used; stop before Submit boundary retained.
- **Coverage references:** `tests/agent/portalAgent.spec.ts`, `tests/agent/formTask.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Can demonstrate preparation, never unattended submissions or claimant contact.
- **Remaining for insurer use:** Exact portal/environment/purpose authority, cleared runner, least-privilege session and human approval before any irreversible step; insurer acceptance.
- **Decision-record reconciliation:** Decision record practice-portal and human-approval boundary remains binding; implementation is not permission.
- **Requires:** `browser-computer`, `evidence-vault`

### tools-connectors — Webhooks, tools, insurer connectors and schedules

**Status:** partial
- **Route/component/API source:** `src/components/ConnectToolsView.tsx`, `src/components/ConnectorsLab.tsx`, `server/toolsConnect.ts`, `server/insurerConnector.ts`, `server/insurerIntake.ts`, `server/scheduler.ts`, `src/lib/engine/connectors.ts`.
- **Data-store boundary:** `core`, `agents`, `scheduler-memory` (see §5).
- **External dependencies:** Mock REST/JSON/file-drop; optional bearer/API-key/basic configuration; third-party tools held pending approval.
- **Current behaviour:** Generic pull/mapping and mock feeds exist; scheduler drafts/runs are not proof of reliable dispatch. Webhook review/recorded events are not evidence of insurer delivery.
- **Coverage references:** `server/toolsConnect.test.ts`, `server/insurerConnector.test.ts`, `server/scheduler.test.ts`, `tests/connectors/connectors.spec.ts`, `tests/agent/connectTools.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Configuration templates do not mean live connected insurers, Composio or external action permissions.
- **Remaining for insurer use:** Signed webhook/replay protection, endpoint/SSRF/egress review, scoped per-insurer secrets, durable retries/dead-letter and approved contracts.
- **Decision-record reconciliation:** Original Composio awaits Go and webhook review queue remain non-live in this inventory. No credentials or endpoint polling used.
- **Requires:** `tenant-workspaces`, `rbac-mfa`

### n8n — n8n workflow integration

**Status:** unverified
- **Route/component/API source:** `docs/delivery/BUILD_PROGRAMME.md`, `docs/delivery/PROVENANCE.md`, `package.json`.
- **Data-store boundary:** `none` (see §5).
- **External dependencies:** Not installed; held by owner licence rule.
- **Current behaviour:** Taxonomy has no held value: unverified denotes an uncleared, intentionally absent integration, NOT approval to build. No n8n dependency is declared.
- **Coverage references:** None established for this branch capability. No dedicated current-branch executable coverage established for this capability; source/decision inspection only.
- **Customer impact:** No n8n workflows or licence clearance may be promised.
- **Remaining for insurer use:** Remain held; explicit owner/legal licence decision required before considering installation or substitution.
- **Decision-record reconciliation:** A2 explicitly says n8n on hold, nothing installed, free/open-source-only rule. Preserve hold, no silent replacement.
- **Requires:** No feature-to-feature prerequisite asserted; global release holds still apply.

### recovery — Recovery desk and legal routing

**Status:** partial
- **Route/component/API source:** `src/components/RecoveryDeskView.tsx`, `server/recoveryApi.ts`, `src/lib/engine/legalPack.ts`.
- **Data-store boundary:** `core`, `recovery-memory` (see §5).
- **External dependencies:** Human legal/valuation inputs; no dispatched webhook/contact.
- **Current behaviour:** Core recovery views and separate in-memory versioned recovery API have valuations/actions/receipt status; events record dispatched:false.
- **Coverage references:** `server/recoveryApi.test.ts`, `tests/worked-cases/worked-cases.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Potential/legal/demanded/reconciled cash remain separate; no automatic legal action.
- **Remaining for insurer use:** Unify durable recovery state, actor-bound legal approval, source/asset authority, insurer counsel review and bank reconciliation.
- **Decision-record reconciliation:** Sample recovery workflow is not an actual demand, legal entitlement or recovered money.
- **Requires:** `claim-payment-events`, `evidence-vault`

### finance — Finance approvals, reconciliation and operational drafts

**Status:** partial
- **Route/component/API source:** `src/components/enterprise/EnterpriseWorkspace.tsx`, `src/components/enterprise/BankWorkbench.tsx`, `src/components/enterprise/DraftDesk.tsx`, `server/enterpriseOperations.ts`, `server/durableApiState.ts`, `src/lib/engine/enterpriseOperations.ts`.
- **Data-store boundary:** `enterprise` (see §5).
- **External dependencies:** Node 24 SQLite/WAL; bank CSV parsing; draft export.
- **Current behaviour:** Durable per-namespace snapshots/receipts back operational drafts and bank-match proposals. Maker/checker and export boundaries are not a live payment system.
- **Coverage references:** `server/enterpriseOperations.test.ts`, `src/lib/engine/enterpriseOperations.test.ts`, `tests/browser/enterprise-workflows.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Supports controlled synthetic Finance review; no invoice entitlement or payment execution proved.
- **Remaining for insurer use:** Independent Finance users/segregation/provenance across money surfaces, reconciled bank evidence, tax/terms and insurer acceptance; backup WAL consistency.
- **Decision-record reconciliation:** Newer source has durable enterprise operations; original queued/live labels cannot establish insurer Finance signoff.
- **Requires:** `claim-payment-events`, `rbac-mfa`

### manager — Manager, investigator and reporting dashboards

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/components/ManagerWorkspace.tsx`, `src/components/InvestigatorView.tsx`, `src/components/ReportsView.tsx`, `src/components/OpsView.tsx`, `src/components/OwnerPage.tsx`, `src/components/NeedsOkView.tsx`.
- **Data-store boundary:** `core`, `workspace-api`, `enterprise` (see §5).
- **External dependencies:** React/Recharts; internal synthetic APIs.
- **Current behaviour:** Role-facing queues, reports and owner metadata exist with sample inputs; /manager redirects to the root claims view and /investigator to /case-workspace, rather than mounting the similarly named legacy components. Needs-ok requires human decisions; reporting is not actual insurer performance.
- **Coverage references:** `server/ownerAdmin.test.ts`, `tests/e2e/enterprise-workspaces.spec.ts`, `tests/agent/investigatorBoard.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Demonstrates workflow without claiming accepted savings or active operational service.
- **Remaining for insurer use:** Scope aggregation/exports by portfolio, signed reviewer decisions, source freshness and insurer KPI reconciliation.
- **Decision-record reconciliation:** Historical live/sample wording narrowed to synthetic functionality.
- **Requires:** `dashboard-ledger`, `portfolio-access`, `finance`

### logs-analytics — Logs, analytics, incidents and bug reporting

**Status:** partial
- **Route/component/API source:** `server/observabilityApi.ts`, `server/incidentControl.ts`, `server/healthMonitor.ts`, `src/components/ReportBug.tsx`, `src/lib/engine/agentAnalytics.ts`.
- **Data-store boundary:** `observability` (see §5).
- **External dependencies:** Local JSON telemetry; optional reporting endpoints; no external service verified.
- **Current behaviour:** Observability persistence, incident controls and report UI exist. Agent health or analytics counters do not prove active independent monitoring.
- **Coverage references:** `server/observabilityApi.test.ts`, `server/incidentControl.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Operational review possible; cannot promise a staffed service or privacy-safe full telemetry without inspection.
- **Remaining for insurer use:** PII allowlists/redaction, retention and scoped immutable audit export; alert delivery/drills and access review.
- **Decision-record reconciliation:** Record calls reporting/privacy-safe analytics live; source is not independent hosted-delivery or privacy acceptance.
- **Requires:** `tenant-workspaces`

### backups — Evaluation backups and optional durable mirror

**Status:** partial
- **Route/component/API source:** `scripts/evaluation-backup.mjs`, `server/durableMirror.ts`, `server/dataPaths.ts`.
- **Data-store boundary:** `backup`, `mirror`, `core` (see §5).
- **External dependencies:** Filesystem; SHA-256 manifest; optional Postgres ct_files mirror.
- **Current behaviour:** Offline synthetic snapshot/hash/restore-to-new-root tool; optional 3-second mirror with warn-and-continue restore failures. Not encrypted offsite or certified live-SQLite DR.
- **Coverage references:** `server/evaluationBackup.test.ts`, `server/durableMirror.test.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Useful evaluation rollback evidence, not a customer RPO/RTO guarantee.
- **Remaining for insurer use:** Per-insurer encrypted remote copies, key separation, transactionally consistent SQLite/WAL capture, failure alerts and timed independent restore drill.
- **Decision-record reconciliation:** Historical durable-workspace claim is not backup/DR acceptance.
- **Requires:** `tenant-workspaces`

### deployment-release — Deployment topology, release gates and insurer acceptance

**Status:** unverified
- **Route/component/API source:** `render.yaml`, `.github/workflows/ci.yml`, `server/releasePolicy.ts`, `docs/ops/domain-front-door.md`, `docs/delivery/PROVENANCE.md`.
- **Data-store boundary:** `none` (see §5).
- **External dependencies:** Node 24; npm/Vite; CI; historical Render/Cloudflare/Railway configuration.
- **Current behaviour:** Configs and fail-closed synthetic-only release guard exist; no current public served SHA/repo, live provider, model, native media or insurer authority verified. Render uses npm install build command.
- **Coverage references:** `tests/ci-gates/delivery-baseline.spec.ts`, `tests/ci-gates/provenance.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** No production-connected feature can be substantiated in this audit. A merge/build is not release approval.
- **Remaining for insurer use:** Reconcile exact domain/origin/repo/SHA and dependency/native build; resolve licence/security/restore/access gates; separate exact UMA/Liberty approvals.
- **Decision-record reconciliation:** Supplied programme/public-repo and historical front-door records conflict. No DNS/deploy/production configuration or secrets changed.
- **Requires:** `backups`, `rbac-mfa`, `tenant-workspaces`

### checks-labs — Rules, forensic and acceptance labs

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/components/ChecksLab.tsx`, `src/components/RulesLab.tsx`, `src/components/DocForensicsLab.tsx`, `src/components/CaseDesk.tsx`, `src/components/AcceptanceMap.tsx`, `src/lib/engine/lawrenceChecks.ts`.
- **Data-store boundary:** `browser` (see §5).
- **External dependencies:** Deterministic sample/rule fixtures.
- **Current behaviour:** Rule/forensic/acceptance demonstrations exercise sample cases. A green check label is not evidence an insurer accepted a claim or forensic result.
- **Coverage references:** `src/lib/engine/lawrenceChecks.test.ts`, `src/lib/engine/docForensics.test.ts`, `tests/e2e/checks.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Useful training and test coverage; no automatic repudiation.
- **Remaining for insurer use:** Broader innocent controls, reproducible scenario provenance, independent insurer signoff and no unverifiable pass labels.
- **Decision-record reconciliation:** Historical 48/50 the pilot contact pack preserves live-microphone and personal-signoff exclusions.
- **Requires:** `entity-resolution`

### worked-cases — Worked-case examples and navigation

**Status:** implemented but synthetic/sample-only
- **Route/component/API source:** `src/pages/WorkedCaseDetailPage.tsx`, `src/routes.ts`, `src/components/LayoutShell.tsx`.
- **Data-store boundary:** `browser` (see §5).
- **External dependencies:** Synthetic example fixtures.
- **Current behaviour:** Worked examples and grouped navigation preserve existing product routes, with prefix detail pages.
- **Coverage references:** `tests/worked-cases/worked-cases.spec.ts`, `tests/ci-gates/navigation-contract.spec.ts` Referenced tests exist in this checkout; not rerun for Prompt 3. See historical baseline limits and Prompt 2 results; test existence is not insurer acceptance.
- **Customer impact:** Demonstration only; not real cases or insurer references.
- **Remaining for insurer use:** Keep sample labels and navigation/accessibility regression evidence; independent customer acceptance remains separate.
- **Decision-record reconciliation:** Existing examples preserved; no historical case accepted as insurer evidence.
- **Requires:** No feature-to-feature prerequisite asserted; global release holds still apply.

## 5. Data-store and deployment boundaries

All file/API stores are deliberately distinguished. A table, migration, JSON write or passing unit test cannot prove independent UMA/Liberty data planes. `server/dataPaths.ts` centralises the configurable root, but model files, temporary decode artifacts and browser state need separate retention/backup accounting.

| Store ID | Verified implementation boundary | Source |
|---|---|---|
| `core` | Core snapshot: local JSON, including per-workspace files; original store can use optional Postgres tables/migrations. File fallback is not fail-closed insurer persistence. Default .data unless configured. | `server/store.ts`, `server/workspaceIsolation.ts`, `db/migrations/001_initial_schema.sql` |
| `workspace-api` | Versioned claims/checks/decisions/etc: in-memory maps with write-through workspace-api.json and restart handling; separate from core store. | `server/workspaceApi.ts` |
| `identity` | Identity users/MFA/session state identity.json plus legacy auth path; identity persistence is not encrypted key management. | `server/identity.ts`, `server/auth.ts` |
| `historical` | historical-audits.sqlite job/input/result state under dataPath; separate lifecycle from memory-only review and optional stored claims. | `server/historicalAuditJobs.ts`, `server/historicalAuditWorker.mjs` |
| `enterprise` | enterprise-operations.sqlite, WAL snapshots plus request receipts; not a live insurer bank/payment ledger. | `server/enterpriseOperations.ts`, `server/durableApiState.ts` |
| `originals` | dataPath evidence-originals filesystem; metadata in core. Chain/hash does not prove authenticity or externally immutable retention. | `server/evidenceOriginals.ts` |
| `agents` | agents-api.json task/chat/audit state; other legacy agent proposals/runs also appear in core. | `server/agentsApi.ts` |
| `maps` | maps-api.json persisted API collections; provider requests/tiles are external, not verified cached/offline acceptance. | `server/mapsApi.ts` |
| `telco` | telco-api.json sample API state; no live operator link established. | `server/telcoApi.ts` |
| `observability` | observability.json telemetry/audit collections; independent monitoring/delivery not proved. | `server/observabilityApi.ts` |
| `recovery-memory` | Versioned recovery maps are in-process; core recovery snapshots are a different surface. Restart durability is not interchangeable. | `server/recoveryApi.ts` |
| `popia-memory` | DSR/breach Maps are in-memory; no durable regulatory workflow asserted. | `server/popiaApi.ts` |
| `scheduler-memory` | Scheduler configuration/run drafts in process; no approved reliable external action execution asserted. | `server/scheduler.ts` |
| `voice` | In-memory redacted text draft replies; send_disabled, no raw audio accepted here. | `server/voiceStore.ts` |
| `browser` | Browser component state, bundled fixtures and selected local/session storage in UI modules; not authenticated insurer records. | `src/components/document-intelligence/DocumentIntelligenceReview.tsx` |
| `portal-files` | Runner staging artifacts/audit/sealing boundary; no live portal task or separate insurer retention policy exercised. | `portal-runner/audit.mjs`, `portal-runner/seal-to-vault.mjs` |
| `media-files` | Video summaries use dataPath(video-summaries), under configured NAHASHIELD_DATA_DIR/default .data; model file default is separate models directory and decoding uses temporary files. Verify snapshot coverage/retention before any DR claim. | `server/videoSummary.ts`, `server/mediaCheck.ts` |
| `mirror` | Optional Postgres ct_files file mirror, periodic flush; not evidence all state is transactionally covered, TLS settings need review. | `server/durableMirror.ts` |
| `backup` | Offline synthetic evaluation backup manifests/copies; no encrypted remote/live restore SLA. | `scripts/evaluation-backup.mjs` |
| `none` | No connected runtime datastore established / intentionally not installed. | `docs/delivery/PROVENANCE.md` |

`server/store.ts` attempts the optional original-store Postgres migrations/load, then warns and falls back to file on failure. `server/durableMirror.ts` is a distinct optional file mirror with periodic flush and `rejectUnauthorized:false` TLS configuration; startup restores may warn and continue. Neither proves fail-closed persistence, accepted RLS enforcement, encryption or complete point-in-time recovery. `DurableApiState` is used by enterprise operations, not every versioned API.

## 6. Dependency map

Edges below mean engineering prerequisites, **not proof of connected production data flow**. The JSON `requires` arrays contain the complete capability adjacency list. Global gates apply even where not repeated on an edge.

```mermaid
flowchart TD
  identity[RBAC / MFA and actor identity] --> tenancy[Tenant workspaces / portfolio grants]
  tenancy --> intake[File adapters / mock insurer connectors]
  intake --> history[Historical upload and jobs]
  history --> matches[Consent-bound entity and history leads]
  matches --> review[Human review and decisions]
  review --> events[Claim / payment events]
  events --> finance[Finance maker-checker and bank evidence]
  finance --> ledger[Reconciled ledger and reporting]
  tenancy --> vault[Original evidence and provenance]
  vault --> doc[Document Intelligence sample packs]
  parser[Held reproducible Docling runtime work] -. integration gap .-> doc
  vault --> media[Held media model / FFmpeg runtime]
  media --> video[Variable-length summary]
  vault -. main-only patch absent here .-> fabric[Fabric annotation workspace]
  agents[Claims-Agents proposals] --> gate[Human tool approval]
  gate -. rights / isolation hold .-> portal[Practice browser / portal runner]
  speech[Vosk voice path] -. separate preview only .-> whisper[Whisper transcription]
  backup[Per-insurer backup and restore assurance] --> release[Exact authorised deployment / release]
  rights[Source / model / binary rights clearance] --> release
  maps[Maps RED deferred to final hardening] --> release
```

### Controlled sequence implied by the map

1. Keep Prompt 2 rights holds and the synthetic-only release guard. Documentation work did not grant clearance.
2. Resolve branch/main integration deliberately: Fabric is present in fetched main but absent in the working branch. Do not rebuild, drop or silently cherry-pick it.
3. Strengthen identity, tenancy and portfolio scope before connecting any insurer input, persistence or aggregate report. Provision independent UMA/Liberty environments, keys, secrets, storage, queues and backups; no shared claims/training.
4. Validate adapters/originals/jobs, then reviewed leads, then separately controlled claim/payment events and Finance reconciliation. Never move lead exposure straight into savings or fees.
5. Connect document/speech/media/portal capabilities only after their own rights, privacy, runtime and approval gates. Deterministic tests do not clear models/native binaries.
6. Fix and verify maps at the final hardening step as instructed, while retaining their RED status until reproduced as fixed. Final release still needs all safety/rights/security/restore checks and exact owner/insurer authority.

## 7. Explicit mismatch and risk register

| Finding | Verified distinction / consequence | Disposition |
|---|---|---|
| Video 16s / 30s | Source slides: 2.5 + 3.5 + 3.5 + 2.5 = 12s base; optional leads 4s; up to six photos at 2.5s each. Range 12–31s, leads/no photos 16s. `CaseWorkspaceView.tsx` promises 30-second. `videoSummary.test.ts` checks only an upper bound ≤31, not exact 30 or rendered playback. A6 reports second-checker 16s preview playback. | Current wording/spec mismatch confirmed by inspection; no render executed or product fix in Prompt 3. |
| Fake-media cross-generator miss | A5 says two AI images from a different generator were missed at 0.006 and 0.056; earlier 8/8 was generator-limited. Real photo score reported 0.003. | Miss remains documented here and in JSON; not reproduced or closed. Low signal cannot prove real media. |
| Docling | A2 approved/queued; A14 reports sample-page deployment, explicitly builder-run CLAIMED. Current UI imports precomputed JSON/images; Python lab is unpinned. | Partial runtime integration, not absent approval or an insurer-connected parser. |
| Whisper | A15 reports e98e601 separate preview, builder-only; no `/transcribe` route here. Current voice is Vosk. | Preview-only, no silent import or microphone acceptance claim. |
| Entity/history | A2 approved/queued; A17/A18 later report already-existing synthetic API checks, builder-only. Source includes matching and historical jobs. | Sample/partial capabilities, not still wholly unbuilt and not independently accepted. |
| Fabric branch drift | A16 reports main e851e6cc and independent 5/5 checker, with crop issue. `git show --stat e851e6c` confirms new EvidenceAnnotator and App/routes changes on fetched main; all absent here. | Unverified current-branch capability; integration work remains. |
| n8n | Explicit owner licence hold; absent from package declarations. No status named held is permitted by Prompt 3. | `unverified` with explicit hold, not approval and not silently substituted. |
| Alias/component drift | `/ai-ops`, `/ai-chat`, `/browser-agent`, `/manager`, `/investigator`, `/map-check` redirect to consolidated surfaces; `/workforce` is retired with query-preserving compatibility. Component filename presence alone does not prove route mounting. | Preserve route compatibility; source references do not assert every legacy component renders. |
| Persistence fragmentation | Core, versioned workspace API, enterprise SQLite, recovery memory, originals, POPIA/voice memory and optional mirror differ. | No global durability/RLS/DR or single money truth claim without reconciliation tests. |
| Domain and deployment | Programme names another production repository; historical front-door docs describe Cloudflare/Railway; Render YAML exists. | Current topology and served SHA unverified; no domain/deployment action. |

## 8. Verification, outcome and rollback

### Checks executed for this documentation outcome

Validation was first run before the JSON existed: exit 1 (missing-file RED). Authoring validation then caught and corrected a missing field in the scratch generator and a guessed non-existent map adapter path. These were authoring failures, not product test failures. The final validator below asserts enum/required fields, all source/test paths, unique IDs, store/prerequisite references and coverage of all registered base routes. It does not certify dependency wiring or test results.

Run this reproducible validator from the repository root:

```sh
python3 - <<'PY'
import json,pathlib,re,subprocess
root=pathlib.Path.cwd(); d=json.loads((root/'docs/delivery/feature-inventory.json').read_text())
allowed={'production-connected','implemented but synthetic/sample-only','preview-only','approved-not-built','partial','broken','retired','unverified'}
assert d['schema_version']==1 and d['prompt']==3 and d['production_verified'] is False
ids={r['id'] for r in d['features']};assert len(ids)==len(d['features'])
stores={s['id'] for s in d['data_stores']}
for s in d['data_stores']:
 for p in s['source_paths']:assert (root/p).is_file(),p
for row in d['features']:
 assert row['status'] in allowed,(row['id'],row['status'])
 assert row['status']!='production-connected','No deployment/insurer evidence has been verified in this audit'
 for key in ['id','name','current_behavior','coverage_note','customer_impact','insurer_remaining','decision_comparison']:
  assert isinstance(row[key],str) and row[key].strip(),(row['id'],key)
 for p in row['source_paths']+row['test_files']:assert (root/p).is_file(),(row['id'],p)
 assert set(row['data_store_ids'])<=stores,row['id']
 assert set(row['requires'])<=ids,row['id']
reg=(root/'src/routes.ts').read_text().split('export const ROUTE_REGISTRY',1)[1].split('export function parseRouteFromLocation',1)[0]
expected=set(re.findall(r"route: '([^']+)'",reg));covered={p for r in d['features'] for p in r['routes']}
assert expected<=covered,sorted(expected-covered)
for name in ['docling','whisper','fabric-evidence','fake-media','video-summary','entity-resolution','n8n','portfolio-access','backups','deployment-release']:
 assert name in ids,name
assert d['release_holds'] and d['decision_source']['read_scope']=='selected sections; not complete page'
print('Inventory validation PASS:',len(d['features']),'features,',len(stores),'data-store boundaries,',len(expected),'registered routes covered; no production clearance')
PY
```

Final results are recorded after execution in [PROMPT3-VERIFICATION.md](PROMPT3-VERIFICATION.md). There is no configured Markdown lint script in `package.json`. The existing wording gate scans UI sources, **not these delivery docs**; its clean result must not be described as Markdown lint. Separate structural/path/link checks cover the added documentation.

### Outcome / continuation boundary

Prompt 3 inventory and dependency-map deliverables are complete, documentation-only. The owner’s “Continue building” authorised this bounded inspection; it did **not** clear Prompt 2 rights holds. Prompt 4 repeatable-baseline work has not been executed as part of this outcome. Existing source-rights, model/native, release and insurer-acceptance blockers remain. Maps remain deferred, not passed.

### Manual work not performed

- Review and reconcile the Fabric main-only patch and all unmerged preview source, tests and locks without replacing product functionality.
- Obtain source/model/binary rights review; resolve deployed topology and exact insurer authority before any held execution or live data.
- Independent human microphone, native media playback, multi-generator evaluation, restore/DR and insurer Finance/security signoff remain outstanding.
- No DNS, deployment, credentials, live import, customer contact, bank/payment, portal Submit, recovery demand or production promotion was authorised or performed.

### Rollback

Revert only the Prompt 3 documentation commit after review, or restore the two new inventory files plus verification report and the Prompt 3 ledger edits from its parent. Do not roll back product data, remove provenance gates, reset the whole branch, execute historical infrastructure rollback commands, or change `server/releasePolicy.ts`.

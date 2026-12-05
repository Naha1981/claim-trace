# Prompt 4 — Test-to-feature map

Companion: [test-feature-map.json](test-feature-map.json). All **133** discovered root test files are associated with one or more of the **34** inventoried capabilities. **54** associations supplement the Prompt 3 references using suite purpose; this is not instrumented line/branch coverage. File-level mapping does not mean every case passed or every capability is complete.

Execution: 115 root unit/integration/fuzz files, two component-helper files, 15 default browser files and one additional browser file. Node/TS helper cases ran locally; browser cases were **collected only**. One conditional model case was skipped. Some files serve multiple features; do not add per-feature counts to obtain a suite total.

The runner’s raw map deliberately exposes references absent from Prompt 3; this consolidated map adds the explicitly labelled associations rather than altering the historical inventory. Missing dedicated capability tests remain visible in the final section. See [baseline report](TEST_BASELINE.md) for totals, holds, manual checks and the 38/50/66 distinctions.

| Test file | Capability IDs | Execution class | Association basis |
|---|---|---|---|
| `server/agentText.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `server/agentsApi.test.ts` | `claims-agents` | unit/integration/fuzz | Prompt 3 reference |
| `server/auth.test.ts` | `rbac-mfa` | unit/integration/fuzz | Prompt 3 reference |
| `server/claimsFileParse.test.ts` | `file-adapters` | unit/integration/fuzz | Prompt 3 reference |
| `server/deathCorroborationApi.test.ts` | `checks-labs` | unit/integration/fuzz | Supplemental suite purpose |
| `server/documentClaimsParse.test.ts` | `file-adapters` | unit/integration/fuzz | Prompt 3 reference |
| `server/documentFindingsApi.test.ts` | `checks-labs` | unit/integration/fuzz | Supplemental suite purpose |
| `server/durableMirror.test.ts` | `backups` | unit/integration/fuzz | Prompt 3 reference |
| `server/emptyWorkspace.test.ts` | `tenant-workspaces` | unit/integration/fuzz | Prompt 3 reference |
| `server/enterpriseOperations.test.ts` | `finance` | unit/integration/fuzz | Prompt 3 reference |
| `server/evaluationBackup.test.ts` | `backups` | unit/integration/fuzz | Prompt 3 reference |
| `server/evidenceOriginals.test.ts` | `evidence-vault` | unit/integration/fuzz | Prompt 3 reference |
| `server/freeModelChain.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `server/googleAuth.test.ts` | `rbac-mfa` | unit/integration/fuzz | Supplemental suite purpose |
| `server/historicalAuditJobs.test.ts` | `historical-upload` | unit/integration/fuzz | Prompt 3 reference |
| `server/hostedExecutor.test.ts` | `browser-computer` | unit/integration/fuzz | Prompt 3 reference |
| `server/hostedSkills.test.ts` | `portal-fetch-fill` | unit/integration/fuzz | Supplemental suite purpose |
| `server/identity.test.ts` | `rbac-mfa` | unit/integration/fuzz | Prompt 3 reference |
| `server/incidentControl.test.ts` | `logs-analytics` | unit/integration/fuzz | Prompt 3 reference |
| `server/insuranceTeam.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `server/insurerConnector.test.ts` | `tools-connectors` | unit/integration/fuzz | Prompt 3 reference |
| `server/integrityApi.test.ts` | `checks-labs` | unit/integration/fuzz | Supplemental suite purpose |
| `server/mapsApi.test.ts` | `maps` | unit/integration/fuzz | Prompt 3 reference |
| `server/mediaCheck.test.ts` | `fake-media` | unit/integration/fuzz | Prompt 3 reference |
| `server/messageTemplates.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `server/modelPolicy.test.ts` | `deployment-release` | unit/integration/fuzz | Supplemental suite purpose |
| `server/nominatimAdapter.test.ts` | `maps` | unit/integration/fuzz | Supplemental suite purpose |
| `server/observabilityApi.test.ts` | `logs-analytics` | unit/integration/fuzz | Prompt 3 reference |
| `server/ownerAdmin.test.ts` | `manager` | unit/integration/fuzz | Prompt 3 reference |
| `server/policyRiskApi.test.ts` | `checks-labs` | unit/integration/fuzz | Supplemental suite purpose |
| `server/popiaApi.test.ts` | `popia` | unit/integration/fuzz | Prompt 3 reference |
| `server/pprClock.test.ts` | `claim-payment-events` | unit/integration/fuzz | Supplemental suite purpose |
| `server/rbacMatrix.test.ts` | `portfolio-access`, `rbac-mfa` | unit/integration/fuzz | Prompt 3 reference |
| `server/recoveryApi.test.ts` | `claim-payment-events`, `recovery` | unit/integration/fuzz | Prompt 3 reference |
| `server/researchFallback.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `server/retrospectiveLeakage.test.ts` | `historical-upload` | unit/integration/fuzz | Prompt 3 reference |
| `server/reviewerGate.test.ts` | `rbac-mfa` | unit/integration/fuzz | Prompt 3 reference |
| `server/savingsLedger.test.ts` | `dashboard-ledger` | unit/integration/fuzz | Prompt 3 reference |
| `server/scheduler.test.ts` | `tools-connectors` | unit/integration/fuzz | Prompt 3 reference |
| `server/signedInScope.test.ts` | `rbac-mfa` | unit/integration/fuzz | Prompt 3 reference |
| `server/slackRelay.test.ts` | `tools-connectors` | unit/integration/fuzz | Supplemental suite purpose |
| `server/synthChat.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `server/syntheticGraph.test.ts` | `d3-graph` | unit/integration/fuzz | Prompt 3 reference |
| `server/telcoApi.test.ts` | `sim-rica` | unit/integration/fuzz | Prompt 3 reference |
| `server/telecomRisk.test.ts` | `sim-rica` | unit/integration/fuzz | Prompt 3 reference |
| `server/toolsConnect.test.ts` | `tools-connectors` | unit/integration/fuzz | Prompt 3 reference |
| `server/uploadStore.test.ts` | `file-adapters` | unit/integration/fuzz | Prompt 3 reference |
| `server/v1bEndpoints.test.ts` | `claim-payment-events` | unit/integration/fuzz | Supplemental suite purpose |
| `server/vaultWorm.test.ts` | `evidence-vault` | unit/integration/fuzz | Prompt 3 reference |
| `server/videoSummary.test.ts` | `video-summary` | unit/integration/fuzz | Prompt 3 reference |
| `server/visitorOpen.test.ts` | `rbac-mfa` | unit/integration/fuzz | Supplemental suite purpose |
| `server/voiceApi.test.ts` | `voice` | unit/integration/fuzz | Prompt 3 reference |
| `server/voiceCommands.test.ts` | `voice` | unit/integration/fuzz | Prompt 3 reference |
| `server/workforce.test.ts` | `claims-agents` | unit/integration/fuzz | Prompt 3 reference |
| `server/workspaceApi.test.ts` | `claim-payment-events`, `entity-resolution` | unit/integration/fuzz | Prompt 3 reference |
| `server/workspaceIsolation.test.ts` | `tenant-workspaces` | unit/integration/fuzz | Prompt 3 reference |
| `server/workspacePersistence.test.ts` | `tenant-workspaces` | unit/integration/fuzz | Prompt 3 reference |
| `src/components/FirstRunChecklist.roleline.test.ts` | `rbac-mfa` | component helper | Supplemental suite purpose |
| `src/components/QueueControls.test.ts` | `manager` | component helper | Supplemental suite purpose |
| `src/lib/agent/botMemory.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/agent/marketplaceTemplates.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/agent/meetingActions.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/agent/savedSkills.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/agent/slackPost.test.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/auth/clientAuth.test.ts` | `rbac-mfa` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/auth/firstRun.test.ts` | `rbac-mfa` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/demo/workedExample.test.ts` | `worked-cases` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/document-intelligence/documentIntelligence.test.ts` | `document-intelligence` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/caseRules.test.ts` | `checks-labs` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/chunkReload.test.ts` | `worked-cases` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/claimLedger.test.ts` | `claim-payment-events` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/claimsFileIngest.test.ts` | `file-adapters` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/connectors.test.ts` | `tools-connectors` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/crossClaimMatching.test.ts` | `entity-resolution` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/deathCorroboration.test.ts` | `checks-labs` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/docForensics.test.ts` | `checks-labs` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/engine.test.ts` | `dashboard-ledger` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/enterpriseOperations.test.ts` | `finance` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/evidenceDisplay.test.ts` | `evidence-vault` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/executiveValue.test.ts` | `dashboard-ledger` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/insurerProfiles.test.ts` | `file-adapters` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/integrityScores.test.ts` | `checks-labs` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/lawrenceChecks.test.ts` | `checks-labs` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/leakageRules2.test.ts` | `historical-upload` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/ledgerStages.test.ts` | `dashboard-ledger` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/legacyWorkforceRoute.test.ts` | `workforce-alias` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/policyRisk.test.ts` | `checks-labs` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/retroAudit.test.ts` | `historical-upload` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/simRules.test.ts` | `sim-rica` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/sixMonthReview.test.ts` | `claim-payment-events` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/telecomRisk.test.ts` | `sim-rica` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/tenantAccess.test.ts` | `portfolio-access` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/engine/valueBoard.test.ts` | `dashboard-ledger` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/engine/vault.test.ts` | `evidence-vault` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/intake/readUpload.test.ts` | `file-adapters` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/maps/externalLinks.test.ts` | `maps` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/tools/connectTools.test.ts` | `tools-connectors` | unit/integration/fuzz | Supplemental suite purpose |
| `src/lib/voice/voice.test.ts` | `voice` | unit/integration/fuzz | Prompt 3 reference |
| `src/lib/voice/voiceFailure.test.ts` | `voice` | unit/integration/fuzz | Prompt 3 reference |
| `tests/agent/agentTask.spec.ts` | `claims-agents` | unit/integration/fuzz | Prompt 3 reference |
| `tests/agent/connectTools.spec.ts` | `tools-connectors` | unit/integration/fuzz | Prompt 3 reference |
| `tests/agent/formTask.spec.ts` | `portal-fetch-fill` | unit/integration/fuzz | Prompt 3 reference |
| `tests/agent/groupRoom.spec.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `tests/agent/investigatorBoard.spec.ts` | `manager` | unit/integration/fuzz | Prompt 3 reference |
| `tests/agent/portalAgent.spec.ts` | `portal-fetch-fill` | unit/integration/fuzz | Prompt 3 reference |
| `tests/agent/researchBrief.spec.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `tests/agent/taskIntent.spec.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `tests/agent/threadStore.spec.ts` | `claims-agents` | unit/integration/fuzz | Supplemental suite purpose |
| `tests/agent/webTask.spec.ts` | `browser-computer` | unit/integration/fuzz | Prompt 3 reference |
| `tests/browser/enterprise-workflows.spec.ts` | `finance` | additional browser suite | Prompt 3 reference |
| `tests/ci-gates/compliance.spec.ts` | `popia` | unit/integration/fuzz | Prompt 3 reference |
| `tests/ci-gates/delivery-baseline.spec.ts` | `deployment-release` | unit/integration/fuzz | Prompt 3 reference |
| `tests/ci-gates/navigation-contract.spec.ts` | `worked-cases` | unit/integration/fuzz | Prompt 3 reference |
| `tests/ci-gates/provenance.spec.ts` | `deployment-release` | unit/integration/fuzz | Prompt 3 reference |
| `tests/ci-gates/test-baseline.spec.ts` | `deployment-release` | unit/integration/fuzz | Supplemental suite purpose |
| `tests/connectors/connectors.spec.ts` | `tools-connectors` | unit/integration/fuzz | Prompt 3 reference |
| `tests/e2e/bot-memory.spec.ts` | `claims-agents` | default browser E2E | Supplemental suite purpose |
| `tests/e2e/checks.spec.ts` | `checks-labs` | default browser E2E | Prompt 3 reference |
| `tests/e2e/enterprise-shell.spec.ts` | `manager` | default browser E2E | Supplemental suite purpose |
| `tests/e2e/enterprise-workspaces.spec.ts` | `manager` | default browser E2E | Prompt 3 reference |
| `tests/e2e/features.spec.ts` | `maps` | default browser E2E | Prompt 3 reference |
| `tests/e2e/handoff.spec.ts` | `worked-cases` | default browser E2E | Supplemental suite purpose |
| `tests/e2e/historical-audit.spec.ts` | `historical-upload` | default browser E2E | Prompt 3 reference |
| `tests/e2e/marketplace.spec.ts` | `claims-agents` | default browser E2E | Supplemental suite purpose |
| `tests/e2e/meeting-actions.spec.ts` | `claims-agents` | default browser E2E | Supplemental suite purpose |
| `tests/e2e/navigation-deep-links.spec.ts` | `workforce-alias` | default browser E2E | Prompt 3 reference |
| `tests/e2e/noon-fixes.spec.ts` | `maps` | default browser E2E | Prompt 3 reference |
| `tests/e2e/slack-post.spec.ts` | `claims-agents` | default browser E2E | Supplemental suite purpose |
| `tests/e2e/smoke.spec.ts` | `deployment-release` | default browser E2E | Supplemental suite purpose |
| `tests/e2e/tenant.spec.ts` | `tenant-workspaces` | default browser E2E | Prompt 3 reference |
| `tests/e2e/voice-mic.spec.ts` | `voice` | default browser E2E | Prompt 3 reference |
| `tests/fuzz/cross-claim-fuzz.spec.ts` | `entity-resolution` | unit/integration/fuzz | Prompt 3 reference |
| `tests/worked-cases/worked-cases.spec.ts` | `recovery`, `worked-cases` | unit/integration/fuzz | Prompt 3 reference |

## Capability-level coverage gaps

No dedicated current-branch suite is mapped for the following capabilities. This is **not** permission to run held components or to treat shared tests as absent functionality.

- `docling`: Reproducible Python/model lock, notices, isolation, extraction provenance and connected service tests under cleared rights.
- `whisper`: Inspect exact preview source/lock/model and licence; controlled integration with identity/privacy review and independent audio evaluation.
- `fabric-evidence`: Review and integrate the exact main patch on current branch when authorised by gates, preserve original bytes; independently test reload/export, crop alignment and tenant-bound drafts.
- `n8n`: Remain held; explicit owner/legal licence decision required before considering installation or substitution.

## Human/external/runtime distinctions

- `voice-mic.spec.ts` uses typed commands. `FAKE_MIC` checks engine start with browser/device prerequisites; `CT_SPOKEN` uses a synthetic recorded WAV and remains unstable/opt-in in source. Neither is the owner’s own voice or explicit commercial signoff.
- Media unit tests exercise thresholds/unavailable behaviour and deterministic video-spec tests, not cleared model recall, FFmpeg rendering or the documented cross-generator miss.
- Connector/provider tests use mocks/injected fetchers and `.invalid` fixtures. Passing them does not prove any external account, operator/insurer portal, licence, paid service, API key or lawful authority.
- The 38-entry acceptance map reuses multiple test files and checks six local software invariants. It is not 38 additional unique test cases, the original 50-scenario commercial pack, or insurer Finance/security acceptance.
- The 66 release-lock rows are a separate list. Static source presence does not make the gate green; historical two map failures and all current blocked browser execution remain explicit.

## Auxiliary suites outside the root count

The 133-file index is the root TS/TSX test universe, not every executable check in the repository. These seven auxiliary entry points were inspected, not executed:

- `portal-runner/tests/approval-security.test.mjs` — **NOT_RUN**; Separate inherited runner workspace, not in root scripts; earlier six unit passes are historical, no rights clearance.
- `portal-runner/tests/e2e-proof.mjs` — **BLOCKED**; Spawns app/browser/ported worker and writes/seals synthetic evidence; held runtime, not executed.
- `staging-synthetic/tests/imports.mjs` — **BLOCKED**; Nonportable upload-ready fixture and absolute /downloads paths; package test script is placeholder exit 1. Not executed.
- `scripts/qa-gate/runner.py` — **BLOCKED**; Unpinned OpenHands runtime/external model and terminal/file tools; needs actual approved environment/provider authority; no agent run.
- `load/k6/load.js` — **NOT_RUN**; Separate k6 local load/stress/soak prerequisites; no performance or SLA baseline established.
- `load/k6/stress.js` — **NOT_RUN**; Separate k6 local load/stress/soak prerequisites; no performance or SLA baseline established.
- `load/k6/soak.js` — **NOT_RUN**; Separate k6 local load/stress/soak prerequisites; no performance or SLA baseline established.

See P4-AUXILIARY in the baseline report. No placeholder script or absent fixture has been counted as passed.

# Acceptance pack TEST_MAP (38 tests)

Run: 2026-11-29T07:47:16.351Z via `npm run test:acceptance`. Evidence payloads per test: `docs/acceptance/report/test-NN.json`.

> Provenance: tests 1-4, 6-8, 11-15, 17, 19 come from the pilot spec feature references; tests 5, 9, 10, 16, 18 take titles from the 2026-11-29 06:03 audit of dd25031; test 20 is the spec section 5 final invariants probed live below; tests 21-38 are insurer-grade tests authored 2026-11-29 on the owner's explicit instruction (test the app the way a life and funeral insurer would judge success: stopping claims fraud at the claims stage and recovering lost revenue). The original pack document was never in the shared materials; if the owner's original list surfaces, this map is reconciled against it.

| Pack test | Title | Spec ref | Status | Automated suite(s) | Evidence |
|---|---|---|---|---|---|
| Test 1 | Address verification | spec P1-1 | PASS | server/mapsApi.test.ts | [payloads](report/test-01.json) |
| Test 2 | SIM / RICA telecom risk | spec P1-2 | PASS | server/telcoApi.test.ts, server/telecomRisk.test.ts | [payloads](report/test-02.json) |
| Test 3 | Death corroboration and fake-death review | spec P1-3 | PASS | server/deathCorroborationApi.test.ts | [payloads](report/test-03.json) |
| Test 4 | Consent and insurable-interest indicators | spec P1-4 | PASS | server/policyRiskApi.test.ts, src/lib/engine/policyRisk.test.ts | [payloads](report/test-04.json) |
| Test 5 | Duplicate and cross-claim matching | title from 06:03 audit of dd25031; coverage authored 2026-11-29 | PASS | src/lib/engine/crossClaimMatching.test.ts | [payloads](report/test-05.json) |
| Test 6 | Document and media forensics | spec P1-5 | PASS | server/documentFindingsApi.test.ts | [payloads](report/test-06.json) |
| Test 7 | Agent integrity score | spec P1-6 | PASS | server/integrityApi.test.ts | [payloads](report/test-07.json) |
| Test 8 | Provider integrity score | spec P1-6 | PASS | server/integrityApi.test.ts | [payloads](report/test-08.json) |
| Test 9 | PPR decision clock on SA business days | title from 06:03 audit of dd25031; coverage authored 2026-11-29 | PASS | server/pprClock.test.ts, server/workspaceApi.test.ts | [payloads](report/test-09.json) |
| Test 10 | Recovery valuation and negative-NRV route block | title from 06:03 audit of dd25031; coverage authored 2026-11-29 | PASS | server/recoveryApi.test.ts | [payloads](report/test-10.json) |
| Test 11 | Savings ledger and fee rules | spec P1-7 (Decision D1 flagged) | PASS | server/savingsLedger.test.ts | [payloads](report/test-11.json) |
| Test 12 | Staged-event / duress indicators (never named) | spec P1-4 | PASS | src/lib/engine/policyRisk.test.ts, server/policyRiskApi.test.ts | [payloads](report/test-12.json) |
| Test 13 | Voice transcription, redaction and commands | spec P1-8 (PRD §11.2 command list flagged missing) | PASS | server/voiceApi.test.ts | [payloads](report/test-13.json) |
| Test 14 | Agents API and honest registry | spec P1-9 | PASS | server/agentsApi.test.ts | [payloads](report/test-14.json) |
| Test 15 | Group chat with approval cards | spec P1-9 | PASS | server/agentsApi.test.ts | [payloads](report/test-15.json) |
| Test 16 | RBAC, MFA and POPIA masking | title from 06:03 audit of dd25031; coverage authored 2026-11-29 | PASS | server/rbacMatrix.test.ts, server/identity.test.ts, server/popiaApi.test.ts | [payloads](report/test-16.json) |
| Test 17 | Integration auditor matrix | spec P1-9 | PASS | server/agentsApi.test.ts | [payloads](report/test-17.json) |
| Test 18 | Worked examples: clean claim pays, held claim investigated | title from 06:03 audit of dd25031; coverage authored 2026-11-29 | PASS | server/workspaceApi.test.ts | [payloads](report/test-18.json) |
| Test 19 | Signup, tenant, user, role and MFA | spec P0-7 | PASS | server/identity.test.ts, server/auth.test.ts | [payloads](report/test-19.json) |
| Test 20 | Final acceptance invariants | spec section 5 closing list, probed live by the runner | PASS | - | - |
| Test 21 | Claims intake validation and idempotent replay | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/workspaceApi.test.ts | [payloads](report/test-21.json) |
| Test 22 | Adverse decisions need a second human; proposer cannot self-approve | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/workspaceApi.test.ts, server/reviewerGate.test.ts | - |
| Test 23 | Appeals lifecycle: lodge, list, review | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/v1bEndpoints.test.ts | [payloads](report/test-23.json) |
| Test 24 | Outbound messages are drafts; nothing sends without approval | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/messageTemplates.test.ts, server/scheduler.test.ts | [payloads](report/test-24.json) |
| Test 25 | Evidence vault SHA-256 chain refuses tampering | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/vaultWorm.test.ts, src/lib/engine/vault.test.ts | - |
| Test 26 | Audit trail recorded for every action and durable | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/workspacePersistence.test.ts | [payloads](report/test-26.json) |
| Test 27 | Tenant isolation and cross-tenant denial | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/workspaceIsolation.test.ts | [payloads](report/test-27.json) |
| Test 28 | Money states stay separate; no double counting; integer cents | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | src/lib/engine/engine.test.ts, server/savingsLedger.test.ts | [payloads](report/test-28.json) |
| Test 29 | Relationship graph produces leads, never verdicts | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/syntheticGraph.test.ts | - |
| Test 30 | External lookups fail closed; no invented results | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/researchFallback.test.ts | - |
| Test 31 | Simulated integrations are labelled, never shown as live | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/mapsApi.test.ts, server/telcoApi.test.ts | [payloads](report/test-31.json) |
| Test 32 | Wording stays non-accusatory in UI and agent output | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/agentText.test.ts, server/messageTemplates.test.ts | - |
| Test 33 | POPIA consent, retention, data-subject rights and breach draft | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/popiaApi.test.ts | [payloads](report/test-33.json) |
| Test 34 | Historical claims ingest finds leakage on synthetic files | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/retrospectiveLeakage.test.ts, src/lib/engine/claimsFileIngest.test.ts | - |
| Test 35 | Restart durability: claims, idempotency keys and audit survive | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/workspacePersistence.test.ts | - |
| Test 36 | Scheduled jobs run drafts-only and are visible in Ops | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/scheduler.test.ts | [payloads](report/test-36.json) |
| Test 37 | Error log and analytics mask PII; event allowlist enforced | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/observabilityApi.test.ts | [payloads](report/test-37.json) |
| Test 38 | End-to-end journey: intake, checks, decision proposal, appeal, audit | authored 2026-11-29 per owner instruction (insurer-grade) | PASS | server/workspaceApi.test.ts, server/v1bEndpoints.test.ts | [payloads](report/test-38.json) |

Totals: 38 PASS, 0 FAIL, 0 BLOCKED.

## Final invariants (spec §5)

- [x] no banned accusation language (scripts/check-wording.cjs)
- [x] no cross-tenant leakage (ten_other sees zero claims)
- [x] no automatic adverse action (decline is a proposal; proposer cannot self-approve) (decline 202, self-approve 403)
- [x] audit events recorded (claim audit endpoint responds)
- [x] POPIA view: consent + retention + masking present (popia/view responds)
- [x] Finance-ready value trail endpoint responds (savings-ledger responds)

Also covered by the automated suites above and the compliance gates: no POPIA breach path (popiaApi.test.ts), no cross-tenant leakage (per-endpoint denial tests), no missing innocent explanation / evidence class / appeal route (workspaceApi + engine suites), Compliance-ready audit trail (audit endpoints + gates).

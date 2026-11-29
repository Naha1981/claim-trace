// The 38-test acceptance map. Sample data only.
// Provenance, stated honestly:
// - Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19: referenced by feature in the
//   pilot spec; mapped to real automated suites.
// - Tests 5,9,10,16,18: titles recovered from the 2026-11-29 06:03 audit of
//   dd25031 (duplicates, PPR clock, recovery, RBAC/POPIA, worked examples);
//   coverage authored and mapped on 29 Nov.
// - Test 20: the spec section 5 final acceptance invariants, probed live by
//   the runner on every run.
// - Tests 21-38: insurer-grade tests authored 2026-11-29 on the owner's
//   explicit instruction (WhatsApp 09:33:35 SAST): test ClaimTrace the way a
//   life and funeral insurer would judge success - stopping claims fraud at
//   the claims stage and recovering lost revenue. The original 38-test pack
//   document has never been in the shared materials; the owner confirmed he
//   wrote the tests himself and no list was supplied. If his original list
//   surfaces, this map is reconciled against it.
// Every PASS verdict comes from the mapped automated suites (and, for test
// 20, the runner's live invariant probes). Probes capture API evidence into
// docs/acceptance/report/; a probe shape change is evidence, not a verdict.

export interface PackEntry {
  test: number;
  title: string;
  spec_ref: string;
  status: 'PASS' | 'BLOCKED';
  automated: string[]; // test files whose run decides PASS
  probe?: string;      // live API evidence captured into docs/acceptance/report/
  blocked_reason?: string;
}

const AUTHORED = 'authored 2026-11-29 per owner instruction (insurer-grade)';
const AUDIT_TITLED = 'title from 06:03 audit of dd25031; coverage authored 2026-11-29';

export const PACK: PackEntry[] = [
  { test: 1, title: 'Address verification', spec_ref: 'spec P1-1', status: 'PASS' as const, automated: ['server/mapsApi.test.ts'], probe: 'maps' },
  { test: 2, title: 'SIM / RICA telecom risk', spec_ref: 'spec P1-2', status: 'PASS' as const, automated: ['server/telcoApi.test.ts', 'server/telecomRisk.test.ts'], probe: 'telco' },
  { test: 3, title: 'Death corroboration and fake-death review', spec_ref: 'spec P1-3', status: 'PASS' as const, automated: ['server/deathCorroborationApi.test.ts'], probe: 'death' },
  { test: 4, title: 'Consent and insurable-interest indicators', spec_ref: 'spec P1-4', status: 'PASS' as const, automated: ['server/policyRiskApi.test.ts', 'src/lib/engine/policyRisk.test.ts'], probe: 'policyrisk' },
  { test: 5, title: 'Duplicate and cross-claim matching', spec_ref: AUDIT_TITLED, status: 'PASS' as const, automated: ['src/lib/engine/crossClaimMatching.test.ts'], probe: 'duplicates' },
  { test: 6, title: 'Document and media forensics', spec_ref: 'spec P1-5', status: 'PASS' as const, automated: ['server/documentFindingsApi.test.ts'], probe: 'docs' },
  { test: 7, title: 'Agent integrity score', spec_ref: 'spec P1-6', status: 'PASS' as const, automated: ['server/integrityApi.test.ts'], probe: 'integrity' },
  { test: 8, title: 'Provider integrity score', spec_ref: 'spec P1-6', status: 'PASS' as const, automated: ['server/integrityApi.test.ts'], probe: 'integrity' },
  { test: 9, title: 'PPR decision clock on SA business days', spec_ref: AUDIT_TITLED, status: 'PASS' as const, automated: ['server/pprClock.test.ts', 'server/workspaceApi.test.ts'], probe: 'ppr' },
  { test: 10, title: 'Recovery valuation and negative-NRV route block', spec_ref: AUDIT_TITLED, status: 'PASS' as const, automated: ['server/recoveryApi.test.ts'], probe: 'recovery' },
  { test: 11, title: 'Savings ledger and fee rules', spec_ref: 'spec P1-7 (Decision D1 flagged)', status: 'PASS' as const, automated: ['server/savingsLedger.test.ts'], probe: 'savings' },
  { test: 12, title: 'Staged-event / duress indicators (never named)', spec_ref: 'spec P1-4', status: 'PASS' as const, automated: ['src/lib/engine/policyRisk.test.ts', 'server/policyRiskApi.test.ts'], probe: 'policyrisk' },
  { test: 13, title: 'Voice transcription, redaction and commands', spec_ref: 'spec P1-8 (PRD §11.2 command list flagged missing)', status: 'PASS' as const, automated: ['server/voiceApi.test.ts'], probe: 'voice' },
  { test: 14, title: 'Agents API and honest registry', spec_ref: 'spec P1-9', status: 'PASS' as const, automated: ['server/agentsApi.test.ts'], probe: 'agents' },
  { test: 15, title: 'Group chat with approval cards', spec_ref: 'spec P1-9', status: 'PASS' as const, automated: ['server/agentsApi.test.ts'], probe: 'groupchat' },
  { test: 16, title: 'RBAC, MFA and POPIA masking', spec_ref: AUDIT_TITLED, status: 'PASS' as const, automated: ['server/rbacMatrix.test.ts', 'server/identity.test.ts', 'server/popiaApi.test.ts'], probe: 'popia' },
  { test: 17, title: 'Integration auditor matrix', spec_ref: 'spec P1-9', status: 'PASS' as const, automated: ['server/agentsApi.test.ts'], probe: 'integrations' },
  { test: 18, title: 'Worked examples: clean claim pays, held claim investigated', spec_ref: AUDIT_TITLED, status: 'PASS' as const, automated: ['server/workspaceApi.test.ts'], probe: 'worked' },
  { test: 19, title: 'Signup, tenant, user, role and MFA', spec_ref: 'spec P0-7', status: 'PASS' as const, automated: ['server/identity.test.ts', 'server/auth.test.ts'], probe: 'identity' },
  { test: 20, title: 'Final acceptance invariants', spec_ref: 'spec section 5 closing list, probed live by the runner', status: 'PASS' as const, automated: [] },
  { test: 21, title: 'Claims intake validation and idempotent replay', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/workspaceApi.test.ts'], probe: 'intake' },
  { test: 22, title: 'Adverse decisions need a second human; proposer cannot self-approve', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/workspaceApi.test.ts', 'server/reviewerGate.test.ts'] },
  { test: 23, title: 'Appeals lifecycle: lodge, list, review', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/v1bEndpoints.test.ts'], probe: 'appeals' },
  { test: 24, title: 'Outbound messages are drafts; nothing sends without approval', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/messageTemplates.test.ts', 'server/scheduler.test.ts'], probe: 'scheduler' },
  { test: 25, title: 'Evidence vault SHA-256 chain refuses tampering', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/vaultWorm.test.ts', 'src/lib/engine/vault.test.ts'] },
  { test: 26, title: 'Audit trail recorded for every action and durable', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/workspacePersistence.test.ts'], probe: 'audit' },
  { test: 27, title: 'Tenant isolation and cross-tenant denial', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/workspaceIsolation.test.ts'], probe: 'isolation' },
  { test: 28, title: 'Money states stay separate; no double counting; integer cents', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['src/lib/engine/engine.test.ts', 'server/savingsLedger.test.ts'], probe: 'savings' },
  { test: 29, title: 'Relationship graph produces leads, never verdicts', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/syntheticGraph.test.ts'] },
  { test: 30, title: 'External lookups fail closed; no invented results', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/researchFallback.test.ts'] },
  { test: 31, title: 'Simulated integrations are labelled, never shown as live', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/mapsApi.test.ts', 'server/telcoApi.test.ts'], probe: 'telco' },
  { test: 32, title: 'Wording stays non-accusatory in UI and agent output', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/agentText.test.ts', 'server/messageTemplates.test.ts'] },
  { test: 33, title: 'POPIA consent, retention, data-subject rights and breach draft', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/popiaApi.test.ts'], probe: 'popia' },
  { test: 34, title: 'Historical claims ingest finds leakage on synthetic files', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/retrospectiveLeakage.test.ts', 'src/lib/engine/claimsFileIngest.test.ts'] },
  { test: 35, title: 'Restart durability: claims, idempotency keys and audit survive', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/workspacePersistence.test.ts'] },
  { test: 36, title: 'Scheduled jobs run drafts-only and are visible in Ops', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/scheduler.test.ts'], probe: 'scheduler' },
  { test: 37, title: 'Error log and analytics mask PII; event allowlist enforced', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/observabilityApi.test.ts'], probe: 'observability' },
  { test: 38, title: 'End-to-end journey: intake, checks, decision proposal, appeal, audit', spec_ref: AUTHORED, status: 'PASS' as const, automated: ['server/workspaceApi.test.ts', 'server/v1bEndpoints.test.ts'], probe: 'worked' },
].sort((a, b) => a.test - b.test);

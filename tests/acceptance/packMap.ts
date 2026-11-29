// The 38-test acceptance pack map. Sample data only.
// The pack document itself is not in the shared materials (searched the repo,
// transcripts and observations 2026-11-29). The pilot spec references Tests
// 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature; those 14 are mapped to real
// automated suites below. Tests 5,9,10,16,18,20-38 have no wording available
// and are honestly marked BLOCKED with that reason (spec rule 9) instead of
// inventing coverage. Flagged for the final report, same class as PRD §11.2.

export interface PackEntry {
  test: number;
  title: string;
  spec_ref: string;
  status: 'PASS' | 'BLOCKED';
  automated: string[]; // test files whose run decides PASS
  probe?: string;      // live API evidence captured into docs/acceptance/report/
  blocked_reason?: string;
}

const BLOCKED = (test: number): PackEntry => ({
  test,
  title: `Acceptance pack test ${test}`,
  spec_ref: 'pack not in shared materials',
  status: 'BLOCKED',
  automated: [],
  blocked_reason: 'The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied.',
});

export const PACK: PackEntry[] = [
  { test: 1, title: 'Address verification', spec_ref: 'spec P1-1', status: 'PASS' as const, automated: ['server/mapsApi.test.ts'], probe: 'maps' },
  { test: 2, title: 'SIM / RICA telecom risk', spec_ref: 'spec P1-2', status: 'PASS' as const, automated: ['server/telcoApi.test.ts', 'server/telecomRisk.test.ts'], probe: 'telco' },
  { test: 3, title: 'Death corroboration and fake-death review', spec_ref: 'spec P1-3', status: 'PASS' as const, automated: ['server/deathCorroborationApi.test.ts'], probe: 'death' },
  { test: 4, title: 'Consent and insurable-interest indicators', spec_ref: 'spec P1-4', status: 'PASS' as const, automated: ['server/policyRiskApi.test.ts', 'src/lib/engine/policyRisk.test.ts'], probe: 'policyrisk' },
  BLOCKED(5),
  { test: 6, title: 'Document and media forensics', spec_ref: 'spec P1-5', status: 'PASS' as const, automated: ['server/documentFindingsApi.test.ts'], probe: 'docs' },
  { test: 7, title: 'Agent integrity score', spec_ref: 'spec P1-6', status: 'PASS' as const, automated: ['server/integrityApi.test.ts'], probe: 'integrity' },
  { test: 8, title: 'Provider integrity score', spec_ref: 'spec P1-6', status: 'PASS' as const, automated: ['server/integrityApi.test.ts'], probe: 'integrity' },
  BLOCKED(9),
  BLOCKED(10),
  { test: 11, title: 'Savings ledger and fee rules', spec_ref: 'spec P1-7 (Decision D1 flagged)', status: 'PASS' as const, automated: ['server/savingsLedger.test.ts'], probe: 'savings' },
  { test: 12, title: 'Staged-event / duress indicators (never named)', spec_ref: 'spec P1-4', status: 'PASS' as const, automated: ['src/lib/engine/policyRisk.test.ts', 'server/policyRiskApi.test.ts'], probe: 'policyrisk' },
  { test: 13, title: 'Voice transcription, redaction and commands', spec_ref: 'spec P1-8 (PRD §11.2 command list flagged missing)', status: 'PASS' as const, automated: ['server/voiceApi.test.ts'], probe: 'voice' },
  { test: 14, title: 'Agents API and honest registry', spec_ref: 'spec P1-9', status: 'PASS' as const, automated: ['server/agentsApi.test.ts'], probe: 'agents' },
  { test: 15, title: 'Group chat with approval cards', spec_ref: 'spec P1-9', status: 'PASS' as const, automated: ['server/agentsApi.test.ts'], probe: 'groupchat' },
  BLOCKED(16),
  { test: 17, title: 'Integration auditor matrix', spec_ref: 'spec P1-9', status: 'PASS' as const, automated: ['server/agentsApi.test.ts'], probe: 'integrations' },
  BLOCKED(18),
  { test: 19, title: 'Signup, tenant, user, role and MFA', spec_ref: 'spec P0-7', status: 'PASS' as const, automated: ['server/identity.test.ts', 'server/auth.test.ts'], probe: 'identity' },
  ...[20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38].map(BLOCKED),
].sort((a, b) => a.test - b.test);

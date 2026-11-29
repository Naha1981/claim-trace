# Acceptance pack TEST_MAP (38 tests)

Run: 2026-11-29T05:20:00.818Z via `npm run test:acceptance`. Evidence payloads per test: `docs/acceptance/report/test-NN.json`.

> The pack document itself is not in the shared materials. Tests referenced by feature in the pilot spec (1,2,3,4,6,7,8,11,12,13,14,15,17,19) are mapped to real automated suites and run. Tests with no wording available (5,9,10,16,18,20-38) are BLOCKED with the reason, per spec rule 9 - no invented coverage. Supplying the pack document unblocks them.

| Pack test | Title | Spec ref | Status | Automated suite(s) | Evidence |
|---|---|---|---|---|---|
| Test 1 | Address verification | spec P1-1 | PASS | server/mapsApi.test.ts | [payloads](report/test-01.json) |
| Test 2 | SIM / RICA telecom risk | spec P1-2 | PASS | server/telcoApi.test.ts, server/telecomRisk.test.ts | [payloads](report/test-02.json) |
| Test 3 | Death corroboration and fake-death review | spec P1-3 | PASS | server/deathCorroborationApi.test.ts | [payloads](report/test-03.json) |
| Test 4 | Consent and insurable-interest indicators | spec P1-4 | PASS | server/policyRiskApi.test.ts, src/lib/engine/policyRisk.test.ts | [payloads](report/test-04.json) |
| Test 5 | Acceptance pack test 5 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 6 | Document and media forensics | spec P1-5 | PASS | server/documentFindingsApi.test.ts | [payloads](report/test-06.json) |
| Test 7 | Agent integrity score | spec P1-6 | PASS | server/integrityApi.test.ts | [payloads](report/test-07.json) |
| Test 8 | Provider integrity score | spec P1-6 | PASS | server/integrityApi.test.ts | [payloads](report/test-08.json) |
| Test 9 | Acceptance pack test 9 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 10 | Acceptance pack test 10 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 11 | Savings ledger and fee rules | spec P1-7 (Decision D1 flagged) | PASS | server/savingsLedger.test.ts | [payloads](report/test-11.json) |
| Test 12 | Staged-event / duress indicators (never named) | spec P1-4 | PASS | src/lib/engine/policyRisk.test.ts, server/policyRiskApi.test.ts | [payloads](report/test-12.json) |
| Test 13 | Voice transcription, redaction and commands | spec P1-8 (PRD §11.2 command list flagged missing) | PASS | server/voiceApi.test.ts | [payloads](report/test-13.json) |
| Test 14 | Agents API and honest registry | spec P1-9 | PASS | server/agentsApi.test.ts | [payloads](report/test-14.json) |
| Test 15 | Group chat with approval cards | spec P1-9 | PASS | server/agentsApi.test.ts | [payloads](report/test-15.json) |
| Test 16 | Acceptance pack test 16 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 17 | Integration auditor matrix | spec P1-9 | PASS | server/agentsApi.test.ts | [payloads](report/test-17.json) |
| Test 18 | Acceptance pack test 18 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 19 | Signup, tenant, user, role and MFA | spec P0-7 | PASS | server/identity.test.ts, server/auth.test.ts | [payloads](report/test-19.json) |
| Test 20 | Acceptance pack test 20 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 21 | Acceptance pack test 21 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 22 | Acceptance pack test 22 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 23 | Acceptance pack test 23 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 24 | Acceptance pack test 24 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 25 | Acceptance pack test 25 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 26 | Acceptance pack test 26 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 27 | Acceptance pack test 27 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 28 | Acceptance pack test 28 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 29 | Acceptance pack test 29 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 30 | Acceptance pack test 30 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 31 | Acceptance pack test 31 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 32 | Acceptance pack test 32 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 33 | Acceptance pack test 33 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 34 | Acceptance pack test 34 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 35 | Acceptance pack test 35 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 36 | Acceptance pack test 36 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 37 | Acceptance pack test 37 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |
| Test 38 | Acceptance pack test 38 | pack not in shared materials | BLOCKED - The 38-test acceptance pack text is not in the repo, transcripts or observations. The pilot spec references only Tests 1,2,3,4,6,7,8,11,12,13,14,15,17,19 by feature. Rather than invent coverage, this test is BLOCKED until the pack document is supplied. | - | - |

Totals: 14 PASS, 0 FAIL, 24 BLOCKED.

## Final invariants (spec §5)

- [x] no banned accusation language (scripts/check-wording.cjs)
- [x] no cross-tenant leakage (ten_other sees zero claims)
- [x] no automatic adverse action (decline is a proposal; proposer cannot self-approve) (decline 202, self-approve 403)
- [x] audit events recorded (claim audit endpoint responds)
- [x] POPIA view: consent + retention + masking present (popia/view responds)
- [x] Finance-ready value trail endpoint responds (savings-ledger responds)

Also covered by the automated suites above and the compliance gates: no POPIA breach path (popiaApi.test.ts), no cross-tenant leakage (per-endpoint denial tests), no missing innocent explanation / evidence class / appeal route (workspaceApi + engine suites), Compliance-ready audit trail (audit endpoints + gates).

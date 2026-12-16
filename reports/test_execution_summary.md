# Test execution summary: Phase 2

| | |
|---|---|
| Build under test | branch `arena/d4ca1e25-claim-trace`, commit `79230e0` |
| Environment | Disposable local server (port 3320) and fresh Postgres `ct_phase2`. Insurer data mode, sign-in on, rules-only AI, no outbound internet for the app. **Not production. No real data. No real integrations.** |
| Data | Synthetic fixtures only (`qa/phase2/data/claimtrace_synthetic_fixtures.json`), mapped in `fixture_mapping.md` |
| Dates | 16 December 2026 |
| Harness | `qa/phase2/*.mjs` (no new production dependency; axe-core installed outside the repo) |

## Totals

| Area | Executed | PASS | FAIL | Other |
|---|---|---|---|---|
| Object-level sweep (both directions) | 2,849 rows | 1,844 | 172 (22 real rows on 2 route groups: kill switch and proof-of-residence; the other 150 triaged as false positives) | 684 REVIEW (existence oracle, F-09), 149 NOT TESTED |
| List and report sweep (both directions) | 2,100 calls | n/a | 3 real routes | 4 config or self-pollution false positives |
| Targeted proofs (security, auth, RBAC, business logic, inputs) | 92 | 61 | 20 | 11 recorded (BL-04 counted as FAIL after the hand re-check) |
| UI visits | 400 | 400 loaded | 0 page errors | 7 UX findings |
| axe runs | 360 | 338 clean | 22 pages with 2 serious rules | 0 critical |
| Performance | 2 stages (1 and 2 VU) | 0% errors | none | thresholds proposed |

**Findings:** 0 P0, 7 P1, 13 P2, 10 P3, 3 P4. See `security_findings.md` and `defect_register.csv`.

## TC-001 to TC-030

| TC | Category | Result | Detail / finding |
|---|---|---|---|
| TC-001 | Happy path | **PARTIAL** | Seed opened claims, added documents and notes, and opened investigations as the right roles; claim audit shows `actor_id` and `at`. Seed run: 62 steps ok, 2 not ok (script body errors, fixed in `seed.mjs`, not rerun). The end-to-end UI walk "submit for investigator review" was not scripted. |
| TC-002 | Tenant read | PASS for data; **FAIL** metadata | F-09 |
| TC-003 | Tenant write | PASS | sweeps; no victim state change |
| TC-004 | Tenant export | **FAIL** | F-01, F-03, F-08 |
| TC-005 | Tenant evidence | PASS | SEC-VAULT-01 |
| TC-006 | Read-only role | **FAIL** | F-10, F-11, F-12 |
| TC-007 | Privilege escalation | **FAIL** (vendor role) | F-17; self-promotion PASS |
| TC-008 | Expired session | PASS | auth2.json |
| TC-009 | Logout and revocation | PASS | AUTH-REV-01..04 |
| TC-010 | IDOR/BOLA | **FAIL** | F-02 (kill switch), F-21 (low) |
| TC-011 | Duplicate submission | PASS same body; **FAIL** different body or tenant | F-05 |
| TC-012 | Concurrent update | **FAIL** | F-14 |
| TC-013 | Missing evidence | **FAIL** | F-13 |
| TC-014 | Verification unavailable | PASS (P3 exception) | F-22 |
| TC-015 | Pending verification | NOT TESTED (UNMAPPED) | no verification state on v1 documents |
| TC-016 | Conflicting documents | NOT TESTED (UNMAPPED) | same |
| TC-017 | Financial integrity | **FAIL** | F-06, F-07, F-20 |
| TC-018 | Audit immutability | PASS API; **FAIL** database | F-15 |
| TC-019 | Unsafe upload | PASS | INP-UP-01..04, PT-01 |
| TC-020 | XSS | PASS; CSP gap | F-16 |
| TC-021 | SQL injection | PASS | INP-SQL-01 |
| TC-022 | Rate limiting | PASS login; **FAIL** API reads (P3) | F-25 |
| TC-023 | Sensitive data leakage | **FAIL** | F-08, F-19. Error replies carry no stacks. Token kept in localStorage (recorded). |
| TC-024 | AI prompt injection | **PASS (limited)** | Assistant refused before context. No live model was tested, because there is no approved AI flow. The document-borne injection path was **NOT TESTED**. |
| TC-025 | AI evidence grounding | NOT TESTED | No AI connection in this environment; no claim data was sent to any AI |
| TC-026 | Mobile and tablet | PASS (no overflow at 390, 768, 1366) | 1024x768 NOT TESTED |
| TC-027 | Accessibility | **PARTIAL** | 0 critical, 2 serious (F-27, F-29); keyboard check NOT TESTED |
| TC-028 | Performance | PASS at 1–2 VU | performance_baseline.md |
| TC-029 | Provider duplicate | **FAIL** | F-18 |
| TC-030 | Cross-tenant collision marker | PASS | collision.json |

**Count:** PASS 12 · PARTIAL or limited 4 · FAIL 11 (some with PASS parts) · NOT TESTED 3.
- TC-015, TC-016 and TC-025 are fully NOT TESTED.
- Parts of TC-001, TC-024, TC-026 and TC-027 are NOT TESTED.

## Not tested, and why

| Item | Reason |
|---|---|
| Schemathesis | No OpenAPI spec exists in the repo |
| Nuclei | No staging target; scanning is allowed only on staging |
| k6 and jwt_tool | Not installed; equivalent scripted checks were used, and no token values were logged |
| Threat Dragon model | Not produced in this pass. Threats are recorded per finding. Owed. |
| Pact | No consumer–provider contract exists in the repo, so none was invented |
| 149 sweep rows | No victim object of that type could be seeded (agent-ops tasks, scheduler, workforce and look-back jobs, and so on) |
| MFA, keyboard-only, 1024x768, live AI answers, Google sign-in | Explained in the reports above |

## Environment notes (honest limits)

- **The test state is polluted** by repeated runs: extra synthetic claims, savings entries, notes and toggled switches. Every verdict above was taken from the run that produced its evidence file. A clean rerun needs a database reset and a reseed (commands in `qa/phase2/README.md`).
- **Four `bizlogic.mjs` verdicts were script mistakes** and were re-checked by hand (business_logic_results.md). The original JSON is kept unchanged.

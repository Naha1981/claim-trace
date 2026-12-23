# Enterprise readiness register

Every readiness item from the Phase-1 discovery and the Phase-2 build, with a status, the track it
belongs to, and where the evidence lives. Status meanings:

- **CONFIRMED** — implemented and backed by a test, a scan, a rehearsal or a recorded run.
- **INFERRED** — strongly supported by the code or a partial run, but not yet independently re-verified.
- **MISSING** — not built (or not reachable in the product) yet.
- **BROKEN** — a known defect or open vulnerability with a named owner track.
- **UNKNOWN** — cannot be determined from this repository alone (needs a run, a vendor, or a legal answer).

Tracks: **A = Synthetic Demo** (demo walkthrough on synthetic data), **B = 6-month controlled pilot**
(limited real claims, decision-support only), **C = live production** (full insurer operation).

> **Owner portal route:** the real owner-facing portal route in this product is **`/owner`**
> (mounted in `src/StandaloneRoutes.tsx`). Any other owner-looking path in mock-ups, decks or older
> docs is descriptive text, not the route — link `/owner` and nothing else.

---

## 1. Identity, access and separation of duties

| Item | Status | Track | Evidence / note |
|---|---|---|---|
| Password sign-in for named sample and organisation accounts (one form, two stores) | CONFIRMED | A, B | `src/lib/auth/signInAny.ts`; e2e `tests/e2e/mfa-maker-checker.spec.ts` |
| TOTP MFA enrolment (generate secret → confirm with a real RFC 6238 code → login challenge) | CONFIRMED | A, B | P1-5 e2e: `tests/e2e/mfa-maker-checker.spec.ts` (enables MFA on a fresh org, refuses a wrong code, signs in with the right one); server `server/identity.ts` |
| MFA login challenge and failure lockout counters | CONFIRMED | A, B | `server/identity.ts` (`/login/mfa`, failure counters); `server/identity.test.ts` |
| Maker-checker on adverse decisions: the proposer cannot approve their own decline/reduce | CONFIRMED | B | Server returns 403 `PROPOSER_CANNOT_APPROVE`; P1-5 e2e proves a second signed-in user (legal) approves and the claim moves only then |
| Claim audit records both real identities (proposer and approver as separate events) | CONFIRMED | B | P1-5 e2e asserts `claim.decision_proposed.decline` (maker) and `claim.decision_applied.decline` + `adverse_action.approved` (checker) on the claim audit |
| Dual sign-off on the savings ledger (two different people, shared server-side) | CONFIRMED | A, B | e2e `tests/e2e/tenant.spec.ts` ("dual sign-off is shared on the server across two browsers") |
| Role capability matrix enforced server-side (RBAC) | CONFIRMED | A, B | `server/rbacMatrix.ts` + `server/rbacMatrix.test.ts` |
| Second-admin approval for money/role-granting role changes (four eyes at the user level) | CONFIRMED | B | `server/identity.ts` pending-role flow; Settings UI copy in `src/components/SettingsView.tsx` |
| **UI button for a claims manager to approve/decline a proposed adverse action** | MISSING | B | Approval exists only over `POST /v1/adverse-actions/:id/approval` (used by server tests and the P1-5 e2e). The old Investigator screen that proposed holds is no longer routed (`/investigator` redirects to `/case-workspace`). Needs a product surface before non-technical checkers can act. |
| Browser sign-out control on every signed-in screen | INFERRED | A, B | v2 shell has an explicit Sign out; some v1 screens rely on session expiry. Not swept screen-by-screen. |

## 2. Claims decision integrity (Phase-2 rules)

| Item | Status | Track | Evidence / note |
|---|---|---|---|
| P0-1: six stale test groups resolved against git history (26→27 method counts, watchdog flush, boot splash id, forensic-desk wording) | CONFIRMED | A | Test files updated with per-group rationales; no assertion was weakened to hide a bug |
| P0-2: `synthetic_only` written from `insurerData()` in the audit-upload DB row **and** the event payload | CONFIRMED | A, B | `server/historicalAuditJobs.ts` + `server/historicalAuditJobs.test.ts` (synthetic=1, insurer=0) |
| P1-1: statutory suicide-exclusion cap `min(policy_days, 365)` for funeral and microinsurance only; standard life keeps configured wording | CONFIRMED | B | `src/lib/engine/deceasedIdentityRules.ts` (`effectiveSuicideExclusionDays`, U6 cap + U8 over-cap lead); `catalogueRules.test.ts`; documented in `docs/LIMITATIONS.md` |
| P1-2.1: employer Sections G/H are N/A on individual/retail policies and never counted missing (A9) | CONFIRMED | B | `src/lib/engine/applicationRules.ts` A9 + `catalogueRules.test.ts` (retail N/A, group lead, unknown-channel gap) |
| P1-2.2: prior-insurer continuity waiver — verified move within 31 days auto-clears the waiting-period natural-death flag | CONFIRMED | B | `src/lib/engine/leakageEngine.ts` `continuityWaiverApplies` + ingest columns (`prior_policy_end_date`, `continuity_verified`); `claimDataChecks.test.ts` (waived / late / unverified / missing cases) |
| P1-2.3: approver-bypass rule — one staff login approving ≥N incomplete packs leads (AB1, configurable limit) | CONFIRMED (engine) / MISSING (UI) | B | `src/lib/engine/approvalBypassRules.ts` + tests (boundary, split logins, complete packs, custom limit). Not yet surfaced on a screen — engine-level rule with tests only; UI surfacing is a follow-up. |
| P1-2.4: fatal accident with only a traffic AR reference, no CAS docket / DHA-1663 Section C record (U9) | CONFIRMED | B | `src/lib/engine/deceasedIdentityRules.ts` U9 + `catalogueRules.test.ts` (AR lead, CAS clear, non-accident N/A) |
| P1-2.5: Letters of Executorship demanded only where the estate is claimant/payee — direct nominated-beneficiary payouts never asked (E12) | CONFIRMED | B | `src/lib/engine/estateRules.ts` E12 + `catalogueRules.test.ts` (beneficiary payout N/A, estate-without-letter lead, clean catalogue unaffected) |
| P1-2.6: Reg 21 — DHA-1663/BI-1663 required for doctor-certified natural **and** unnatural deaths; DHA-1680 carried where no practitioner certified; SAPS report unnatural-only | CONFIRMED | B | `src/lib/engine/claimantPortal.ts` PATH_DOCS + `claimantPortal.test.ts` (both paths require `bi1663`; `dha1680` present-but-optional with the certification hint) |
| Every new rule ships an innocent explanation and a unit test | CONFIRMED | A, B | Tests listed above; wording avoids "proof"/"safe"-family claims |
| P2-1: `removeClaims` never touches the original workspace's Postgres (`workspaceId === 'original'` invariant) | CONFIRMED | A, B | `server/store.ts` guard + `server/removeClaimsScope.test.ts` (non-original store removes in memory only; PG spy sees zero queries) |
| P2-4: demo figures (A 689 000, B 100 750, C 185 000, fee 118 462.50) can never leak into insurer-mode Savings/Ledger views | CONFIRMED | A | `DEMO_ONLY_LITERALS` extended with the four printed figures; render guard in `src/lib/routing/uxV2Sections.test.ts` (empty insurer screens show zeros; guard detects the synthetic book) |
| Demo attribution figures themselves are locked to the synthetic seed | CONFIRMED | A | `src/lib/engine/attributionModel.test.ts` (689 000 / 100 750 / 185 000 / 118 462.50) |

## 3. Evidence, audit and privacy

| Item | Status | Track | Evidence / note |
|---|---|---|---|
| Evidence-to-claim binding (evidence items bind to their claim; cross-claim leakage blocked) | CONFIRMED | B | Phase-1 `evidenceClaimBinding` + four tests |
| Evidence vault tamper gate (hash/custody mismatch surfaces before reliance) | CONFIRMED | B | `src/components/EvidenceVaultView.tsx` gate |
| Audit trail readable per claim with actor identities (`GET /v1/claims/:id/audit`) | CONFIRMED | B | `server/workspaceApi.ts`; consumed by the P1-5 e2e |
| Historical audit uploads record synthetic-vs-insurer honestly | CONFIRMED | A, B | P0-2 (above) |
| Secret scan over the repository | CONFIRMED | A | Phase-1 scan: clean (no committed secrets) |
| POPIA compliance claim | UNKNOWN | C | Never asserted from code alone; requires legal review and operational evidence (`docs/PRIVACY_CONTROLS.md`, `docs/PRIVACY_LEGAL_QUESTIONS.md` are inputs, not a certification) |
| Pen-test / external security assessment | UNKNOWN | C | Only automated scans exist (below); no external test has been run |
| Dynamic web-app scan (Wapiti) | CONFIRMED | A | Run 17 Dec 2026; script kept at `qa/security/scan.sh` |
| Dependency vulnerabilities | BROKEN | C | `npm audit`: 4 high (3 prod) — parse5 via `fabric@7.4.0`. Fix deferred to Track C (P1-3: fabric/parse5, no new deps, no `--force`) |
| OCR runs lazily (tesseract loaded only when a document parse is requested) | CONFIRMED | B | `src/lib/engine/documentClaimsParse.ts` |

## 4. Money, figures and reporting honesty

| Item | Status | Track | Evidence / note |
|---|---|---|---|
| Billing/verification figures reference only `verificationCosts*` (no invented pricing) | CONFIRMED | A | Phase-1 sweep |
| Six lifecycle money states kept separate (prevented ≠ recovered, bank-match required) | CONFIRMED | A, B | `src/components/MoneyState.tsx`, ledger engine tests |
| Savings/board figures derive from records, never typed in | CONFIRMED | A | `uxV2.test.ts` source scan + render guards |
| 15% pilot fee labelled illustrative and never invoiced by the product | CONFIRMED | A | `PILOT_FEE_LABEL` in `src/components/v2/sectionModel.ts` |

## 5. Operations, performance and resilience

| Item | Status | Track | Evidence / note |
|---|---|---|---|
| Render deploy config: 0.5c/512 MB, `autoDeploy: false` (deploys only on explicit approval) | CONFIRMED | A, B | `render.yaml` (protected, untouched this PR); insurer host uses `render.insurer.yaml` |
| Load evidence on record (p50 14 ms / p95 132 ms, 0 errors) | CONFIRMED | A | `qa/load/results/` |
| Import benchmark for 10k/20k rows | UNKNOWN | B | 10k save ~30 ms recorded in `docs/LIMITATIONS.md`; 20k stretch to be measured in Phase 3 (scripted run, p50/p95 + RSS vs 512 MB) |
| Backup/restore rehearsal | CONFIRMED (with caveat) | B | Rehearsed 16 Dec (`docs/ops/BACKUP_RESTORE.md`); RLS/pg_dump pitfall documented |
| Boot watchdog and CI gate specs (boot splash, forensic desk wording) | CONFIRMED | A | P0-1 fixes in `tests/ci-gates/*` + `index.html` |
| Single-instance data-folder lease (two servers cannot share a store) | CONFIRMED | A, B | `server/singleInstance.ts`; seen during e2e runs |
| E2E environment runnable in this sandbox (Chromium + isolated data folders) | CONFIRMED | A | `playwright.config.ts` now gives the 3100 server its own `mktemp` data folder; browser at `/tmp/spc/out/chromium` |

## 6. Documentation and honesty controls

| Item | Status | Track | Evidence / note |
|---|---|---|---|
| `docs/LIMITATIONS.md` exists and states what is not built/measured | CONFIRMED | A, B, C | Includes the P1-1 statutory-cap paragraph (this PR) |
| `/owner` is the real owner portal route | CONFIRMED | A, B | `src/StandaloneRoutes.tsx` — see the note at the top of this register |
| 5-way evidence vocabulary (Verified internal / Verified external / Simulated / Inferred / Unknown) enforced in UI copy | CONFIRMED | A, B | v2 model labels; dossier tests assert no bare "Verified" status |
| Decision-support-only framing (no automatic declines, holds or payments) | CONFIRMED | A, B | Adverse actions require human approval; wording tests (`forensic-desk`, `dossier`) |
| Delivery hash refresh in `AGENTS.md` | PENDING | A | Phase 3, after all code changes settle |

## 7. Deferred to Track C (explicitly out of this PR)

| Item | Status | Track | Note |
|---|---|---|---|
| P1-3 fabric/parse5 vulnerability remediation (no new deps, no `--force`) | UNKNOWN (deferred) | C | Owner decision: separate change |
| P2-3, P3-1, P3-2 | UNKNOWN (deferred) | C | Deferred by owner decision; not modified here |
| Live connectors (DHA, bank ownership, telco, WhatsApp metadata) | MISSING | C | 0 live connectors; every panel says Simulated/Unavailable |
| Real-data 100-claim audit | MISSING | C | Requires pilot data and owner approval |

---

### How to read this register

- Track A (Synthetic Demo) items are all CONFIRMED — the demo runs on synthetic data with locked
  figures and the honesty guards above.
- Track B (controlled pilot) is mostly CONFIRMED at the engine/server level; the named MISSING items
  (adverse-action approval UI, approver-bypass surfacing) are the gaps that keep it AMBER until built.
- Track C (live production) stays RED: dependency fix, live connectors, legal/POPIA review and an
  external security assessment are all still UNKNOWN or MISSING by design.

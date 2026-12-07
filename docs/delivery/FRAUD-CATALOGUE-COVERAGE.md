# NahaShield + Claims-Agents catalogue: what ClaimTrace already does

Checked against the code on 2026-12-07 (branch `arena/d4ca1e25-claim-trace`, after PR55 merged).
Engineering check only. "Built" means real logic with tests, **on fictional sample data**. Nothing below has run on real claims.

## Status key

| Status | Meaning |
|---|---|
| **Built** | Logic exists in the engine, with innocent explanations, and is tested on sample data |
| **Partial** | Some logic exists, but part of the catalogue item is missing or only shown on screen |
| **Needs data** | The rule exists, but it can only work once the insurer gives lawful access to a data source |
| **Missing** | Not in the code |
| **Rethink** | Conflicts with the owner's standing rules (FOSS only, personal data local, no covert tracking, neutral wording) |

## Figure corrections (ASISA)

| Catalogue says | Published figure |
|---|---|
| 3,854 fraudulent or dishonest claim attempts in 2025 | Correct (down from 5,505 in 2024) |
| R54.9 million losses | Correct (actual losses, claims category) |
| **"R39.1 million recovered"** | **Wrong.** R39.1 million was the **2024 actual loss**. The claims category **prevented R1.1 billion** in 2025 |
| 1,080,930 death claims processed, 1,016,794 paid | Correct (ASISA, 10 June 2026) |
| (not in catalogue) | All categories in 2025: 13,897 cases, R1.6 billion prevented, at least R133.2 million lost. Remuneration fraud: 9,291 cases. Deceased-estate fraud: 43 cases (161 in 2024). Withdrawals/disinvestments: 329 cases, R34.6 million lost |

Sources: ASISA fraud statistics media release, 11 Nov 2026 (FA News / The National); ASISA death-claims payout release, 10 Jun 2026.

## 1. Core platform

| Feature | Status | Where / note |
|---|---|---|
| Executive value board (Protected, Saved, Found, Recovered, Flagged, Cleared) | Built | `valueBoard.ts`: all six outcomes; only Saved, Found and bank-matched Recovered are billable |
| Claims queue, claim workspace | Built | Claims and case screens |
| PPR clock | Built | `server/pprClock.ts`: 2 SA business days after **all** required documents, pause capped at 2 days, warnings at 75% and 4 hours before |
| Evidence Vault, SHA-256 | Built (partial per inventory) | Originals, fingerprints, chain check |
| Audit trail | Built | Every action logged |
| Savings ledger, double-count prevention | Built | `lawrenceChecks.ts` classes A–D, duplicate entry is not added |
| Recovery desk, Finance sign-off, bank reconciliation | Built | `triage.ts`, `caseRules.ts`, `savingsLedger.ts` |
| Appeals workflow | Built | Decision panel |
| RBAC | Partial | Roles and MFA exist; insurer-level isolation not accepted |
| POPIA dashboard | Partial | Consent, retention, audit; breach workflow not accepted |
| Integration auditor (live vs simulated) | Built | Every connector labelled Live / Simulated / Unavailable |
| Worked examples, reports and exports | Built | Two worked cases; board PDF |
| Voice commands | Partial | Local Vosk path; model must be installed |
| Browser tasks | Partial | Approval-gated; External Research is SAFLII-only |
| Group chat, scheduled tasks | Built | Scheduled tasks make drafts only |
| Composio (Gmail, Calendar, WhatsApp, Drive, Slack, Teams) | **Sample feeds only — Rethink** | Composio is a proprietary cloud middleman that would hold mailbox tokens. Conflicts with FOSS-only and personal-data-local rules. Use the insurer's own mail/Slack/Teams integrations, read-only, inside their network |

## 2. Claims stage

| Feature | Status | Note |
|---|---|---|
| Intake, upload, document checklist, missing-document request | Built | CSV/XLSX/PDF/JSON adapters; required-document sets drive the PPR clock |
| Assignment, notes, timeline | Built | |
| Decision, approval, hold, escalation, decline, payment, appeal | Built | Decline and payment are human-only; AI and OSINT can never decide |
| Reopening | Partial | Appeals reopen; a general "new evidence" reopen flow is not a separate feature |
| Evidence-pack export | Built | |

## 3. Fraud detection engines

| Feature | Status | Note |
|---|---|---|
| Fraud-risk score, duplicate-risk score | Built | Priority scores, not verdicts (`lawrenceChecks.ts`, `crossClaimMatching.ts`) |
| Evidence-strength score, corroboration engine | Built | `deathCorroboration.ts` needs independent evidence groups |
| Rule engine, indicator engine, alert engine | Built | `rules.ts`, `anomaly.ts` threshold alerts |
| **Innocent-explanation engine** | Built | Every rule carries its own innocent explanation and the next human step |
| Network / graph engine | Built on sample data | D3 relationship graph |
| Timeline engine | Partial | Timing rules exist (48 h, 30 days, waiting period); no general timeline-anomaly engine |
| Peer-baseline engine | Partial | Outlier thresholds exist but are marked "illustrative, not calibrated" |
| Escalation, case management, evidence links, appeals | Built | |

## 4. Duplicate cover (`crossClaimMatching.ts`)

| Check | Status |
|---|---|
| Same deceased / policy / claim (hashed ID, fuzzy name, ID transposition) | Built |
| Same beneficiary, bank account, phone, device, address | Built (family, household, rural and informal-settlement safeguards) |
| Same agent, funeral parlour, doctor | Built |
| Same mortuary | **Missing** as a cross-claim match (exists only as a provider type) |
| Same document hash (death certificate) | Built (rule D6) |
| Same image (perceptual hash) | Built (`docForensics.ts` dHash) |
| Duplicate payment | Built (historical leakage engine) |
| Cross-insurer duplicate | **Needs data**: accepts signals, but no industry register is connected. ASISA only formed its Information Sharing Working Group in 2026 |

## 5. SIM and RICA (`simRules.ts`, `telecomRisk.ts`)

| Check | Status |
|---|---|
| SIM swap ≤72 h before bank change (OTP-hijack pattern), ≤168 h before claim | Built — Needs data |
| SIM age, numbers in 90 days, shared or agent number | Built — Needs data |
| RICA name and address match | Built — Needs data (a mismatch is a lead only) |
| Data-gap handling | Built (Unavailable is never treated as a finding) |
| Callback safety | Partial (independent-contact-channel rules R10 and M2-CONTACT-01; no dedicated callback-number check) |

All telco signals are **simulated** today. Live use needs a consent-based mobile-network API agreed by the insurer.

## 6. Address and property (`caseRules.ts` P1–P4, maps API)

| Check | Status |
|---|---|
| No building, footprint distance, vacant land, imagery age | Built (rural, informal and vacant-land safeguards) |
| Geocoding, map view | Partial — feature inventory marked maps **broken**; simulated by default |
| Satellite and Street View | Partial (links only) — Rethink: proprietary imagery licences usually forbid storing screenshots as evidence; prefer open imagery or field photos |
| Screenshot capture, hashing, vault storage | Built (generic evidence path) |

## 7. Death corroboration (`deathCorroboration.ts`, rules D1–D6, X1–X6)

| Check | Status |
|---|---|
| Six evidence groups: medical, mortuary, police, community, financial, telecom | Built |
| Home Affairs register not confirmed | Built — Needs data (no public register; authorised channel only) |
| Post-death phone, bank and policy activity | Built — Needs data |
| Same certificate, same doctor signature, same deceased | Built |
| Staged hit-and-run: post-mortem time vs accident time, body vs phone location, injury vs damage | Built (X1–X3, with data-gap handling) |
| **Body swap**, **body from mortuary before registration** | **Missing** |
| Unnatural / accidental death | Partial (death manner field; no dedicated rule set) |

## 8. Coordinated-harm (catalogue: "murder-for-hire") — `caseRules.ts` R1–R10, `policyRisk.ts`

| Check | Status |
|---|---|
| Death within 48 h of policy issue | Built (note: the code checks **death** within 48 h of issue, not claim within 48 h) |
| Cover increase ≤30 days before death, multiple policies, one payer for ≥3 unrelated lives | Built |
| Non-immediate beneficiary, third-party proposer, missing consent, insurable interest | Built |
| Waiting period, staged accident | Built |

Wording: the engine deliberately never says "murder" on screen. Keep "coordinated-harm" or "policy-risk indicators" in the product; the catalogue name can stay in sales material.

## 9. Document fraud (`docForensics.ts`, `lawrenceChecks.ts`)

| Check | Status |
|---|---|
| PDF edit scan, editing-software producer, bank-statement arithmetic | Built |
| Date conflict, serial mismatch, doctor-signature reuse, perceptual image hash, SA ID checksum | Built |
| OCR | Built (Tesseract) |
| Death certificate, police affidavit, clinic note, mortuary record | Partial — generic checks apply; no verification against the issuing office |
| WhatsApp photo | Partial — duplicate-image and metadata checks; no recompression analysis |
| **Executor letter** | **Missing** |

## 10. Mule accounts (`simRules.ts` M1–M4 plus cross-claim)

Account age, velocity, unrelated payers, quick pay-out, same account / beneficiary / phone / device / address: **Built — Needs data** (bank data).
Bank-detail change after a claim: Partial (only flagged together with a SIM swap).

## 11. Agents and brokers (`integrityScores.ts`, `agentAnalytics.ts`, leakage engine)

| Check | Status |
|---|---|
| Agent risk score, ghost policies, post-clawback lapses, complaints, early claims, agent phone on claim, duplicate policies | Built |
| Commission, lapse and clawback data | Partial (fields exist; needs the insurer's commission feed) |
| Sales-quality, customer-experience and operational-reliability scores as separate scores | **Missing** (folded into one integrity score) |
| **Premium diversion** | **Missing** |
| Broker as its own entity | Partial (treated as an agent) |

## 12. Providers (`integrityScores.ts` provider score)

| Check | Status |
|---|---|
| Funeral parlour, doctor, mortuary, bank-account risk | Built |
| Claim volume, peer baseline, linked claims, document anomalies, innocent-control adjustment | Built (thresholds not calibrated) |
| **Hospital and clinic** as provider types | **Missing** (only "other") |

## 13. Recovery (`triage.ts`, `caseRules.ts`, recovery API)

Case creation, amounts paid, sale proceeds, legal and auction costs, bond, arrears, probability, NRV, route recommendation and approval, payments, bank reconciliation, write-off, closure, **negative-NRV block**: **Built**.

## 14. Savings ledger

Entries, classes A–D (15% / 7.5% / 0 / 0), gross and creditable value, Finance approver, receipt, reversal, monthly freeze, value board, ROI report, board PDF, all six outcome attributions, double-count prevention: **Built**.

## 15. Fraud types not covered yet

| Fraud type (ASISA category) | Gap |
|---|---|
| Application fraud: misrepresented health, income, occupation, smoking | **Missing** — needs underwriting data; nothing built |
| Fake identity, misrepresented age | Partial (SA ID checksum and entity resolution) |
| Forged signature or consent on applications | Partial (signature reuse only) |
| Premium diversion | **Missing** |
| **Deceased-estate and executor fraud** (fake letters of executorship, false bank accounts) | **Missing** — ASISA names it a concern; highest-value gap for a claims product |
| Withdrawal and disinvestment fraud | **Missing** — mostly an investment-platform problem; decide if it is in scope |
| Body swap, body from mortuary | **Missing** |
| Hospital and clinic provider fraud | **Missing** (provider types) |
| Beneficiary or bank diversion after claim | Partial |

## 16. Rethink list (conflicts with standing rules)

1. **Composio** — proprietary cloud; would see claimant and investigator messages.
2. **Device fingerprinting** — only from the insurer's own claim portal with a privacy notice; never covert tracking.
3. **Google satellite / Street View screenshots as evidence** — licence restrictions; use open imagery or field photos.
4. **Medical, police and Home Affairs checks** — special or restricted information; only through authorised channels with a lawful basis.
5. **On-screen wording** — "fraud type", "murder-for-hire" and "fraud-risk" labels stay out of claimant-facing and decision screens; the wording gate enforces neutral language.

## Summary count

Of the catalogue's 14 feature groups, about 11 are built or mostly built on sample data. The missing work clusters in:
estate and executor fraud, application (underwriting) fraud, premium diversion, body-swap / mortuary rules,
mortuary cross-claim matching, hospital and clinic providers, separate agent quality scores, and a general timeline engine.
Most "Needs data" items cannot be finished in code alone: the insurer has to provide lawful access to the source.

# NahaShield + Claims-Agents catalogue: what ClaimTrace already does

Checked against the code on 2026-12-07 (branch `arena/d4ca1e25-claim-trace`, after PR55 merged).
**Updated after the gap build** (same branch): rows marked *Built (gap build)* were added in that change. See
"Gap build" at the end for the file list. They run on fictional scenarios on `/rule-checks` (Catalogue checks section).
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
| Composio (Gmail, Outlook, Calendar, Drive, Slack, Notion) | **Demo-only, live read-only search** (owner exception, 2026-12-07) | Owner decision: use Composio's free plan for demos with demo accounts only; replaced by the insurer's own read-only integrations, inside their network, at onboarding. Six allowlisted search tools only; no send/write; ID and account-sized numbers refused; per-user accounts; results labelled Live or Sample. WhatsApp and Teams stay sample feeds |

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
| Timeline engine | Built (gap build) | `timelineEngine.ts`: one ordered timeline from any dated events, 9 order rules and 8 short-gap rules as data, future and unreadable dates, gaps only when the later event exists |
| Peer-baseline engine | Partial | Outlier thresholds exist but are marked "illustrative, not calibrated" |
| Escalation, case management, evidence links, appeals | Built | |

## 4. Duplicate cover (`crossClaimMatching.ts`)

| Check | Status |
|---|---|
| Same deceased / policy / claim (hashed ID, fuzzy name, ID transposition) | Built |
| Same beneficiary, bank account, phone, device, address | Built (family, household, rural and informal-settlement safeguards) |
| Same agent, funeral parlour, doctor | Built |
| Same mortuary | Built (gap build): same mortuary body reference on a different deceased = high, hold and investigate; shared mortuary alone = low, monitor; on a flagged claim = provider review |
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
| Callback safety | Built (gap build): `paymentSafetyRules.ts` C1 callback number must come from the policy record before the claim or a published directory, never the claim pack; C2/C3 one-time PIN after a number change or SIM swap, PIN as sole confirmation |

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
| **Body swap**, **body from mortuary before registration** | Built (gap build): `deceasedIdentityRules.ts` B1–B9 (release before registration or burial order, intake before death, unidentified intake, name mismatch, claimant-only identification, fingerprint result, activity after death). Never compares faces; a reviewer's photo note is a data gap |
| Unnatural / accidental death | Built (gap build): U1–U7 (case number, forensic post-mortem, certificate vs police report, certifier, accidental benefit vs natural, suicide exclusion, cover increase) |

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
| **Executor letter** | Built (gap build): `estateRules.ts` E1–E4, E11 (date vs death, issuing office, estate number, Letter of Authority above R250,000, verification with the Master). Verification itself is a person contacting the Master's office |

## 10. Mule accounts (`simRules.ts` M1–M4 plus cross-claim)

Account age, velocity, unrelated payers, quick pay-out, same account / beneficiary / phone / device / address: **Built — Needs data** (bank data).
Bank-detail change after a claim: Built (gap build) as a standalone rule (P5) with independent-callback confirmation (P6), plus timeline rules G5 and G7.

## 11. Agents and brokers (`integrityScores.ts`, `agentAnalytics.ts`, leakage engine)

| Check | Status |
|---|---|
| Agent risk score, ghost policies, post-clawback lapses, complaints, early claims, agent phone on claim, duplicate policies | Built |
| Commission, lapse and clawback data | Partial (fields exist; needs the insurer's commission feed) |
| Sales-quality, customer-experience and operational-reliability scores as separate scores | Built (gap build): `agentDimensionScores`, peer-relative, "No data" instead of a default Trusted, never an integrity finding |
| **Premium diversion** | Built (gap build): `applicationRules.ts` PD1–PD5 (receipted vs received, "I paid my agent" arrears, unapproved collection account, agent-linked debit orders, lapses after complaints). Needs the receipt book and premium ledger |
| Broker as its own entity | Partial (treated as an agent) |

## 12. Providers (`integrityScores.ts` provider score)

| Check | Status |
|---|---|
| Funeral parlour, doctor, mortuary, bank-account risk | Built |
| Claim volume, peer baseline, linked claims, document anomalies, innocent-control adjustment | Built (thresholds not calibrated) |
| **Hospital and clinic** as provider types | Built (gap build): provider types `hospital` and `clinic`, peer groups, PI-07 admission not confirmed, PI-08 signatory unknown to the facility |

## 13. Recovery (`triage.ts`, `caseRules.ts`, recovery API)

Case creation, amounts paid, sale proceeds, legal and auction costs, bond, arrears, probability, NRV, route recommendation and approval, payments, bank reconciliation, write-off, closure, **negative-NRV block**: **Built**.

## 14. Savings ledger

Entries, classes A–D (15% / 7.5% / 0 / 0), gross and creditable value, Finance approver, receipt, reversal, monthly freeze, value board, ROI report, board PDF, all six outcome attributions, double-count prevention: **Built**.

## 15. Fraud types not covered yet

| Fraud type (ASISA category) | Gap |
|---|---|
| Application fraud: misrepresented health, income, occupation, smoking | Built (gap build), **needs underwriting data**: A1–A8 consistency checks; an underwriter decides materiality |
| Identity not matching, misrepresented age | Built (gap build): A1 check digit, A2 date of birth vs ID number, A7 same ID under other names |
| Signature or consent on applications not matching | Partial: A8 same signature on several applications by one agent; no handwriting comparison (out of scope) |
| Premium diversion | Built (gap build), needs receipt and ledger data |
| **Deceased-estate and executor fraud** (letters of executorship that do not verify, accounts in others' names) | Built (gap build): E1–E11 |
| Withdrawal and disinvestment fraud | Built (gap build): W1–W7; all not applicable when no withdrawal is requested |
| Body swap, body from mortuary | Built (gap build): B1–B9 and the mortuary cross-claim match |
| Hospital and clinic provider fraud | Built (gap build): provider types and PI-07/PI-08 |
| Beneficiary or bank diversion after claim | Built (gap build): BD1–BD4 and P5/P6 |

## 16. Rethink list (conflicts with standing rules)

1. **Composio** — proprietary cloud. **Owner exception (2026-12-07): demo only**, demo accounts only, read-only search, replaced by the insurer's own integrations at onboarding. Never connect a mailbox with real claims.
2. **Device fingerprinting** — only from the insurer's own claim portal with a privacy notice; never covert tracking.
3. **Google satellite / Street View screenshots as evidence** — licence restrictions; use open imagery or field photos.
4. **Medical, police and Home Affairs checks** — special or restricted information; only through authorised channels with a lawful basis.
5. **On-screen wording** — "fraud type", "murder-for-hire" and "fraud-risk" labels stay out of claimant-facing and decision screens; the wording gate enforces neutral language.

## Summary count

After the gap build, every catalogue group has rules on fictional data. What still cannot be finished in code alone is
the data: underwriting evidence, receipt books and premium ledgers, mortuary and Master's office verification, Home
Affairs fingerprints and police case numbers all need lawful access through the insurer. Thresholds (R250,000, 20x
income, 90 days) are review aids that the insurer and counsel confirm.

## Gap build (files)

| Area | File | Rules |
|---|---|---|
| Shared result shape (lead, clear, data gap, not applicable) | `src/lib/engine/checkResult.ts` | |
| Deceased estate, executor letter, withdrawals | `src/lib/engine/estateRules.ts` | E1–E11, W1–W7 |
| Applications, premium diversion | `src/lib/engine/applicationRules.ts` | A1–A8, PD1–PD5 |
| Deceased identity, mortuary trail, unnatural deaths | `src/lib/engine/deceasedIdentityRules.ts` | B1–B9, U1–U7 |
| Callback safety, one-time PINs, bank and beneficiary changes | `src/lib/engine/paymentSafetyRules.ts` | C1–C3, P5–P6, BD1–BD4 |
| General timeline | `src/lib/engine/timelineEngine.ts` | T0, TF, T1–T9, G1–G8 |
| Mortuary cross-claim match | `src/lib/engine/crossClaimMatching.ts` | 3 match types |
| Hospital/clinic providers, separate agent scores | `src/lib/engine/integrityScores.ts` | PI-07, PI-08, AQ-S1–4, AQ-C1–4, AQ-O1–4 |
| Fictional scenarios and screen | `src/lib/engine/catalogueSamples.ts`, `src/components/CatalogueChecks.tsx` (on `/rule-checks`) | 5 scenarios |
| Composio live search (demo only) | `server/composioSearch.ts`, `server/toolsConnect.ts` `/api/tools/search`, `src/components/ConnectorsLab.tsx` | 6 read-only tools |

### Before the gap build (kept for the record)

Of the catalogue's 14 feature groups, about 11 are built or mostly built on sample data. The missing work clusters in:
estate and executor fraud, application (underwriting) fraud, premium diversion, body-swap / mortuary rules,
mortuary cross-claim matching, hospital and clinic providers, separate agent quality scores, and a general timeline engine.
Most "Needs data" items cannot be finished in code alone: the insurer has to provide lawful access to the source.

## Build-everything update (13 Dec 2026)

Every row below is built and tested **on synthetic data only**. "Live, held" means the connector code exists and switches on by configuration, but this build's release gate keeps live data off until the pilot agreement, POPIA sign-off and release acceptance are in place.

| Item | Was | Now | Where |
|---|---|---|---|
| Rule k: lawyer with the same parlour and doctor | Partial | Built (peer-compared, thresholds illustrative) | `collisionRules.ts` ruleK, tests in `collisionRules.test.ts` |
| Rule l: deaths far from home, one doctor | Partial | Built | `collisionRules.ts` ruleL |
| Rule j: late registrations at one office and doctor | Built, but chance 3-of-5 groups were flagged | At least 4 late registrations before a lead; 0 problems in 120 synthetic books | `collisionRules.ts`, test "rule j needs 4" |
| Look-back "beneficiary across unrelated lives" (name only) | Marked every claim on lab books | Stands down when more than 20% of named claims share a name; listed under "Not used" with the reason | `leakageEngine.ts` `checks_not_used`, `leakageRules2.test.ts` |
| Home Affairs identity and death status | Simulated in Verification costs only | Provider hub source: off by default, synthetic, live held | `server/providerHub.ts`, `/data-sources` |
| Doctor registration, company registration (licensed data, no website automation) | Placeholder | Provider hub sources: off by default, synthetic, live held | same |
| Bank account verification (exists, open, ID match, age) | Not built | Provider hub source: synthetic, live held | same |
| Phone line type, SIM owner, SIM swap, RICA | Rules built, no adapter | Provider hub source: synthetic, live held | same |
| Court records, public-record person search | Partial | Provider hub sources: off by default, synthetic, live held | same |
| Photo and video check | Partial | Provider hub source: synthetic, live held | same |
| Address to map point and distance | Broken (maps) | Provider hub source: synthetic, live held | same |
| Six specialist agents: intake triage, policy servicing, payout operations, provider network liaison, ombud and complaints, retention and lapse watch | Planned | Built on rules (read and propose only; payout agent never pays; premium history synthetic until the feed is connected). 14 of 14 agents available | `src/lib/engine/specialistAgents.ts`, `server/agentsApi.ts`, `server/agentOps.ts` |
| claims-agents backend | Planned | Plug-in point wired (service address by configuration; strict answer check; approval card re-imposed). Code not copied: the repository is not reachable from this build | `server/claimsAgentsBackend.ts` |
| Sending messages (SMS, WhatsApp, email) | Drafts only | Provider hub source: synthetic outbox (nothing sent), live held; person approves each message; tipping-off wording refused; log keeps no number or wording | `server/providerHub.ts` |
| POPIA rights requests and breach alerts | Memory only, no clocks | Saved across restarts; 30-day clock per request (PAIA s25 period, information officer confirms); records found listed; deletion limited by retention; breach clock from discovery with a 72-hour internal target (illustrative); nothing sent or deleted automatically | `server/popiaApi.ts`, `server/popiaApi.test.ts` |

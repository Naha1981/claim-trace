# ClaimTrace: answers to the insurer's questions

Status on 13 Dec 2026, branch `arena/d4ca1e25-claim-trace`. Every number below comes from this repository, its tests or its runs. Numbers marked SYNTHETIC prove the logic, not real-world detection rates. "To supply" means the answer is a business fact NahaLabs must provide; it is not in the software and is not guessed here.

**The five honest facts behind most answers:**

1. Nothing has run on real claims.
2. POPIA sign-off is not done, and the demo is hosted outside South Africa (synthetic data only).
3. Home Affairs, bank, phone and register checks are built as plug-in adapters, but they give synthetic answers until a provider is contracted.
4. False-alarm results come from synthetic look-alikes only. Thresholds are illustrative, not calibrated.
5. There are no customers yet, and no pen test has been done.

---

## Asked by many

- **Proven on real claims?** No. It has run only on synthetic books, the largest of 20,000 claims (CSV in 3.3 to 3.6 seconds). The pilot on real claims starts after the data-sharing agreement and POPIA sign-off.
- **Why made-up data?** Real claims cannot be used lawfully before a data-sharing agreement, POPIA sign-off and an SA-hosted copy. Synthetic books also let us plant known cases and honest look-alikes, so we can show what the rules catch and what they leave alone.
- **What if you're wrong?** Every output is a lead with an innocent explanation beside it. A person decides; the software never repudiates, holds or pays on its own. A wrong lead costs a reviewer's time, not a family's payout.
- **Next step and timeline?** Sign a data-sharing and operator agreement, complete POPIA sign-off, and stand up an SA-hosted copy for your organisation. Then run a look-back pilot on paid claims (read-only). The calendar is to agree; the software is ready for synthetic testing today.
- **Who to call at 2 a.m.?** There is no 24-hour desk today. To supply: a named NahaLabs contact and escalation number. During the pilot, ClaimTrace does not sit in your payment path, so an outage stops no payments.

## CEO

- **The problem in one sentence:** Funeral and life claims are paid on documents that can be faked, while the links between claims (the same doctor, parlour, phone, bank account or lawyer) sit unseen across thousands of files.
- **Who else uses it?** Nobody yet. You would be the first pilot.
- **Why now?** Industry figures show the scale (ASISA 2025: 3,854 fraud attempts, R54.9m lost, R1.1bn prevented). Joint Standard 2 of 2024 on cybersecurity has bound insurers since 1 June 2025, and the FSCA and PA are considering AI governance principles, so explainable rules-based tools fit the moment.
- **Reputation if an honest family is wrongly flagged:** A flag never reaches the family. It is an internal lead for a person, with the innocent explanation shown. Honest look-alikes are built into every test book (a busy hospital doctor, a big parlour, a big household, a big law firm, a migrant area), and none was flagged in 120 synthetic books (SYNTHETIC).
- **How is it different from ICB, Veritas and SAFPS?** Those are industry databases and reports. ClaimTrace is software that works inside your own claims book: it finds links between your claims, explains each lead, and keeps the evidence trail. It complements them rather than replacing them. Its outside checks plug into licensed providers.
- **Who are we, and how long will we be around?** NahaLabs. To supply: company registration, owners and finances. For continuity, the code, data formats and exports are documented, and your data stays in your own copy (see "Continuity and exit").
- **What is needed to start, and what if you say no?** A signed agreement, POPIA sign-off, and an SA-hosted copy. If you say no, nothing changes for you: nothing is connected to your systems and no data has been shared.
- **What would make us walk away from the pilot?** We would stop if real data could not be hosted lawfully in South Africa, if a person could not stay the decision-maker, or if the false-alarm rate on your look-back made reviewers' work worse rather than better.

## CFO

- **Cost?** To supply: a pilot price. The software supports a gain-share model with a minimum platform fee (Verification costs screen), but no figure is agreed.
- **How to measure return?** Use the Savings ledger. It separates prevented, recovered and verified amounts, a figure counts only after two people sign it off, and recovered cash counts only after bank reconciliation.
- **How much is saved, and how do we know?** Unknown until the pilot. No savings figure is claimed from synthetic data. The ledger will show every Rand with its evidence and two sign-offs.
- **Savings when the data is synthetic?** None. Synthetic runs show that the logic works, not money saved.
- **Per-check Home Affairs cost, and who pays?** The Home Affairs reference price is R10 per real-time check, or R1 per field in batch (from 1 July 2025). Who pays is a contract term. The software suggests batch checks and the fewest fields needed, to keep cost down.
- **Hidden costs?** You would pay for SA hosting, provider checks (Home Affairs, bank, phone) per check, staff time to review leads, and integration work on your side. None of these is in a price yet.
- **Contract terms, price increases and exit costs?** To supply. Your data can be exported in standard formats (CSV, XLSX, PDF), so exit needs no special tools.
- **Cost of a false positive?** Mostly a reviewer's time, because a lead blocks nothing automatically. The pilot will measure review minutes per lead.
- **Payout timelines in the 4-hour lane:** The intake triage agent suggests a "fast" lane for complete, clean claims up to R30,000 (illustrative). Payment itself stays with your people and payment system. Real timings are not measured.
- **Are savings guaranteed?** No.

## CRO

- **Risks introduced?** Wrong leads, reliance on unproven thresholds, a new supplier and data-handling risk, and outside-provider risk once live checks are switched on. Each is controlled by a person deciding, thresholds marked illustrative, per-insurer copies, and a release gate that keeps live data off.
- **Risk register or control framework?** It has the 10 security rules, the 5 non-negotiables (bots only propose and a person approves; approved sites only; no chat in logs; a copy and storage per insurer; notices named ClaimTrace Assistant), and a "Proposed internal controls" screen. A formal risk register for your framework is to be built with you.
- **Fit with risk appetite, with evidence?** It decides nothing, so it adds no decision risk. Evidence: tests show agents cannot pay or run checks (`server/providerHub.test.ts`, `src/lib/engine/specialistAgents.test.ts`), and live data is refused by the release gate (`server/releasePolicy.ts`).
- **Explaining a flag to the regulator:** Every lead states the rule, the claims involved, the peer comparison ("At least X% after allowing for chance, against a line of Y%"), the innocent explanation and the next check. It is all rules, so it can be replayed.
- **Model limits and drift:** There is no trained model, only fixed rules with written thresholds. Drift is watched by re-running the look-alike books and by the "Not used" notes (for example, the name-only beneficiary check stands down when names repeat too often in a file).
- **Accountability for a wrong decision:** The insurer's decision-maker is accountable, as today. ClaimTrace records who decided what, when and why, in a hash-chained audit log.
- **Bias against rural or informal funerals:** Rules compare like with like. For example, late registrations are compared with other doctors at the same Home Affairs office, because rural offices are slower. Rule j now needs at least 4 late registrations before a lead. Fairness on real data is untested.
- **How do the FSCA and PA view a vendor influencing claims?** The software does not decide claims; it gives reviewers leads. Under outsourcing rules you remain responsible, and the audit trail shows the human decision.
- **Where AI decides versus rules:** AI decides nothing. All 14 agents find issues with rules. When AI is switched on with an API key, it writes a plain-English draft from the rule findings, labelled as a draft for a person to check.
- **Continuity and exit if we fail:** Your data lives in your own copy. Exports are standard CSV, XLSX and PDF, and the rules are documented. Escrow of the code is to be agreed.

## Head of Claims

- **How does the team's day change?** A reviewer gets a short list of leads with the reason and the innocent explanation, plus suggested next checks. Clean claims are not touched.
- **Does it slow claims?** Not by design: it reads copies of claim data, and only leads need extra review. This is not measured on real volumes.
- **A flagged legitimate claim:** The reviewer reads the innocent explanation, runs a check if needed, and records "explained". The claim carries on, and the decision is logged.
- **Who releases payment, and how fast?** Your people, in your payment system. The payout agent only lists blockers, and "two people approve and release payment".
- **Extra reviews?** Only on leads. Six-month and look-back reviews are optional reports.
- **What to say to a grieving family:** Nothing about leads. Families see normal document requests, and message wording is checked so it cannot tip anyone off before a message can be sent.
- **Fit with our system?** It reads CSV or Excel exports from your claims system, with column mapping, and an API is available. No change to your system is needed for a look-back pilot.
- **Training?** To plan with you: reading a lead, running a check and recording a decision. No training has been delivered to real users yet.
- **Overridden flags?** Every override is recorded with a reason. The "Proposed internal controls" screen reports override rates.
- **A bad month's volumes:** Tested: 20,000 claims in 3.3 to 3.6 seconds (CSV) and 50,000 in 6 to 7.7 seconds. Upload limits are 50 MB per file and 250,000 CSV rows per scan.

## Fraud / SIU

- **Patterns looked for:** In the fraud network: the same deceased claimed twice (a), a doctor with many early claims (b), a parlour reporting its own deaths (c), a shared bank account, phone or address (d), agent bunching, informant and beneficiary links, late registrations at one office and doctor (j), a lawyer with the same parlour and doctor (k), and many deaths far from home certified by one doctor (l). The look-back and six-month checks add per-claim rules.
- **Can investigators see why?** Yes. Each lead shows the claims, matched fields, the peer rate, the line, the innocent explanation and the next check.
- **False-positive rate, and how was it measured?** On synthetic data only, look-alikes flagged: 0 of 8 per book across 120 books (100 small and 20 of 20,000 claims), after fixing rule j. The real-world rate is unknown.
- **Defending a flag in court or at the ombud:** A flag is a reason to investigate, not evidence. The evidence vault keeps sealed originals with hashes and custody history, and the audit log shows each step.
- **Telling a busy doctor or big parlour from a ring:** Rates are compared with peers, with allowance for chance (a Wilson lower bound), not raw counts. Busy-doctor and big-parlour look-alikes are in every test book and are not flagged.
- **What does it miss?** Murder, insider collusion with no data trace, and a false cause of death backed by a genuine-looking certificate. Single claims with no links to others are left to the per-claim checks and to people.
- **The evidence pack:** Leads, matched claims, sealed documents with hashes, the check log, and a case report PDF.
- **Identity-match mistakes:** Names alone are not trusted. The name-only beneficiary check stands down when names repeat across more than 20% of named claims, and IDs, accounts and phones are normalised before matching.
- **Replaces investigators or adds work?** Neither: it points investigators at the cases worth their time.
- **Intelligence sharing, and under what agreement?** None today. Each insurer has its own copy. Cross-insurer sharing would need an industry agreement and a competition-law review.
- **Who owns the leads and the graph?** You do. They sit in your copy.

## IT

- **Stack:** React and TypeScript in the browser; Node.js with Express and TypeScript on the server; SQLite locally with optional PostgreSQL; open-source libraries only (licences checked).
- **How does data reach us?** File upload (CSV or XLSX) with column mapping, or an API call per claim. Nothing reaches out to your systems.
- **Integration, and who builds it?** For the look-back pilot, an export from your claims system. For live intake, your team calls the claims API, and NahaLabs supports the mapping.
- **Formats, volumes and mappings:** CSV and XLSX up to 50 MB (250 MB configurable), 250,000 CSV rows and 150,000 Excel rows per scan. Column names are matched automatically and confirmed by a person.
- **SaaS or on-prem?** Either: it is one Node.js server plus a database. The pilot needs an SA-hosted copy for your organisation (hosting not yet chosen; decision D2).
- **Uptime and DR:** Not accepted yet. The demo runs on a free plan that sleeps. A pilot SLA is to supply.
- **Open source and licences:** All dependencies are open source, and a licence gate blocks AGPL, BUSL, SSPL and non-commercial licences in production (732 packages clean). Notices are in `THIRD_PARTY.md`.
- **Updates and rule changes:** Through git commits with tests. Rule thresholds sit in one table with allowed ranges, and every change is reviewed and tested against the look-alike books.
- **100k and 1M claims:** 100,000 claims need a 1.5 GB worker (tested). 1 million is not tested; it would be split into several files of up to 250,000 rows.
- **Support hours:** To supply.

## CISO

- **Where is data stored?** On the demo, synthetic data only, on a host outside South Africa. For a pilot, real data goes only in an SA-hosted copy for your organisation.
- **Who can see it?** Signed-in users with roles and MFA. Sensitive fields are masked by role, and opening one needs a reason, which is logged.
- **JS2?** Joint Standard 2 of 2024 applies to you. ClaimTrace has the security rules and CI scanners, but no JS2 mapping has been done; that is to build with your team.
- **Pen test, SOC 2 or ISO 27001?** None. A free local scan was done (`docs/security/DEPENDENCY_SCAN_2026-12-13.md`): 0 critical, 2 high and 6 moderate, all through the spreadsheet library and none reachable. There is also a security gate review (finding CT-SEC-01, fixed).
- **Separation between insurers:** Each insurer signs up as its own organisation, with its own users, roles and two-step sign-in. The signed-in token sets the organisation, and the browser cannot choose it. Tested on 13 Dec 2026, locally and again on the live site with two fresh insurer accounts: the second insurer saw an empty workspace, could not open the first insurer's claims, files, users or agent chats, and the team rooms were separate. No outside security test has been done yet.
- **What leaves your environment, and which AI or outside services touch it?** Outside data sources are off or synthetic. AI is off unless the operator adds an API key; then only the question and the rule findings go to that AI provider, with ID numbers, phone numbers, email addresses and bank account numbers removed first. Names are not removed. AI drafts run only on synthetic data: on a host holding a real insurer's data the AI connection refuses by design. When live, only the fields a check needs go to the contracted provider, and the log keeps a keyed hash, not the data.
- **Secrets and privileged access:** Secrets are in environment settings, never in git (scanned by gitleaks and trufflehog in CI). Provider keys are never logged. Mode changes need the head of forensics or the information officer.
- **Incident response and breach notice speed:** The breach alert clock counts from discovery against a 72-hour internal target (illustrative). Notifying the Information Regulator is a human decision. A formal runbook is to be written with you.
- **Securing agents and browser tools:** Agents read and propose only. Running a check needs a person, a purpose and a claim reference. Browser tasks stop before submit, and no software touches a register website.
- **Logs:** The audit logs are hash-chained, so tampering shows. No chat goes in the logs, and the check log keeps no ID number, account, phone or name.
- **Supply chain:** Packages must be at least 14 days old, a licence gate runs, and CI runs osv-scanner, trivy and semgrep.

## Legal / POPIA

- **Are we compliant?** Not signed off. Controls exist (consent records, retention table, masking, rights requests, breach alerts), but POPIA sign-off is a business and legal step still to do.
- **Responsible party versus operator:** You are the responsible party, and NahaLabs would be your operator under a written operator agreement (to sign).
- **Lawful basis for health and criminal information:** This is for your counsel. The software limits use: health details are read only as needed for the claim, and criminal or court information is a lead that needs a person's purpose.
- **Operator agreement:** To sign before any real data is shared.
- **Cross-border data:** No real data leaves South Africa. The SA-hosted copy is required, and the demo outside SA holds synthetic data only.
- **Retention, deletion and de-identification:** There is a retention table per record type (for example, claim records 5 years after closing). Deletion requests list the records held and are limited by retention, and nothing is deleted automatically.
- **Data subject requests:** Each request has a 30-day clock (the PAIA s25 period; your information officer confirms), lists the records found, and is kept across restarts.
- **Public and social-media sources:** Only approved sites, and a second person approves each search; retention follows the record-type table. Social Analyzer stays on (owner decision) behind the same approval.
- **Liability:** To agree in the contract.
- **Automated decisions:** None. POPIA s71: a person decides every outcome.
- **Privilege:** Legal escalation packs are drafts for counsel. Privilege depends on how your legal team commissions them.
- **Home Affairs access conditions:** These run through your own access agreement or a licensed intermediary. The adapter is off by default, and each check needs a person with a purpose.
- **FICA on suspicion:** Reporting is a human decision. Message wording is checked so it cannot tip anyone off (FIC Act s29).

## Procurement

- **Company and owners:** To supply.
- **References:** None yet; you would be the first pilot.
- **BEE, tax and registration:** To supply.
- **Insurance and finances:** To supply.
- **SLAs and penalties:** To agree.
- **Termination and data return:** Full export in standard formats, then deletion of your copy, confirmed in writing.
- **Sub-processors:** None today. When live, the SA host plus any contracted check providers, all named before use (currently "provider to be selected").
- **Escrow:** To agree.
- **Pilot scope, price and success measures:** Scope: a read-only look-back of paid claims. Price: to supply. Success: reviewer-confirmed useful leads, false-alarm rate, review minutes per lead, and no family contacted because of a lead.

## Internal Audit

- **How to audit what the system did:** Use the hash-chained audit logs (tasks, checks, decisions) and the "chain verified" status. Each lead is replayable from the same file and the same rule settings.
- **End-to-end trail for one flagged claim:** Upload, then scan (rule, settings, peer rate), lead, reviewer decision with reason, any outside check (who, when, why, keyed request hash), and the outcome. All of it is logged.
- **Rule change control:** In git, with tests. The thresholds table has allowed ranges, and a new test must fail on the old behaviour (example: rule j, 3 to 4 late registrations).
- **Testing results:** On synthetic data: 120 books with 0 problems for the fraud network, and all 117 fraud-network tests passing. These prove the logic, not real-world detection rates.
- **Fairness of thresholds:** Peers are compared within the same office or province, allowing for chance. All thresholds are illustrative, not calibrated, until the pilot.
- **Controls against misuse:** Roles, MFA, reasons for unmasking, four-eyes on research and sign-offs, and agents that cannot act.

## AI governance

- **Which parts use AI?** Leads come from rules, not AI. When switched on with an API key, AI writes drafts (agent answers from the rule findings, team chat and research summaries), on synthetic data only. On a real insurer's data the AI connection refuses by design. Text reading (OCR) uses Tesseract, and the photo check uses an open model on the server.
- **Training on our data?** No. There is no trained model.
- **Explaining AI output:** Every lead is a rule with its reason. An AI draft sits beside the rule findings it was written from, so a reviewer can compare it line by line.
- **Drift and error monitoring:** Look-alike books are re-run on every rule change, and checks that would mislead on a given file stand down with a note.
- **Which provider, and where it runs:** The provider whose key is configured (any OpenAI-compatible service, such as OpenAI, Google Gemini or Anthropic). It runs at that provider. The status page /api/ai/status shows the provider and model, never the key.
- **What stops an unapproved agent action?** In code, agents can only propose. Running a check refuses an agent caller, and the approval card cannot be switched off, even by the optional claims-agents service.
- **FSCA AI expectations:** Principles are under consideration. The current design keeps a person in charge, explains every output and logs everything.

## Board

- **What are they asked to approve?** A read-only pilot on paid claims in an SA-hosted copy, under a data-sharing and operator agreement and POPIA sign-off.
- **Worst case and its likelihood:** A data incident in the pilot copy, or staff wasting time on poor leads. These are reduced by SA hosting, per-insurer copies, masking and a short pilot. The likelihood is unmeasured.
- **What a pilot commits them to:** Staff time and the agreements. No system change and no payment-path change.
- **Competitors:** Industry databases (ICB, SAFPS and others) and bureau checks; ClaimTrace works on your own book and links claims.
- **Trust and brand:** Families are never contacted because of a lead, and wording is checked.
- **Regulator or media questions:** The answer is that a person decides, every lead is explained, and the data stays in South Africa in the insurer's own copy.

## Actuarial

- **Pricing and underwriting:** Not used for pricing. Look-back findings could inform underwriting rules later, once calibrated on real data.
- **Cross-insurer data versus competition law:** No cross-insurer data is used. Any sharing would need an industry agreement and a competition-law review.
- **Loss ratios:** Unknown until the pilot measures confirmed outcomes.

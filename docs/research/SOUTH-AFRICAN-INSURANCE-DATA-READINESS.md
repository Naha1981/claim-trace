# South African insurer data and real-claims readiness

**Public-source research and proposed planning only — not a legal opinion, processing authority, approved architecture/data model, procurement decision or release acceptance.** Research date: 2026-11-29 UTC. Source dates are recorded separately; historical publications are not assumed current. Existing release policy and every UMA/Liberty approval hold remain unchanged.

## Executive finding

Plan around **each insurer's own policy, premium, claim, payment and evidence records first**, then separately authorised external verification. Do not start by collecting a shared pool of South African claimants or buying an assumed universal fraud database. Public examples show substantial product differences: Liberty's voluntary funeral form requests membership and six-month premium history plus identity/relationship/payment documents; its individual death form has conditional medical and police requirements; Santam lists different documents for motor, property and portable assets. These are examples of what particular products collect, **not a ClaimTrace import authorisation or a universal mandatory checklist**. [5](https://www.liberty.co.za/Documents/funeral-claim-form-voluntary-benefit.pdf) [1](https://www.liberty.co.za/Documents/claimants-statement-for-death-claim-non-ra.pdf) [2](https://www.santam.co.za/claims/submit-a-claim/)

Deliverables:
- [Attributed source register with read coverage, excerpts and unresolved legal questions](sa-insurance-sources.json).
- [Candidate data families and twelve per-insurer readiness gates](sa-insurance-data-readiness.json). These are descriptive research artefacts, **not runtime configuration or canonical schema**.

No partner was contacted; no portal was logged into; no insurer/customer/government/private database was queried; no data-sharing agreement, registration or regulatory submission was made. No real claims, credentials or personal datasets were imported. Public blank forms were read, not completed or redistributed in full. Connected apps were not used to store claims.

## 1. What South African insurers collect — observed examples

| Product/source | Publicly observed material | What this means for planning — recommendation, not insurer approval |
|---|---|---|
| Liberty voluntary funeral benefit | Scheme/policy/member references; membership application; past six months of premium history; deceased/main-member/beneficiary identity; relationship documents; death certificate; conditional death-notification/police material; account details and third-party payment authorisation. | Request separately mapped policy, premium, party-role and payee-authority histories, not one flat sheet. A funeral parlour or estate payee can be legitimate; a shared account is a lead to explain, not proof of fraud. [5](https://www.liberty.co.za/Documents/funeral-claim-form-voluntary-benefit.pdf) |
| Liberty individual death claim, excluding retirement/fund products | Policy number, death/place/date, claimant relationship, bank proof, death certificate and BI/DHA1663; conditional medical history and investigating-officer statement. | Split product-specific evidence and access classes. Do not copy the form's medical-history condition, document list or service target into every product's rules. [1](https://www.liberty.co.za/Documents/claimants-statement-for-death-claim-non-ra.pdf) |
| Santam motor | Driver's licence, incident description, photographs; third-party details and SAPS AR reference for the listed third-party scenario; stolen-vehicle SAPS case/VIN/engine identifiers. | Support asset/event/provenance concepts, but do not assume a police reference authenticates a claim or grants access to SAPS systems. [2](https://www.santam.co.za/claims/submit-a-claim/) |
| Santam property/all-risk/cellphone | Quotes/invoices/damage reports; geyser photographs and serial numbers; building measurements; cellphone IMEI/serial and conditional theft references; jewellery valuation where policy requires it. | Evidence requirements are product/event specific. Avoid treating a missing field from another product's checklist as suspicious. Maps remain scheduled last, not removed. [2](https://www.santam.co.za/claims/submit-a-claim/) |

**Not verified:** actual Liberty/UMA source-system schemas, export formats, API availability, volumes, field quality, delegated-authority contracts or latest approved internal product requirements. “UMA” must be resolved to its exact legal entity and capacity; it is not treated here as proof of a named licensed insurer. Names/contact/ID/account/health fields observed in a form are not all automatically necessary for analytics.

## 2. Proposed insurer-owned evaluation data pack

The following is our engineering proposal. Only the document/field examples attributed above are verified public observations; transaction/event structures below are **not confirmed partner schemas**.

1. **Policy/membership/benefit versions:** insurer-owned references, product and benefit version, inception/termination/reinstatement events, limits and applicable waiting-period terms as of the event.
2. **Premium transactions:** due/received dates, currency and minor-unit amounts, collection status, reversals and links to policy. One Liberty form's six-month premium request does not prove that six months is sufficient for every selected claim.
3. **Claims and status events:** source claim/policy references; loss, notification, registration, decision and update times; status/reason history; reopenings and complaints/disputes where relevant.
4. **Party roles:** separate insured, policyholder, claimant, beneficiary, guardian, estate and service-provider payee. Start with insurer-specific opaque tokens where sufficient; restrict re-identification to authorised users within that insurer plane.
5. **Payments/reversals/recovery receipts:** unique transactions, payee/account tokens, principal/currency, settlement evidence, reversals, receipts and Finance reconciliation. A payment instruction is not bank settlement; potential recovery is not cash.
6. **Evidence manifest:** source/object reference, claim binding, document type/version, received timestamp, original-content hash if available, access class and custody events. Metadata/hash equality is not authenticity. Selected originals require separate necessity, rights, secure transfer, malware/quarantine and custodian checks.
7. **Human review labels and outcome timing:** suspected lead, explained observation, verified error, confirmed fraud under the insurer's controlled definition, legal outcome, disputed or unknown. Retain reviewer/evidence and when a label became available. Paid is not guaranteed legitimate; repudiated is not proven fraud; unreviewed is not a negative label.
8. **Communication/delegation chronology:** references and relevant status/action metadata before bulk message bodies; review confidentiality, authority and complaint obligations separately.

**First safe request to an insurer:** a blank data dictionary, aggregate counts and a fabricated/redacted demonstration schema created by the insurer—not real claim files in chat, Git, Notion or the temporary Arena preview. Tokenised/linkable records must still be treated as controlled personal information unless a documented legal assessment establishes genuine de-identification. POPIA's exclusion is for information de-identified so it cannot be re-identified, not simply for removal of names. [1](https://inforegulator.org.za/wp-content/uploads/2025/08/PROTECTION-OF-PERSONAL-INFORMATION-ACT-4-OF-2013.pdf)

## 3. External datasets: possible ecosystem, not permission

| Source/capability | Evidence found | Required position for ClaimTrace |
|---|---|---|
| Insurance Crime Bureau | Its website's 2026 conference report describes claims/policy aggregation and investigative collaboration. It is a narrative report, not an API contract. [1](https://saicb.co.za/how-collaboration-and-shared-intelligence-is-crushing-insurance-crime/) | No access assumed. Confirm member mandate, exact source, purpose, disclosure and downstream processor rights through the insurer/provider. Do not pool UMA/Liberty records because industry collaboration exists. |
| TransUnion Insurance Data System | A provider article dated **5 October 2015 in its body** describes a closed participant group sharing personal-lines policy/claim information. Search metadata dates differ. [1](https://newsroom.transunion.co.za/enhanced-ids-solution-from-transunion-offers-advanced-insight-to-the-insurance-industry/) | Historical capability evidence only—not verified 2026 product status, coverage, retention, pricing or API rights. No current record counts or “all insurers” coverage claim. |
| SAFPS | The provider distinguishes compromised identity/protective registration and victim-of-impersonation records. [1](https://www.safps.org.za/Home/OurServices_ApplyProtectiveRegistration) | Never interpret every match as an adverse fraud listing. Keep victim/protective/other result categories and dispute/verification paths separate. Member/query/processor rights and current response schema must be verified before integration. |
| Astute Life & Claims Register candidate | Only Astute's public moved landing was verified in this pass. Current product/member/API conditions were not established. [1](https://astutefse.com/) | Candidate for insurer/provider confirmation, **not an enabled connector or verified comprehensive claims registry**. Protected portal was not accessed. |
| Home Affairs identity/death, banks/account verification, medical records, SAPS, vehicle/telematics or professional registries | Claim forms demonstrate some supporting-document categories, not entitlement to query underlying systems. No endpoints/access terms were verified here. | Use only a separately approved insurer/provider route with purpose, legal authority, contract, entitlement, result provenance and case binding. No scraping, password sharing or live lookup testing. |

ASISA's 2024 statistics distinguish remuneration, applications, life claims, withdrawals/disinvestments and other fraud, and separate prevented amounts from actual loss. This supports a broad lifecycle and careful financial categories; aggregate statistics are **not a training dataset, partner-specific prevalence estimate, latest 2026 statistics or promised ClaimTrace return**. [2](https://www.asisa.org.za/media-releases/fraud-and-dishonesty-worth-r14-billion-prevented-by-life-insurers-and-investment-companies-in-2024/)

## 4. What “authorised processing” needs to resolve

### Purpose, lawful basis and role — not one consent checkbox

POPIA section11 provides multiple possible justifications; sections10,13–15 and18 address minimality, specified purpose, retention/further processing and notice. Sections19–21 address safeguards and authorised operator processing, including a written responsible-party/operator contract. Accordingly, request a written per-insurer determination of roles, exact purpose, fields, recipients, lawful basis, further-use compatibility and notices/exceptions—not a generic “fraud prevention permits everything” statement. An NDA is not itself the whole processing authority. [1](https://inforegulator.org.za/wp-content/uploads/2025/08/PROTECTION-OF-PERSONAL-INFORMATION-ACT-4-OF-2013.pdf)

Historical evaluation and live detection must be separately described; independent product development, cross-insurer model training or selling enriched records is not silently included. ClaimTrace should act only within the reviewed mandate; the actual responsible-party/operator classification depends on who determines purposes and means, not the contract's label alone. [1](https://inforegulator.org.za/wp-content/uploads/2025/08/PROTECTION-OF-PERSONAL-INFORMATION-ACT-4-OF-2013.pdf)

### Health, children, allegations and prior authorisation

Sections26–35 impose additional conditions for special information and children; section32 has insurance-related health-processing provisions, with necessity/confidentiality conditions. This is not a blanket permission for every vendor/purpose. Current 2026 health regulations are reported in secondary commentary, **but their final official text was not obtained in this pass**; that remains a blocking verification task before health processing. The commentary itself contains an apparent section-number inconsistency, so it is not used as accepted legal wording. [1](https://inforegulator.org.za/wp-content/uploads/2025/08/PROTECTION-OF-PERSONAL-INFORMATION-ACT-4-OF-2013.pdf) [2](https://www.ebnet.co.za/popia-health-information-regulations-cross-the-finish-line/)

The Regulator's January2024 guidance identifies prior-authorisation categories including specified new-purpose cross-responsible-party identifier linking; processing criminal/unlawful/objectionable-conduct information on behalf of third parties; credit reporting; and certain foreign transfers of special/children's information. **Assess the allegations/third-party-conduct category even in a single-insurer fraud pilot**—it is not only a cross-insurer question. Check applicable issued/in-force codes and the current section57/58 process; do not assume insurer consent, tokenisation or a signed contract removes a trigger. No application or legal determination was made here. [2](https://inforegulator.org.za/wp-content/uploads/2020/07/Revised-Guidance-Note-on-applications-for-Prior-Authorisation-adopted-by-Members-30-Jan14.pdf)

### Outsourcing, commercial model and supplier diligence

Joint Standard1of2024 states its scope concerns material-function outsourcing by the specified insurers; it includes materiality, due diligence, contract, oversight and exit requirements. Paragraph8.1 calls for notification at least30days before entering a material outsourcing arrangement. **Do not declare every software evaluation automatically material or promise a pilot start date before the insurer's classification and applicable process.** [1](https://www.resbank.co.za/content/dam/sarb/publications/prudential-authority/pa-public-awareness/covid-19-response/2024/joint-comms-1-of-2024/Joint%20Standard%201%20of%202024%20Outsourcing%20by%20Insurers.pdf)

**Material commercial finding:** paragraph5.7(d) says remuneration must not be linked to the monetary value of insurance claims repudiated, paid, not paid or partially paid. Insurer/legal review must determine applicability to the actual service and proposed commercial terms, including any outcome/recovery-related structure. This research does not declare any particular contract lawful/unlawful or approve alternative pricing. No fee percentage, entitlement or payment guarantee is invented. [1](https://www.resbank.co.za/content/dam/sarb/publications/prudential-authority/pa-public-awareness/covid-19-response/2024/joint-comms-1-of-2024/Joint%20Standard%201%20of%202024%20Outsourcing%20by%20Insurers.pdf)

### Transfers, incidents and data-subject rights

Recommendation: map **all actual destinations**, not just the database region: support access, backups, logs/telemetry, document/OCR/model services, exports and disaster recovery. A South African primary server alone is not proof of compliant processing. Obtain an exact section72 transfer assessment plus any section57 trigger review; full statutory text/current application needs legal verification. The Regulator's own privacy notice describes conditional transfer routes, but its practice is not our legal authorisation. [2](https://inforegulator.org.za/wp-content/uploads/2020/07/Revised-Guidance-Note-on-applications-for-Prior-Authorisation-adopted-by-Members-30-Jan14.pdf) [3](https://inforegulator.org.za/privacy-notice/)

POPIA21(2) requires immediate operator notification to the responsible party at the stated unauthorised-access/acquisition threshold; section22 uses “as soon as reasonably possible” for the responsible party's required notifications. **Do not substitute a generic GDPR72-hour rule.** Retention, access/correction/objection and incident-response procedures require tested owners and current legal review; a six-month pilot is not a universal deletion/retention period. [1](https://inforegulator.org.za/wp-content/uploads/2025/08/PROTECTION-OF-PERSONAL-INFORMATION-ACT-4-OF-2013.pdf)

Separately, Joint Notice2of2026 took effect1September2026 and determines material IT/cyber incident reporting routes, including Umoja for the specified insurers. Its paragraph3.2 delegates timing to the template cover; **the AnnexureA workbook was not parsed here**, so this report does not certify an exact universal reporting deadline. Confirm the current template, classification process and responsible authority alongside—not instead of—POPIA. The full Joint Standard2of2024 is linked as a ZIP in the regulator publication pack and still needs controlled detailed review. [3](https://www.resbank.co.za/en/home/publications/publication-detail-pages/prudential-authority/pa-public-awareness/Communication/2026/joint-communication-5-of-2026-determination-of-notification-template-for-material-it-and-cyber-incidents) [1](https://www.resbank.co.za/content/dam/sarb/publications/prudential-authority/pa-public-awareness/communication/2026/joint-communication-5-of-2026/Joint%20Notice%202%20of%202026%20-%20Determination%20of%20the%20Notification%20Template_310826.pdf)

## 5. Proposed independently isolated insurer environments

This is the standing product constraint and a proposed verification plan, **not a claim POPIA mandates this exact topology or that these environments exist today**:

- UMA and Liberty: separate deployments, identities/credentials, keys, storage/databases, backups, queues, logs and support scopes. No blended claims, shared linkage identifiers or cross-insurer training.
- Non-PII control plane: only reviewed operational metadata; no claimant IDs, raw documents, bank/health fields or reversible person tokens. Even small aggregates/error logs require re-identification/leakage review.
- Keyed insurer-specific tokens where appropriate; plain deterministic ID hashes are not assumed anonymous. Shared contact/account/family/provider links generate explainable hypotheses, never guilt by association or demographic/proxy scoring.
- Prove negative access across planes, support sessions, exports, backups/restores and queues. A front-end tenant filter or a screenshot is insufficient.
- Least privilege/MFA, encryption/key management, secure uploads/quarantine, audit/export/DLP controls, penetration testing/remediation, backup/recovery and tested incident escalation. These are proposed engineering evidence tasks; full legal/contract/security mapping remains open.

No hosting/infrastructure/DNS/secret/model/rights decision was changed by this research. Production persistence architecture/data-design gates remain unaccepted; no migration or production repository implementation is authorised merely by this document.

## 6. Evaluation design — six months historical, then six months live

**Proposed historical protocol:** agree an exact paid-transaction cohort, source extraction cutoff, timezone and whether date selection uses payment or loss date. Reconcile source row counts, unique claims, gross payments, reversals and net payments. Preserve source currency, nulls, identities and event ordering; do not silently deduplicate installments or treat unknowns as zero. Earlier policy/premium history may be necessary but needs its own bounded necessity/authority decision. No automatic whole-book collection.

Use timestamped as-of features and labels to prevent hindsight leakage. Have independent investigators sample flagged **and nonflagged** records, record benign explanations and unresolved cases, and separate verified error from fraud/legal determination. Precision among reviewed leads does not establish total recall; do not promise to find all historical fraud or infer prevalence from ASISA's detected-case aggregates.

**Proposed live protocol:** after acceptance, a six-month approved read-only/shadow lead workflow with human review, documented thresholds/escalations, stoppage criteria and no autonomous repudiation, beneficiary/payment/claimant/portal/recovery actions. This is not a reduction to an MVP: all34required features across claims stages, prevention/recovery and reporting must work at shipment, with maps last. Evaluation outcomes accrue during the period.

Agree metrics before observing results: coverage/missingness, reviewed precision and false-positive workload, time to alert/review, claim delays/complaints, independently validated attributable prevention, bank-reconciled attributable recovery net unique actual costs, privacy/security incidents and operational recovery. Define known/unknown denominators, previous-case exclusions, attribution and overlap rules. A lead or a demand is not revenue/cash or a fee basis.

## 7. Twelve gates — required evidence, no accepted approvals

The JSON records **NOT_ACCEPTED separately for UMA and Liberty** for every gate:

1. Exact entity/purpose/portfolio and field-by-field processing authority.
2. Special/children/health and prior-authorisation/code determination.
3. Outsourcing/materiality/procurement/commercial review.
4. Independent planes and external provider entitlements.
5. Operator/subprocessor contracts, actual location and controlled egress.
6. Reviewed ingestion/data-model/transaction design and durability/replay/reconciliation evidence.
7. Security assurance, current reporting instruments and incident/recovery rehearsal.
8. Historical cohort/labels/controls/as-of evaluation protocol.
9. Live human oversight, escalation, fairness/workload and stop criteria.
10. Retention/rights/complaint/exit and deletion/backup verification.
11. Full-feature manager/investigator reports, case-specific evidence/court review and Finance recognition.
12. Exact environment/commit/config and authorised per-insurer release acceptance.

Reviewer functions are proposed roles, **not people contacted, appointed or signed off**. Research source discovery does not close prior LS-01–LS-06. LS-01/03 now have partially sourced supplements, not approved applicability; PPR/current records/court evidence, official2026healthtext, full statute coverage, supplier contracts and insurer instruments remain open. Public Liberty forms do not stand in for executed Liberty acceptance; nothing supplied here establishes UMA authority.

## 8. Continue safely: next bounded work

1. Keep this public-source map and explicit gaps under version control; no source-derived personal records.
2. Request only blank partner dictionaries, aggregate reconciliations and the insurer-owned purpose/authority/source versions through approved channels when appropriate; no automatic contact/submission now.
3. Continue synthetic fixtures and **dry-run** validation against reviewed candidate concepts, without implementing a canonical production schema or enabling imports/providers before the required review.
4. Carry field-level provenance, access, quality, retention and report contribution separately; no single “POPIA compliant” checkbox or legal clearance inferred from green tests.
5. Preserve full-product/report/court/maps-last scope. Court-ready packages still require source/custody, methodology, review/disclosure and signatures appropriate to the actual case; no guaranteed admissibility or automatic filing.

### Verification and rollback boundary

This increment is research/planning documentation plus static integrity tests only. No runtime/source schema, release policy, hosting config, dependencies, credentials, tenant controls or existing legal-approval statuses are changed. Tests can check references/holds, **not legal correctness, real-data readiness or external access**. Exact commands/results are retained in the accompanying verification file after execution. Rollback is a revert of these research/test/log additions; no data/infrastructure rollback or deletion of insurer records. GitHub engineering merge is not insurer/legal/design/release approval.

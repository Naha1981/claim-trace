# Fraud Network Investigation module: Step 0 audit and plan

Status: **audit only, no module code yet.** Waiting for the owner's approval
of the plan in section 5.

Checked on 12 December 2026 against `main` at e69e562, plus the GitHub,
PyPI, npm and Render documentation pages named below.

## 1. What ClaimTrace is built on today

| Part | What is there |
|---|---|
| App | One Node 24 server (`server.ts`, Express, run with tsx) plus a React 19 / Vite front end in `src/`. One server per data store (ADR-006). |
| Database | PostgreSQL only for anything a client sees (`AGENTS.md`). Migrations in `db/migrations/001`–`007`. Forced row-level security per organisation (006) and per tenant (004). PGlite runs the same schema in tests. |
| Sign-in | `server/auth.ts` signed tokens and `server/identity.ts` (users, sessions, TOTP MFA) in PostgreSQL. Sign-in is on by default in production, and the tenant always comes from the session. |
| Roles | One list of 14 roles in `server/rbacMatrix.ts` (`SPEC_ROLES`), including `investigator`, `senior_investigator`, `head_of_recoveries`, `legal`, `compliance` and `finance`. Each route asks for a capability, not a role name. |
| Python | Already used, in separate processes only: `osint-worker/` (Maigret, SpiderFoot, Social Analyzer) and `document-lab/` (a Docling trial). The main server has no Python inside it. |
| Hosting | Render. `render.yaml` holds the evaluation stack (web service plus PostgreSQL). Render Postgres **does not offer Apache AGE**. It does offer `pg_trgm`, `fuzzystrmatch`, `pg_similarity`, `earthdistance`, `postgis` and `pg_duckdb` (render.com/docs/postgresql-extensions). |

### Tables that matter for this module

- `claims_preview` (001): one row per claim, with several network-style flags as yes/no columns: `dha_office_outlier`, `certifier_cluster_id`, `parlour_name`, `agent_churn_flag`, `avs_r_status`.
- `recon_events` and `recon_personal_values` (003): an append-only, hash-chained claim history. Personal values (claimant identity, beneficiary, bank details) are kept separately with a salt, `retain_until` and erasure. **This is the pattern party cards should reuse.**
- `identity_*` and `workspace_state` (004), `workspace_signing_key` (005), `app_state` (007).
- `audit_log` (001): exists, but views are not logged in it today.

## 2. What already exists that this module must extend, not duplicate

| Asked for | Already in the code | Gap |
|---|---|---|
| Party card | Claim columns `insured_id`, `claimant_name`, `beneficiary_name`, `bank_account`, `phone`, `email`, `address`, `funeral_parlour`, `doctor`, `agent`, `household` (`src/lib/engine/leakageEngine.ts` `LEAKAGE_COLUMNS`). Contact and provider-name cleaning (`normaliseContact`, `normaliseProviderName` in `claimDataChecks.ts`). | No party record of its own, no per-field verification status, source, checked date or answer received. No attorney, witness, tow operator, payer or informant fields. |
| Graph | `server/syntheticGraph.ts`: SQLite, a **fixed fictional fixture** of 11 node types, plus a d3 view (`src/components/ForceGraph.tsx`, `RelationshipGraph.tsx`). | Not built from real claims and not in PostgreSQL. Replace it; do not run both. |
| Collision rules | More than 30 rules in the look-back engine, each with a reason, an innocent explanation and a next check (see the table below). Cross-claim duplicate matching uses trigram and Hamming distance on image hashes (`crossClaimMatching.ts`). | Most rules count presence or a share of the file, not a **rate against peers in the same area**. No match confidence is stored per field. |
| Peer baseline | "Elevated early-claim rate against peers" already compares rates. Agent and provider integrity scores (`integrityScores.ts`) recommend review bands and never block. | Doctors and parlours are not yet compared with peers in the same area. |
| Identity matching | Exact matching after cleaning, plus trigram matching for document text. | No probabilistic matcher, no candidate review queue. Nothing auto-merges today (good). |
| Home Affairs check | `src/lib/engine/verificationCosts.ts` and `server/verificationCosts.ts`: provider adapters for Home Affairs OVS (direct) and intermediaries (VerifyNow, XDS / TransUnion, Experian and two samples), field minimisation, a rate card, an append-only cost ledger, ID numbers stored only as HMAC hashes, retry and status-check. **All simulated** until a contract. Screen: `/verification-costs`. | Not tied to a party card. Death answers are not written back as a verification. |
| Cost into savings | The verification cost ledger already reports estimated, verified and net savings per lever. The money ledger lives in `server/reconciliation.ts` (PostgreSQL), plus `savingsLedger.ts` for the integration API. | Register-check costs (HPCSA and the others) are not recorded. Net savings are not shown per pattern. |
| Register checks | `issuerChecks.ts` drafts questions to Home Affairs, banks, SAPS, parlours and doctors (a person sends them). `tracingSources.ts` lists free and paid South African sources as links only. | No HPCSA, LPC, FSCA, SAFLII or undertaker tasks with a result field. |
| 48-hour lane | `prePayout.ts`: 48-hour deadline, 12-hour target, screening in milliseconds that never changes a claim's timeline. `paymentSafetyRules.ts`. | No 4-hour lane, and no "hold the payment" flag type. |
| Investigator workspace | `forensicDesk.ts` and `claimIntelligence.ts`: cases, a lawful basis per case (`LAWFUL_BASES`), referral before any claimant search, capture digests, 90-day retention with refusal after expiry. Evidence vault hash chain (`vault.ts`), legal pack (`legalPack.ts`, ADR-005). | No entity profile pages, no flag sheet with "what was ruled out" and investigator sign-off. |
| Documents | PDF edit detection (incremental updates, Producer and ModDate mismatch), dHash image matching across claims, bank statement balance checks, a "reused document across claims" rule, tesseract.js OCR in the browser, and the Docling trial. | No template or wording similarity across claims, no stamp matching, no ExifTool. |
| OSINT | `osint-worker/`: Maigret 0.6.7, SpiderFoot 4.0 (reviewed modules only) and **Social Analyzer 0.45 (AGPL, separate process, currently enabled by an owner decision of 7 Dec)**. Investigator-triggered, refuses to run on CI, results labelled as leads. | No OpenOSINT, Sherlock, SearXNG, Subfinder, Amass or ArchiveBox. |
| POPIA | Lawful basis per OSINT case, retention timers and erasure for personal values, consent desk, PII masking by role, and a tip-off wording check on delay notices (FIC Act s29(4)). | No audit of **every view**, no credit-bureau consent record, no s29 escalation note on a case. The OSINT legal-claim basis cites "s27(1)(c)". Section 27(1)(b) is the establishment, exercise or defence of a right in law, so the compliance officer should confirm the citation. |
| Reporting | Findings counted by rule, a reports screen and a monthly finance pack. | No "which pattern found the money" report, and no cross-insurer export. |

### Your 10 collision rules against what exists

| Rule | Today |
|---|---|
| a) Same deceased ID at 2+ insurers or policies | **Partial.** "Same insured identity paid more than once" covers one insurer's own book. Other insurers need a shared industry source; the file alone cannot show it. |
| b) Same doctor across unrelated claims, by rate | **Partial.** "Certifying doctor across many claims" uses count and file share, not rate against peers in the area or distance from the practice. |
| c) Parlour as informant for unlinked families, or outside its area | **Partial.** "Funeral parlour across many claims" uses count. No informant field and no area check. |
| d) Same bank account or phone across claimants | **Built.** "Shared bank account across unrelated claims" and "Shared phone number across unrelated claims" both exclude one household and one parlour lodging for many families. |
| e) Same address across claimants who say they are unrelated | **Partial.** "Shared address across unrelated claims" exists, but there is no "how many people normally live here" baseline. |
| f) One payer on many unrelated lives | **Partial.** "Beneficiary across unrelated lives" and "Cover held over another person's life" exist. There is no payer (premium debit) field. |
| g) Claimant with no traceable link to the deceased | **Missing.** Needs a relationship field and a check against it. |
| h) Policy cluster from one seller just past the waiting period | **Partial.** "Originator concentration", "Claim soon after policy start" and "Elevated early-claim rate against peers" exist, but the agent is not compared with their own history. |
| i) Same witness, tow truck or attorney trio | **Missing.** These are motor and personal-injury fields; ClaimTrace is funeral and life today (see question 3). |
| j) Death registered far from home, repeating with the same office and doctor | **Partial.** "Many late death registrations at one Home Affairs office" exists. There is no distance check and no office-plus-doctor pairing. |

## 3. The component list, checked

Checked on 12 Dec 2026. "Pin" means the newest release that is at least 14 days old (released on or before 28 Nov 2026).

| Component | Link works | Licence | Pin | Mode | Advice |
|---|---|---|---|---|---|
| Splink | yes | MIT | 5.0.0 (28 Sep) + DuckDB 2.0.1 | LIBRARY in a Python worker | **Use.** Batch matching on DuckDB, results written back to PostgreSQL. |
| RapidFuzz | yes | MIT | 3.14.6 (30 Aug) | LIBRARY in the Python worker | **Use for batch scoring.** In the app, use PostgreSQL `pg_trgm` and the existing trigram code for candidates, so there is no second fuzzy library in Node. |
| Dedupe | yes | MIT | 3.0.3 (Aug 2024) | benchmark only | **Benchmark once.** No release since 2024. |
| libpostal | yes | MIT | pypostal 1.1.11; C library v1.1 (2018) | SERVICE | **Stub first.** Needs about 2 GB of model data and about 2 GB of RAM, and its South African coverage is unproven. Keep the existing address cleaning as the fallback. |
| libphonenumber | yes | Apache-2.0 (Google), MIT (JS port) | libphonenumber-js 1.13.17 (19 Nov; 1.13.16 installed, see THIRD_PARTY.md) | LIBRARY in Node | **Use the JS port** inside the app (phone checks must run in the 4-hour lane), and `phonenumbers` 9.0.44 in the worker. |
| OpenRefine | yes | BSD-3 | 3.10.1 | ANALYST | Document the cleaning workflow only. |
| Apache AGE | yes | Apache-2.0 | (1.8.0-rc for PG18) | — | **Skip.** Render Postgres does not offer it. Use relational node and edge tables in PostgreSQL (with RLS and recursive queries) and NetworkX in the worker. |
| NetworkX | yes | BSD-3 | 3.7 (21 Sep) | LIBRARY in the worker | **Use** for centrality, communities and paths. |
| Cytoscape.js | yes | MIT | 3.35.0 (10 Nov) | LIBRARY, front end | **Use.** It replaces the d3 fixture graph on the network screen. |
| Gephi | yes | GPL-3.0 | 0.11.4 | ANALYST | GEXF export only. Never embedded. |
| Flowsint | yes | **Apache-2.0** | 1.2.15 | REFERENCE | Reference only, as you asked. |
| Docling | yes | MIT | 2.154.0 (26 Nov) | LIBRARY in the worker | **Use.** Builds on the existing `document-lab` trial. |
| Apache Tika | yes | Apache-2.0 | (no GitHub release; Apache dist) | SERVICE | **Defer.** Docling already reads PDF, DOCX and images. Add Tika only if another format appears. |
| OCRmyPDF | yes | MPL-2.0 | 17.14.2 (16 Nov) | LIBRARY in the worker | **Use.** Unmodified, so MPL is fine. |
| Tesseract | yes | Apache-2.0 | 5.5.x (system package) | via OCRmyPDF | **Use.** tesseract.js is already in the app for quick browser OCR. Accuracy on South African forms needs testing on real (consented) layouts, not only synthetic ones. |
| ExifTool | yes | GPL / Artistic (Perl) | system package | SUBPROCESS | **Use as a separate program only.** Never linked. |
| ImageHash | yes | BSD-2 | 4.3.2 (Feb 2025) | LIBRARY in the worker | **Use for stamps and crops** (crop-resistant hashing). Keep the existing JS dHash for intake. |
| ArchiveBox | yes | MIT | 0.9.77 (27 Oct) | SERVICE | **Use** in Phase 7. |
| Browsertrix Crawler | yes | **AGPL-3.0** | 1.15.x | SERVICE | **Gate.** ArchiveBox covers most pages. Run Browsertrix only unmodified, in its own container, after licence review. |
| OpenOSINT | yes | MIT | 2.38.2 (15 Nov) | SERVICE | **Use with care.** It was created in May 2026 and releases very often. It bundles 21 tools, each needing its own licence check. Passive tools only. |
| SpiderFoot | yes | MIT | 4.0 (2022) | SERVICE | **Already in.** No release since 2022. Keep the reviewed modules only. |
| Maigret | yes | MIT | 0.6.7 (21 Nov) | SERVICE | **Already in.** Same version. |
| Sherlock | yes | MIT | 0.16.2 (10 Sep) | SERVICE | Add as the second username check. |
| SearXNG | yes | **AGPL-3.0** | rolling, no releases (pin a container digest) | SERVICE | Unmodified, in its own container. |
| Subfinder | yes | MIT | 2.17.0 (8 Oct) | SERVICE | Passive only. |
| OWASP Amass | yes | Apache-2.0 | 5.1.3 (25 Oct) | SERVICE | Passive only. |
| Social Analyzer | yes | **AGPL-3.0** | no releases | GATED | **Already running** in the OSINT worker by owner decision (7 Dec). Your new list says it should be off by default (question 5). |
| theHarvester | yes | GPL-2.0 | 4.11.1 | GATED | Off. |
| PhoneInfoga | yes | GPL-3.0 | 2.11.0 (Feb 2024) | GATED | **Skip.** Unmaintained. |
| OpenSanctions | yes | MIT code; data is **non-commercial only** | rolling | GATED | Off until a commercial data licence exists. |

All 31 links resolved. None has changed to a more restrictive licence than expected. Flowsint is Apache-2.0, which is more permissive than expected.

## 4. Things that cannot be settled in code

1. **Home Affairs route.** The adapters for Home Affairs OVS (direct) and the intermediaries already exist, as simulations. Which one is contracted decides which adapter is made real.
2. **Other insurers' claims (rule a).** One insurer's own file cannot show a claim at another insurer. That needs an industry source (the ASISA / SAIA databases) or each insurer's agreement. The ICB / Veritas export needs their field specification; it will not be guessed.
3. **Free registers.** HPCSA, LPC, FSCA and CIPC are built as investigator tasks with a link and a result field, not as scrapers. Any automated route needs each site's terms checked first.
4. **Peer thresholds are illustrative.** No fraud rate or rand figure will be invented. Every baseline is shown as "illustrative, not calibrated" until it is set on the insurer's own past claims.
5. **The honest-limits panel** goes in as written: it cannot catch a genuine policy with a real death and the right beneficiary, a corrupt insider whose records are correct on paper, a false cause of death, or funerals with no paper trail. It can wrongly flag honest professionals, and people are sometimes wrongly marked dead.

## 5. Proposed plan

### Architecture (one decision for the whole module)

- **The Node app stays the product.** Party cards, collision rules, the 4-hour lane, the review queue, tasks, the flag sheet and the screens all live in the existing TypeScript code and PostgreSQL. They must run in milliseconds inside the payout deadline.
- **One new internal Python service, the "analysis worker"**, for the batch tools (Splink, Dedupe benchmark, RapidFuzz, NetworkX, Docling, OCRmyPDF, ExifTool, ImageHash). It reads a task, writes results to PostgreSQL as findings in one common schema, and is never called by the browser. It never blocks a payment: when it is slow or down, claims carry on and the result arrives later as a lead.
- **OSINT stays in `osint-worker/`**, extended in Phase 7. `docker-compose.osint.yml` puts every SERVICE on an internal network.
- **Graph in PostgreSQL** as node and edge tables built from party cards, with forced RLS. The fixed fixture in `syntheticGraph.ts` is retired once the real graph covers its cases.
- **Common Finding schema** for every tool, as you specified: entity, claim, source tool, source URL, collected at, evidence hash, confidence, notes.

### Migrations (next free number is 008), all with forced row-level security by organisation

| # | Phase | Tables |
|---|---|---|
| 008 | 1 | `party` (kind, masked label, HMAC token, cleaned value), `party_personal_value` (raw value with salt, `retain_until` and erasure, following 003), `claim_party` (claim, party, role, source, captured at), `party_verification` (check, status, source, checked at, answer received, checked by, cost) |
| 009 | 2 | `lead_flag` (rule, claims, matched fields with source and checked date, confidence, rate, peer baseline, innocent explanation, hold-the-payment yes/no, status), `collision_rule_config` |
| 010 | 3 | `match_candidate` (two parties, identity confidence, method, review status, reviewer). Never merges on its own. |
| 011 | 5 | `party_edge`, `flag_sheet` (ruled out, who checked, sign-off), `evidence_item_capture` (source URL, capture time, SHA-256), reusing the vault chain |
| 012 | 4 | `register_task` (register, deep link, result, cost), linked to the verification cost ledger |
| 013 | 8 | `view_audit` (every view), `bureau_consent`, `fic_escalation_note` |

Bank account numbers never appear on screen or in logs: only a masked tail (`•••• 1234`) and an HMAC token keyed with the tenant's key in PostgreSQL.

### Order

0 → 1 → 2 → 3 → 5 → 4 → 6 → 9 → 7, with compliance built into each phase rather than at the end. Each phase stops for your review with:

- working code;
- a migration;
- synthetic seed data;
- one test per rule, including a false-positive test proving the innocent case does not hold the payment;
- a short README section;
- screenshots.

### Phase 1 in detail (first to build after approval)

1. Migration 008 and a party builder that turns each uploaded claim row and each API claim into party cards. It reuses the existing cleaning code, plus libphonenumber-js for phones.
2. Address cleaning behind an adapter: the existing cleaner now, libpostal later as a service.
3. Name cleaning for matching (lowercase, accents, initials, word order), with `pg_trgm` for candidate lookup in the database.
4. A party card panel on the claim screen showing each field's verification status, source, date checked and answer received. Bank accounts are masked.
5. Tests: the same phone typed three ways resolves to one token. A bank number never appears in any API response, log line or snapshot. The innocent family-shared phone stays one household.

## 6. Questions for the owner

1. **Home Affairs:** DHA direct (OVS) or a reseller (VerifyNow, XDS / TransUnion, Experian, other)?
2. **The Python worker** needs a second always-on Render service (a paid plan; libpostal alone wants about 2 GB of RAM). Approve that, or start without libpostal?
3. **Motor and injury claims:** rule (i) needs witness, tow operator and attorney fields. Are motor or personal-injury claims in scope, or funeral and life only?
4. **Rule (a):** is there an industry data source to plan for, or should rule (a) cover only the insurer's own policies for now?
5. **Social Analyzer** (AGPL) is running by your decision of 7 Dec. Your new list says it should be gated. Switch it off by default?

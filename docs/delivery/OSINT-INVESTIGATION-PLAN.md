# ClaimTrace Intelligence: automated claimant and deceased OSINT plan

Status: **plan only**. This is the inspection result and proposed design. Nothing has been built or run against real people.
It reuses the existing ClaimTrace pieces:
- FindME identity leads (`server/findmeAdapter.ts`, `server/identity.ts`)
- the Forensic Desk evidence/finding review
- the external research worker and its encrypted gateway
- the human-approval SDK

## Repositories checked (GitHub API, 2026-11-29)

| Tool | URL | Licence | Maintenance | Fit |
|---|---|---|---|---|
| Maigret | https://github.com/soxoj/maigret (docs https://maigret.readthedocs.io/) | MIT | Active (release v0.6.7, 2026-11-21) | Good. Username to possible public profiles on about 3,000 sites. Python CLI with JSON output. Can run as an isolated worker. |
| Social Analyzer | https://github.com/qeeqbox/social-analyzer | **AGPL-3.0** | No tagged releases | **Conflicts with ClaimTrace's licence gate (no AGPL).** Needs your decision; it won't be silently swapped for something else. |
| SpiderFoot | https://github.com/smicallef/spiderfoot (docs https://www.spiderfoot.net/documentation/) | MIT | **Last release v4.0 (2022-04-07), last commit 2023-11-05** | Usable only with a pinned, reviewed set of no-API-key modules. Many modules need paid keys or no longer work. Unmaintained code needs a security review. |

## Proposed flow inside ClaimTrace
1. **Trigger.** A claim reaches an authorised stage, and the purpose and lawful basis are recorded on the claim. Two subject records are created: claimant and deceased.
2. **Identifier selection (local, inside ClaimTrace).**
   - Taken from the submitted documents: full name, aliases, a username or email that was supplied, phone, and relevant dates and places.
   - **SA ID numbers, bank details and medical information are never sent out.**
   - An investigator confirms which identifiers may be searched.
3. **Orchestrator.** Queues jobs on the separate OSINT worker (same pattern as the research service: secured REST, one job at a time on small hosts, encrypted results).
   - **Maigret:** supplied usernames.
   - **Social Analyzer:** name or username, if approved.
   - **SpiderFoot:** email, phone, username or domain, using reviewed modules only.
   - **Research service:** death notices, obituaries and news, plus SAFLII and regulator records.
4. **Evidence normalisation.** Every item gets the source URL, publication date (or null), retrieval time, permitted capture, SHA-256, tool and version, an identity-match explanation, and a status of `UNVERIFIED`. Duplicates are merged and each source's provenance is kept.
5. **Correlation.** Supplied claim facts are compared with public items to produce:
   - **corroborates:** for example, a death notice date that matches
   - **conflicts:** for example, two death notices with different dates
   - **open questions**

   Confidence levels are confirmed, probable, possible and unverified. A username match is never treated as proof of identity.
6. **AI investigation agent (existing SDK).** Asks the investigative questions, writes a narrative where every sentence cites an evidence item, and suggests follow-up requests. Its output stays held until a named person approves it.
7. **Evidence pack and dashboard.** The pack contains the identity footprint, death verification, digital connections, public records, news, inconsistencies, the source register, confidence levels and investigator notes. It can be exported as a dossier.
8. **Human review.** Approve, request more checks, or escalate. **No rejection, delay or repudiation can come from OSINT alone.**

## Safeguards (from earlier owner instructions)
- POPIA: recorded purpose, data minimisation, access limited to investigators, retention and deletion, and an audit log.
- No investigation of unrelated family or associates.
- No use of race, religion, language, lifestyle, politics or other protected traits.
- No login or CAPTCHA bypass, private scraping, facial recognition or covert tracking.
- Hash integrity does not mean truth. A profile match does not mean the same person. A lead is not proof.

## Owner decisions (answered 2026-12-07)
1. **Trigger: hybrid.** Every claim gets death-notice and news research for the deceased. A claimant footprint search runs only on referred or triggered claims.
2. **What may leave ClaimTrace:** names, aliases, supplied usernames, emails and phone numbers, only on approved cases and only after investigator approval. Never SA ID numbers, bank details or medical information. This narrows the earlier names-local-only rule for OSINT only.
3. **Social Analyzer:** skipped for now (AGPL).
4. **SpiderFoot:** allowed only as limited, pinned, reviewed free modules after a security review.
5. **Hosting:** outside Arena, on an approved host. Never on CI or public runners.

## As built (2026-12-07)
- **Screen:** `/claim-intelligence` ("ClaimTrace Intelligence"), API at `/api/claim-intelligence` (`server/claimIntelligence.ts`).
- **Automatic part:** opening the screen creates a deceased-verification record for every claim in the workspace, with a checklist (death notice, funeral announcement, DHA verification, living-person check). No personal data leaves ClaimTrace and no search runs at this step.
- **Claimant scope:** the claims data has no "referred" status. An investigator therefore records a referral reason before any claimant identifier can be approved.
- **Four-eyes:** the person who approves an identifier must differ from the person who added it, and a lawful basis and purpose must be recorded first. Approving a username submits the Maigret job automatically. If the worker is offline, the search is recorded as `NOT_SUBMITTED` and can be retried.
- **Maigret** runs on a separate OSINT worker (`osint-worker/`). It uses version 0.6.7 with a hash-pinned database, reduced to 8,571 reviewed sites. See `OSINT-WORKER-DEPLOYMENT.md`.
- **Evidence items** record:
  - URL, discovered time and published date (null when unknown);
  - retrieval method and record SHA-256 (capture SHA-256 for uploaded captures);
  - an identity-match explanation;
  - confidence (possible, probable, confirmed, rejected, unverified);
  - verification status and investigator reviews.
- **Death notices** are captured by the investigator: URL, publisher, dates, name match, and an optional PDF, image, HTML or text capture up to 5 MB.
- **Correlation** (`assessCase`) is deterministic. Every corroboration, conflict and open question cites the items it rests on. It never states fraud and cannot reject, delay or repudiate a claim.
- **Dossier ZIP** contains `dossier.json` (identity footprint, death verification, digital connections, inconsistencies, corroborations, open questions, suggested requests, source register, searches, checklist, notes, audit, limitations), `captures/` and `README.txt`.
- **Retention:** 90 days in ClaimTrace, with purge by compliance or insurer_admin only. 7 days on the worker, and ClaimTrace deletes the worker copy once results are pulled.

## Not yet built / held
- **SpiderFoot is held.** v4.0 and master pin `cryptography<4`, `pyOpenSSL<22` and `PyPDF2<2`, which have published vulnerabilities. It needs owner sign-off on a maintained fork or an updated, reviewed dependency set.
- **No automated obituary or news search.** Death notices are captured by hand. The SAFLII-only research service is not used for people searches.
- **Names, emails and phones** can be recorded and approved, but no current tool searches them. Maigret is username-only.
- **No AI narrative.** The open questions and summary are rule-based. An AI-written narrative would need a local model (names must not go to cloud AI) and SDK human approval before use.
- **No live search has been demonstrated.** The worker has been tested against a local synthetic site only.

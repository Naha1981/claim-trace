# ClaimTrace Intelligence: automated claimant and deceased OSINT plan

Status: **built; not deployed**. The "As built" section below describes the
current state. Nothing has been run against real people.
It reuses the existing ClaimTrace pieces:
- FindME identity leads (`server/findmeAdapter.ts`, `server/identity.ts`)
- the Forensic Desk evidence/finding review
- the external research worker and its encrypted gateway
- the human-approval SDK

## Repositories checked (GitHub API, 2026-11-29)

| Tool | URL | Licence | Maintenance | Fit |
|---|---|---|---|---|
| Maigret | https://github.com/soxoj/maigret (docs https://maigret.readthedocs.io/) | MIT | Active (release v0.6.7, 2026-11-21) | Good. Username to possible public profiles on about 3,000 sites. Python CLI with JSON output. Can run as an isolated worker. |
| Social Analyzer | https://github.com/qeeqbox/social-analyzer | **AGPL-3.0** | No tagged releases | Conflicted with ClaimTrace's no-AGPL licence gate. **Resolved:** the owner chose to use it as a separate AGPL process (decision 3 below). |
| SpiderFoot | https://github.com/smicallef/spiderfoot (docs https://www.spiderfoot.net/documentation/) | MIT | **Last release v4.0 (2022-04-07), last commit 2023-11-05** | Usable only with a pinned, reviewed set of no-API-key modules. Many modules need paid keys or no longer work. Unmaintained code needs a security review. |

## Proposed flow inside ClaimTrace
1. **Trigger.** A claim reaches an authorised stage, and the purpose and lawful basis are recorded on the claim. Two subject records are created: claimant and deceased.
2. **Identifier selection (local, inside ClaimTrace).**
   - Taken from the submitted documents: full name, aliases, a username or email that was supplied, phone, and relevant dates and places.
   - **SA ID numbers, bank details and medical information are never sent out.**
   - An investigator confirms which identifiers may be searched.
3. **Orchestrator.** Queues jobs on the separate OSINT worker (same pattern as the research service: secured REST, one job at a time on small hosts, encrypted results).
   - **Maigret:** supplied usernames.
   - **Social Analyzer:** username (as built; names are not searched).
   - **SpiderFoot:** email, phone or username, using reviewed modules only (as built; no domains).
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
3. **Social Analyzer:** first skipped (AGPL). **Reversed later on 2026-12-07
   ("it was a mistake — build them"):** build it as a separate AGPL-3.0
   process. See `osint-worker/social-analyzer/NOTICE.md`.
4. **SpiderFoot:** allowed only as limited, pinned, reviewed free modules after
   a security review. The review was done and the tool built with updated
   dependencies (see below).
5. **Hosting:** outside Arena, on an approved host. Never on CI or public runners.

## As built (2026-12-07)
- **Screen:** `/claim-intelligence` ("ClaimTrace Intelligence"), API at `/api/claim-intelligence` (`server/claimIntelligence.ts`).
- **Automatic part:** opening the screen creates a deceased-verification record for every claim in the workspace, with a checklist (death notice, funeral announcement, DHA verification, living-person check). No personal data leaves ClaimTrace and no search runs at this step.
- **Claimant scope:** the claims data has no "referred" status. An investigator therefore records a referral reason before any claimant identifier can be approved.
- **Four-eyes:** the person who approves an identifier must differ from the
  person who added it, and a lawful basis and purpose must be recorded first.
  Approving an identifier submits one job for each tool that supports it:
  - username: Maigret, Social Analyzer and SpiderFoot;
  - e-mail or phone: SpiderFoot;
  - names: never searched automatically.

  If the worker is offline, or a tool is not switched on there, the search is
  recorded as `NOT_SUBMITTED` and can be retried.
- **Tools** run on a separate OSINT worker (`osint-worker/`). See
  `OSINT-WORKER-DEPLOYMENT.md`.
  - **Maigret 0.6.7:** hash-pinned database, reduced to 8,571 reviewed sites.
  - **Social Analyzer 0.45:** separate AGPL process, 823 reviewed sites.
  - **SpiderFoot master 0f815a2:** a hash-pinned source tree and four reviewed
    modules. It works on the first hop only, so it never searches identifiers
    it discovers along the way.
  - All three run with certificate checks forced on.
- **Correlation across tools:** the same profile URL from two tools is
  recorded once and marked "Also found by …". Confidence stays "possible"
  until a person reviews it.
- **Identifier signals:** the phone carrier and a disposable-mail flag are
  stored as separate "identifier signal" items. They describe the identifier,
  not the person. A disposable address only raises a question ("ask for a
  lasting contact address") and is never treated as evidence of wrongdoing.
- **"Could not be checked"** is recorded for each search, along with bot
  checks reported (never bypassed). A missing result on a failed site is
  never read as "not found".
- **Evidence items** record:
  - URL, discovered time and published date (null when unknown);
  - retrieval method and record SHA-256 (capture SHA-256 for uploaded captures);
  - an identity-match explanation;
  - confidence (possible, probable, confirmed, rejected, unverified);
  - verification status and investigator reviews.
- **Death notices** are captured by the investigator: URL, publisher, dates, name match, and an optional PDF, image, HTML or text capture up to 5 MB.
- **Correlation** (`assessCase`) is deterministic. Every corroboration, conflict and open question cites the items it rests on. It never states fraud and cannot reject, delay or repudiate a claim.
- **Dossier ZIP** contains `dossier.json` (identity footprint, identifier signals, death verification, digital connections, inconsistencies, corroborations, open questions, suggested requests, source register, searches, checklist, notes, audit, limitations), `captures/` and `README.txt`.
- **Retention:** 90 days in ClaimTrace, with purge by compliance or insurer_admin only. 7 days on the worker, and ClaimTrace deletes the worker copy once results are pulled.

## Not yet built / open
- **No automated obituary or news search.** Death notices are captured by
  hand. The SAFLII-only research service is not used for people searches.
- **Names and aliases** can be recorded and approved, but no tool searches
  them. This is deliberate: name searches return many namesakes.
- **No AI narrative.** The open questions and summary are rule-based. An
  AI-written narrative would need a local model (names must not go to cloud
  AI) and SDK human approval before use.
- **No search of a real person has been done, and no worker is deployed.**
  What has been run in the build sandbox:
  - local synthetic HTTPS sites;
  - single-site live checks against GitHub's mascot account;
  - an offline phone-carrier lookup.

  Gravatar, Debounce and Keybase were not reachable from the sandbox.
- **soupsieve 4.1.4** (the security fix) needs Python 3.11.5 or newer. Confirm
  it on the worker host with the opt-in tests.

# ClaimTrace: every feature, in plain words

Branch `arena/d4ca1e25-claim-trace`, 14 Dec 2026. Each item says what problem it solves, how ClaimTrace
solves it, and what it does that people are not already doing by hand. **Status** says honestly how far
it goes today. "Live" means it runs on the deployed site with your own data. "Fictional data" means it
works but is only used with made-up data so far. "Not connected" means the code is ready but needs an
outside service or contract.

## Getting in and keeping each insurer separate

1. **Own sign-up and sign-in for each insurer.** *Problem:* insurers can't share one login or see each
   other's work. *How:* each insurer signs up as its own organisation, and the first person becomes its
   administrator. The organisation is read only from the signed-in token, never from the browser.
   *Beyond humans:* every request is checked against the organisation automatically, so nobody has to
   remember to keep files apart. **Status:** live.
2. **Roles and two-step sign-in.** *Problem:* a claims clerk shouldn't approve payouts or read legal
   files. *How:* 14 roles (assessor, investigator, finance, legal, compliance, administrator and others),
   each with a fixed list of what it may do, plus optional authenticator-app codes. *Beyond humans:* the
   rules are applied the same way on every screen and every API call, every time. **Status:** live.
3. **Separate storage per insurer.** *Problem:* one insurer's data must never leak into another's.
   *How:* each organisation gets its own workspace store and its own copy of files. PostgreSQL row-level
   security is ready for the database mode. *Beyond humans:* separation is built into storage, not left
   to good habits. **Status:** live (local storage). Database mode is built but not used on the free plan.

## Bringing claims in

4. **Claim upload (CSV and Excel) and typed-in claims.** *Problem:* claims sit in spreadsheets and
   emails. *How:* upload a file or type one claim. Every row gets a plain result: saved, or skipped and
   why. Duplicates are never added twice. *Beyond humans:* hundreds of rows are checked in seconds, with
   a reason for every skipped line. **Status:** live.
5. **File readers for PDF, Excel, CSV and JSON.** *Problem:* documents arrive in many shapes. *How:*
   ClaimTrace reads the fields it can and says plainly which it could not read. *Beyond humans:* the same
   fields are pulled out the same way every time, and nothing read is silently guessed. **Status:**
   fictional data.
6. **Frozen first copy of every claim (intake snapshot).** *Problem:* later edits can hide what was
   first claimed. *How:* the first version of each claim is kept unchanged with a fingerprint
   (SHA-256). *Beyond humans:* proves what the file said on day one, which a person can't prove from
   memory. **Status:** live.

## Finding leads

7. **Rules engine and risk score.** *Problem:* reviewers can't read every claim closely. *How:*
   built-in rules check things such as a death registered very soon after the policy began, a
   word-of-mouth entry on the death form, an unverified bank account, and repeat certifiers. Each claim
   gets a score with a one-line reason in the queue. *Beyond humans:* every claim is checked against every
   rule, so the busy-day shortcuts people take don't happen. Scores are illustrative, not calibrated.
   **Status:** live.
8. **Claims queue with colour and reasons.** *Problem:* the riskiest claims get lost in the pile.
   *How:* the home page shows figures and the table first, coloured by risk, with the reason beside each
   score. *Beyond humans:* the order is set by the evidence, not by who shouted loudest. **Status:** live.
9. **Cross-claim matching (entity resolution).** *Problem:* the same phone, bank account or address
   shows up on several claims, and nobody notices. *How:* ClaimTrace matches these within the
   insurer's own claims and lists the other claim numbers. *Beyond humans:* compares every claim with
   every other one, which no team does by hand. **Status:** fictional data.
10. **Relationship graph.** *Problem:* links between people, parlours, agents and certifiers are hard to
    see in a table. *How:* an interactive picture of who is linked to whom. *Beyond humans:* shows
    groups and patterns at a glance. **Status:** fictional data.
11. **Address and map checks.** *Problem:* fake or reused addresses. *How:* free geocoding with a
    precision grade (never "verified"). Street View stays off by default with a hard cap. *Beyond
    humans:* gives a consistent grade instead of a guess. **Status:** partial; the full five-check
    version (Task B) is not built yet.
12. **Photo and video checker.** *Problem:* edited or reused pictures. *How:* checks file details and
    signs of editing, and labels the result as a lead, never as a finding. **Status:** fictional data.

## AI helpers (always a person decides)

13. **AI agents (15 specialists).** *Problem:* reviewers need a second pair of eyes on each claim.
    *How:* each agent (document evidence, payouts, intake and others) answers from the rules' findings
    with findings, innocent explanations and the next human step. Every answer carries an approval card;
    agents never send, pay, file or decide. *Beyond humans:* a full structured second opinion in
    seconds, with the innocent explanations written down every time. **Status:** live.
14. **Claims-agents playbooks (new, this PR).** *Problem:* the 11 specialist playbooks you built in
    claims-agents were not connected to the app. *How:* the bridge runs each playbook, unchanged, against
    the insurer's own claim. Every question carries a 60-second signed pass, and the bridge refuses other
    organisations' claims. If the bridge fails, the built-in rules answer and the reply says so. *Beyond
    humans:* the same expert procedure is applied to every claim, and every use is logged with person,
    claim and playbook. **Status:** tested locally; live once the two settings are on Render.
15. **AI room (several bots, one question).** *Problem:* one question needs several specialists' views.
    *How:* pick specialists, ask once, and watch answers stream in with progress chips. Answers are
    labelled "AI draft for human review" or "Rules engine". *Beyond humans:* a group discussion in under
    a minute, written down. **Status:** live.
16. **Your own AI connection.** *Problem:* insurers want their own AI account and model. *How:* set
    four settings on Render. Settings shows the model and its last answer, and has a Test connection
    button. Drafts run only on fictional data and are refused on real data. ID numbers, phone numbers,
    email addresses and bank account numbers are removed first. **Status:** live (needs your key).
17. **Saved skills and teaching notes.** *Problem:* the same questions are asked over and over. *How:*
    ask twice and ClaimTrace offers to save it as a skill. Managers can add style notes per bot.
    **Status:** live.
18. **Register checks with approval (CIPC, HPCSA).** *Problem:* checking public registers is slow.
    *How:* a bot proposes a check, a person approves it, and page changes are detected. Nothing runs
    automatically. **Status:** not connected (clearly labelled practice adapters).

## Evidence and decisions

19. **Evidence vault with originals.** *Problem:* evidence gets edited or lost. *How:* the original file
    is kept with a SHA-256 fingerprint and a chain check, and can be downloaded as it was. *Beyond
    humans:* can prove a file was not changed. **Status:** live.
20. **Audit trail.** *Problem:* "who looked at this, and when?" *How:* every read, decision and AI or
    bridge call is logged with person, time and fingerprint. No chat text is stored in logs. **Status:**
    live.
21. **Human decision records.** *Problem:* decisions without reasons can't be defended. *How:* every
    decision needs a named reviewer and reasons, and is logged. **Status:** live.
22. **Before-payout check.** *Problem:* money leaves before the last checks are done. *How:* one screen
    lists what is still open before payout, and shows the server's own error if a check fails.
    **Status:** live. It still shows a SAMPLE badge; that is a known leftover.
23. **Claim Sources view.** *Problem:* reviewers don't know which sources were checked. *How:* loads
    every source for a claim and names any that failed. **Status:** live. Finance and executive roles
    are still refused here; that is a known leftover.
24. **Evidence annotation.** *Problem:* pointing at the exact part of a document. *How:* draw and note
    on documents in the case workspace. **Status:** fictional data.
25. **Evidence pack for a case.** *Problem:* building a file for legal or recovery takes days. *How:*
    collects findings, evidence and decisions into one pack. **Status:** fictional data.

## Money, recovery and reporting

26. **Savings ledger.** *Problem:* claimed savings that nobody can check. *How:* figures appear only
    when a person records an outcome. Uploaded claims never count. *Beyond humans:* every rand shown can
    be traced to a decision. **Status:** live.
27. **Recovery desk and legal routing.** *Problem:* recoverable money is forgotten. *How:* tracks
    recovery cases and routes them to legal with approval. **Status:** fictional data.
28. **Finance approvals and reconciliation.** *Problem:* payments and claims don't match up. *How:*
    exact duplicate and approved-amount checks on payment registers. **Status:** fictional data.
29. **Manager and investigator dashboards.** *Problem:* managers can't see workload or delays. *How:*
    queues, SLA timers and reports by role. **Status:** live.
30. **Compliance (POPIA consent records, kill switch).** *Problem:* proving lawful use of data. *How:*
    consent and purpose records, plus a kill switch for compliance and administrators. **Status:**
    partial. No legal clearance is claimed.

## Connecting to the insurer

31. **Webhooks and connectors.** *Problem:* claims should flow in from the insurer's system. *How:*
    signed webhooks and connector slots that plug in later without a rebuild. **Status:** not connected
    (no insurer system yet).
32. **Telecom, SIM and bank-account check slots.** *Problem:* living-person and account checks need
    outside providers. *How:* ready slots, honestly labelled. No RICA or SIM data is used. **Status:**
    not connected.
33. **Voice commands and transcription.** *Problem:* hands-free notes. *How:* local speech-to-text with
    the same identifier removal. **Status:** fictional data.
34. **Health, backups and release gates.** *Problem:* knowing the app is up and safe to ship. *How:*
    health page, durable backup mirror, and CI gates for wording, licences, provenance and security.
    **Status:** live.

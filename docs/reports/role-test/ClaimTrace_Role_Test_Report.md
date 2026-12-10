# ClaimTrace role test

End-to-end test as a new insurer and as every role. One report per role user.

_Tested 9 Dec 2026 on a production build of main (commit 53348f1, the same app code as the live site, PR #61), with sign-in turned on and the 14 sample role logins. Real browser (Chromium, 1366 x 900). The live host cannot be reached from the test machine, so three outside services (open map data, news feed, tool connections) were offline; those results are marked "sandbox limit"._


## 1. Summary

16 people were tested: a signed-out visitor, a brand-new insurer that signs up its own organisation and invites a colleague, and all 14 sample roles. Each one opened 59 pages (every menu item, every AI agents tab, Rooms, the hub and the old links) and then did 15 real tasks by clicking, the way an insurer would.

944 page visits in total. No page crashed (0), none stuck on loading, none scrolled sideways on desktop, every page had a title, and no page showed a raw error code. Rooms, the Agent operations hub, the browser agent, Look-back, Case workspace and the evidence vault worked for every role.

Update: all 11 issues below are now fixed and the same test was re-run. See section 6 for the before and after proof.

The problems are about roles, not pages. Four need fixing before insurers test with role logins:

- #1 Claims manager, Senior investigator, Legal and Assessor cannot record a decision in Needs your OK.
- #2 Finance cannot sign off savings or make the board PDF.
- #3 Scheduled checks tells every signed-in person to "Sign in".
- #4 Beneficiary, Broker/agent and NahaLabs support see every claim, the full decision queue, case evidence and can run agent analysis.

| Role user | Verdict | Tasks as expected | Bugs hit |
|---|---|---|---|
| Visitor (signed out) | Good | 15/15 | 0 |
| New insurer (organisation sign-up) | Good, two gaps | 14/15 | 1 |
| Policyholder | Good | 14/15 | 1 |
| Beneficiary | Needs work | 12/15 | 2 |
| Broker or agent | Needs work | 12/15 | 2 |
| Assessor | Needs work | 13/15 | 2 |
| Claims manager | Blocked on its main job | 12/15 | 3 |
| Investigator | Good | 14/15 | 1 |
| Senior investigator | Blocked on its main job | 13/15 | 2 |
| Head of recoveries | Good, one question | 13/15 | 1 |
| Finance | Blocked on its main job | 12/15 | 2 |
| Compliance | Mostly good | 13/15 | 1 |
| Legal | Blocked on its main job | 13/15 | 2 |
| Executive | Mostly good | 13/15 | 1 |
| Insurer admin | Mostly good | 13/15 | 1 |
| NahaLabs support | Needs work | 12/15 | 2 |

![Claims manager refused after ticking all five checks and writing a reason ("RBAC Denied").](images/claims-manager-decision-blocked.jpg)
_Claims manager refused after ticking all five checks and writing a reason ("RBAC Denied")._


## 2. How the test was run

- Sign-in: the 14 roles used Settings > Sign in as a sample role (password Sample#2026). The new insurer used Sign in > Organisation account > Sign up, then Settings > Add user, then logged out and back in as the invited user.
- Pages: all 44 menu entries plus /hub, /agent-operations, /rooms/ct-10482, the six AI agents tabs, Document intelligence, Annotate, Map check and the three research pages. For each: title, alerts, raw codes, sign-in prompts, refusals, script errors, failed server calls, sideways scroll and load time.
- Tasks: the 15 tasks in each role table below, done by clicking real buttons.
- Every result is saved in docs/reports/role-test/data (one file per role). Nothing was submitted outside the app; all data is fictional.


## 3. Issues found (with exact steps)

| # | Level | Issue | Who |
|---|---|---|---|
| 1 | P1 | Claims manager, Senior investigator, Legal and Assessor cannot record a decision in Needs your OK | Claims manager, Senior investigator, Legal, Assessor |
| 2 | P1 | Finance cannot sign off savings or make the board PDF | Finance (and Claims manager) |
| 3 | P1 | Scheduled checks tells every signed-in person to "Sign in" | All 14 roles and the new insurer |
| 4 | P1 | Beneficiary, Broker/agent and NahaLabs support see every claim, the full decision queue, case evidence and can run agent analysis | Beneficiary, Broker or agent, NahaLabs support |
| 5 | P2 | Decision buttons show for roles that may not decide; the "no" comes only after the work | Beneficiary, Broker or agent, Finance, Compliance, Executive, Insurer admin, NahaLabs support |
| 6 | P2 | Address check refuses some roles only after "Verify address" | Head of recoveries, Finance, Compliance, Legal, Executive, Insurer admin, NahaLabs support, Policyholder, new insurer admin |
| 7 | P2 | A real organisation workspace is still labelled "Sample data - fictional" | New insurer and its invited users |
| 8 | P3 | Needs your OK shows a US-style date | All roles that can see the queue |
| 9 | P3 | Evidence vault: background error for visitors | Visitor |
| 10 | P3 | Look-back sample buttons are hard for screen readers | Everyone |
| 11 | P3 | Scheduled checks page does not follow the new page layout | Everyone |


#### 1. [P1] Claims manager, Senior investigator, Legal and Assessor cannot record a decision in Needs your OK

- Who: Claims manager, Senior investigator, Legal, Assessor
- Steps: Sign in as a sample role > Claims manager > Home > "Review what needs you" > SYN-CLM-004 > tick the 5 inspection boxes > type a reason > "Record: keep investigating". Red text: "RBAC Denied: Current role is not authorised to record binding case decisions."
- Why: The server translates the 14 role logins to 5 older internal roles. Seven roles have no translation and fall back to the weakest one (Finance / CFO), which may not decide. Only Investigator and Head of recoveries get through.
- Fix: Add the missing translations (Claims manager, Senior investigator, Assessor to the investigator desk; Legal to Legal / Recoveries) and replace the message with plain words.


#### 2. [P1] Finance cannot sign off savings or make the board PDF

- Who: Finance (and Claims manager)
- Steps: Sign in as a sample role > Finance > Value & Reports > Finance sign-off > Ledger tab. The "Finance sign-off" buttons are greyed out and the page says "Sign in as a manager or finance user to sign off." On the Board pack tab, "Generate board PDF and Finance statement" asks to sign in at /tenant.
- Why: This page still uses the older sample sign-in at Help > Sample sign-in (/tenant), not the 14 role logins.
- Fix: Let the page accept the role login (Finance and Claims manager may sign off). Workaround for a demo today: Help > Sample sign-in > Finance account.


#### 3. [P1] Scheduled checks tells every signed-in person to "Sign in"

- Who: All 14 roles and the new insurer
- Steps: Sign in as any role > AI agents > Scheduled checks. The page says "Sign in to see and run scheduled checks." and lists no jobs.
- Why: The page does not send the sign-in token with its request. The server answers correctly when the token is sent (tested).
- Fix: Send the sign-in token from the page (one-line change).

![Signed in as Claims manager, Scheduled checks still says "Sign in to see and run scheduled checks."](images/scheduled-checks-sign-in.jpg)
_Signed in as Claims manager, Scheduled checks still says "Sign in to see and run scheduled checks."_


#### 4. [P1] Beneficiary, Broker/agent and NahaLabs support see every claim, the full decision queue, case evidence and can run agent analysis

- Who: Beneficiary, Broker or agent, NahaLabs support
- Steps: Sign in as Beneficiary > Home > Needs your OK: all 10 claims with evidence, bank check and "What could explain it innocently". Claims queue and Case workspace (10 tabs) also open. Claims > SYN-CLM-001 > Agent > "Run Agent Analysis" runs.
- Why: The screens are not filtered by role on the sample book. The role matrix says these roles see only their own claims (support: nothing).
- Fix: Fictional data only today, but this must be closed before any real insurer data. Hide claim lists and evidence for these roles, or show only their own claims.

![Beneficiary sees the full decision queue with evidence and the decision buttons.](images/beneficiary-sees-decision-queue.jpg)
_Beneficiary sees the full decision queue with evidence and the decision buttons._


#### 5. [P2] Decision buttons show for roles that may not decide; the "no" comes only after the work

- Who: Beneficiary, Broker or agent, Finance, Compliance, Executive, Insurer admin, NahaLabs support
- Steps: Same steps as the first issue. The person ticks 5 boxes and writes a reason before being refused.
- Why: The page does not check the role before showing the buttons. The panel also says "Current sample view: Head of Forensics" for every role.
- Fix: Show "Your role can view this claim but not decide" instead of the buttons, and show the real role.


#### 6. [P2] Address check refuses some roles only after "Verify address"

- Who: Head of recoveries, Finance, Compliance, Legal, Executive, Insurer admin, NahaLabs support, Policyholder, new insurer admin
- Steps: Sign in as Legal > Investigate > Address check > "Use a sample address" > "Verify address". Message: "Your role cannot use address verification."
- Why: Matches the role matrix (only roles that upload documents or raise indicators may run it). The message is friendly, but late.
- Fix: Say so before the click. Product question: should Legal and Head of recoveries be allowed?


#### 7. [P2] A real organisation workspace is still labelled "Sample data - fictional"

- Who: New insurer and its invited users
- Steps: Sign up a new organisation > Home. Header pill says "Sample data - fictional"; the green card says "Sample figures".
- Why: The label is fixed in the header.
- Fix: Show "Your organisation" (or the organisation name) when the user is in a real tenant.


#### 8. [P3] Needs your OK shows a US-style date

- Who: All roles that can see the queue
- Steps: Needs your OK > any claim > Timeline: "Submitted 11/24/2026".
- Why: Date not passed through the app date format.
- Fix: Show "24 Nov 2026".


#### 9. [P3] Evidence vault: background error for visitors

- Who: Visitor
- Steps: Signed out > Compliance > Evidence vault > "Run Tamper Check". Screen correctly shows "All 6 of 6 records intact", but the browser logs an unhandled "Sign in to do this" error.
- Why: The server re-check needs sign-in; the page does not catch the refusal.
- Fix: Catch it and keep the local result.


#### 10. [P3] Look-back sample buttons are hard for screen readers

- Who: Everyone
- Steps: Look-back > "Load sample file" and "Load synthetic six-month book" sit inside text labels, so assistive tech reads the whole label as the button name.
- Why: Markup.
- Fix: Move the buttons out of the label elements.


#### 11. [P3] Scheduled checks page does not follow the new page layout

- Who: Everyone
- Steps: AI agents > Scheduled checks: long paragraph, own title style, no single main button.
- Why: Not yet restyled.
- Fix: Apply the standard page header.

Levels: P1 = fix before insurers test with role logins. P2 = fix soon, confusing. P3 = polish.


### Sandbox limits (re-check on the live site)

- Address check: the open map service (OpenStreetMap Nominatim) is not reachable from the test machine, so every allowed role got the friendly "data gap" message instead of a map. Re-check on the live site.
- Executive board: the regulatory news feed needs the internet (server answered 502 in the test machine). Nothing broke on screen. Re-check on the live site.
- Connected accounts and Agent connections: the tool-connection service key is not set in the test machine (server answered 400). Nothing broke on screen.
- Settings: the page quietly asks two admin-only addresses (/api/v1/auth/me, /api/admin/owner/overview) and is refused for role logins. Nothing shows on screen.


### Checked and working as designed (not bugs)

- Compliance > POPIA & audit trail shows "Cross-insurer matching - locked / LOCKED - NOT AUTHORISED" for every role. This is the switched-off cross-insurer feature, as intended.
- /hub and /agent-operations open the Agent operations hub (/ai-agents/hub), as intended.
- Policyholder and a brand-new organisation see empty queues ("Nothing waiting", "No sample cases"). Correct: they have no claims.
- Rooms are separate per organisation: a new organisation sees only the fictional starter messages, never another organisation's messages.


## 4. Report for each role user


### 4.1 Visitor (signed out)

- Role: Anyone on the public sample site. Should look around freely; anything that saves needs sign-in.
- Signed in as: Not signed in.
- Verdict: Good. Everything a visitor should do works, and everything that saves asks politely for sign-in. No raw codes, no red banners on load.

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. No page problems.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Blocked (correct) | Friendly message: "Sign in to do this. You can still look around the sample." |
| Claims > open claim > Agent > "Run Agent Analysis" | Blocked (correct) | Friendly sign-in message. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Pass (sandbox limit) | Friendly "data gap" message; map service offline in the test machine. No sign-in error, no raw code. |
| Evidence vault > "Run Tamper Check" | Pass (background error) | "All 6 of 6 records intact"; unhandled sign-in error in the browser log. |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Buttons greyed out; "Sign in as a manager or finance user to sign off." |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | Blocked (correct) | "Sign in to see and run scheduled checks." |
| Settings > account and team | Pass | Sign-in card shown. |

Issues for this role: #9 Evidence vault: background error for visitors; #8 Needs your OK shows a US-style date; #10 Look-back sample buttons are hard for screen readers.


### 4.2 New insurer (organisation sign-up)

- Role: An insurer creating its own organisation. Becomes Insurer admin, starts empty, invites its team.
- Signed in as: Organisation "Ubuntu Life (pilot)", admin admin.1796844561680@pilot-insurer.test; invited Claims manager cm.1796844565952@pilot-insurer.test.
- Verdict: Good, two gaps. Sign-up, the welcome checklist, inviting a Claims manager and that person logging in all work. The workspace starts empty and private. Gaps: the header still says "Sample data - fictional", and Scheduled checks asks the admin to sign in.

| Set-up step | Result | What happened |
|---|---|---|
| Sign up: create organisation "Ubuntu Life (pilot)" | Pass | Account admin.1796844561680@pilot-insurer.test created, landed on /. |
| Home after sign-up: first-run checklist | Pass | Welcome card: "Welcome. Your workspace is ready." with Load your claims and Add your team. |
| Settings: invite a Claims manager | Pass | cm.1796844565952@pilot-insurer.test added as Claims manager. |
| Invited Claims manager logs in to the organisation | Pass | Landed on /. |

![New organisation Home: private, empty workspace with the welcome checklist. Header still says "Sample data - fictional".](images/new-insurer-home.jpg)
_New organisation Home: private, empty workspace with the welcome checklist. Header still says "Sample data - fictional"._

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Empty (correct) | Nothing waiting for this user. |
| Claims > open claim > Agent > "Run Agent Analysis" | Empty (correct) | New organisation has no claims yet. |
| Investigate > Case workspace > all 10 tabs | Empty (correct) | No cases for this user. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 0 of 0 records intact" (new, empty vault). |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Empty (correct) | No recovery cases in a new organisation. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Signed in as Insurer admin; "Add user" works (Claims manager invited, then logged in). |

Invited Claims manager (organisation login): opened 10 key pages, all with titles and no errors; the workspace is empty, as expected for a new organisation. Room message and reply: Pass.

Issues for this role: #3 Scheduled checks tells every signed-in person to "Sign in"; #7 A real organisation workspace is still labelled "Sample data - fictional".


### 4.3 Policyholder

- Role: Sees their own policy and claim only.
- Signed in as: policyholder@sample.claimtrace.test (password Sample#2026).
- Verdict: Good. Sees no claim queues or cases, as intended. Rooms, the AI hub and the browser agent demo work. Only issue is the shared Scheduled checks bug.

Pages: 59 opened. Average load 1.5 s, slowest 1.7 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Empty (correct) | Nothing waiting for this user. |
| Claims > open claim > Agent > "Run Agent Analysis" | Empty (correct) | No claims listed for this role. |
| Investigate > Case workspace > all 10 tabs | Empty (correct) | No cases for this user. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #3 Scheduled checks tells every signed-in person to "Sign in".


### 4.4 Beneficiary

- Role: Submits a claim and uploads documents. Limited view of evidence on their own claim. No risk indicators.
- Signed in as: beneficiary@sample.claimtrace.test (password Sample#2026).
- Verdict: Needs work. Sees the whole sample claim book, the decision queue with evidence and can run agent analysis. The role matrix says own claims only. Decision is refused, but only after the work.

Pages: 59 opened. Average load 1.5 s, slowest 1.7 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Blocked (correct, poor message) | Refused only after the work, with "RBAC Denied..." wording. |
| Claims > open claim > Agent > "Run Agent Analysis" | Allowed (should not be) | Analysis ran: 2 human-gated proposals queued. Role should not see risk indicators. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Pass (sandbox limit) | Friendly "data gap" message; map service offline in the test machine. No sign-in error, no raw code. |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #4 Beneficiary, Broker/agent and NahaLabs support see every claim, the full decision queue, case evidence and can run agent analysis; #5 Decision buttons show for roles that may not decide; the "no" comes only after the work; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.5 Broker or agent

- Role: Submits claims for clients and uploads documents. Limited evidence, own claims only. No risk indicators.
- Signed in as: agent@sample.claimtrace.test (password Sample#2026).
- Verdict: Needs work. Same as Beneficiary: sees every claim and the evidence, and can run agent analysis. Should be own claims only.

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Blocked (correct, poor message) | Refused only after the work, with "RBAC Denied..." wording. |
| Claims > open claim > Agent > "Run Agent Analysis" | Allowed (should not be) | Analysis ran: 2 human-gated proposals queued. Role should not see risk indicators. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Pass (sandbox limit) | Friendly "data gap" message; map service offline in the test machine. No sign-in error, no raw code. |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #4 Beneficiary, Broker/agent and NahaLabs support see every claim, the full decision queue, case evidence and can run agent analysis; #5 Decision buttons show for roles that may not decide; the "no" comes only after the work; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.6 Assessor

- Role: Works assigned claims: sees indicators and evidence, can hold, request documents and escalate.
- Signed in as: assessor@sample.claimtrace.test (password Sample#2026).
- Verdict: Needs work. Can see and work claims, run the agent and the address check. Cannot record "keep investigating" or escalate in Needs your OK, although the role matrix lets an assessor hold and escalate.

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | FAIL (bug) | Refused: "RBAC Denied: Current role is not authorised to record binding case decisions." This role should be able to decide. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Pass (sandbox limit) | Friendly "data gap" message; map service offline in the test machine. No sign-in error, no raw code. |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #1 Claims manager, Senior investigator, Legal and Assessor cannot record a decision in Needs your OK; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.7 Claims manager

- Role: Runs the claims desk. Approves holds, may reduce or decline (with a second person), sees the savings ledger.
- Signed in as: claims.manager@sample.claimtrace.test (password Sample#2026).
- Verdict: Blocked on its main job. Everything opens, but the two jobs that matter most fail: recording a decision in Needs your OK ("RBAC Denied") and Finance sign-off (greyed out).

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | FAIL (bug) | Refused: "RBAC Denied: Current role is not authorised to record binding case decisions." This role should be able to decide. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Pass (sandbox limit) | Friendly "data gap" message; map service offline in the test machine. No sign-in error, no raw code. |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | FAIL (bug) | Buttons stay greyed out; page asks for the separate /tenant sign-in. |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #1 Claims manager, Senior investigator, Legal and Assessor cannot record a decision in Needs your OK; #2 Finance cannot sign off savings or make the board PDF; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.8 Investigator

- Role: Works assigned cases: indicators, evidence, request documents, escalate, refer to SAPS.
- Signed in as: investigator@sample.claimtrace.test (password Sample#2026).
- Verdict: Good. The strongest role today: decisions record, the agent runs, all 10 case tabs, rooms, address check and vault work. Only the shared Scheduled checks bug.

Pages: 59 opened. Average load 1.5 s, slowest 1.7 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Pass | Decision recorded. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Pass (sandbox limit) | Friendly "data gap" message; map service offline in the test machine. No sign-in error, no raw code. |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.9 Senior investigator

- Role: Like Investigator, and approves serious investigations.
- Signed in as: senior.investigator@sample.claimtrace.test (password Sample#2026).
- Verdict: Blocked on its main job. Works like Investigator except it cannot record a decision ("RBAC Denied").

Pages: 59 opened. Average load 1.5 s, slowest 1.7 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | FAIL (bug) | Refused: "RBAC Denied: Current role is not authorised to record binding case decisions." This role should be able to decide. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Pass (sandbox limit) | Friendly "data gap" message; map service offline in the test machine. No sign-in error, no raw code. |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #1 Claims manager, Senior investigator, Legal and Assessor cannot record a decision in Needs your OK; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.10 Head of recoveries

- Role: Owns recovery: recommends and approves the route, records and reconciles payments, write-offs.
- Signed in as: head.of.recoveries@sample.claimtrace.test (password Sample#2026).
- Verdict: Good, one question. Recovery desk, rooms and decisions work. Decision recording is allowed although the role matrix gives this role no claim-decision right. The address check is refused.

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Allowed (wider than role matrix) | Decision recorded. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #3 Scheduled checks tells every signed-in person to "Sign in"; #6 Address check refuses some roles only after "Verify address"; #8 Needs your OK shows a US-style date.


### 4.11 Finance

- Role: Confirms savings (Finance sign-off), records and reconciles recovery payments. Ledger, not full evidence.
- Signed in as: finance@sample.claimtrace.test (password Sample#2026).
- Verdict: Blocked on its main job. Cannot do Finance sign-off or make the board PDF with the role login (page wants the older /tenant sign-in). Address check refused (correct by role rules).

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Blocked (correct, poor message) | Refused only after the work, with "RBAC Denied..." wording. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | FAIL (bug) | Buttons stay greyed out; page asks for the separate /tenant sign-in. |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #2 Finance cannot sign off savings or make the board PDF; #5 Decision buttons show for roles that may not decide; the "no" comes only after the work; #6 Address check refuses some roles only after "Verify address"; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.12 Compliance

- Role: Audit trail, consent and controls. Model thresholds and the kill switch. Full evidence view.
- Signed in as: compliance@sample.claimtrace.test (password Sample#2026).
- Verdict: Mostly good. Audit trail, vault, consent and rooms work. Decision and address check refused (both match the role rules); the decision refusal uses jargon.

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Blocked (correct, poor message) | Refused only after the work, with "RBAC Denied..." wording. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #5 Decision buttons show for roles that may not decide; the "no" comes only after the work; #6 Address check refuses some roles only after "Verify address"; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.13 Legal

- Role: Adverse actions: may reduce or decline, approve recovery routes, write off, refer to SAPS.
- Signed in as: legal@sample.claimtrace.test (password Sample#2026).
- Verdict: Blocked on its main job. Cannot record a decision ("RBAC Denied"), although Legal may reduce or decline under the role matrix. Address check refused.

Pages: 59 opened. Average load 1.5 s, slowest 1.6 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | FAIL (bug) | Refused: "RBAC Denied: Current role is not authorised to record binding case decisions." This role should be able to decide. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #1 Claims manager, Senior investigator, Legal and Assessor cannot record a decision in Needs your OK; #6 Address check refuses some roles only after "Verify address"; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.14 Executive

- Role: Summary value figures only. No raw evidence, no decisions.
- Signed in as: executive@sample.claimtrace.test (password Sample#2026).
- Verdict: Mostly good. Value pages open. Decision and address check refused (correct). Sees the full decision queue evidence, wider than "summary only".

Pages: 59 opened. Average load 1.5 s, slowest 1.5 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Blocked (correct, poor message) | Refused only after the work, with "RBAC Denied..." wording. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #5 Decision buttons show for roles that may not decide; the "no" comes only after the work; #6 Address check refuses some roles only after "Verify address"; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.15 Insurer admin

- Role: Manages users and integrations, kill switch. No claim decisions.
- Signed in as: insurer.admin@sample.claimtrace.test (password Sample#2026).
- Verdict: Mostly good. All pages open. Decision and address check refused (correct). User management is on the organisation account, not this sample login (explained on screen).

Pages: 59 opened. Average load 1.5 s, slowest 1.5 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Blocked (correct, poor message) | Refused only after the work, with "RBAC Denied..." wording. |
| Claims > open claim > Agent > "Run Agent Analysis" | Pass | Analysis ran on SYN-CLM-001: 2 proposals queued for a person. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #5 Decision buttons show for roles that may not decide; the "no" comes only after the work; #6 Address check refuses some roles only after "Verify address"; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


### 4.16 NahaLabs support

- Role: Vendor support. No evidence access at all.
- Signed in as: nahalabs.support@sample.claimtrace.test (password Sample#2026).
- Verdict: Needs work. Vendor support should see no evidence, but sees the full claim book, decision queue evidence and can run agent analysis.

Pages: 59 opened. Average load 1.5 s, slowest 1.5 s. Page problems: /ops: asks a signed-in user to sign in.

| Task (clicks) | Result | What happened |
|---|---|---|
| Home > "Review what needs you" | Pass | Home loads with the green money card; the button opens Needs your OK. |
| Look-back > "Load synthetic six-month book" | Pass | Ranked review shown: 10 High, 91 Medium, 137 Low. |
| Needs your OK > tick 5 checks > "Record: keep investigating" | Blocked (correct, poor message) | Refused only after the work, with "RBAC Denied..." wording. |
| Claims > open claim > Agent > "Run Agent Analysis" | Allowed (should not be) | Analysis ran: 2 human-gated proposals queued. Role should not see risk indicators. |
| Investigate > Case workspace > all 10 tabs | Pass | 10 tabs opened. All rendered. |
| Investigation room CT-10482 > send "@fraud ..." | Pass | Own message shown: yes. Fraud Bot reply: yes. |
| Room > "Approve recommendation" > "Yes, record it" | Pass | Approval message posted with the user name. |
| Agent operations hub: 4 counters | Pass | 4/4 counters. Approve buttons: 0. Says nothing is waiting. |
| Browser agent > "Run step" 1 and 2 | Pass | Step 1 -> Page opened; Run step 2; Submit step shows "never submits": yes |
| Address check > sample address > "Verify address" | Blocked (by role rules) | Message after the click: "Your role cannot use address verification." |
| Evidence vault > "Run Tamper Check" | Pass | "All 6 of 6 records intact". |
| Finance sign-off > Ledger > "Finance sign-off" | Blocked (correct) | Greyed out for this role (message asks for a manager or finance user). |
| Recovery desk > open SYN-RC-001 | Pass | Case opened, 6 tabs. |
| AI agents > Scheduled checks | FAIL (bug) | Signed in, but told "Sign in to see and run scheduled checks." No jobs listed. |
| Settings > account and team | Pass | Shows the role and explains that users and MFA belong to an organisation account. |

Issues for this role: #4 Beneficiary, Broker/agent and NahaLabs support see every claim, the full decision queue, case evidence and can run agent analysis; #5 Decision buttons show for roles that may not decide; the "no" comes only after the work; #6 Address check refuses some roles only after "Verify address"; #3 Scheduled checks tells every signed-in person to "Sign in"; #8 Needs your OK shows a US-style date.


## 5. Fix plan

| Order | Fix | Size | Issues |
|---|---|---|---|
| 1 | Translate every role login to the right internal role; plain-words refusal message | Small (server, 1 file) | #1, part of #5 |
| 2 | Scheduled checks: send the sign-in token | Tiny (1 line) | #3 |
| 3 | Finance sign-off and board PDF: accept the role login for Finance and Claims manager | Small to medium | #2 |
| 4 | Hide claim lists, evidence and agent analysis from Beneficiary, Broker/agent and NahaLabs support | Medium | #4 |
| 5 | Show "view only" instead of decision buttons; show the real role in the decision panel | Small | #5 |
| 6 | Address check: tell refused roles before the click | Small | #6 |
| 7 | Real organisation label in the header; date format; vault error; label markup; Scheduled checks layout | Small each | #7 to #11 |

After the fixes: re-run this same test (the script and data are in docs/reports/role-test) and re-check the sandbox-limited items on the live site.


## 6. After the fixes: re-run

All 11 issues were fixed on one branch, then the same test was run again against a fresh production build with sign-in on: the visitor, the new insurer (sign-up, invite, invited user) and all 14 roles, 59 pages each. The test script also gained four checks: it now clicks Finance sign-off and the board PDF on the Ledger and Board pack tabs, opens Scheduled checks, and records a refusal that is shown before the click as a correct block.

944 page visits: 0 problems. No crash, no stuck loading, no sideways scroll, no script error, every page has a title, and no signed-in role is asked to sign in.


### Issue by issue

| # | Issue | After the fix (from the re-run) |
|---|---|---|
| 1 | Needs your OK refuses Claims manager, Senior investigator, Legal, Assessor | Claims manager: "Decision recorded in this sample workspace" with a receipt number. Senior investigator, Legal, Investigator and Head of recoveries record too. Assessor records "keep investigating" and escalation; clearing stays with the deciding roles. |
| 2 | Finance and Claims manager cannot sign off or make the board PDF | Finance: Ledger buttons: Finance sign-off V6, Export CSV.  Clicked "Finance sign-off V6": signed. Board PDF: Board PDF made by the server, 6113 bytes. The Finance statement is below. Finance validates exposure before it |
| 3 | Scheduled checks tells signed-in roles to sign in | Claims manager: 9 jobs listed with "Run now". Roles outside the role matrix get "Your role cannot view the scheduler." |
| 4 | Beneficiary, Broker and Support see every claim and can run agent analysis | Beneficiary: Needs your OK empty, Claims list empty, Case workspace has no cases. The server now returns no claim book to these roles and refuses agent analysis (403). |
| 5 | Decision buttons show for roles that may not decide; panel says "Head of Forensics" | Finance: Up front: "View only. As Finance you can read this claim and its evidence, but a claims manager, investigator or legal reviewer records the decision." No decision buttons The panel names the signed-in role. |
| 6 | Address check refuses only after the click | Finance: Up front: "The address check is for claims and investigation roles. As Finance you can read results but not run a check." Verify button disabled. |
| 7 | Real organisation labelled "Sample data - fictional" | New organisation header now reads "Pilot - private"; the footer and money card drop "Sample". Sample logins keep "Sample data - fictional". |
| 8 | Date shown as 11/24/2026 | Needs your OK shows "Submitted 24 Nov 2026"; decision history and Scheduled checks use "24 Nov 2026, 09:23". |
| 9 | Visitor vault check throws an uncaught error | Visitor clicks Run Tamper Check: the page shows "Sign in to do this. You can still look around the sample." and the chain status stays visible. No script error in the browser log. |
| 10 | Look-back buttons inside labels | Buttons now sit in labelled groups with a description; the same buttons and text, so nothing moved for users. |
| 11 | Scheduled checks used the old layout | Rebuilt with the app cards, pills and buttons; one page title from the shell; dates in the plain format. |


### Tasks as expected, before and after

| Role user | Before | After |
|---|---|---|
| Visitor (signed out) | 15/15 | 15/15 |
| New insurer (organisation sign-up) | 14/15 | 15/15 |
| Policyholder | 14/15 | 15/15 |
| Beneficiary | 12/15 | 15/15 |
| Broker or agent | 12/15 | 15/15 |
| Assessor | 13/15 | 15/15 |
| Claims manager | 12/15 | 15/15 |
| Investigator | 14/15 | 15/15 |
| Senior investigator | 13/15 | 15/15 |
| Head of recoveries | 13/15 | 15/15 |
| Finance | 12/15 | 15/15 |
| Compliance | 13/15 | 15/15 |
| Legal | 13/15 | 15/15 |
| Executive | 13/15 | 15/15 |
| Insurer admin | 13/15 | 15/15 |
| NahaLabs support | 12/15 | 15/15 |

"As expected" means the task worked, or the role was correctly kept out with a plain message, or the list was correctly empty for that role.


### Also changed

- Executive works from summaries: Run Agent Analysis is greyed out with a note, and the server refuses it.
- Finance sign-off desk accepts the main role login; the older /tenant sign-in still works. A real organisation gets its own empty ledger, never the sample one.
- New automated tests: server/roleTestFixes.test.ts (desk sign-off over HTTP, role lists match the server role matrix) and src/lib/auth/roleAccess.test.ts.


### Still open (not part of the 11)

- Room approval is possible for the signed-out visitor (fictional room; needs a product decision).
- Sample-role Settings still call two organisation-only endpoints in the background (silent 401s, nothing shown to the user).
- Sandbox limits: open map data, news feed and tool connections must be re-checked on the live site.

![After: Claims manager records a decision in Needs your OK.](images/after-claims-manager-decision.png)
_After: Claims manager records a decision in Needs your OK._

![After: Finance signs off on the Ledger tab with the role login.](images/after-finance-signoff.png)
_After: Finance signs off on the Ledger tab with the role login._

![After: Scheduled checks for a signed-in Claims manager, in the app layout.](images/after-ops.png)
_After: Scheduled checks for a signed-in Claims manager, in the app layout._


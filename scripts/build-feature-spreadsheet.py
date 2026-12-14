"""Builds docs/delivery/ClaimTrace-features.xlsx: every ClaimTrace feature, the problem it fixes, what it
does that human teams are not doing today, how it solves the problem, and how far it goes today.
Sources: src/navigation.ts (menu), src/components/ScreenGuide.tsx and each screen's own text, and the
server code. Run: python3 scripts/build-feature-spreadsheet.py (needs openpyxl)."""
from collections import Counter
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

LIVE = 'Live'
OWN = 'Live with your own file'
PRACTICE = 'Works on practice data'
NOTCONN = 'Ready, not connected'
NEW = 'Built, not deployed yet'

STATUS_KEY = [
    (LIVE, 'Works in the app with your organisation\'s own claims.'),
    (OWN, 'Works when you upload your own file (CSV or Excel).'),
    (PRACTICE, 'Works, but on built-in fictional data. Not yet fed by your own claims.'),
    (NOTCONN, 'Built and labelled honestly, but needs an outside provider, contract or approval first.'),
    (NEW, 'Built and tested on PR #90. Reaches the live site when PR #90 is merged and deployed.'),
]

# (area, feature, where in the app, problem it fixes, what it does that human teams are not doing today,
#  how it solves the problem, status)
F = [
 # Getting in and keeping insurers apart
 ('Getting in and keeping insurers apart', 'Insurer sign-up and sign-in', 'Sign in',
  'Each insurer needs its own private account. Shared logins mix up data and nobody knows who did what.',
  'Checks every single request against the right insurer automatically, so nobody has to remember to keep files apart.',
  'Sign-up creates the insurer\'s organisation and its first administrator. The organisation is read only from the signed-in token, never from the browser.',
  LIVE),
 ('Getting in and keeping insurers apart', 'Roles and permissions (14 roles)', 'Every screen',
  'A clerk should not approve payouts and finance should not read legal files.',
  'Applies the same rules on every screen and every request, every time, with no exceptions on a busy day.',
  'Each role (assessor, investigator, finance, legal, compliance, executive, administrator and others) has a fixed list of what it may see and do.',
  LIVE),
 ('Getting in and keeping insurers apart', 'Two-step sign-in (authenticator code)', 'Settings',
  'A stolen password is enough to get into most systems.',
  'Asks for a 6-digit code from the person\'s phone on every sign-in, without extra staff.',
  'Each person can turn on a time-based authenticator code; sign-in then needs both the password and the code.',
  LIVE),
 ('Getting in and keeping insurers apart', 'Team members and roles', 'Settings',
  'Administrators need to add colleagues and give each the right access.',
  'Keeps a record of who added whom and with which role.',
  'The insurer administrator adds users and sets their role; every change is logged.',
  LIVE),
 ('Getting in and keeping insurers apart', 'Separate storage per insurer', 'Behind the scenes',
  'One insurer\'s claims must never be seen by another.',
  'Separation is built into storage, so it does not depend on people being careful.',
  'Each organisation gets its own workspace store and its own copy of files. Database row-level security is ready for the database mode.',
  LIVE),
 ('Getting in and keeping insurers apart', 'Platform owner page', 'Platform owner',
  'The platform operator needs to run the service without opening insurers\' claims.',
  'Gives the operator an overview while keeping claim data out of reach.',
  'A page only the platform owner can open, separate from every insurer workspace.',
  LIVE),
 ('Getting in and keeping insurers apart', 'Practice sign-in journey', 'Sample sign-in',
  'New staff and testers need to see how sign-in, codes and roles behave before using real accounts.',
  'Lets anyone try the full journey safely, including being blocked by their role.',
  'Fictional accounts on a practice organisation, with real authenticator codes, role blocks and separation between organisations.',
  PRACTICE),

 # Bringing claims in
 ('Bringing claims in', 'Claim intake: upload, type in, APIs and webhooks', 'Intake',
  'Claims arrive in spreadsheets, emails and other systems, and get typed in again by hand.',
  'Checks hundreds of rows in seconds and gives a reason for every row it skips. Never adds the same claim twice.',
  'Upload a CSV or Excel file or type one claim. Every row gets a plain result: saved, or skipped and why. Signed webhooks and APIs feed the same path.',
  LIVE),
 ('Bringing claims in', 'Claimant portal', 'Claimant portal',
  'Grieving families have to visit branches and fill in paper forms, which is slow and error-prone.',
  'Lets a family lodge a funeral claim online in about 10 minutes, at any time, and stop and come back.',
  'A step-by-step form with a one-time code. The family ticks which checks they agree to, and each document is sealed the moment it arrives so nobody can change it later.',
  PRACTICE),
 ('Bringing claims in', 'Intake snapshot (frozen first copy)', 'Intake snapshot',
  'Later edits can hide what was first claimed, and nobody can show what the file said on day one.',
  'Keeps an unchangeable first copy of every claim with a fingerprint, which no person can do from memory.',
  'The moment a claim lands, its fields are frozen with where each came from and how confident the reading was. Changes later need a reason.',
  LIVE),
 ('Bringing claims in', 'Close and reconcile', 'Close & reconcile',
  'At settlement nobody compares what was paid against what was first claimed.',
  'Compares every settled claim with its frozen first copy and lists each difference.',
  'Puts the intake snapshot beside the settlement record, shows each difference, and exports an evidence pack. Each claim is counted once.',
  LIVE),
 ('Bringing claims in', 'Look-back scan (paid claims)', 'Look-back scan',
  'Money already paid out wrongly is rarely looked for again.',
  'Re-checks a whole file of paid claims at once, which teams have no time to do.',
  'Upload a CSV of paid claims; each lead opens to the rows behind it. Leads are not findings.',
  OWN),
 ('Bringing claims in', 'Six-month check', 'Six-month check',
  'Patterns across many paid claims (same people, same parlour, same dates) are invisible one claim at a time.',
  'Looks across six months of claims together instead of one file at a time.',
  'Scans six months of paid claims for patterns across claims. Every result is a lead for a person to check.',
  OWN),
 ('Bringing claims in', 'Six-month audit', 'Six-month audit',
  'Large paid-claims files are too big to review by hand.',
  'Works through a big file in chunks and checks across the chunk edges, so nothing falls between batches.',
  'Lists candidates by class as exposure, not savings. Values stay at zero until a person checks them and finance signs twice.',
  PRACTICE),
 ('Bringing claims in', 'Document intelligence', 'Document intelligence',
  'Reading claim PDFs and forms takes hours per file.',
  'Pulls the same fields out of every document the same way, and says which it could not read.',
  'Reads PDF, Excel, CSV and JSON documents into claim fields, with a person reviewing the result.',
  PRACTICE),
 ('Bringing claims in', 'Voice commands', 'Voice commands',
  'Field staff need hands-free notes and quick navigation.',
  'Turns speech into a checked command or note on the device.',
  'Speak or type a command, check it, then open it. ID numbers, phone numbers, email addresses and bank account numbers are removed from transcripts.',
  PRACTICE),

 # Daily claims work
 ('Daily claims work', 'Home page with figures and the table first', 'Home',
  'Managers open several reports to know where things stand.',
  'Shows the key figures and the work table on one screen the moment you sign in.',
  'Home shows ledger figures and the claims table first, each figure traceable to its source and its sign-off.',
  LIVE),
 ('Daily claims work', 'Needs your OK (human decision list)', 'Needs your OK',
  'Decisions get made without a reason written down, and cannot be defended later.',
  'Makes sure every decision has a named person, the innocent explanation read, and written reasons.',
  'Lists claims waiting for a decision. The reviewer opens the evidence, reads the innocent explanation, completes the steps and records a reasoned decision. AI prepares; people decide.',
  LIVE),
 ('Daily claims work', 'Claims queue with colour and reasons', 'Claims queue',
  'The riskiest claims get lost in the pile and are handled in arrival order.',
  'Puts every claim in order of evidence and shows the reason beside each score.',
  'The queue is coloured by risk with a one-line reason for each score. Scores are illustrative, not calibrated.',
  LIVE),
 ('Daily claims work', 'Before payout check', 'Before payout',
  'Money leaves before the last checks are done.',
  'Stops and lists every open item on every claim before payout, not only the ones someone remembers.',
  'Claims at or above "Check first" are red and at or above "Investigate" are amber (defaults 5 and 3, to be tuned on your own book). Shows the server\'s own error if a check fails. Known leftover: a SAMPLE badge still shows.',
  LIVE),
 ('Daily claims work', 'Finding reviews', 'Finding reviews',
  'Leads are acted on without a second person checking them.',
  'Gives every lead a structured, signed human review before anything is done with it.',
  'A workspace where people review leads; outputs stay drafts until signed.',
  LIVE),
 ('Daily claims work', 'Case workspace', 'Case workspace',
  'Evidence for one claim is spread across emails, drives and systems.',
  'Puts all the evidence for a claim in one place, with a seven-point death corroboration check.',
  'One claim, ten evidence tabs. Work the tabs, look at the evidence in place, then record the decision in Needs your OK. Flags are leads, not findings.',
  LIVE),
 ('Daily claims work', 'Investigation rooms', 'Investigation rooms',
  'Investigators and helpers discuss cases in WhatsApp groups with no record.',
  'Keeps people and AI agents in one room where you always see who said what.',
  'A live room per investigation for people and AI agents, inside ClaimTrace.',
  LIVE),
 ('Daily claims work', 'Inquiries and WhatsApp drafts', 'Inquiries & WhatsApp',
  'Letters and messages to claimants are written from scratch each time and not reviewed.',
  'Drafts the wording from the claim\'s sources and sends it for review first.',
  'Prepare wording, save it and request independent content review. Nothing is sent by WhatsApp or email from here.',
  PRACTICE),

 # Checks and leads
 ('Checks and leads', 'Rules engine and risk score', 'Behind the scenes (claims queue)',
  'Reviewers cannot read every claim closely, so warning signs are missed.',
  'Checks every claim against every rule, every time.',
  'Rules check, for example, a death registered soon after the policy began, a word-of-mouth entry on the death form, an unverified bank account and repeat certifiers.',
  LIVE),
 ('Checks and leads', 'Cross-claim matching', 'Behind the scenes',
  'The same phone, bank account or address shows up on several claims and nobody notices.',
  'Compares every claim with every other claim of the same insurer, which no team does by hand.',
  'Matches people, accounts and addresses within the insurer\'s own claims and lists the other claim numbers.',
  PRACTICE),
 ('Checks and leads', 'Risk Radar', 'Risk Radar',
  'Signals about claims and service providers sit in different places.',
  'Pulls review signals together with a link back to each source.',
  'Shows source-linked review signals and asks the reviewer to record innocent explanations. Not a finding or an automatic decision.',
  PRACTICE),
 ('Checks and leads', 'Relationship map', 'Relationship map',
  'Links between people, parlours, agents and certifiers are hard to see in tables.',
  'Draws the whole web of links at once so groups and patterns stand out.',
  'An interactive map of people and organisations with the source behind each link. A link is not a finding.',
  PRACTICE),
 ('Checks and leads', 'Document forensics', 'Document forensics',
  'Edited PDFs (changed dates, amounts or names) look genuine to the eye.',
  'Reads the file\'s inside: fonts added in a later edit, edit history and signs of AI generation.',
  'A PDF edit scan and a file fingerprint for each document, shown as leads for a person.',
  PRACTICE),
 ('Checks and leads', 'Address check', 'Address check',
  'Fake, reused or vague addresses are accepted without checking.',
  'Checks every address the same six ways, sends a browser agent to look whether a building stands there, and spots the same address on other claims, which a person handling one claim at a time cannot see.',
  'Six checks on each policy address, each marked Clear, Check or High with one sentence: how precisely the map finds it (never "verified"), the same address on other claims in your organisation with their claim numbers, the address type (home, business, institution, post box), the straight-line distance from the funeral parlour, the address on each document, and whether a building stands on the spot. For that, the property agent opens the open map (openstreetmap.org) in a real browser on the server, searches the address, and brings back three screenshots with a 25 m ring. It also brings back a Building found / No building found / Cannot tell answer from OpenStreetMap and Google Open Buildings or Microsoft building footprints (free). Approved sites only and read only. It can be asked from the AI room ("go and confirm this address is a property or open space") and runs only after a person taps Approve. A person records what the screenshots show and the review. The one-page address report shows in the case file and in the evidence pack PDF. Uses free OpenStreetMap by default; Google, another geocoder, an address-type source, a parlour registry and a document service plug in through server settings with no rebuild. Street View stays off unless switched on, with a hard monthly cap.',
  NEW),
 ('Checks and leads', 'Map check', 'Map check',
  'Staff look at maps on their phones and nothing is recorded.',
  'Saves each map view with a fingerprint and the person\'s note.',
  'Look at the public open map around an address, save a view and write what it shows. A map view does not confirm residence.',
  PRACTICE),
 ('Checks and leads', 'SIM swap and RICA check', 'SIM swap & RICA check',
  'A recent SIM swap on the claimant\'s number can signal account takeover.',
  'Applies the timing check on every claim the same way.',
  'Practice telecom signals only. No RICA or SIM data is used until a provider and contract are in place.',
  NOTCONN),
 ('Checks and leads', 'SIM, RICA and mule rules', 'SIM, RICA, mule rules',
  'Teams do not agree on which timing counts as a warning.',
  'Shows exactly which rule fires for which input, so everyone applies the same rule.',
  'SIM-swap timing rules (72 hours, 168 hours, 30 days) and mule-account rules on inputs you change. A lead is never a finding.',
  PRACTICE),
 ('Checks and leads', 'Risk scores and bank statement forensics', 'Risk scores & forensics',
  'Bank statements are checked by eye, if at all.',
  'Scores every statement on the same scale and explains the score.',
  'Bank statement forensics gives a score out of 100 with reasons. A lead for review, not a finding.',
  PRACTICE),
 ('Checks and leads', 'ClaimTrace Intelligence', 'ClaimTrace Intelligence',
  'Checking a claimant and the deceased takes many separate look-ups.',
  'Runs the supporting look-ups together for each claim.',
  'Automated investigation support for claimant and deceased. Every result is a lead; nothing here can reject, delay or turn down a claim.',
  PRACTICE),
 ('Checks and leads', 'External research (public sources)', 'External Intelligence & Evidence Research',
  'Public-source research is done ad hoc, with no record of what was found where.',
  'Keeps each public source with its context and date, and watches approved pages for changes.',
  'Approved public sources only, fixed non-personal topics, no private identifiers in searches, blocked sources stay blocked. Approved pages are rechecked once a day for seven days.',
  PRACTICE),
 ('Checks and leads', 'Forensic Intelligence Desk', 'Forensic Intelligence Desk',
  'Investigations start from suspicion rather than from the claim record.',
  'Starts from the claim, tests innocent explanations, and lets field staff capture notes without signal.',
  'Uses existing claim records. Offline notes are encrypted on the device, nothing is paid or approved from the queue, and uploads are matched to server receipts before resending.',
  PRACTICE),
 ('Checks and leads', 'Evidence annotation', 'Evidence annotation',
  'People point at parts of documents in emails and screenshots.',
  'Marks the exact spot on a copy of the evidence.',
  'Pen, highlight, arrow, box and notes on a copy of an evidence image. Drafts stay in the browser; nothing is uploaded.',
  PRACTICE),
 ('Checks and leads', 'Photo and video checker', 'AI agents (workforce tools)',
  'Edited or reused photos and videos are accepted as genuine.',
  'Checks file details and signs of editing on every upload.',
  'Checks media files and labels the result as a lead, never a finding.',
  PRACTICE),
 ('Checks and leads', 'Adjuster video summary', 'AI agents (workforce tools)',
  'Long site videos take time to watch and summarise.',
  'Produces a draft summary of a video for a person to check.',
  'Summarises adjuster videos into a draft that a person reviews.',
  PRACTICE),

 # Money, recovery and reporting
 ('Money, recovery and reporting', 'Recovery desk', 'Recovery desk',
  'Money that could be recovered is forgotten once a claim is paid.',
  'Tracks every recovery case until it is closed, with the evidence attached.',
  'Choose a case, look at the evidence, record a reasoned review, payments and write-offs. Modelled recovery, not a legal conclusion.',
  PRACTICE),
 ('Money, recovery and reporting', 'Legal escalation', 'Legal escalation',
  'Cases go to lawyers without the numbers or sources checked.',
  'Tests the recovery arithmetic first and builds a source-linked pack for counsel.',
  'Enter the recovery scenario, test the arithmetic, then prepare a counsel review pack. Not legal advice.',
  PRACTICE),
 ('Money, recovery and reporting', 'Case and recovery desk', 'Case and recovery desk',
  'Case rules, consent and recovery steps are tracked in separate places.',
  'Keeps rules, consent and recovery for each case together.',
  'Fictional cases with rules shown as leads, consent capture, and recovery steps (record payment, close, write off with a reason).',
  PRACTICE),
 ('Money, recovery and reporting', 'Bank reconciliation', 'Bank reconciliation',
  'Matching bank statements to expected receipts is slow manual work.',
  'Matches every line automatically and lists only the exceptions.',
  'Upload the statement and expected receipt CSVs, look at the exceptions, and export the matching pack for finance. Match proposals are not reconciled cash.',
  OWN),
 ('Money, recovery and reporting', 'Dispatch centre', 'Dispatch centre',
  'Messages go out before anyone checks the recipient and the lawful reason.',
  'Makes the recipient, lawful basis and provider setup checks happen before anything leaves.',
  'Only independently reviewed content can be prepared for sending, and a person checks the recipient and lawful basis first.',
  NOTCONN),
 ('Money, recovery and reporting', 'Savings ledger', 'Savings ledger',
  'Claimed savings mix money prevented, saved and recovered, and nobody can check them.',
  'Keeps six money states strictly separate and counts a rand only once.',
  'Figures appear only when a person records an outcome; uploaded claims never count. Prevented is never shown as recovered cash.',
  LIVE),
 ('Money, recovery and reporting', 'Executive board', 'Executive board',
  'Executives get figures in slides that cannot be traced back.',
  'Shows every figure with a link to the evidence behind it.',
  'One board with Protected, Saved and Recovered and links to Evidence & value. Currently practice calculations.',
  PRACTICE),
 ('Money, recovery and reporting', 'Evidence and value', 'Evidence & value',
  'A saving is claimed without the evidence that supports it.',
  'Shows, for each ledger entry, which evidence is there and which is missing.',
  'Pick an entry, look at the missing evidence and prepare a marked draft file.',
  PRACTICE),
 ('Money, recovery and reporting', 'Rand found statement', 'Rand found',
  'Savings statements are typed in a spreadsheet and can be changed.',
  'Produces a sealed statement to the exact cent.',
  'Sealed rows, exported as a logged PDF. Recovered money counts only after bank reconciliation.',
  LIVE),
 ('Money, recovery and reporting', 'Verification costs', 'Verification costs',
  'Nobody knows what each outside check costs or whether the invoice is right.',
  'Keeps a cost ledger per check and reconciles it with the provider\'s invoice.',
  'Run checks or a sweep on a fictional policy book with simulated providers, then reconcile the invoice. No real Home Affairs traffic.',
  PRACTICE),
 ('Money, recovery and reporting', 'Finance sign-off', 'Finance sign-off',
  '"Did we get what we are paying for?" has no clear answer.',
  'Needs two finance sign-offs before a figure counts.',
  'Shows the same Protected, Saved and Recovered figures as the Executive board, with the sign-off steps.',
  PRACTICE),
 ('Money, recovery and reporting', 'Finance and invoices', 'Finance & invoices',
  'Invoices are built by hand from contracts.',
  'Drafts invoice totals straight from the contract lines.',
  'Enter contract line items and get draft totals for review. Draft totals are not issued invoices.',
  PRACTICE),
 ('Money, recovery and reporting', 'Board reports', 'Board reports',
  'Reports are assembled by hand and figures are retyped.',
  'Builds the report from recorded data; no figure is typed by hand.',
  'Pick a format, check the snapshot against its source links, then export a logged PDF.',
  LIVE),
 ('Money, recovery and reporting', 'Document studio', 'Document studio',
  'Statements and letters drift from the data they describe.',
  'Ties every exported document to a saved, source-linked snapshot.',
  'Save a source-linked snapshot, review its content and export a marked draft.',
  PRACTICE),

 # AI helpers
 ('AI helpers (a person always decides)', 'AI agents (15 specialists)', 'AI agents',
  'Reviewers need a second pair of eyes on every claim and do not have one.',
  'Gives a full structured second opinion in seconds, and writes down innocent explanations every time.',
  'Each agent answers from the rules\' findings with findings, innocent explanations and the next human step. Every answer carries an approval card; agents never send, pay, file or decide.',
  LIVE),
 ('AI helpers (a person always decides)', 'AI room (one question, several bots)', 'AI agents > Chat',
  'One question needs several specialists, and meetings take days.',
  'Gets several specialists\' written views in under a minute.',
  'Pick specialists and ask once; answers stream in with progress chips and are labelled "AI draft for human review" or "Rules engine".',
  LIVE),
 ('AI helpers (a person always decides)', 'Claims-agents playbooks (11)', 'AI agents and AI room',
  'Your 11 expert playbooks were not connected to the app.',
  'Applies the same expert procedure to every claim, and logs every use with person, claim and playbook.',
  'The bridge runs each playbook unchanged on the insurer\'s own claim, with a 60-second signed pass. Another insurer\'s claim is refused. If it fails, the built-in rules answer and say so.',
  NEW),
 ('AI helpers (a person always decides)', 'Agent operations hub and AI runs', 'Agent operations hub; AI ops',
  'Nobody can see what an AI did, with what inputs, and who approved it.',
  'Keeps one task record per agent run with inputs, sources, output and the approval.',
  'Run a task, approve what is waiting, and check that the audit chain shows Verified.',
  LIVE),
 ('AI helpers (a person always decides)', 'Scheduled checks, errors and bug reports', 'Scheduled checks',
  'Routine checks depend on someone remembering to run them, and errors go unreported.',
  'Runs checks on a schedule and keeps its own error log and bug reports.',
  'Every scheduled run makes drafts for a person; nothing sends or pays. Errors, usage and bug reports stay on this server, with no personal information.',
  LIVE),
 ('AI helpers (a person always decides)', 'Agent connections (connected apps)', 'Agent connections',
  'Investigators search many apps separately.',
  'Searches connected apps in one go, read-only.',
  'Each result is labelled Live or Sample, and nothing goes out without a person\'s approval. Replaced by the insurer\'s own integrations at onboarding.',
  NOTCONN),
 ('AI helpers (a person always decides)', 'Register checks with approval (CIPC, HPCSA)', 'AI agents > Browser',
  'Checking public registers by hand is slow.',
  'Proposes the check, waits for approval, and notices when the register page changes.',
  'A bot proposes, a person approves, and page changes are detected. Clearly labelled practice adapters until register access is arranged.',
  NOTCONN),
 ('AI helpers (a person always decides)', 'Your own AI connection', 'Settings',
  'Insurers want to use their own AI account and model.',
  'Shows which model actually answered and tests the connection with one click.',
  'Set four settings on Render. Drafts run only on fictional data and are refused on real data.',
  LIVE),
 ('AI helpers (a person always decides)', 'Identifier removal before AI', 'Behind the scenes',
  'Sending ID numbers or bank details to an AI service is a privacy risk.',
  'Strips identifiers from every message automatically, which people forget to do.',
  'Removes ID numbers, phone numbers, email addresses and bank account numbers (not names) before anything is sent.',
  LIVE),
 ('AI helpers (a person always decides)', 'Saved skills and teaching notes', 'AI room',
  'The same questions are asked again and again.',
  'Turns a repeated question into a one-click skill and remembers a manager\'s style notes.',
  'Ask twice and ClaimTrace offers to save it as a skill. Managers can add notes per bot that can never change the safety rules.',
  LIVE),

 # Evidence, audit and compliance
 ('Evidence, audit and compliance', 'Evidence vault', 'Evidence vault',
  'Evidence gets edited, lost or questioned later.',
  'Can show that a file has not changed since it was received.',
  'Keeps the original file with its fingerprint (SHA-256) and custody history. You can download it exactly as received.',
  LIVE),
 ('Evidence, audit and compliance', 'POPIA and audit trail', 'POPIA & audit trail',
  '"Who looked at this, and when?" cannot be answered.',
  'Records every read, decision and AI call with person, time and fingerprint.',
  'A timestamped audit log per insurer, with control gaps shown before export. No chat text is stored in logs. Not a compliance certificate.',
  LIVE),
 ('Evidence, audit and compliance', 'Proposed internal controls', 'Proposed internal controls',
  'Insurers struggle to show how intake is checked.',
  'Measures the controls from what was actually recorded, not from a policy document.',
  'Proposed controls measured from every intake check, override and outcome, with evidence packs for chosen files. These are proposals, not regulatory requirements.',
  LIVE),
 ('Evidence, audit and compliance', 'AI governance pack', 'AI governance',
  'Regulators and boards ask where AI or scoring is used.',
  'Lists every place automated scoring or a model is used, in one pack.',
  'A prepared governance pack. ClaimTrace gives leads; people decide.',
  LIVE),
 ('Evidence, audit and compliance', 'Consent', 'Consent',
  'Evidence is used without checking that consent was given.',
  'Flags every policy where consent is missing or unsigned.',
  'Choose a policy and review missing or unsigned consent evidence before using it.',
  PRACTICE),

 # Setup and connections
 ('Setup and connections', 'Settings', 'Settings',
  'Setup is scattered and hard for non-technical staff.',
  'Puts organisation, users, sign-in codes, the AI connection and the claims-agents status in one place.',
  'One page with plain-English status and setup steps for each part.',
  LIVE),
 ('Setup and connections', 'Data sources', 'Data sources',
  'Outside data providers are wired in without control.',
  'Keeps each provider off or labelled until the pilot agreement and POPIA sign-off.',
  'Every source gives made-up answers or is off. A real provider is plugged in through server settings without a rebuild.',
  NOTCONN),
 ('Setup and connections', 'Connected accounts', 'Connected accounts',
  'Connecting tools usually means sharing passwords.',
  'Connects your own accounts without ClaimTrace ever seeing the password.',
  'Tap Connect, the provider opens its secure page, you tap Allow.',
  NOTCONN),
 ('Setup and connections', 'Worked case example', 'Example',
  'New users do not know what a good review looks like.',
  'Walks through a complete fictional case from start to finish.',
  'A worked example with each step explained.',
  PRACTICE),
 ('Setup and connections', 'Acceptance map', 'Acceptance map',
  'Testers do not know where in the app to look for each test.',
  'Points an independent tester to the exact screen for each of 50 tests.',
  'A map of where each test can be seen. It never marks a test as passed; the tester decides.',
  LIVE),
 ('Setup and connections', 'Health, backups and durable storage', 'Behind the scenes',
  'Nobody knows if the service is up or if data would survive a restart.',
  'Checks itself and mirrors saved data to durable storage.',
  'A health page, a durable backup mirror and a safe start-up check.',
  LIVE),
 ('Setup and connections', 'Release safety checks', 'Behind the scenes',
  'Changes can break wording rules, licences or security without anyone noticing.',
  'Runs about 2,500 automatic tests and gates on every change.',
  'Checks wording, licences, file provenance, secrets and security on every change before it can be merged.',
  LIVE),
]

wb = Workbook()
ws = wb.active
ws.title = 'Features'
head = ['#', 'Area', 'Feature', 'Where in the app', 'Problem it fixes', 'What it does that human teams are not doing today', 'How it solves the problem', 'Status today']
ws.append(head)
for i, r in enumerate(F, 1):
    ws.append([i, r[0], r[1], r[2], r[3], r[4], r[5], r[6]])

thin = Side(style='thin', color='BFBFBF')
fill_head = PatternFill('solid', fgColor='0B5D4B')
status_fill = {LIVE: 'C6EFCE', OWN: 'D9F2E6', PRACTICE: 'FFF2CC', NOTCONN: 'E7E6E6', NEW: 'DDEBF7'}
widths = [5, 24, 30, 24, 42, 46, 52, 22]
for c, w in enumerate(widths, 1):
    ws.column_dimensions[get_column_letter(c)].width = w
for cell in ws[1]:
    cell.font = Font(bold=True, color='FFFFFF'); cell.fill = fill_head
    cell.alignment = Alignment(wrap_text=True, vertical='center'); cell.border = Border(top=thin, bottom=thin, left=thin, right=thin)
for row in ws.iter_rows(min_row=2):
    for cell in row:
        cell.alignment = Alignment(wrap_text=True, vertical='top'); cell.border = Border(top=thin, bottom=thin, left=thin, right=thin)
    row[2].font = Font(bold=True)
    row[7].fill = PatternFill('solid', fgColor=status_fill[row[7].value])
ws.freeze_panes = 'C2'
ws.auto_filter.ref = f'A1:H{len(F) + 1}'

s = wb.create_sheet('Summary', 0)
s.column_dimensions['A'].width = 44; s.column_dimensions['B'].width = 14; s.column_dimensions['C'].width = 60; s.column_dimensions['D'].width = 70
s.append(['ClaimTrace features']); s['A1'].font = Font(bold=True, size=14)
s.append([f'ClaimTrace has {len(F)} features, numbered 1 to {len(F)} on the Features sheet.'])
s.append(['Built from the app\'s own menu, each screen\'s text and the server code, 14 Dec 2026. The live site runs an older build until the latest changes are deployed.'])
s.append([])
s.append(['By area', 'Features']); s.cell(s.max_row, 1).font = Font(bold=True); s.cell(s.max_row, 2).font = Font(bold=True)
for area, n in Counter(r[0] for r in F).items():
    s.append([area, n])
s.append([])
s.append(['By status today', 'Features', 'What the status means', 'Which features'])
for c in range(1, 5): s.cell(s.max_row, c).font = Font(bold=True)
counts = Counter(r[6] for r in F)
for name, meaning in STATUS_KEY:
    names = [f'#{i} {r[1]}' for i, r in enumerate(F, 1) if r[6] == name]
    which = '; '.join(names) if len(names) <= 6 else f'{len(names)} features: filter the Status column on the Features sheet.'
    s.append([name, counts.get(name, 0), meaning, which])
    s.cell(s.max_row, 1).fill = PatternFill('solid', fgColor=status_fill[name])
s.append(['Total', len(F)]); s.cell(s.max_row, 1).font = Font(bold=True); s.cell(s.max_row, 2).font = Font(bold=True)
s.append([])
s.append(['Rules every feature follows: AI and rules give leads; a person approves every decision, payment and message. Fictional data only for AI drafts. Each insurer\'s data stays separate.'])
for row in s.iter_rows():
    for cell in row: cell.alignment = Alignment(wrap_text=True, vertical='top')
assert sum(counts.values()) == len(F)
out = 'docs/delivery/ClaimTrace-features.xlsx'
wb.save(out)
print(out, len(F), dict(counts))

# The same list as plain text, so docs/delivery/APP_FEATURES.md never disagrees with the spreadsheet.
md = ['# ClaimTrace: every feature, in plain words', '',
      f'ClaimTrace has **{len(F)} features**. The spreadsheet `docs/delivery/ClaimTrace-features.xlsx` has the same list.',
      'Generated by `scripts/build-feature-spreadsheet.py` from the app\'s menu, each screen\'s text and the server code (14 Dec 2026).', '',
      'Status: ' + '; '.join(f'**{n}** = {m.rstrip(".")}' for n, m in STATUS_KEY) + '.', '']
area = None
for i, r in enumerate(F, 1):
    if r[0] != area:
        area = r[0]; md += [f'## {area}', '']
    md += [f'{i}. **{r[1]}** ({r[2]}). Status: {r[6]}.',
           f'   - *Problem:* {r[3]}',
           f'   - *What it does that teams are not doing:* {r[4]}',
           f'   - *How:* {r[5]}', '']
open('docs/delivery/APP_FEATURES.md', 'w').write('\n'.join(md))

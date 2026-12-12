# -*- coding: utf-8 -*-
# Content for "NO STONE UNTURNED" - ClaimTrace pitch research report.
# Each section is a list of blocks: ('h2', text) ('p', text) ('bullets', [..]) ('table', header, rows) ('note', text)

TITLE = "NO STONE UNTURNED"
SUBTITLE = "ClaimTrace pitch research report: every feature, every AI worker, every button"
META = "Updated 8 Dec 2026 from main at commit 8e8d215 (PR #61), its source code and its own documents. First edition 29 Nov 2026 (commit 4cefe41). Plain-language edition."

S = []  # list of (h1, blocks)

# ---------------------------------------------------------------- 0
S.append(("How to read this report", [
    ('p', "This report lists what ClaimTrace does, in plain words, so you can pitch it with confidence and without overselling. Every statement was checked against the running app, its code or its own limits file."),
    ('p', "Each feature carries one of three status labels. Use them in the room. Insurers trust a labelled sample more than a green tick that turns out to be fake."),
    ('table', ["Label", "What it means", "How to say it"], [
        ["LIVE", "Real working code in this build. It runs today on sample data and would run the same way on real data.", "\"This works today.\""],
        ["SAMPLE", "The screen and the logic are built, but the outside connection (telco, Home Affairs, bank, register) is simulated and clearly marked.", "\"The engine is built. The live feed switches on when you sign the provider contract.\""],
        ["PLANNED", "Named in the product but a person does it today.", "\"On the roadmap. A person does this today.\""],
    ]),
    ('note', "All people, claims, policies and Rand figures in the app are fictional. Nothing in ClaimTrace pays, sends, files, books or contacts anyone by itself. Every outside effect is a draft that a named person approves."),
]))

# ---------------------------------------------------------------- 0b
S.append(("What changed in this edition (8 Dec 2026)", [
    ('p', "Everything below is merged into main (PR #61) and passed the full automated checks. Check the live host shows a new build number before the pitch."),
    ('table', ["Change", "What it means in the room", "Status"], [
        ["Ranking fix (F-4, target S2)", "Planted fraud now lands where a reviewer looks. On the large test books, 100% of planted fraud claims are ranked High or Medium (was 76%), and no clean control claim is ranked High.", "LIVE"],
        ["Investigation rooms (live team chat)", "People and AI agents talk in one live room. Two people on two devices see each other's messages instantly. Ask an agent with @, for example @address.", "LIVE"],
        ["Agent Operations Hub", "One screen for every agent: what is running, what needs your OK, what is done, and the team. Opens at /hub and /agent-operations.", "LIVE"],
        ["14 role logins", "Sign in as any of the 14 roles (Claims manager, Investigator, Finance, Legal and more) on the sample host. Each role sees its own screens.", "LIVE (sample host)"],
        ["Signed-out visitors", "The address check works without signing in. No red sign-in banners on load, and no raw error codes anywhere.", "LIVE"],
        ["Faster recovery after idle", "A loading screen shows at once, and the app retries on its own if the server is waking up.", "LIVE"],
        ["New look", "Navy header and menu, white cards, green key cards and buttons, round coloured agent icons, Noto Sans type. Phone bottom bar: Home, Claims, Rooms, AI Agents, Settings.", "LIVE"],
        ["Cleaner header", "Four controls: search, bell, More, account. The voice mic sits inside More.", "LIVE"],
        ["Google sign-in", "Hidden on hosts where Google is not set up, so there is no dead button.", "LIVE"],
    ]),
    ('note', "Still open: the Claims list, Case detail, Evidence vault, Address, SIM and Fetch screens use the new colours and type but keep their earlier layout. On a phone the claims table scrolls sideways. Room messages are held in memory and clear when the server restarts."),
]))

# ---------------------------------------------------------------- 1
S.append(("The one-minute pitch", [
    ('h2', "The problem"),
    ('bullets', [
        "Life and funeral insurers in South Africa pay out about one million death claims a year (ASISA 2025: 1 080 930 death claims).",
        "Fraud that is caught is only the tip: ASISA counted 3 854 fraud cases worth R 54.9 million in 2025. Most leakage is never found because nobody looks back at claims already paid.",
        "Investigators work across spreadsheets, e-mail, WhatsApp, registers and paper. Evidence goes missing, deadlines slip, and good claims wait as long as bad ones.",
        "Every identity check costs money. Home Affairs charges R 10 for a real-time check, or R 1 per field in a batch (since 1 Jul 2025). Most insurers pay full price for every check.",
    ]),
    ('h2', "What ClaimTrace does"),
    ('p', "ClaimTrace finds the Rands leaking out of claims, and keeps the evidence. In one place it:"),
    ('bullets', [
        "Looks back over claims you already paid and ranks the ones worth a second look (Look-back).",
        "Speeds up honest claims and holds risky ones before payment (Claims and Needs your OK).",
        "Gives investigators one workspace with every check, map, document and timeline (Investigate).",
        "Turns findings into recovery and legal draft packs (Recovery).",
        "Counts every Rand in five clear states, with two-person Finance sign-off, and produces board-ready reports (Value & Reports).",
        "Adds a team of AI workers that draft, check and fetch, but never decide, never pay and never press submit (AI agents).",
        "Proves compliance: POPIA, a tamper-evident evidence vault, the regulated claim clocks and a full audit trail (Compliance).",
        "Cuts the cost of Home Affairs and other identity checks by sending each check down the cheapest suitable route (Verification costs).",
    ]),
    ('h2', "The line to land"),
    ('p', "\"ClaimTrace finds money already lost, speeds up the good claims, holds the risky ones, and only people make decisions.\""),
]))

# ---------------------------------------------------------------- 2
S.append(("What the insurer sees first", [
    ('p', "The first screen is Home. It is built to answer three questions in five seconds: what needs me, how much money is at stake, and what do I do next."),
    ('table', ["Part of Home", "What it shows (sample figures)", "Why the insurer cares"], [
        ["Headline", "\"ClaimTrace finds the Rands leaking out of claims, and keeps the evidence.\"", "Says the value in one line."],
        ["Green key card", "Net value to date R 518 375, with one button: Review what needs you.", "The money and the next step in one glance."],
        ["Today", "Waiting 10. Overdue 7. Cleared 1.", "How much work is on the desk right now."],
        ["Needs you", "10 claims waiting, ranked by deadline then Rand. Example: POL-SYN-5104, agent pattern to check, overdue, R 120 000.", "Regulated clocks and money at risk. This is the first worry of a claims head."],
        ["Money to date", "Net value R 518 375. Protected R 572 000. Saved R 117 000.", "The CFO question: is this paying for itself?"],
        ["Your agents", "Five round coloured icons: Investigator, Identity, Fraud, Evidence and Chief, each with its job in a few words.", "Shows the AI team is there to help, not to decide."],
        ["Three main actions", "Run a look-back. Open a team room. Open the claims queue.", "One click to the three jobs that create value."],
        ["Worked example", "A clean claim and a fraud pattern, side by side.", "Lets a new user see the full story before touching real data."],
    ]),
    ('h2', "What they care about first, in order"),
    ('bullets', [
        "1. Money: how much is leaking, how much we protected, how much came back to the bank.",
        "2. Deadlines: which claims breach the regulated clock first (2 + 14 South African business days).",
        "3. Evidence: can every Rand and every decision be traced to evidence that would stand up in front of a court, an ombud or an auditor?",
        "4. Control: does a person decide? (Yes, always. The AI only drafts.)",
        "5. Privacy and hosting: POPIA, data kept in South Africa, no claim text sent to an overseas AI model.",
        "6. Cost: what does the platform cost, and does it save more than it costs?",
    ]),
    ('h2', "The menu they see"),
    ('p', "Eight items, plus Settings and Help: Home, Claims, Look-back, Investigate, Recovery, Value & Reports, AI agents, Compliance. Every page has one title, one sentence and one main button. Background detail sits behind the \"i\" Info button."),
    ('p', "The header has four controls: search, the bell, More and the account. On a phone a bottom bar gives one-tap access to Home, Claims, Rooms, AI Agents and Settings, with the active tab in green."),
]))

# ---------------------------------------------------------------- 3
S.append(("The insurer's journey and what success means", [
    ('h2', "Journey: from first look to monthly routine"),
    ('table', ["Stage", "What the insurer does", "What they get", "Where in the app"], [
        ["1. First look (day 1)", "Opens Home, reads the worked example, clicks around as a visitor.", "Understands the story in 10 minutes without training.", "Home, Help > Example"],
        ["2. Free look-back (week 1)", "Exports 6 to 12 months of paid claims (CSV or Excel, messy headers allowed) and uploads it.", "A ranked list of leads (High, Medium, Low) with the Rand at stake, why each was flagged, an innocent explanation and the next human step.", "Look-back"],
        ["3. Investigate (weeks 1 to 4)", "Opens the top leads in the case workspace, runs death checks, address checks, document checks, SIM and bank checks.", "A full case file with sealed evidence and a timeline.", "Investigate"],
        ["4. Decide (ongoing)", "A named person clears, keeps investigating or escalates. Declines need a second person.", "A recorded, defensible decision with an appeal route.", "Needs your OK"],
        ["5. Recover (month 1 to 3)", "Picks recoverable cases, prepares legal drafts, hands over to attorneys or the AFU.", "Letter of demand, Rule 46A notice, s300 referral memo, attorney handover pack.", "Recovery"],
        ["6. Prove the value (monthly)", "Finance signs off each saving (two people), the bank file is matched.", "Board PDF, Finance statement, Rand-found statement, savings ledger.", "Value & Reports"],
        ["7. Live claims (go-live)", "Connects the claims system by file, REST API or webhook.", "New claims checked as they arrive; honest claims fast-tracked; risky ones held before payment.", "Claims > Intake"],
        ["8. Routine", "Scheduled checks run hourly, daily, weekly and monthly and leave drafts.", "No claim falls through the cracks; monthly POPIA and security reviews ready to sign.", "AI agents > Activity, Ops"],
    ]),
    ('h2', "What the experience feels like"),
    ('bullets', [
        "Calm: one title, one sentence, one main button per page. No walls of text.",
        "Honest: every sample or simulated check says so on screen.",
        "Fast for good claims: the fast track is the default. Honest families are not slowed down.",
        "Safe: nothing irreversible happens without a named person. Risky actions need two people.",
        "Same look everywhere: Inter font, light and dark themes, Rand shown as \"R 1 250 000\" and dates as \"8 Dec 2026\".",
    ]),
    ('h2', "Success for the insurer: business outcomes"),
    ('table', ["Outcome", "How ClaimTrace shows it"], [
        ["Money found in paid claims", "Look-back totals and the \"found\" line on the savings ledger."],
        ["Money protected before payout", "\"Protected\" line: a risky payment stopped before it left."],
        ["Cash recovered", "\"Recovered\" line, counted only once matched to a bank line."],
        ["Lower verification spend", "Verification costs page: estimated, verified and net saving per lever."],
        ["Faster honest claims", "Fast-track count and claim-clock view."],
        ["No regulator or ombud surprises", "Clock breaches, appeal routes, POPIA review and audit trail."],
        ["Board confidence", "Two-person Finance sign-off and a server-made board PDF."],
    ]),
    ('h2', "Success for the insurer: the pilot test targets"),
    ('p', "These are the measurable tests in the Success Definition. Use them to agree the pilot scorecard up front."),
    ('table', ["#", "Target", "Status today"], [
        ["S1", "A 100 000-row claims file goes through the web upload.", "Met. 95 523 rows (24.2 MB) in about 8 seconds. Default limit 50 MB, up to 250 MB."],
        ["S2", "At least 95% of planted fraud ranked High or Medium; at least 70% of rings ranked High.", "Met on the test books (fix F-4, 8 Dec). 100% of planted fraud is High or Medium on every book (15 000 and 30 000 rows, with and without the household column, and a thin file). Rings in High: 87% to 100%. Before the fix: 76.5%. In the built-in 2 030-row sample, 101 of 116 planted claims are High or Medium; the other 15 are early claims (91 to 365 days after cover started) that still show Low."],
        ["S3", "At most 2% of clean claims ranked High.", "Met. After the F-4 fix, 0% of clean control claims land in High on every test book."],
        ["S4", "Duplicate rows are flagged, never deleted.", "Met."],
        ["S5", "Row counts and Rand totals reconcile from upload to report.", "Met."],
        ["S6", "A thin file (few columns) still finds rings.", "Met on the thin test book: 100% of planted fraud High or Medium and 100% of rings in High. Richer files still add detail."],
        ["S7", "Valid claims are not slowed down.", "Met by design: fast track is the default."],
        ["S8", "Server-made PDF and Excel, hash-stamped.", "Partly. Board PDF is made on the server; server Excel export is open (fix F-7)."],
        ["S9", "Hosted in South Africa; no US AI model.", "Ready by design: default is rules only, and the AI option runs a local model only. Production hosting must be in af-south-1 or Azure SA North."],
    ]),
]))

# ---------------------------------------------------------------- 4 features
F = []
def feat(section, name, problem, does, deliver, example, tech, status):
    F.append((section, name, problem, does, deliver, example, tech, status))

# Home
feat("Home", "Home dashboard", "Managers do not know what to look at first.", "Shows what needs you, money to date and the three main actions.", "A ranked to-do list and a live money summary.", "Monday 08:00: the claims head sees 3 overdue claims worth R 270 000 and opens the top one.", "React web app, Node/Express API, savings ledger engine.", "LIVE")
feat("Home", "Needs your OK", "AI suggestions and risky decisions could slip through without a person.", "A queue of every decision waiting for a named person, ranked by deadline then Rand. Each needs a 5-point checklist before a choice.", "A recorded human decision: cleared as innocent, keep investigating, or escalate for second approval.", "SYN-CLM-003 (bank details do not match, R 65 000): the reviewer ticks the checklist and escalates; a second person must approve.", "Approval workflow engine, four-eyes rule, audit log.", "LIVE")
feat("Home", "Notifications", "Deadlines and alerts get lost in e-mail.", "A bell with waiting items (7 in the sample).", "One place for alerts.", "A clock is at 75%: the bell shows it before it breaches.", "PPR clock engine, scheduled sweep.", "LIVE")
feat("Home", "Search and voice commands", "Too many screens to remember.", "Type a search, or open More and tap the mic to speak a command such as \"show high risk claims\".", "Hands-free navigation; 12+ voice commands.", "An investigator in the field says \"check CLM-2026-00887\" and the claim opens.", "Vosk speech-to-text running in the browser (no audio leaves the device), command registry, ID masking before preview.", "LIVE")
# Claims
feat("Claims", "Claims queue", "Every claim gets the same slow treatment.", "Lists claims with deadline, signals, bank check and status. Plain labels: In dispute, Held before payment, Fast track, Agent review.", "A ranked queue; honest claims fast-tracked; risky ones held before payment.", "CLM-2026-00421 (R 25 000, clean) is fast-tracked and paid; CLM-2026-00887 (R 75 000, several signals) is held.", "Rules engine, SA business-day clock with public holidays.", "LIVE")
feat("Claims", "Claim detail tabs (Summary, Sources, Agent, Delay notice)", "Information about a claim is spread across systems.", "One claim, four tabs: the summary, the source documents, an AI agent analysis, and the delay notice check.", "A one-page claim view and a lawful delay notice if needed.", "The assessor runs Agent Analysis on SYN-CLM-001 and reads 9 guardrails the agent obeyed.", "Claim intelligence API, 9 agent guardrails, delay-notice rules.", "LIVE")
feat("Claims", "Finding reviews", "Leads are acted on without a second look.", "A signed-in workspace to review a lead, record reasons and get an independent second review.", "A draft review worksheet with citations.", "A second reviewer disagrees with a lead and records why; the lead is closed.", "Workspace API with tenant and permission checks.", "LIVE (sign-in needed)")
feat("Claims", "Inquiries & WhatsApp drafts", "Information requests to claimants are slow and can tip off a suspect.", "Prepares e-mail and WhatsApp request drafts linked to the claim, for independent review.", "A reviewed request draft. Nothing is sent by the app.", "Draft a neutral request for a missing hospital record; a colleague reviews the wording.", "Document workbench, tipping-off wording check.", "LIVE (sending switched off)")
feat("Claims", "Intake: files, APIs and webhooks", "Getting claims data in is slow and manual.", "Upload CSV, Excel, PDF or scans, or connect the claims system by REST pull or webhook push.", "Claims flowing into the checks and recovery desk.", "Harbour Mutual profile: \"Test connection\", then \"Pull claims\" over REST with an API key.", "Express API, connector profiles (API key, bearer token, paging), ExcelJS, PDF.js, Tesseract OCR.", "LIVE on mock feeds")
# Look-back
feat("Look-back", "Look-back scan", "Money already paid wrongly is never found.", "Reads a paid-claims file and runs 14 rules (duplicates, shared bank accounts, reused documents, early claims, late reports, amount outliers and more).", "Ranked leads with why, an innocent explanation, Rand at risk and the next human step; template CSV; duplicates flagged not deleted.", "Upload six months of funeral claims; the scan finds one bank account paid for four unrelated lives.", "Leakage engine (TypeScript), CSV/Excel parser, in-memory processing (file is discarded).", "LIVE")
feat("Look-back", "Six-month audit and large files", "Big books (12 months, 100 000+ rows) crash ordinary tools.", "Processes the file in chunks of 5 000 rows, checks across chunk edges, can pause and resume.", "Candidate list; values stay at zero until a person verifies and Finance signs twice.", "A 200 000-row annual file is uploaded and resumed after a network drop.", "Chunked worker, saved audit ID.", "LIVE")
feat("Look-back", "Death verification checklist", "Investigators pay for checks they could do free.", "Six steps: the original death report through Home Affairs, then free checks of the estate file, Gazette notice, funeral parlour, certifying doctor and trust payout.", "A checklist per lead with links to the free public sources.", "Before paying for a Home Affairs check, the investigator finds no estate file and no Gazette notice 10 weeks after the death.", "Tracing sources list (Master's office, Gazettes.Africa, Trust register).", "LIVE (guidance)")
# Investigate
feat("Investigate", "Case workspace", "Evidence for one case lives in ten places.", "One case, 10 tabs: overview, timeline, identity and death, relationships, geospatial, SIM/RICA/bank, documents, AI findings, human decisions, audit history.", "A complete case file, and a 30-second video summary for adjusters.", "SYN-CLM-001 (R 180 000): 4 of 6 rules fired; the workspace shows each with its evidence.", "React, evidence vault, video summary (node-canvas + ffmpeg, no audio, no outside calls).", "LIVE")
feat("Investigate", "Investigation rooms (live team chat)", "Investigators, managers and specialists discuss a case in e-mail and phone calls, and nobody sees the whole thread.", "A live room per case or desk. People and AI agents post in one channel; everyone sees new messages instantly. Ask an agent with @ (for example @address, or @team for the Chief). The CT-10482 room shows the claim details, a checklist with progress, the participants and three quick actions.", "One shared, time-stamped discussion next to the claim, with agent answers clearly labelled.", "Two people open room CT-10482 on a laptop and a phone. One asks \"@address can you confirm the street-level check?\"; both see the question and the Address agent's reply.", "Server-sent events (live stream), Node/Express room service, rules-only agent replies, round coloured agent icons.", "LIVE")
feat("Investigate", "Seven-point death corroboration", "A forged death certificate can pass a single check.", "Checks the death against independent groups: Home Affairs record, biometric validation, funeral home, hospital, employer, other corroboration, human determination.", "A matrix showing which points are verified and which are pending. Never says \"fake death\".", "A living-person signal keeps biometric validation pending until checked independently.", "Death corroboration engine: needs at least two independent evidence groups; conflicts create a review task.", "LIVE (sample sources)")
feat("Investigate", "Risk radar", "No overview of which providers keep appearing.", "Claim signals and provider clusters (parlours, doctors, agents).", "A filterable list of review signals by claim and by provider.", "One funeral parlour appears on 9 claims with review signals.", "Rules engine. No calibrated score, no automatic decision.", "LIVE")
feat("Investigate", "Relationship map", "Fraud rings hide behind shared phones, accounts and addresses.", "A graph of people, claims, policies, phones, bank accounts, devices, doctors and parlours (32 entities, 75 links, 15 leads in the sample).", "Leads you can explore and export as CSV.", "One phone token links 3 claimants and an agent across 8 policies.", "D3 graph, synthetic graph engine.", "LIVE (sample data)")
feat("Investigate", "Document forensics", "Edited certificates and reused documents slip through.", "PDF edit scan, SHA-256 fingerprint, date conflicts, serial numbers, SA ID checksum, the same signature under different doctors, photo similarity.", "A list of inconsistencies, each with innocent explanations and what would resolve it.", "Certificate says date of death 2 Oct, claim says 4 Oct: flagged for review, not rejected.", "PDF.js, perceptual hash (dHash), SHA-256, ID checksum.", "LIVE")
feat("Investigate", "Document intelligence", "Staff retype data from PDFs.", "Extracts fields from claim forms, payment advice and schedules, with page provenance.", "Reviewed fields exported as JSON or CSV.", "Pull the claim reference, amount and policy number from a scanned claim form.", "PDF.js, Tesseract OCR, Python document lab.", "LIVE (sample files)")
feat("Investigate", "Evidence annotation", "Reviewers mark up printouts by hand.", "Pen, highlight, arrow, box and note on a document image.", "An annotated copy to download, and a draft note.", "Circle the mismatched signature and add a note for the legal team.", "Fabric.js canvas.", "LIVE")
feat("Investigate", "Address check and map", "Fake addresses and empty plots are hard to spot from an office.", "Finds the address on an open map, shows a street-level photo where one exists, and fingerprints each record.", "A captured, hashed map view as evidence.", "The claimant's address is an open field on the map and in the street photo.", "OpenStreetMap search, MapLibre with OpenFreeMap tiles, Panoramax or Mapillary street photos. Google is never called.", "LIVE")
feat("Investigate", "SIM swap & RICA check", "Fraudsters swap SIMs to take over bank accounts and OTPs.", "Fixed rules on SIM swap timing, SIM age, number changes, shared numbers; RICA name and address match.", "A risk view with a proposed payment hold that a person must approve.", "SIM swapped 40 hours before the bank details changed: lead raised, hold proposed.", "Telco rules engine with a CAMARA-ready connector.", "SAMPLE (no live telco)")
feat("Investigate", "SIM, RICA and mule-account rules", "Payouts land in mule accounts that empty within hours.", "Rule tabs: SIM swap, RICA, mule accounts, staged incident, payments, catalogue.", "Rule results with plain reasons and innocent explanations.", "A new account (under 90 days) receives credits from 3 unrelated payers and pays out within 48 hours.", "SIM and mule rules engine.", "LIVE (sample events)")
feat("Investigate", "Risk scores and forensics", "No consistent view of agents and providers who keep appearing.", "Agent and provider integrity scores, bank statement forensics, savings classes and approvals.", "Bands and leaderboards that recommend, never block.", "An agent with a high early-claim rate appears in the top band for review.", "Integrity score engine, running-balance check on bank statements.", "LIVE")
feat("Investigate", "ClaimTrace Intelligence, Forensic Desk, External Research", "Public information (court cases, news, regulations) is researched by hand.", "Signed-in research workspaces: court cases, case library, regulations, news, monitoring, public leads, field capture.", "Cited research notes with source and time of access.", "Search SAFLII for prior judgments involving a funeral parlour.", "Separate research worker, PDF worker, OSINT worker (Maigret, Social Analyzer) behind four-eyes approval.", "LIVE (sign-in; OSINT needs approval)")
# Recovery
feat("Recovery", "Recovery desk", "Recoverable money is written off because nobody ranks it.", "24 sample cases with filters (CPA s300, Write-off, Rule 46A, Ring/AFU), an 8-layer asset profile, recovery scenarios and tracing.", "Ranked recovery cases and an Attorney / AFU handover pack.", "Portfolio loss R 11 158 000, potentially recoverable R 7 483 500 (modelled).", "Recovery engine, legal pack generator.", "LIVE")
feat("Recovery", "Legal escalation", "Legal action is started without testing whether it pays.", "Tests the maths: sale proceeds less bonds, arrears and legal costs; drafts a counsel review pack.", "A source-linked counsel pack draft.", "A house worth R 900 000 with a R 700 000 bond: net recovery after costs is too low, so the team chooses a repayment plan instead.", "Legal escalation calculator, draft workbench.", "LIVE")
feat("Recovery", "Case and recovery desk", "Notes, holds and payments are tracked in spreadsheets.", "Assign, note, hold, escalate, record payment, close, write off; POPIA requests; board PDF from the server.", "Exported case and network CSVs and a board PDF.", "Record a R 5 000 repayment and see the balance update.", "Case desk API, server PDF (jsPDF).", "LIVE")
feat("Recovery", "Bank reconciliation", "Recovered money is claimed but never matched to the bank.", "Imports bank and expected-receipt CSVs and proposes exact matches.", "Match proposals and exceptions. Does not change the ledger by itself.", "R 201 500 matched to bank lines; R 38 500 still unmatched.", "Reconciliation engine.", "LIVE")
feat("Recovery", "Dispatch centre", "Letters go out without a second check.", "Holds documents until a second authorised person has reviewed them.", "A dispatch-ready list. Nothing is sent, filed or paid by the app.", "A letter of demand appears here only after the legal reviewer approves it.", "Four-eyes review gate.", "LIVE")
# Value
feat("Value & Reports", "Savings ledger", "Savings claims are vague and cannot be audited.", "Every Rand sits in one of five states: found, protected, recovery started, cash received, bank-reconciled.", "Position, reconciliation and transaction views with receipts.", "Found R 1 280 000; protected R 572 000; recovery started R 1 170 000; received R 240 000; reconciled R 201 500.", "Ledger engine with frozen statement hashes.", "LIVE")
feat("Value & Reports", "Executive board", "Executives get numbers they cannot trace.", "Executive, claims manager and investigator views with links to evidence.", "Traceable KPIs and a draft dossier.", "The CEO clicks \"How are these calculated?\" and sees the source of R 518 375.", "Executive value engine.", "LIVE")
feat("Value & Reports", "Evidence & value", "Different teams need different evidence.", "Value evidence by audience (CFO, investigators, IT) and per record.", "An evidence trail for every value item.", "Finance opens SYN-002 (cash recovered) and sees it is bank-reconciled.", "Value evidence engine.", "LIVE")
feat("Value & Reports", "Rand found", "One defensible headline number is needed.", "Adds only confirmed protected value, bank-reconciled cash and spend avoided. Unreconciled cash and estimates are left out.", "A Rand-found PDF statement.", "R 890 500 = R 572 000 protected + R 201 500 reconciled + R 117 000 avoided.", "jsPDF.", "LIVE")
feat("Value & Reports", "Verification costs", "Insurers overpay for Home Affairs and bureau checks.", "Routes each check to the cheapest suitable option, buys only the fields needed, blocks duplicates and invalid IDs, reconciles provider invoices.", "Estimated, verified and net saving; CFO statement PDF; rate card; invoice reconciliation.", "A monthly death sweep of 100 000 policies buys only the \"alive or deceased\" field in batch: R 1 each instead of R 10.", "Verification cost engine, synthetic policy book, hash-chained ledger.", "LIVE engine; SAMPLE providers")
feat("Value & Reports", "Finance sign-off", "Savings are billed before anyone checks them.", "Each money type stays on its own line; only Finance-approved items can be billed; two sign-offs needed.", "Board PDF and Finance statement, CSV export, deadline clock.", "Finance-approved R 348 500; fees due R 60 850 under the sample fee table.", "Server PDF, sign-off workflow.", "LIVE")
feat("Value & Reports", "Finance & invoices", "Invoices are built by hand.", "Line-item invoice drafts with exact-cent arithmetic.", "An invoice draft for review. Not issued by the app.", "Draft the month's fee invoice from approved savings.", "Draft workbench.", "LIVE (issuing off)")
feat("Value & Reports", "Board reports", "Board packs take days to prepare.", "Executive briefing (5 to 10 slides), detailed forensic report, finance and assurance statement.", "A PDF export, with the source of each slide shown.", "Export the executive briefing PDF the night before the board meeting.", "jsPDF with autotable.", "LIVE")
feat("Value & Reports", "Document studio", "Board and investigation documents are re-typed.", "Creates board and investigation documents from current records, with revisions and independent review.", "Clearly marked draft PDFs.", "Draft a quarterly fraud report from live figures.", "Draft workbench.", "LIVE")
# AI
feat("AI agents", "AI agents hub", "Investigators spend hours on routine reading and checking.", "Describe a task or pick one; it opens in a side panel; nothing runs until a person approves.", "Drafts, checks and findings with sources.", "\"Who else used this certifier?\" returns 4 other claims for review.", "Agent operations API, 27 agents, task contracts.", "LIVE")
feat("AI agents", "Agent Operations Hub", "Managers cannot see what every agent is doing or what is waiting for them.", "One screen with four numbers (running now, needs your OK, done, agents ready), the latest agent activity with progress bars, the team as round icons, and a Needs you card with Approve and Not yet.", "A live picture of the AI team and the next approval.", "The manager opens /hub, sees one browser step waiting, reads it and presses Approve; the task carries on.", "Agent operations API, task contract, approval rules.", "LIVE")
feat("AI agents", "Group room (team chat)", "One question needs many specialists.", "Pick up to 12 specialists, ask once, each replies in turn and sees earlier answers.", "A multi-angle review draft.", "Ask the room what a reviewer should check on an unsigned form.", "Group room engine, local model or rules-only replies.", "LIVE")
feat("AI agents", "Bot builder", "Each insurer has its own checks.", "Build a bot from approved tools, with a purpose, rules, approval level and roles.", "Your own bots, versioned and audited.", "Build a \"Funeral claim screener\" that leads with missing documents.", "Custom bot contracts (patterns from OpenMausBot, Apache-2.0).", "LIVE")
feat("AI agents", "Browser agent (computer use)", "Staff retype searches into public registers.", "Opens an allow-listed site, fills the search, takes screenshots, stops before submit.", "Hashed screenshots and a read result.", "Fill the CIPC search for a parlour's company name.", "Playwright and Chromium in an isolated runner.", "SAMPLE (register access pending)")
feat("AI agents", "Scheduled checks", "Checks are forgotten when people are busy.", "9 jobs from hourly to monthly, each producing drafts.", "Drafted escalations, reports and reviews.", "Monday morning: the weekly duplicate audit draft is waiting.", "Scheduler, ops screen.", "LIVE")
feat("AI agents", "Agent connections", "Evidence sits in e-mail, chat and drives.", "Read-only search across 13 work apps; drafts only; correlate across tools.", "Hashed attachments and correlated leads.", "A WhatsApp message and a Drive file both mention the same parlour.", "Composio (demo only), replaced by the insurer's own integrations.", "SAMPLE")
# Compliance
feat("Compliance", "Controls and audit trail", "Regulators and auditors ask for evidence of controls.", "10 controls (CG-01 to CG-10), agent analytics, recorded audit events, regulatory research.", "CSV exports and an auditable control list.", "Show the auditor that no adverse decision is automated (CG-01, POPIA s71).", "Audit store, compliance engine.", "LIVE")
feat("Compliance", "Evidence vault", "Evidence can be changed after the fact.", "Seals each item with a SHA-256 hash chain and a Merkle root; tags each item by strength; tamper check.", "A tamper-evident evidence record with inclusion checks.", "Run the tamper check: 6 of 6 records intact.", "Pure TypeScript SHA-256, hash chain, Merkle tree.", "LIVE")
feat("Compliance", "Consent", "Policies are taken out on people who never agreed.", "Consent and channel gaps, burner-SIM signals, WhatsApp/USSD consent simulator with a silent \"Not Me\" duress option.", "Consent gap lists and duress alerts.", "21 of 30 third-party policies; 5 missing consent; R 2 000 000 exposed.", "Consent engine.", "SAMPLE channel")
feat("Compliance", "POPIA and privacy", "POPIA breaches carry fines and reputational damage.", "Consent coverage, retention, rights requests (access, correction, deletion), breach-alert drafts, ID masking by role.", "A monthly POPIA review draft.", "Log a deletion request and track it to closure.", "POPIA API, role masking.", "LIVE")
feat("Settings & Help", "Sign-in, roles and two-factor", "Shared logins break accountability.", "Organisation accounts, roles, RFC 6238 two-factor codes, tenant isolation. Google sign-in shows only on hosts where it is set up.", "Every action tied to a named person.", "Maria (forensics) and the finance user see different screens.", "Identity service, TOTP, RBAC matrix.", "LIVE")
feat("Settings & Help", "Sample role logins (14 roles)", "A buyer wants to see the app through the eyes of each role, without setting up accounts.", "The sign-in page lists 14 fictional role accounts (for example claims.manager@sample.claimtrace.test). Tap one, then press Sign in. Only on hosts that hold sample data; never on a host set up for insurer data.", "A role-by-role demo in seconds.", "In the pitch, sign in as Finance, then as Investigator, and show how the screens differ.", "Signed tokens (HMAC-SHA256), scrypt password hashing, role matrix.", "LIVE (sample host)")
feat("Settings & Help", "Help: worked example, acceptance map, voice", "New users need to learn fast.", "A clean claim and a fraud claim worked end to end; a map of acceptance tests; the voice command list.", "Self-service training.", "A new assessor watches the clean claim go through in 4 steps.", "Static guides.", "LIVE")
feat("Settings & Help", "Ops: errors, analytics, bug reports", "Problems are reported by e-mail and lost.", "Report a bug from any screen; error log; privacy-safe usage analytics.", "Triage list for the admin.", "A user reports a broken export with a screenshot.", "Self-hosted error and analytics endpoints. Nothing sent abroad.", "LIVE")

S.append(("Every feature: problem, deliverable, example, technology", [
    ('p', "One row per feature, grouped by the menu. \"Deliverable\" is what the insurer can hold in their hand afterwards."),
    ('features', F),
]))

# ---------------------------------------------------------------- 5 AI
AGENTS = [
    ["Investigator Lead & Evidence Pack Assistant", "Claims role", "Findings are scattered.", "A balanced case brief from source-backed findings."],
    ["Claims SLA & Completeness Coordinator", "Claims role", "Clock breaches and missing documents.", "Clock status (2 + 14 business days) and a list of missing documents."],
    ["Document Evidence Analyst", "Claims role", "Inconsistent or reused documents.", "Missing documents, extraction gaps, possible duplicate media."],
    ["Entity & Geospatial Verification Analyst", "Claims role", "Living-person signals, odd registration offices, certifier clusters.", "Relationship and location anomalies, with innocent explanations."],
    ["Network, Timeline & Payout Pattern Analyst", "Claims role", "Rings and suspicious timing.", "Material relationships and timing patterns."],
    ["Tool & Integration Auditor", "Claims role", "Treating a simulated check as live.", "A matrix of what is live, simulated or unavailable."],
    ["Death-Event Corroboration", "Specialist", "Fake or unproven deaths.", "Corroboration across independent evidence groups."],
    ["Recovery and Asset", "Specialist", "Unrecovered money.", "Recovery cases, savings ledger and value trail."],
    ["Intake & FNOL Triage", "Specialist (planned)", "Slow first notice of loss.", "Planned. A person does this today."],
    ["Policy Servicing", "Specialist (planned)", "Endorsements and changes.", "Planned."],
    ["Payout Operations", "Specialist (planned)", "Payment preparation.", "Planned. Payments stay fully human."],
    ["Provider Network Liaison", "Specialist (planned)", "Parlour and doctor coordination.", "Planned."],
    ["Ombud & Complaints", "Specialist (planned)", "Complaint tracking.", "Planned."],
    ["Retention & Lapse Watch", "Specialist (planned)", "Lapses after clawback.", "Planned."],
    ["Public research (Last30Days)", "Research", "Keeping up with public technology changes.", "A dated summary of fixed public repositories. Never people or claim text."],
    ["OSINT worker", "Remote worker", "Public footprint of a deceased or claimant.", "Maigret, SpiderFoot and Social Analyzer results, only after four-eyes approval and a lawful basis."],
    ["Private document worker", "Remote worker", "Document arithmetic on sample documents.", "Checked document sums. Named reviewer sign-in only."],
    ["Browser agent", "Browser", "Manual register searches.", "A filled search form and screenshots; stops before submit."],
    ["Hourly PPR sweep", "Scheduled job", "Missed regulated deadlines.", "Draft escalations for due or breached claims."],
    ["Daily scoring", "Scheduled job", "Stale integrity scores.", "Refreshed agent and provider scores."],
    ["Daily missing docs", "Scheduled job", "Claims stuck waiting for documents.", "Draft document requests."],
    ["Weekly duplicate audit", "Scheduled job", "Duplicate payments.", "A duplicate summary report."],
    ["Weekly graph audit", "Scheduled job", "Unreviewed clusters in the relationship graph.", "A cluster report."],
    ["Monthly retrospective", "Scheduled job", "Lessons not learned.", "Decisions, overturns and false-flag learnings."],
    ["Monthly finance pack", "Scheduled job", "Month-end reporting effort.", "Savings statement and fee summary."],
    ["Monthly POPIA review", "Scheduled job", "Privacy gaps.", "Consent coverage, retention and open rights requests."],
    ["Monthly security review", "Scheduled job", "Access risks.", "Access patterns, cross-tenant denials, audit coverage."],
]
TEAM12 = [
    ["ClaimTrace assistant", "General questions and plain-language draft help."],
    ["Investigator Lead & Evidence Pack Assistant", "A balanced, reviewable case brief."],
    ["Claims SLA & Completeness Coordinator", "Document completeness and the regulated clock."],
    ["Document Evidence Analyst", "Missing documents, inconsistencies, provenance, duplicate media."],
    ["Entity & Geospatial Verification Analyst", "Relationship and location anomalies, with innocent explanations."],
    ["Network, Timeline & Payout Pattern Analyst", "Relationships and timing patterns a single-claim review misses."],
    ["Tool & Integration Auditor", "What is genuinely connected, simulated or unavailable."],
    ["DevSecOps & Privacy Assurance Analyst", "Security findings, access, residency and privacy readiness."],
    ["Consent & Insurable-Interest Analyst", "Presence and independence of consent evidence."],
    ["Estate & Benefit Authority Analyst", "Executor, estate and beneficiary-authority documents."],
    ["Agent Remuneration Auditor", "Early claims, lapses after clawback, commission flows, shared contacts."],
    ["Authorised Public-Source Research Analyst", "Public sources, with exact source, access time and limits."],
]

S.append(("The AI: how it works and how it works with the software", [
    ('h2', "The big idea in one paragraph"),
    ('p', "ClaimTrace is software first and AI second. The rules engine does the counting and checking: duplicates, clocks, ID checksums, SIM timing, hash chains, Rand totals. These are fixed rules a person can read and audit. The AI sits on top, as a team of assistants that read, summarise, draft, fetch and suggest. They never decide a claim, never pay, never send a message and never press submit. Every AI output is a draft that a named person approves."),
    ('h2', "Three layers"),
    ('table', ["Layer", "What it does", "Example"], [
        ["1. Rules engine (always on)", "Fixed, testable rules. Gives the same answer every time.", "\"SIM swapped within 72 hours before a bank-detail change.\""],
        ["2. AI workers (optional)", "Read the rule results and evidence; write briefs, drafts and suggestions.", "\"Here is a balanced brief on SYN-CLM-001 with three missing documents.\""],
        ["3. People (always in charge)", "Approve, decline, escalate, sign off. Two people for adverse or financial steps.", "The Head of Forensics approves the brief; a second person approves a decline."],
    ]),
    ('h2', "Where the AI model runs"),
    ('bullets', [
        "Default mode is \"rules only\": no AI model is called at all. Replies come from the rules and are labelled as such.",
        "The optional \"local\" mode runs an approved open model on the insurer's own server (loopback address only), through the NahaLabs intelligence SDK.",
        "Cloud AI models are switched off in code. No claim text goes to an overseas model. This answers the POPIA and residency question directly.",
        "Every AI call is logged in the audit trail with who asked, for which workspace and when.",
    ]),
    ('h2', "Safety rules every AI worker obeys"),
    ('bullets', [
        "No agent can approve, reject or pay a claim.",
        "No agent presses submit on any form. Submit is always a person.",
        "Leads, not findings: every flag comes with an innocent explanation.",
        "OSINT on a person needs two named approvers and a recorded lawful basis.",
        "Real ID numbers and e-mail addresses are blocked from chat (9+ digit numbers and e-mails are rejected).",
        "Bot instructions that ask for autonomy (\"auto-submit\", \"approve claims\", \"pay without\") are refused when the bot is built.",
    ]),
    ('h2', "All 27 agents and the problem each solves"),
    ('table', ["Agent", "Type", "Problem it solves", "What it delivers"], AGENTS),
    ('note', "Claims-role and research agents run read-only checks freely. Every other agent asks before each step."),

    ('h2', "The group room: the AI team chat"),
    ('p', "Open AI agents, then the \"Ask the team\" card. The chat panel has four tabs: Group room, Ask one agent, Meeting notes and Meet the team."),
    ('bullets', [
        "1. You (the manager) pick the case and tick \"I am using fictional data only\".",
        "2. You pick which of the 12 specialists join (1 to 12).",
        "3. You ask one question.",
        "4. Each specialist answers in turn, speaking for its own lane. Each one sees the question and the earlier answers in the same round, so later answers build on earlier ones.",
        "5. Each reply shows whether it came from the model or is a sample reply, and which model, if any.",
        "6. If you ask the same thing twice, ClaimTrace offers to save it as a reusable skill. One click reruns it with the same specialists.",
        "7. If you ask for a browser job in the chat (\"go to this page\", \"fill the call-back form\"), the room shows a proposal card with every step. Nothing runs until you press Approve.",
    ]),
    ('h3', "The 12 specialists in the room"),
    ('table', ["Specialist", "What it must deliver"], TEAM12),
    ('h3', "What the AI workers must deliver"),
    ('bullets', [
        "A written answer in its own lane, in plain language.",
        "The source documents it relied on, or the ones still needed.",
        "Innocent explanations next to any concern.",
        "The next human step (what the reviewer should do).",
        "A clear label: AI draft for human review. No decision, no payment, no message.",
        "For browser and fetch tasks: screenshots with SHA-256 fingerprints and an audit entry.",
    ]),
    ('h3', "How a person joins the group chat"),
    ('bullets', [
        "The person running the room is the human in the chat. They post the question, read every answer, and approve or decline any proposed action.",
        "A person can hand an agent's draft to another specialist to correct (up to 3 hand-offs) and add their own note.",
        "Colleagues join through the shared workspace: they sign in to the same organisation and see the same case, decisions and audit trail. Any decision a draft leads to goes to Needs your OK, where a second named person approves.",
        "Meeting notes: paste a meeting transcript and ClaimTrace lists the action points, decisions and open questions, quoting each line. Copy them, download a CSV, or post them to the team's Slack channel through a Slack webhook.",
        "For live talk between people, use Investigation rooms (below).",
    ]),

    ('h2', "Investigation rooms: people and agents, live"),
    ('p', "Open Rooms in the menu or the phone bottom bar. Four sample channels: CT-10482 team room, Funeral claims desk, Recoveries, and Compliance and POPIA."),
    ('bullets', [
        "1. Type your name and role and join. Signed-in users join under their own name.",
        "2. Messages appear instantly for everyone in the room, on any device. The header shows how many people are online.",
        "3. People show as initials; agents show as round coloured icons with tinted bubbles. The Chief's summary is a navy \"Final\" bubble.",
        "4. Ask an agent with @ (for example @policy, @identity, @address). @team asks the Chief. Agents give short sample answers and never decide.",
        "5. Quick actions in the CT-10482 room: Request more checks, Upload evidence, and Approve recommendation. Approve asks you to confirm first and only records your decision as a message; it does not change the claim.",
        "6. Limits: 600 characters per message, 20 messages a minute per connection. Visitors share one public sample room; signed-in users see only their own organisation's rooms.",
        "Honest note: room messages are held in server memory (the last 300 per room) and clear when the server restarts. They are not yet part of the sealed evidence record.",
    ]),

    ('h2', "Bot builder: how users create their own bots"),
    ('p', "Only the Head of Forensics or Compliance can build bots. The builder sits under AI agents > My agents > Bot builder."),
    ('table', ["Step", "What you fill in", "Rules"], [
        ["1. Start", "Start blank, or pick a template.", "Templates: Funeral claim screener, Document consistency checker, Register look-up bot, Request letter drafter."],
        ["2. Name", "A short name.", "Up to 60 characters, one line."],
        ["3. Rules it applies", "Which specialist's lens the bot uses (for example investigator lead or document evidence).", "Six lenses to choose from."],
        ["4. Purpose", "One sentence on what it is for.", "Up to 280 characters."],
        ["5. Instructions (optional)", "Style and checks, e.g. \"Lead with what is missing.\"", "Up to 2 000 characters. Requests for autonomy are refused."],
        ["6. Tools", "Up to 4 of: claim brief, evidence lookup, public research, OSINT request, browser form fill, draft a note.", "Each tool has a fixed effect: read-only, draft, browser fill or four-eyes."],
        ["7. Approval", "\"Read-only runs freely\" or \"Ask before every task\".", "Any tool that drafts, fills or does OSINT always needs approval."],
        ["8. Who may run it", "Pick roles: forensics, legal, finance, underwriter, compliance.", ""],
        ["9. Browser playbook", "If the bot uses the browser: steps in visible field names.", "The last step always stops before submit."],
        ["10. Create, then activate", "Create bot. It starts as a draft.", "If it drafts, fills forms or requests OSINT, a second person must activate it. You can pause it any time. Every change is versioned in the bot change log."],
    ]),
    ('h3', "Other ways to shape a bot"),
    ('bullets', [
        "Template marketplace: 8 ready-made life and funeral bots (for example \"Life: late beneficiary change\", \"Funeral: parlour and payout patterns\"). Preview the notes, then \"Add to my team\".",
        "Teach this agent: give a specialist up to 20 short notes such as \"always list the missing document first\". Notes shape style and checks; they cannot widen the bot's powers.",
        "Saved skills: a repeated question becomes a one-click skill.",
    ]),

    ('h2', "Computer use: how agents use their own browser"),
    ('p', "\"Computer use\" means an agent works a web page the way a person would: open, read, type and click. In ClaimTrace it is fenced in tightly. Four kinds of browser task exist:"),
    ('table', ["Task", "What it is for", "How it is kept safe"], [
        ["Browser task (public register)", "Fill the search on an approved public register such as CIPC or HPCSA, read the record, capture it.", "Step plan shown first; Run or Skip each step; typing and clicking need Approve; stops before submit. Register access is a labelled placeholder today."],
        ["Form fill from chat", "Fill a form with proposed values (practice call-back form).", "You see every field and value first. Fill only after Approve. Always stops before Submit. Payment, login, banking and card forms are refused outright."],
        ["Portal fetch", "Sign in to a claims portal, fetch tables (claims register, payments), take screenshots.", "Practice portal only today. Sign-in is used once and held in memory, never stored. Real portals plug into the hosted worker later, never with stored passwords."],
        ["Web read", "Open a public web page and pull out an answer.", "Read-only. No forms, logins, posts or purchases. The record is a SHA-256 fingerprint of what was read."],
    ]),
    ('h3', "The isolated portal runner"),
    ('bullets', [
        "A separate browser worker (Playwright driving Chromium) that only talks to approved addresses.",
        "It blocks every outside address and every write request at the network layer.",
        "Only synthetic case references on an assigned list can be opened.",
        "\"Request final submission\" never clicks anything. It always returns \"human approval required\".",
        "Every screenshot is fingerprinted; every action goes into a hash-chained audit log.",
        "A recorded flow can be saved as a skill (a list of steps, not a script) and replayed only with a one-time approval token.",
        "Results go into the evidence vault only after a reviewer approves.",
    ]),
    ('h3', "Example"),
    ('p', "An investigator types \"Check Eternal Rest Funeral Parlours on CIPC\". The agent shows four steps: open the registry page, read the company record, type the company name, click Search. Steps 1 and 2 run on Run; steps 3 and 4 need Approve. The agent captures screenshots, shows what it found (company, year registered, directors), and stops. A person decides what happens next."),

    ('h2', "Scheduled checks (9 jobs)"),
    ('table', ["Job", "How often", "What it drafts"], [
        ["PPR sweep", "Hourly", "Escalation notices for due or breached claims."],
        ["Scoring", "Daily", "Refreshed agent and provider integrity scores."],
        ["Missing documents", "Daily", "Document requests."],
        ["Duplicate audit", "Weekly", "A duplicate summary across open claims."],
        ["Graph audit", "Weekly", "A report on unreviewed clusters."],
        ["Retrospective", "Monthly", "Decisions, overturns and false-flag lessons."],
        ["Finance pack", "Monthly", "Savings statement and fee summary."],
        ["POPIA review", "Monthly", "Consent, retention and rights requests."],
        ["Security review", "Monthly", "Access patterns and cross-tenant denials."],
    ]),
    ('note', "Jobs prepare drafts only. Nothing sends, holds or books by itself."),
]))

# ---------------------------------------------------------------- 6 verification
S.append(("Verification: fake deaths, SIM and RICA, and cheaper Home Affairs checks", [
    ('h2', "How a suspicious death is checked"),
    ('p', "ClaimTrace never says \"fake death\". It says whether the death is corroborated, partly corroborated, has a data gap, or has conflicts for a person to review. Three tools work together."),
    ('h3', "1. The six-step death checklist (free checks first)"),
    ('table', ["Step", "What to do", "Source", "Cost"], [
        ["1. Original death report", "Get the original death notice (form DHA-1663) and confirm it with Home Affairs through the insurer's accredited channel.", "Department of Home Affairs", "Official channel (paid)"],
        ["2. Estate file", "Search for a deceased-estate file in the name and ID. No file weeks later is a lead, not a finding.", "Master's Deceased Estates Online", "Free"],
        ["3. Gazette notice", "Search deceased-estate notices (Forms J187/J29) and compare the executor with the claimant.", "Gazettes.Africa", "Free"],
        ["4. Funeral parlour", "Call the parlour on an independently found number and confirm the service took place.", "Claim documents", "Free"],
        ["5. Certifying doctor", "Contact the doctor through practice records, not the number on the form.", "Claim documents", "Free"],
        ["6. Trust payout", "If the payout goes to a trust, look up its beneficial owners.", "Master's Trust register", "Free"],
    ]),
    ('h3', "2. Seven-point corroboration (case workspace)"),
    ('p', "Home Affairs death record, biometric validation, funeral home, hospital information, employer information, other corroboration, and the human determination. Each shows Verified or Pending, with the supporting material. Not every point applies to every case."),
    ('h3', "3. The corroboration engine"),
    ('bullets', [
        "Needs at least two independent groups of evidence: medical, mortuary, police, community, financial or telecom.",
        "Looks for conflicts: activity on the deceased's phone, bank or policy after the death; the same death claimed twice; the same certificate, doctor signature or mortuary on other claims.",
        "Every conflict becomes a human review task with innocent explanations (a family member using the phone, for example).",
    ]),
    ('h3', "Example"),
    ('p', "SYN-CLM-001, R 180 000: the death was reported by word of mouth, the registering office is unusual for the area, and there is a living-person signal. Biometric validation stays Pending. The investigator checks for an estate file (none), calls the parlour on an independent number, then requests the original death notice. Only then does the team pay for a Home Affairs confirmation."),

    ('h2', "How SIM-swap, RICA and mule-account checks work"),
    ('table', ["Rule", "What fires it", "Innocent explanation shown"], [
        ["S1", "SIM swap within 72 hours before a bank-detail change.", "A lost phone is often replaced just before bank details are updated."],
        ["S2", "SIM swap within 168 hours (7 days) before the claim.", "A bereaved family may change SIM or number around a death."],
        ["S3", "SIM younger than 30 days.", "A new SIM after a lost or stolen phone."],
        ["S4", "More than one number in 90 days.", "People change numbers when they change networks."],
        ["S5", "Number shared with an agent or another claim.", "Families often share one phone."],
        ["RICA", "The RICA name and address do not match the claimant.", "Shown on the RICA tab with the record."],
        ["M1", "Bank account younger than 90 days.", "New accounts are opened for estates."],
        ["M2", "5 or more credits in 30 days.", "Shown with the facts."],
        ["M3", "Credits from 3 or more unrelated payers.", "Shown with the facts."],
        ["M4", "Paid out within 48 hours of the credit.", "Shown with the facts."],
    ]),
    ('bullets', [
        "The SIM and RICA view gives a fixed-rule score (not AI), a timeline, innocent explanations and a step-up plan.",
        "A payment hold can be proposed but never applied automatically. A named person approves it.",
        "Status: SAMPLE. There is no live telco connection yet. The connector is built to the CAMARA standard that SA networks are adopting, so it can switch on when a telco contract is signed.",
    ]),

    ('h2', "Saving money on Home Affairs checks (R 10 real-time and R 1 per field)"),
    ('p', "Since 1 Jul 2025 Home Affairs charges R 10 for a real-time check and R 1 per field in a batch. Most insurers pay the full real-time price, often through a reseller with a markup, and often buy every field. ClaimTrace saves money with four levers:"),
    ('table', ["Lever", "How it saves", "Example"], [
        ["1. Tier and provider routing", "Sends each check to the cheapest suitable route: batch where time allows, real-time only when a live claim needs it.", "A book sweep is never real-time."],
        ["2. Field minimisation", "Buys only the fields the job needs. The ID number is free; each other field costs R 1 in batch.", "A death sweep buys only \"alive or deceased\": R 1 instead of R 9 for all nine fields (89% less)."],
        ["3. Duplicates blocked", "Stops the same person being checked twice in a short time.", "Two departments ask about the same ID on the same day: one charge, not two."],
        ["4. Invalid IDs stopped", "Runs the free SA ID checksum first. Invalid IDs are never sent.", "A mistyped ID is caught for free instead of costing R 10."],
    ]),
    ('h3', "What each job buys"),
    ('table', ["Job", "Fields bought", "Batch cost", "Real-time cost"], [
        ["Book sweep (alive or deceased)", "Alive or deceased", "R 1", "Never real-time"],
        ["Death claim check", "Forenames, surname, alive or deceased, date of death", "R 4", "R 10 (only when the claim is live)"],
        ["New policy identity check", "Forenames, surname, date of birth, alive or deceased", "R 4", "R 10 (when live)"],
        ["Beneficiary tracing", "Forenames, surname, marital status, alive or deceased", "R 4", "Never real-time"],
    ]),
    ('h3', "Worked example: a 100 000-policy book swept every month"),
    ('table', ["Approach", "Cost per month"], [
        ["Real-time check per policy (R 10)", "R 1 000 000"],
        ["Batch, all nine fields (R 9)", "R 900 000"],
        ["ClaimTrace: batch, death field only (R 1)", "R 100 000"],
        ["ClaimTrace, after invalid IDs and duplicates are removed (say 3%)", "about R 97 000"],
    ]),
    ('p', "A sweep also finds policyholders who have died but whose premiums are still collected, or whose claims were never lodged: these appear as death leads for a person to confirm."),
    ('h3', "Other parts of the Verification costs page"),
    ('bullets', [
        "Run a check: pick a job and see the route, fields and price before running.",
        "Book sweep: sweep the sample book and get death leads.",
        "Invoices: load a provider invoice and reconcile it line by line against the ledger.",
        "Rate card: enter signed contract rates; a contract rate always beats the reference price.",
        "Ledger: every check is recorded in a hash-chained ledger.",
        "Pilot mode: Active (route to cheapest) or Shadow (record what it would have saved without changing anything). Finance or Compliance can switch.",
        "Sample fee model on the page: 20% of verified saving, minimum R 5 000 a month.",
        "Status: the engine is LIVE; the providers (Home Affairs OVS, two sample intermediaries) are SAMPLE. Experian, VerifyNow and XDS/TransUnion are listed but need contracts. Before go-live: a Home Affairs access agreement, a confirmed ClaimTrace role (agent, operator or reseller), contracts that allow batching, and a POPIA operator agreement.",
    ]),

    ('h2', "Other verification tools"),
    ('bullets', [
        "Document forensics: PDF edits, date conflicts, serial numbers, ID checksums, reused signatures and photos.",
        "Address check: open map, street photo and a fingerprint of each record.",
        "Bank account checks (AVS-R): SAMPLE only. Never presented as a live bank check.",
        "CIPC and HPCSA registers: labelled placeholders that stop before submit and never invent a result.",
    ]),
]))

# ---------------------------------------------------------------- 7 packaging
S.append(("How reports, evidence and the court pack are put together", [
    ('h2', "1. Evidence: sealed as it comes in"),
    ('bullets', [
        "Every document, photo, screenshot or capture goes into the evidence vault (drag and drop, camera or browse).",
        "Each item must be tagged by strength: Verified fact, Documented allegation, Inference, Hypothesis or Unknown. The tag cannot be left empty.",
        "Each item gets a SHA-256 fingerprint and is linked to the one before it (a hash chain). Changing any item breaks the chain.",
        "A Merkle root gives one fingerprint for the whole vault, and each item can be checked against it.",
        "\"Run tamper check\" re-checks every link. \"Simulate tamper attack\" shows what a broken chain looks like.",
        "Agent screenshots and map captures are sealed only after a reviewer approves.",
        "Honest note: this is tamper-evident custody. It is not a legal admissibility ruling. A court still decides.",
    ]),
    ('h2', "2. The case file"),
    ('p', "The case workspace pulls the sealed evidence, timeline, death corroboration, relationships, map, SIM/RICA/bank results, document checks, AI findings, human decisions and audit history into one file. \"Make video summary\" renders a 30-second slide video for adjusters."),
    ('h2', "3. Reports"),
    ('table', ["Report", "Who it is for", "How it is made"], [
        ["Executive briefing (5 to 10 slides)", "Board and executives", "Reports page > Export as PDF. Each slide shows its source (savings ledger, Needs your OK, case workspace, AI workforce, audit)."],
        ["Detailed forensic report", "Investigators, legal", "Case-level findings, method and evidence."],
        ["Finance and assurance statement", "CFO, auditors", "Transaction-level calculations, reconciliation and sign-offs."],
        ["Board PDF and Finance statement", "Board, Finance", "Made on the server after two Finance sign-offs (Finance sign-off page)."],
        ["Rand-found statement", "CFO", "PDF of confirmed value only."],
        ["CFO verification statement", "CFO", "PDF from the Verification costs page."],
        ["CSV exports", "Analysts", "Leads, cases, network report, agent analytics, ledger."],
        ["Document studio drafts", "Board, investigators", "Draft PDFs marked as drafts, with revisions and an independent review."],
    ]),
    ('h2', "4. The court-preparation and legal pack"),
    ('table', ["Document", "What it is", "Where"], [
        ["Letter of demand", "Demands repayment within 14 days, with the claim, policy and basis for recovery filled in.", "Recovery"],
        ["Rule 46A notice", "The notice needed before executing against a primary residence.", "Recovery"],
        ["Section 300 referral memo", "Referral under CPA s300 (criminal compensation order).", "Recovery"],
        ["Attorney / AFU handover pack", "Bundles the case, evidence references and recovery position for the attorney or the Asset Forfeiture Unit.", "Recovery > Draft handover"],
        ["Counsel review pack", "Source-linked pack after testing the recovery maths (sale proceeds less bonds, arrears and costs).", "Legal escalation"],
    ]),
    ('p', "Every legal document carries the banner \"SAMPLE DRAFT, NOT LEGAL ADVICE, requires review and signature by the insurer's legal panel\"."),
    ('h2', "5. Review and dispatch"),
    ('bullets', [
        "Draft in Inquiries, Legal, Finance or Document studio.",
        "A different authorised person reviews it.",
        "Only then does it appear in the Dispatch centre.",
        "ClaimTrace itself never sends, files or pays. The insurer's own channels do.",
    ]),
]))

# ---------------------------------------------------------------- 8 connections
S.append(("Connections: stakeholders and third-party tools", [
    ('h2', "Stakeholders and how each one uses ClaimTrace"),
    ('table', ["Stakeholder", "What they do in ClaimTrace", "What they get"], [
        ["Claims assessors and managers", "Work the claims queue and Needs your OK.", "Faster honest claims, held risky ones."],
        ["Head of Forensics and investigators", "Case workspace, checks, AI team, bot builder.", "Complete case files."],
        ["Legal and recoveries", "Recovery desk, legal escalation, dispatch.", "Legal drafts and recovery ranking."],
        ["Finance and CFO", "Savings ledger, Finance sign-off, bank reconciliation, verification costs.", "Signed-off numbers and statements."],
        ["Compliance and Information Officer (DPO)", "Compliance, vault, consent, POPIA.", "Evidence of controls and privacy."],
        ["Underwriters", "Risk scores, agent and provider patterns.", "Feedback on bad business."],
        ["Board and executives", "Executive board, reports.", "Traceable board packs."],
        ["Claimants and families", "Not users. Benefit from the fast track, neutral wording and an appeal route.", "Fair, faster treatment."],
        ["Funeral parlours, doctors, employers", "Contacted by people using independently found numbers.", "Confirmation requests, never accusations."],
        ["Home Affairs, Master's office, Gazette", "Death and estate sources.", "Checks through official channels or free public sources."],
        ["Banks, telcos, bureaus", "Bank account checks, SIM/RICA, identity checks.", "Via contracted connectors (sample today)."],
        ["Attorneys, counsel, SAPS, AFU", "Receive handover packs.", "Evidence-backed packs."],
        ["Regulators and ombud (FSCA, PA, Information Regulator, FAIS/Insurance ombud)", "Rely on the audit trail and clocks.", "Defensible decisions."],
    ]),
    ('h2', "Third-party tools and services"),
    ('table', ["Tool or service", "Used for", "Status"], [
        ["Insurer claims system (REST or webhook)", "Bringing claims in.", "LIVE on mock feeds; profiles for API key and bearer token"],
        ["CSV / Excel / PDF / scans", "File intake.", "LIVE"],
        ["OpenStreetMap, MapLibre, OpenFreeMap", "Address search and maps.", "LIVE"],
        ["Panoramax / Mapillary", "Open street-level photos.", "LIVE (Mapillary when a key is set)"],
        ["Google Maps", "Optional, only if the insurer supplies a key.", "Not used by default"],
        ["Home Affairs OVS and resellers (Experian, VerifyNow, XDS/TransUnion)", "Identity and death checks.", "SAMPLE / contract needed"],
        ["Telco SIM-swap and RICA (CAMARA standard)", "SIM checks.", "SAMPLE"],
        ["BankservAfrica AVS-R and DebiCheck", "Bank account checks.", "SAMPLE source"],
        ["Deeds Office, WinDeed, CIPC", "Property and company tracing.", "SAMPLE source; CIPC placeholder"],
        ["HPCSA register", "Doctor checks.", "Placeholder"],
        ["XTND, Astute, ICB exports", "Industry data.", "SAMPLE source"],
        ["WhatsApp Business and USSD", "Consent confirmation.", "SAMPLE source"],
        ["Gmail, Calendar, Drive, Outlook, OneDrive, Teams, Slack, WhatsApp, Salesforce, HubSpot, Jira, Trello, Notion", "Read-only evidence search and drafts.", "SAMPLE via Composio (demo only, replaced by the insurer's own integrations)"],
        ["Slack incoming webhook", "Posting meeting action points.", "LIVE (the insurer's webhook)"],
        ["SAFLII and public research sources", "Court cases and research.", "LIVE research worker (sign-in)"],
        ["Maigret, SpiderFoot, Social Analyzer", "OSINT public footprint.", "Separate worker, four-eyes approval"],
        ["GitHub Actions", "Hosted batch runs for sample skills.", "Needs setup"],
        ["PostgreSQL", "Optional database.", "Optional (local store by default)"],
    ]),
    ('h2', "Technology behind ClaimTrace"),
    ('table', ["Part", "Technology"], [
        ["Web app", "React, Vite, Tailwind, Inter font, lucide icons, Recharts and D3 charts, Fabric.js annotation."],
        ["Server", "Node.js with Express (TypeScript), local write-through store or PostgreSQL."],
        ["Maps", "MapLibre, OpenFreeMap tiles, OpenStreetMap search, Panoramax or Mapillary photos."],
        ["Documents", "PDF.js, Tesseract OCR, ExcelJS, jsPDF and autotable, Python document lab."],
        ["Video", "node-canvas and ffmpeg (no audio, no outside calls)."],
        ["Voice", "Vosk speech recognition in the browser."],
        ["AI", "NahaLabs intelligence SDK; rules-only by default; optional local model on the insurer's server."],
        ["Browser agent", "Playwright driving Chromium in an isolated runner."],
        ["Security", "SHA-256 hash chain and Merkle tree, RFC 6238 two-factor codes, role-based access, tenant isolation."],
        ["Hosting", "Sample deployment today; production must be in South Africa (AWS af-south-1 or Azure SA North)."],
    ]),
]))

# ---------------------------------------------------------------- 9 buttons
B = {}
B["Header (every page)"] = [
    ("ClaimTrace logo", "Goes back to Home."),
    ("Search modules", "Type to jump to any page."),

    ("Notifications (7)", "Opens waiting alerts and clock warnings."),
    ("More options", "Voice command (mic), light or dark theme, about this page, export overview, ledger alerts, report a bug."),
    ("Account", "Sign in or out, see your role."),
    ("i (Info)", "Opens the background detail for the page."),
]
B["Home (/)"] = [
    ("See a worked example", "Opens the clean claim and fraud claim walkthrough."),
    ("Hide introduction", "Hides the intro panel."),
    ("Review what needs you", "Opens Needs your OK."),
    ("Each waiting claim row (e.g. POL-SYN-5104, R 120 000)", "Opens that claim's decision."),
    ("See all that need you", "Opens the full queue."),
    ("Open evidence & value", "Opens the money evidence page."),
    ("Run a look-back", "Opens Look-back to check claims already paid."),
    ("Review what needs you", "Opens Needs your OK."),
    ("Open a team room", "Opens Investigation rooms."),
    ("Open the claims queue", "Opens Claims, ranked by deadline and amount."),
]
B["Needs your OK (/needs-ok)"] = [
    ("Each claim row", "Opens the decision panel for that claim."),
    ("5 checklist boxes", "Must be ticked before a decision can be recorded."),
    ("Record: cleared as innocent", "Records that the innocent explanation was confirmed."),
    ("Record: keep investigating", "Keeps the case open."),
    ("Escalate for second approval", "Sends it to a second named person."),
]
B["Claims queue (/claims)"] = [
    ("Search, previous/next page, view options", "Find and page through claims."),
    ("Claim row (e.g. SYN-CLM-001)", "Opens the claim."),
    ("Tabs: Summary, Sources, Agent, Delay notice", "Switch the claim view."),
    ("About these indicators", "Explains each signal."),
    ("Load sources and assemble view", "Pulls the source documents into one view."),
    ("Sync context", "Refreshes the claim context for the agent."),
    ("Agent history", "Shows actions the agent took."),
    ("View 9 agent guardrails", "Lists the rules the agent obeys."),
    ("Run agent analysis", "Runs the AI review (draft only)."),
    ("About delay notices / Try a blocked example / Check and record notice", "Checks whether a delay notice is lawful and records it."),
]
B["Finding reviews (/finding-reviews)"] = [
    ("Sign in for workspace access", "Sign in to see permitted records."),
    ("Find permitted workspace records", "Search records you may see."),
    ("Open workspace finding reviews", "Open the review list."),
    ("Read notification draft", "Read the drafted notice."),
]
B["Inquiries, Finance & invoices, Document studio, Legal escalation"] = [
    ("New draft", "Starts a new draft linked to a source record."),
    ("Save draft", "Saves a revision for review."),
    ("Add line item / Remove line (invoices)", "Edit invoice lines."),
    ("Start a draft from this scenario (legal)", "Creates a counsel pack draft from the tested scenario."),
]
B["Intake (/intake)"] = [
    ("Upload a file", "CSV, Excel, PDF or scan."),
    ("Test connection", "Checks the claims-system connector."),
    ("Pull claims", "Fetches claims over REST."),
    ("Test a webhook push", "Sends a test push to check webhook set-up."),
    ("About this", "Explains intake and sign-in settings."),
]
B["Look-back (/leakage) and Six-month audit (/retro-audit)"] = [
    ("Upload claims file", "Upload your paid-claims CSV or Excel."),
    ("Load sample file", "38 fictional claims."),
    ("Load synthetic six-month book", "About 2 000 fictional claims with planted patterns."),
    ("Download template CSV", "The column template."),
    ("How the scan works", "Explains the rules."),
    ("About large-file audits / Upload or resume audit / Start another audit / Reload saved historical audit", "Handle 6 to 12-month files in chunks."),
    ("Run the six-month audit", "Runs the chunked audit on the sample."),
]
B["Case workspace (/case-workspace)"] = [
    ("Case picker", "Choose SYN-CLM-001 to 010."),
    ("10 tabs", "Overview, timeline, identity & death, relationships, geospatial, SIM/RICA/bank, documents, AI findings, human decisions, audit."),
    ("Inspect evidence: ...", "Opens the evidence behind that signal."),
    ("Make video summary", "Renders a 30-second adjuster video."),
    ("Open relationships / evidence vault / AI workforce", "Jump to the related page."),
]
B["Risk radar (/risk-radar)"] = [
    ("Claim signals / Provider clusters", "Switch between views."),
    ("Review filter", "All, with signals, or verification gaps."),
    ("Open source", "Opens the source record."),
]
B["Relationship map (/network)"] = [
    ("Entity buttons (address, agent, bank, claim, device, document, doctor, parlour, person, phone, policy)", "Select an entity to see its links."),
    ("Explore ...", "Expands that entity's links."),
    ("Show all 15 leads", "Lists every lead."),
    ("Export these 15 leads (CSV)", "Downloads the leads."),
]
B["Document forensics (/document-forensics)"] = [
    ("Use the sample edited PDF", "Runs the edit scan on a sample."),
    ("Upload the sample PDF file / photo file", "Fingerprints and checks the file."),
]
B["Address check (/address-verification) and Map check (/map-preview)"] = [
    ("How the address check works", "Explains sources."),
    ("Use a sample address", "Fills an address OpenStreetMap can find."),
    ("Verify address", "Searches, shows map and street photo, and fingerprints each record."),
    ("Zoom in / out / rotate", "Map controls."),
    ("Capture this view", "Saves the map view with provenance."),
    ("Open in OpenStreetMap", "Opens the location on OSM."),
]
B["SIM swap & RICA (/sim-rica) and rules (/rule-checks)"] = [
    ("Test scenario picker", "Shared number, office number, unavailable data."),
    ("Approve sample brief for the Vault", "A named reviewer seals the brief."),
    ("Tabs: SIM swap, RICA, Mule accounts, Staged incident, Payments, Catalogue", "Switch rule sets."),
    ("Scenario buttons (e.g. PIN after a SIM swap)", "Run the rules on that scenario."),
]
B["Risk scores (/checks)"] = [
    ("Risk scores / Bank statement forensics / Savings classes / Savings approval", "Switch between the four tools."),
]
B["Research pages (/claim-intelligence, /external-research, /forensic-desk)"] = [
    ("Sign in / Open research workspace / Open signed workspace", "Enter the signed workspace."),
    ("Research search, Court cases, Case library, Regulatory, News, History, Monitoring", "Research areas."),
    ("Overview, Documents, Public leads, Findings & review, Timeline & links, Field capture", "Forensic desk areas."),
]
B["Document intelligence (/document-intelligence) and Annotation (/annotate)"] = [
    ("Document buttons (claim form, payment advice, policy schedule)", "Pick a document."),
    ("Mark document reviewed / Reset", "Record review."),
    ("Generate JSON / Generate CSV", "Export fields."),
    ("Load synthetic sample", "Load an image to mark up."),
    ("Pen, Highlight, Arrow, Box, Note, Move, colours, Undo, Erase, Clear", "Drawing tools."),
    ("Save draft note / Download annotated copy", "Keep the work."),
]
B["Recovery (/recovery)"] = [
    ("Read recorded recovery position", "Reads a recorded case from the recovery API (sign-in)."),
    ("Add / Import case", "Add a recovery case."),
    ("Filters: All, CPA s300, Write-off, Rule 46A, Ring/AFU", "Filter the list."),
    ("Case rows SYN-RC-001 to 024", "Open a case."),
    ("Tabs: Overview, Assets & legal, Scenarios, Draft handover, Human decisions, Tracing", "Case views."),
    ("Generate Attorney / AFU handover pack", "Creates the handover draft."),
    ("Draft brief", "AI drafts a brief for review."),
    ("Record reviewer decision", "Records the human decision."),
]
B["Case and recovery desk (/case-desk)"] = [
    ("Assign / Add note / Hold / Escalate", "Case actions."),
    ("Export cases CSV / Export network report CSV", "Downloads."),
    ("Record payment / Close recovery / Write off", "Recovery actions."),
    ("Sample: pay the rest / write off with a reason / Start a new sample recovery", "Practice actions."),
    ("Download board PDF from the server", "Server-made PDF."),
    ("Log access / correction / deletion request", "POPIA requests."),
    ("Simulate a breach alert", "Drafts a breach alert (sending off)."),
]
B["Bank reconciliation (/bank-reconciliation) and Dispatch (/dispatch)"] = [
    ("Load synthetic CSV example", "Loads sample files."),
    ("Import and propose matches", "Proposes matches."),
    ("Dispatch: no buttons until a reviewed document arrives", "By design."),
]
B["Value pages"] = [
    ("Savings ledger tabs: Position, Reconciliation, Transactions; How the ledger counts", "Ledger views."),
    ("Executive tabs: Executive, Claims manager, Investigator; Review; Open the tray; Open decisions", "Executive views."),
    ("Evidence & value: CFO, Investigation team, IT; value record rows", "Evidence by audience."),
    ("Rand found: Export PDF statement", "Downloads the statement."),
    ("Verification costs tabs: Savings, Run a check, Book sweep, Invoices, Rate card, Ledger", "Cost views."),
    ("Switch to shadow / Run check / Run sweep / Load sample invoice / Reconcile / Add rate / CFO statement (PDF)", "Cost actions."),
    ("Finance sign-off tabs: Summary, Ledger, Board pack, Deadline clock", "Sign-off views."),
    ("Finance sign-off / Export CSV / Generate board PDF and Finance statement", "Sign and export."),
    ("Reports: report type cards, Source links, Export as PDF", "Board reports."),
]
B["Investigation rooms (/rooms)"] = [
    ("Channel names", "Switch room."),
    ("Your name, Your role, Join the room", "Join as a visitor; signed-in users join directly."),
    ("Message box and Send", "Post to everyone in the room; use @ to ask an agent."),
    ("Request more checks", "Asks @team to run the open checks on the claim."),
    ("Upload evidence", "Opens the Evidence vault."),
    ("Approve recommendation, Yes record it, Not yet", "Records a human approval message after a confirm step."),
]
B["Agent Operations Hub (/hub)"] = [
    ("Start a task", "Opens AI agents when nothing has run yet."),
    ("Approve", "Approves the waiting agent step (roles that may approve)."),
    ("Not yet", "Hides the item for now; nothing runs."),
    ("See all", "Opens every approval waiting."),
]
B["AI agents (/ai-agents)"] = [
    ("Tabs: New task, My agents, Needs you, Activity", "Main views."),
    ("Start (with task box)", "Describe a task in words."),
    ("Quick tasks: check address, read sample PDF, look for SIM swap, who else used this certifier", "One-click tasks."),
    ("Task cards: Fetch portal data, Research a question, Read a file, Ask the team, Check an address, Review messages, Run a browser task, Check a SIM, Open a tool", "Open each task in a side panel."),
    ("How it works & safeguards", "Explains the rules."),
    ("My agents: Run, Show all 27, filter, Bot builder", "Agent list and builder."),
    ("Bot builder: template, Start blank, Create bot, Cancel, Activate, Pause", "Build and control bots."),
    ("Needs you: approval queue and bot change log", "Approve agent work."),
    ("Activity: New browser task, Run step, Skip step, Approve step, download screenshot", "Run the browser agent step by step."),
    ("Research sources: New request, Open Forensic Desk / Claim Intelligence / documents", "Research workers."),
    ("Group room: pick specialists, Ask, Save as skill, Approve run / fill / submit, Decline", "Team chat actions."),
    ("Meeting notes: Find action points, Use a fictional example, Copy, Download CSV, Post to Slack, Forget the address", "Transcript to actions."),
    ("Template marketplace: Preview the notes, Add to my team", "Add ready-made bots."),
]
B["Ops (/ops) and Agent connections (/connected-agents)"] = [
    ("Run <job> now (9 buttons)", "Runs a scheduled check now; drafts only."),
    ("App tabs (Gmail ... Notion)", "Pick a connected app."),
    ("Hash attachment", "Fingerprints an attachment for the vault."),
    ("Draft: send reply / create event / share file / post message", "Drafts only, into the approval queue."),
    ("Correlate", "Finds links across apps."),
]
B["Compliance (/compliance), Vault (/vault), Consent (/consent)"] = [
    ("About this, Export CSV, Analyze SYN-CLM-005, Search, paging", "Controls and analytics."),
    ("Control rows CG-01 to CG-10", "Open each control."),
    ("Run tamper check / Simulate tamper attack", "Check the vault chain."),
    ("Drag & drop / Camera capture / Browse files", "Add evidence."),
    ("Append & compute SHA-256 chain", "Seal the item."),
    ("Confirm + comprehension answer / Decline / Silent duress (\"Not Me\")", "Consent simulator."),
    ("All policies / Consent & channel gaps / Silent duress", "Filters."),
]
B["Settings, Sign-in and Help"] = [
    ("Sign in as a sample role", "Lists the 14 fictional role accounts; tap one to fill the form."),
    ("Sign in / Go to sign-in", "Settings and tools need sign-in."),
    ("Sign in with email / Log in to organisation / Continue as visitor / Create organisation account", "Sign-in options."),
    ("Sample accounts (Maria, Sipho, Thandi, Finance, Admin, Lerato)", "Try each role."),
    ("Worked example: clean claim, fraud pattern, Load these sample cases", "Training."),
    ("Voice: Speak the command, command chips, Check command", "Voice commands."),
]

S.append(("Every button, page by page", [
    ('p', "Buttons were collected by crawling all 53 pages of the live app on 29 Nov and updated for the 8 Dec pages (Rooms, Hub, sign-in roles). Repeated row buttons (one per claim or case) are listed once."),
    ('buttons', B),
]))

# ---------------------------------------------------------------- 10 honesty
S.append(("What is live, what is sample, and what is still open", [
    ('h2', "Live today"),
    ('bullets', [
        "Look-back scan (100 000-row files), claims queue, Needs your OK, case workspace, document forensics, address check with open maps.",
        "Savings ledger, Finance sign-off, board PDF, Rand found, reports, bank reconciliation, dispatch gate.",
        "AI agents hub, Agent Operations Hub, group room, live Investigation rooms, bot builder, templates, scheduled checks, browser agent on sample pages.",
        "Ranking fix F-4: 100% of planted fraud High or Medium on every test book; 0% of clean controls in High.",
        "14 sample role logins on the sample host; address check and sample pages work for signed-out visitors.",
        "Evidence vault (hash chain and Merkle root), audit trail, POPIA tools, sign-in with two-factor and tenant isolation.",
        "Verification cost engine (routing, field minimisation, dedupe, invalid ID, invoices, ledger).",
    ]),
    ('h2', "Sample (built, waiting for a contract or access)"),
    ('bullets', [
        "Home Affairs and identity bureaus, telco SIM-swap and RICA, bank account checks (AVS-R), CIPC and HPCSA registers, WhatsApp/USSD consent, Composio app connections.",
    ]),
    ('h2', "Still open"),
    ('bullets', [
        "Early claims 91 to 365 days after cover started can still show Low in the built-in sample (15 of 116 planted claims).",
        "Six screens (Claims list, Case detail, Evidence vault, Address, SIM, Fetch) still to be rebuilt card for card to the new design; the claims table scrolls sideways on a phone.",
        "Room messages are kept in memory only; saving them to the sealed evidence record is next.",
        "Server-made Excel export (F-7).",
        "Production hosting in South Africa (the current deployment is a sample).",
        "Planned specialists: intake triage, policy servicing, payout operations, provider liaison, ombud, retention.",
    ]),
    ('h2', "What the insurer needs to provide for go-live"),
    ('bullets', [
        "A claims export (6 to 12 months) for the free look-back.",
        "Named approvers for each role.",
        "Provider contracts: Home Affairs access (directly or via a reseller), telco, bank verification.",
        "A POPIA operator agreement and a South African hosting choice.",
    ]),
]))

# ---------------------------------------------------------------- glossary
S.append(("Plain-language glossary", [
    ('table', ["Term", "Meaning"], [
        ["Lead", "Something worth a second look. Not a finding."],
        ["Innocent explanation", "A normal reason the signal could appear."],
        ["Four-eyes", "Two different people must approve."],
        ["Protected", "A risky payment stopped before it left."],
        ["Saved", "Confirmed after review and Finance sign-off."],
        ["Found", "Already paid wrongly, found in a look-back."],
        ["Recovered", "Cash back in the bank, matched to a bank line."],
        ["PPR clock", "The regulated claim decision timeline: 2 + 14 SA business days."],
        ["SHA-256", "A digital fingerprint. Change one letter and the fingerprint changes."],
        ["Hash chain", "Each fingerprint includes the one before, so tampering shows."],
        ["Merkle root", "One fingerprint for the whole vault."],
        ["RICA", "The law that links every SIM card to a registered person and address."],
        ["SIM swap", "Moving a phone number to a new SIM card."],
        ["Mule account", "A bank account used to receive and quickly move fraud money."],
        ["OSINT", "Open-source intelligence: public information online."],
        ["AFU", "The NPA's Asset Forfeiture Unit."],
        ["Rule 46A", "Court rule protecting a primary home from execution without court oversight."],
        ["CPA s300", "Criminal Procedure Act section for compensation orders."],
        ["DHA-1663", "The Home Affairs death notice form."],
        ["Computer use", "An AI agent working a web page like a person: open, read, type, click."],
    ]),
]))

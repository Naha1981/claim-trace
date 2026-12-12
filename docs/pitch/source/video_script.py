# -*- coding: utf-8 -*-
# ClaimTrace launch walkthrough video script: click by click.
# Build: python3 docs/pitch/source/video_script.py docs/pitch/ClaimTrace_Launch_Video_Script.docx
# Writes the .docx and a .md next to it. Every button label below is copied from the app source (main, Dec 2026).
import sys, os
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

GREEN = RGBColor(0x1F, 0x6B, 0x47)
INK = RGBColor(0x17, 0x20, 0x3A)
MUTED = RGBColor(0x5B, 0x64, 0x5F)
FONT = "Noto Sans"
URL = "claimtrace.nahalabs.co.za"

TITLE = "ClaimTrace launch video"
SUBTITLE = "Walkthrough script, click by click"
META = "Draft 1 · 29 Nov 2026 · Runtime about 4 minutes · 16:9 screen recording with voice-over · Built from the app on main (PR #62). All data on screen is fictional sample data."

# ------------------------------------------------------------------ content
OVERVIEW = [
    ("Goal", "Show an insurer, in four minutes, how ClaimTrace finds money already lost, speeds up good claims, holds risky ones, and keeps a person in charge."),
    ("Audience", "Heads of claims, fraud and finance at South African life and funeral insurers."),
    ("Story", "One working day: the money on Home, a look-back over paid claims, a decision by a person, the case file, the live team room with AI agents, then evidence and value."),
    ("Tone", "Calm, confident, plain words. No hype. Say \"lead\", not \"fraudster\". Say \"draft\", not \"sent\"."),
    ("Line to land", "\"ClaimTrace finds money already lost, speeds up the good claims, holds the risky ones, and only people make decisions.\""),
]

PREP = [
    "Browser: Chrome, desktop window 1920 x 1080, zoom 100%. Hide bookmarks and extensions. Turn on \"Show clicks\" in your screen recorder.",
    f"Open https://{URL} once, two minutes before recording, so the server is awake. Check the build number is new (not ML5Xjy6R).",
    "Sign in as the sample Claims manager: Settings > Sign in as a sample role > claims.manager@sample.claimtrace.test, password Sample#2026. Then go back to Home.",
    "Keep the \"Sample data\" pill visible in the header in every shot. Do not crop it out.",
    "Second device for Scene 6: a phone or second browser window, signed in as the sample Investigator (investigator@sample.claimtrace.test), already open on Investigation rooms (/rooms) > CT-10482 team room.",
    "Rehearse once end to end. Room messages clear when the server restarts, so record Scene 6 in one take.",
    "Light theme (More > theme). Close the Info (\"i\") panels before each scene.",
]

# Each scene: (number, title, time, page, [(click, voice-over, on-screen text)])
SCENES = [
    ("1", "Cold open: the problem", "0:00 - 0:15", "Title card, then Home", [
        ("Title card on navy: \"About 1 million death claims a year. Who looks back?\"", "South African insurers pay about a million death claims a year. Fraud that gets caught is the tip. Most leakage is never found, because nobody looks back at claims already paid.", "ASISA 2025: 1 080 930 death claims · 3 854 fraud cases, R 54.9 million"),
        ("Cut to the ClaimTrace logo, then fade into Home.", "This is ClaimTrace.", "ClaimTrace"),
    ]),
    ("2", "Home: money and next step in five seconds", "0:15 - 0:40", "Home (/)", [
        ("Hold on Home. Slow zoom to the green key card.", "Home answers three questions at a glance. How much money is at stake, what needs me, and what do I do next.", "Net value to date R 518 375"),
        ("Move the cursor over Today: Waiting 10, Overdue 7, Cleared 1.", "Today's desk: ten claims waiting, seven past their regulated clock.", ""),
        ("Point at the Your agents row of round coloured icons.", "And here is the AI team. They draft, check and fetch. They never decide and never pay.", "AI drafts. People decide."),
    ]),
    ("3", "Look-back: money already lost", "0:40 - 1:15", "Look-back (/leakage)", [
        ("On Home, click \"Run a look-back\" (or Look-back > Look-back scan in the menu).", "First, the money you have already paid out. An insurer exports six to twelve months of paid claims, messy headers and all.", ""),
        ("Click \"Load synthetic six-month book\". Wait for the findings.", "We will use a fictional book of about two thousand claims with fraud patterns planted in it.", "Fictional book · about 2 000 claims"),
        ("Scroll to Findings. Open one finding, for example \"Same insured paid more than once\".", "ClaimTrace ranks what is worth a second look and the Rand at stake. Every lead shows why it was flagged, a possible innocent explanation, and the next check.", "Why · Possible innocent explanation · Next check"),
        ("Point at \"Money to recover\" and \"Send to Recovery Desk\". Do not click.", "On our test books, every planted fraud claim lands in High or Medium, and no clean claim lands in High.", "Test books: 100% of planted fraud ranked High or Medium"),
    ]),
    ("4", "Needs your OK: a person decides", "1:15 - 1:40", "Needs your OK (/needs-ok)", [
        ("Click the logo to go Home. Click \"Review what needs you\".", "New claims that look risky are held before payment, ranked by deadline, then by Rand.", ""),
        ("Click the top claim row (POL-SYN-5104, R 120 000).", "Here is one. The agent's pattern looks unusual.", "POL-SYN-5104 · R 120 000"),
        ("Tick the five checklist boxes one by one.", "Before anyone can record a decision, they open the evidence, read the innocent explanation and understand the consequence.", "5 checks before any decision"),
        ("Type a short reason in \"Reasoned decision (required)\". Hover \"Escalate for second approval\". Do not click.", "A named person records the decision and the reason. A decline needs a second person. Honest claims stay on the fast track.", "Named person · reason · second approval"),
    ]),
    ("5", "Case workspace: one file for every check", "1:40 - 2:05", "Investigate > Case workspace (/case-workspace)", [
        ("Open Investigate in the menu, click Case workspace. Pick SYN-CLM-001 in the case picker.", "Investigators get one workspace instead of spreadsheets, e-mail and WhatsApp.", ""),
        ("Click the tabs Timeline, Identity & death, Geospatial evidence, Documents & evidence. Two seconds each.", "The timeline, the death checks, the map, the documents. Each signal links to the evidence behind it.", "Timeline · Identity & death · Map · Documents"),
        ("Click one \"Inspect evidence\" button.", "Every line can be traced to its source.", ""),
    ]),
    ("6", "Investigation room: people and agents, live", "2:05 - 2:45", "Investigate > Investigation rooms (/rooms)", [
        ("Open Investigate in the menu, click Investigation rooms. Click the channel \"CT-10482 team room\".", "Now the part teams love. A live room for the claim, with people and AI agents together.", "CT-10482 · Funeral claim · R 420 000 · Sample data"),
        ("Point at the Chief Investigator Bot message marked Final, then the progress checklist on the right.", "The agents have already posted their work. The Chief pulls it together, and the checklist shows what is still open.", "No fraud finding is substantiated at this stage."),
        ("Type: \"@fraud has this certifier signed other claims?\" Click Send.", "Ask any agent with an at sign.", "@fraud"),
        ("Hold while the Fraud Bot reply appears. Cut to the second device: the same messages appear there too.", "The Fraud agent answers in plain words. It never labels anyone. And a colleague on another device sees it instantly.", "Live on every device"),
        ("Click \"Approve recommendation\", then \"Yes, record it\".", "When the team agrees, a person records the approval right here, with their name on it.", "Human decision, recorded"),
    ]),
    ("7", "Agent Operations Hub: the whole AI team on one screen", "2:45 - 3:00", "AI agents > Agent operations hub (/hub)", [
        ("Open AI agents in the menu, click Agent operations hub.", "The Agent Operations Hub shows every agent: who is ready, what is running, what needs your OK, and what is done.", "Agents ready · Running now · Needs your OK · Done"),
        ("Point at Needs you, and the Approve and Not yet buttons. Do not click.", "Nothing leaves the building until a person approves it.", ""),
    ]),
    ("8", "AI agents: give a task in plain words", "3:00 - 3:20", "AI agents > New task, then Activity > Running now (/ai-agents/execution)", [
        ("Click the New task tab. Slow pan over the nine task cards.", "Give the team a job in plain words. Fetch portal data, read a file, check an address, check a SIM, and more.", "9 task types"),
        ("Click the Activity tab, then Running now. Click \"Run step\" on step 1 (Open registry page), then \"Approve\" on the next step.", "The browser agent works one step at a time on a sample company registry, and a person approves each step.", "You approve every step"),
        ("Point at the last step, \"Submit request form\", marked \"Blocked, agent never submits\".", "And it stops before Submit. It never presses it.", "The agent never submits"),
    ]),
    ("9", "Evidence vault: tamper check", "3:20 - 3:35", "Compliance > Evidence vault (/vault)", [
        ("Open Compliance in the menu, click Evidence vault. Click \"Run Tamper Check\".", "Every piece of evidence is fingerprinted with SHA-256 and chained. Change one byte and the check shows it. That is evidence an auditor, an ombud or a court can follow.", "Tamper-evident · SHA-256 chain"),
    ]),
    ("10", "Value: every Rand counted and signed off", "3:35 - 3:50", "Value & Reports > Finance sign-off (/value-board)", [
        ("Open Value & Reports in the menu, click Finance sign-off. Point at Summary, then hover \"Generate board PDF and Finance statement\".", "Every Rand is counted: found, protected, recovered. Two people in Finance sign it off, and the board pack comes from the server.", "Two-person Finance sign-off"),
    ]),
    ("11", "Close", "3:50 - 4:05", "Home, then end card", [
        ("Click the logo to return Home. Hold on the green key card.", "ClaimTrace finds money already lost, speeds up the good claims, holds the risky ones, and only people make decisions.", ""),
        ("End card on navy: logo, URL, call to action.", "Start with a free look-back on your own paid claims.", f"Book a free look-back · {URL}"),
    ]),
]

SHORT = [
    ("0:00 - 0:05", "Home, green key card", "Most claim leakage is never found, because nobody looks back."),
    ("0:05 - 0:18", "Run a look-back > Load synthetic six-month book > open one finding", "ClaimTrace checks the claims you already paid, ranks the leads, and shows why, plus the innocent explanation."),
    ("0:18 - 0:30", "Review what needs you > POL-SYN-5104 > tick the checklist", "Risky new claims are held. A named person decides. Honest claims stay fast."),
    ("0:30 - 0:45", "Investigation rooms > CT-10482 team room > type @fraud, Send > second device", "People and AI agents work the claim together, live. The agents draft. You decide."),
    ("0:45 - 0:53", "Evidence vault > Run Tamper Check", "Every piece of evidence is sealed and tamper-evident."),
    ("0:53 - 1:00", "End card", "ClaimTrace. Start with a free look-back."),
]

RULES = [
    "Keep the \"Sample data\" pill in shot. Every name, claim and Rand figure is fictional. Say so once in the voice-over or as a caption.",
    "Never click a button that records a decline, sends, pays or files. Hover only, except \"Yes, record it\" in the room, which records an approval message.",
    "Say \"lead\" and \"signal\", never \"fraudster\" or \"guilty\". The agents never label people.",
    "Say \"tamper-evident\" for the vault, not \"tamper-proof\".",
    "Do not show the Claims list on a phone (the table scrolls sideways). The Claims list, Case detail, Vault, Address, SIM and Fetch screens still keep their earlier layout in the new colours.",
    "Do not claim live Home Affairs, telco or bank feeds. Those are SAMPLE until the insurer signs the provider contract.",
    "The 100% ranking figure is for the test books. If asked about the built-in sample: 101 of 116 planted claims are ranked High or Medium.",
]

PRODUCTION = [
    ("Music", "Soft, steady instrumental bed at -24 dB under the voice. Royalty-free or licensed."),
    ("Voice", "One calm voice, about 140 words a minute. Record the voice-over first, then cut the screen to it."),
    ("Captions", "Burn in the on-screen text above, in Noto Sans, white on navy (#172042) or navy on white. Add full subtitles for silent autoplay."),
    ("Cursor", "Large cursor with a soft green click ring (#1F6B47). Move slowly. Pause half a second before each click."),
    ("Zoom", "Gentle 110 to 125% zoom on the part being discussed. No fast pans."),
    ("Cuts", "Cut out loading waits. Never fake a screen: every shot must come from the real app."),
    ("Length", "Main cut about 4:05. Social cut 1:00 (below). Export 1080p, MP4, H.264."),
]

# ------------------------------------------------------------------ docx
OUT = sys.argv[1]
doc = Document()
sec = doc.sections[0]
sec.page_height, sec.page_width = Cm(21.0), Cm(29.7)  # landscape for wide tables
sec.orientation = 1
for side in ('left_margin', 'right_margin', 'top_margin', 'bottom_margin'):
    setattr(sec, side, Cm(1.6))


def set_font(style, size, bold=False, color=INK):
    style.font.name = FONT
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.color.rgb = color
    rpr = style.element.get_or_add_rPr()
    rf = rpr.find(qn('w:rFonts'))
    if rf is None:
        rf = OxmlElement('w:rFonts'); rpr.append(rf)
    for a in ('w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia'):
        rf.set(qn(a), FONT)


st = doc.styles
set_font(st['Normal'], 10)
st['Normal'].paragraph_format.space_after = Pt(5)
set_font(st['Title'], 30, True, GREEN)
set_font(st['Heading 1'], 16, True, GREEN)
set_font(st['Heading 2'], 12.5, True, INK)
set_font(st['List Bullet'], 10)
set_font(st['List Number'], 10)


def shade(cell, hexcolor):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear'); shd.set(qn('w:color'), 'auto'); shd.set(qn('w:fill'), hexcolor)
    tcPr.append(shd)


def cell_text(cell, text, bold=False, size=9, color=INK):
    cell.text = ''
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(1)
    r = p.add_run(text); r.bold = bold; r.font.size = Pt(size); r.font.color.rgb = color; r.font.name = FONT


def table(header, rows, widths):
    t = doc.add_table(rows=1, cols=len(header))
    t.style = 'Table Grid'
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(header):
        c = t.rows[0].cells[i]; cell_text(c, h, True, 9, RGBColor(0xFF, 0xFF, 0xFF)); shade(c, '17203A')
    for n, row in enumerate(rows):
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cell_text(cells[i], v, bold=(i == 0))
            if n % 2: shade(cells[i], 'F3F6F4')
    for row in t.rows:
        for i, w in enumerate(widths):
            row.cells[i].width = Cm(w)
    doc.add_paragraph()


doc.add_paragraph(TITLE, style='Title')
p = doc.add_paragraph(); r = p.add_run(SUBTITLE); r.bold = True; r.font.size = Pt(14); r.font.color.rgb = INK
p = doc.add_paragraph(); r = p.add_run(META); r.font.size = Pt(9); r.font.color.rgb = MUTED

doc.add_heading("1. The video at a glance", level=1)
table(["", ""], OVERVIEW, [4, 22])
doc.add_heading("2. Before you press record", level=1)
for x in PREP: doc.add_paragraph(x, style='List Number')
doc.add_heading("3. The script, scene by scene", level=1)
p = doc.add_paragraph("Click = what to do on screen. Voice-over = what to say. On-screen text = caption to burn in. Labels in quotes are the exact button names in the app.")
for num, title, time, page, beats in SCENES:
    doc.add_heading(f"Scene {num}. {title}   ({time})", level=2)
    p = doc.add_paragraph(); r = p.add_run(f"Screen: {page}"); r.font.color.rgb = GREEN; r.bold = True; r.font.size = Pt(9.5)
    table(["#", "Click", "Voice-over", "On-screen text"], [[str(i + 1), c, v, o or "-"] for i, (c, v, o) in enumerate(beats)], [0.8, 8.5, 11, 6])
doc.add_heading("4. One-minute social cut", level=1)
table(["Time", "Click", "Voice-over"], [list(x) for x in SHORT], [2.8, 10, 13.5])
doc.add_heading("5. Honesty rules for the recording", level=1)
for x in RULES: doc.add_paragraph(x, style='List Bullet')
doc.add_heading("6. Production notes", level=1)
table(["Item", "Note"], PRODUCTION, [4, 22])
doc.add_heading("7. Full voice-over (for the voice artist)", level=1)
for num, title, time, page, beats in SCENES:
    p = doc.add_paragraph(); r = p.add_run(f"Scene {num} ({time})  "); r.bold = True; r.font.color.rgb = GREEN
    p.add_run(" ".join(v for _, v, _ in beats))
doc.save(OUT)

# ------------------------------------------------------------------ markdown
md = [f"# {TITLE}", f"**{SUBTITLE}**", "", f"_{META}_", "", "## 1. The video at a glance", "", "| | |", "|---|---|"]
md += [f"| **{a}** | {b} |" for a, b in OVERVIEW]
md += ["", "## 2. Before you press record", ""] + [f"{i + 1}. {x}" for i, x in enumerate(PREP)]
md += ["", "## 3. The script, scene by scene", "", "Click = what to do on screen. Voice-over = what to say. On-screen text = caption to burn in. Labels in quotes are the exact button names in the app.", ""]
esc = lambda s: s.replace("|", "\\|")
for num, title, time, page, beats in SCENES:
    md += [f"### Scene {num}. {title} ({time})", "", f"**Screen:** {page}", "", "| # | Click | Voice-over | On-screen text |", "|---|---|---|---|"]
    md += [f"| {i + 1} | {esc(c)} | {esc(v)} | {esc(o) or '-'} |" for i, (c, v, o) in enumerate(beats)]
    md += [""]
md += ["## 4. One-minute social cut", "", "| Time | Click | Voice-over |", "|---|---|---|"] + [f"| {a} | {esc(b)} | {esc(c)} |" for a, b, c in SHORT]
md += ["", "## 5. Honesty rules for the recording", ""] + [f"- {x}" for x in RULES]
md += ["", "## 6. Production notes", "", "| Item | Note |", "|---|---|"] + [f"| **{a}** | {b} |" for a, b in PRODUCTION]
md += ["", "## 7. Full voice-over (for the voice artist)", ""]
for num, title, time, page, beats in SCENES:
    md += [f"**Scene {num} ({time})** " + " ".join(v for _, v, _ in beats), ""]
with open(os.path.splitext(OUT)[0] + ".md", "w", encoding="utf-8") as f:
    f.write("\n".join(md) + "\n")
words = sum(len(v.split()) for s in SCENES for _, v, _ in s[4])
print("ok", OUT, "voice-over words:", words, "~minutes at 140 wpm:", round(words / 140, 1))

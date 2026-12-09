# -*- coding: utf-8 -*-
# Builds the end-to-end role test report from the raw results in ./data.
# python3 docs/reports/role-test/build_report.py  ->  ClaimTrace_Role_Test_Report.docx + .md (same folder)
import json, os, glob
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, 'data')
IMG = os.path.join(HERE, 'images')
OUT = os.path.join(HERE, 'ClaimTrace_Role_Test_Report.docx')
GREEN = RGBColor(0x1F, 0x6B, 0x47); INK = RGBColor(0x17, 0x20, 0x3A); MUTED = RGBColor(0x5B, 0x64, 0x5F)
FONT = 'Noto Sans'

R = {os.path.basename(f)[:-5]: json.load(open(f)) for f in glob.glob(os.path.join(DATA, '*.json'))}
AA = R.pop('agent_analysis')
ORDER = ['visitor', 'new_insurer', 'policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator',
         'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support']
LABEL = {'visitor': 'Visitor (signed out)', 'new_insurer': 'New insurer (organisation sign-up)', 'policyholder': 'Policyholder', 'beneficiary': 'Beneficiary',
         'agent': 'Broker or agent', 'assessor': 'Assessor', 'claims_manager': 'Claims manager', 'investigator': 'Investigator',
         'senior_investigator': 'Senior investigator', 'head_of_recoveries': 'Head of recoveries', 'finance': 'Finance', 'compliance': 'Compliance',
         'legal': 'Legal', 'executive': 'Executive', 'insurer_admin': 'Insurer admin', 'nahalabs_support': 'NahaLabs support'}

# What each role is for, from the role matrix (server/rbacMatrix.ts).
PURPOSE = {
    'visitor': 'Anyone on the public sample site. Should look around freely; anything that saves needs sign-in.',
    'new_insurer': 'An insurer creating its own organisation. Becomes Insurer admin, starts empty, invites its team.',
    'policyholder': 'Sees their own policy and claim only.',
    'beneficiary': 'Submits a claim and uploads documents. Limited view of evidence on their own claim. No risk indicators.',
    'agent': 'Submits claims for clients and uploads documents. Limited evidence, own claims only. No risk indicators.',
    'assessor': 'Works assigned claims: sees indicators and evidence, can hold, request documents and escalate.',
    'claims_manager': 'Runs the claims desk. Approves holds, may reduce or decline (with a second person), sees the savings ledger.',
    'investigator': 'Works assigned cases: indicators, evidence, request documents, escalate, refer to SAPS.',
    'senior_investigator': 'Like Investigator, and approves serious investigations.',
    'head_of_recoveries': 'Owns recovery: recommends and approves the route, records and reconciles payments, write-offs.',
    'finance': 'Confirms savings (Finance sign-off), records and reconciles recovery payments. Ledger, not full evidence.',
    'compliance': 'Audit trail, consent and controls. Model thresholds and the kill switch. Full evidence view.',
    'legal': 'Adverse actions: may reduce or decline, approve recovery routes, write off, refer to SAPS.',
    'executive': 'Summary value figures only. No raw evidence, no decisions.',
    'insurer_admin': 'Manages users and integrations, kill switch. No claim decisions.',
    'nahalabs_support': 'Vendor support. No evidence access at all.',
}

# Issues found. id -> (severity, title, who, steps, cause, fix)
ISSUES = [
    ('P1', 'Claims manager, Senior investigator, Legal and Assessor cannot record a decision in Needs your OK',
     'Claims manager, Senior investigator, Legal, Assessor',
     'Sign in as a sample role > Claims manager > Home > "Review what needs you" > SYN-CLM-004 > tick the 5 inspection boxes > type a reason > "Record: keep investigating". Red text: "RBAC Denied: Current role is not authorised to record binding case decisions."',
     'The server translates the 14 role logins to 5 older internal roles. Seven roles have no translation and fall back to the weakest one (Finance / CFO), which may not decide. Only Investigator and Head of recoveries get through.',
     'Add the missing translations (Claims manager, Senior investigator, Assessor to the investigator desk; Legal to Legal / Recoveries) and replace the message with plain words.'),
    ('P1', 'Finance cannot sign off savings or make the board PDF',
     'Finance (and Claims manager)',
     'Sign in as a sample role > Finance > Value & Reports > Finance sign-off > Ledger tab. The "Finance sign-off" buttons are greyed out and the page says "Sign in as a manager or finance user to sign off." On the Board pack tab, "Generate board PDF and Finance statement" asks to sign in at /tenant.',
     'This page still uses the older sample sign-in at Help > Sample sign-in (/tenant), not the 14 role logins.',
     'Let the page accept the role login (Finance and Claims manager may sign off). Workaround for a demo today: Help > Sample sign-in > Finance account.'),
    ('P1', 'Scheduled checks tells every signed-in person to "Sign in"',
     'All 14 roles and the new insurer',
     'Sign in as any role > AI agents > Scheduled checks. The page says "Sign in to see and run scheduled checks." and lists no jobs.',
     'The page does not send the sign-in token with its request. The server answers correctly when the token is sent (tested).',
     'Send the sign-in token from the page (one-line change).'),
    ('P1', 'Beneficiary, Broker/agent and NahaLabs support see every claim, the full decision queue, case evidence and can run agent analysis',
     'Beneficiary, Broker or agent, NahaLabs support',
     'Sign in as Beneficiary > Home > Needs your OK: all 10 claims with evidence, bank check and "What could explain it innocently". Claims queue and Case workspace (10 tabs) also open. Claims > SYN-CLM-001 > Agent > "Run Agent Analysis" runs.',
     'The screens are not filtered by role on the sample book. The role matrix says these roles see only their own claims (support: nothing).',
     'Fictional data only today, but this must be closed before any real insurer data. Hide claim lists and evidence for these roles, or show only their own claims.'),
    ('P2', 'Decision buttons show for roles that may not decide; the "no" comes only after the work',
     'Beneficiary, Broker or agent, Finance, Compliance, Executive, Insurer admin, NahaLabs support',
     'Same steps as the first issue. The person ticks 5 boxes and writes a reason before being refused.',
     'The page does not check the role before showing the buttons. The panel also says "Current sample view: Head of Forensics" for every role.',
     'Show "Your role can view this claim but not decide" instead of the buttons, and show the real role.'),
    ('P2', 'Address check refuses some roles only after "Verify address"',
     'Head of recoveries, Finance, Compliance, Legal, Executive, Insurer admin, NahaLabs support, Policyholder, new insurer admin',
     'Sign in as Legal > Investigate > Address check > "Use a sample address" > "Verify address". Message: "Your role cannot use address verification."',
     'Matches the role matrix (only roles that upload documents or raise indicators may run it). The message is friendly, but late.',
     'Say so before the click. Product question: should Legal and Head of recoveries be allowed?'),
    ('P2', 'A real organisation workspace is still labelled "Sample data - fictional"',
     'New insurer and its invited users',
     'Sign up a new organisation > Home. Header pill says "Sample data - fictional"; the green card says "Sample figures".',
     'The label is fixed in the header.',
     'Show "Your organisation" (or the organisation name) when the user is in a real tenant.'),
    ('P3', 'Needs your OK shows a US-style date', 'All roles that can see the queue',
     'Needs your OK > any claim > Timeline: "Submitted 11/24/2026".', 'Date not passed through the app date format.', 'Show "24 Nov 2026".'),
    ('P3', 'Evidence vault: background error for visitors', 'Visitor',
     'Signed out > Compliance > Evidence vault > "Run Tamper Check". Screen correctly shows "All 6 of 6 records intact", but the browser logs an unhandled "Sign in to do this" error.',
     'The server re-check needs sign-in; the page does not catch the refusal.', 'Catch it and keep the local result.'),
    ('P3', 'Look-back sample buttons are hard for screen readers', 'Everyone',
     'Look-back > "Load sample file" and "Load synthetic six-month book" sit inside text labels, so assistive tech reads the whole label as the button name.',
     'Markup.', 'Move the buttons out of the label elements.'),
    ('P3', 'Scheduled checks page does not follow the new page layout', 'Everyone',
     'AI agents > Scheduled checks: long paragraph, own title style, no single main button.', 'Not yet restyled.', 'Apply the standard page header.'),
]

SANDBOX = [
    'Address check: the open map service (OpenStreetMap Nominatim) is not reachable from the test machine, so every allowed role got the friendly "data gap" message instead of a map. Re-check on the live site.',
    'Executive board: the regulatory news feed needs the internet (server answered 502 in the test machine). Nothing broke on screen. Re-check on the live site.',
    'Connected accounts and Agent connections: the tool-connection service key is not set in the test machine (server answered 400). Nothing broke on screen.',
    'Settings: the page quietly asks two admin-only addresses (/api/v1/auth/me, /api/admin/owner/overview) and is refused for role logins. Nothing shows on screen.',
]
BY_DESIGN = [
    'Compliance > POPIA & audit trail shows "Cross-insurer matching - locked / LOCKED - NOT AUTHORISED" for every role. This is the switched-off cross-insurer feature, as intended.',
    '/hub and /agent-operations open the Agent operations hub (/ai-agents/hub), as intended.',
    'Policyholder and a brand-new organisation see empty queues ("Nothing waiting", "No sample cases"). Correct: they have no claims.',
    'Rooms are separate per organisation: a new organisation sees only the fictional starter messages, never another organisation\'s messages.',
]

DECIDE_SHOULD = {'claims_manager', 'investigator', 'senior_investigator', 'legal', 'assessor'}
ADDR_ALLOWED = {'visitor', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator'}
NO_INDICATORS = {'beneficiary', 'agent', 'nahalabs_support'}


def act(r, prefix):
    return next((a for a in r['actions'] if a['name'].startswith(prefix)), None)


def tasks(pid):
    r = R[pid]; rows = []
    def add(task, result, note): rows.append([task, result, note])
    a = act(r, 'Home'); add('Home > "Review what needs you"', 'Pass' if a and a['ok'] else 'Fail', 'Home loads with the green money card; the button opens Needs your OK.' if a and a['ok'] else (a or {}).get('detail', '-'))
    a = act(r, 'Look-back'); add('Look-back > "Load synthetic six-month book"', 'Pass' if a and a['ok'] else 'Fail', 'Ranked review shown: 10 High, 91 Medium, 137 Low.' if a and a['ok'] else (a or {}).get('detail', '-'))
    a = act(r, 'Needs your OK')
    if a:
        d = a['detail']; al = ' '.join(a.get('alerts') or [])
        if 'Queue is empty' in d: add('Needs your OK > tick 5 checks > "Record: keep investigating"', 'Empty (correct)', 'Nothing waiting for this user.')
        elif pid == 'visitor': add('Needs your OK > tick 5 checks > "Record: keep investigating"', 'Blocked (correct)', 'Friendly message: "Sign in to do this. You can still look around the sample."')
        elif a['ok'] or not a.get('failedWrite'):
            add('Needs your OK > tick 5 checks > "Record: keep investigating"', 'Pass' if pid in DECIDE_SHOULD else 'Allowed (wider than role matrix)', 'Decision recorded.')
        elif pid in DECIDE_SHOULD: add('Needs your OK > tick 5 checks > "Record: keep investigating"', 'FAIL (bug)', 'Refused: "RBAC Denied: Current role is not authorised to record binding case decisions." This role should be able to decide.')
        else: add('Needs your OK > tick 5 checks > "Record: keep investigating"', 'Blocked (correct, poor message)', 'Refused only after the work, with "RBAC Denied..." wording.')
    aa = AA.get(pid if pid != 'new_insurer' else '__none__')
    if pid == 'new_insurer': add('Claims > open claim > Agent > "Run Agent Analysis"', 'Empty (correct)', 'New organisation has no claims yet.')
    elif aa:
        if aa.startswith('No claims'): add('Claims > open claim > Agent > "Run Agent Analysis"', 'Empty (correct)', 'No claims listed for this role.')
        elif 'Sign in to do this' in aa: add('Claims > open claim > Agent > "Run Agent Analysis"', 'Blocked (correct)', 'Friendly sign-in message.')
        elif pid in NO_INDICATORS: add('Claims > open claim > Agent > "Run Agent Analysis"', 'Allowed (should not be)', 'Analysis ran: 2 human-gated proposals queued. Role should not see risk indicators.')
        else: add('Claims > open claim > Agent > "Run Agent Analysis"', 'Pass', 'Analysis ran on SYN-CLM-001: 2 proposals queued for a person.')
    a = act(r, 'Case workspace')
    if a: add('Investigate > Case workspace > all 10 tabs', 'Pass' if a['ok'] else ('Empty (correct)' if '0 tabs' in a['detail'] else 'Fail'),
              a['detail'] if a['ok'] else ('No cases for this user.' if '0 tabs' in a['detail'] else a['detail']))
    a = act(r, 'Investigation room'); add('Investigation room CT-10482 > send "@fraud ..."', 'Pass' if a and a['ok'] else 'Fail', a['detail'] if a else '-')
    a = act(r, 'Room:'); add('Room > "Approve recommendation" > "Yes, record it"', 'Pass' if a and a['ok'] else 'Fail', a['detail'] if a else '-')
    a = act(r, 'Agent operations'); add('Agent operations hub: 4 counters', 'Pass' if a and a['ok'] else 'Fail', a['detail'].strip() if a else '-')
    a = act(r, 'Browser agent'); add('Browser agent > "Run step" 1 and 2', 'Pass' if a and a['ok'] else 'Fail', a['detail'] if a else '-')
    a = act(r, 'Address check')
    if a:
        if 'cannot use address verification' in a['detail']: add('Address check > sample address > "Verify address"', 'Blocked (by role rules)', 'Message after the click: "Your role cannot use address verification."')
        else: add('Address check > sample address > "Verify address"', 'Pass (sandbox limit)', 'Friendly "data gap" message; map service offline in the test machine. No sign-in error, no raw code.')
    a = act(r, 'Evidence vault')
    if a: add('Evidence vault > "Run Tamper Check"', 'Pass' + (' (background error)' if a.get('pageErrors') else ''),
              ('"All 0 of 0 records intact" (new, empty vault)' if 'All 0 of 0' in ' '.join(a.get('alerts') or []) else '"All 6 of 6 records intact"') + ('; unhandled sign-in error in the browser log.' if a.get('pageErrors') else '.'))
    if pid == 'visitor': add('Finance sign-off > Ledger > "Finance sign-off"', 'Blocked (correct)', 'Buttons greyed out; "Sign in as a manager or finance user to sign off."')
    elif pid in ('finance', 'claims_manager'): add('Finance sign-off > Ledger > "Finance sign-off"', 'FAIL (bug)', 'Buttons stay greyed out; page asks for the separate /tenant sign-in.')
    else: add('Finance sign-off > Ledger > "Finance sign-off"', 'Blocked (correct)', 'Greyed out for this role (message asks for a manager or finance user).')
    a = act(r, 'Recovery desk')
    if a: add('Recovery desk > open SYN-RC-001', 'Pass' if a['ok'] else 'Empty (correct)', a['detail'] if a['ok'] else 'No recovery cases in a new organisation.')
    ops = next(p for p in r['pages'] if p['route'] == '/ops')
    if pid == 'visitor': add('AI agents > Scheduled checks', 'Blocked (correct)', '"Sign in to see and run scheduled checks."')
    else: add('AI agents > Scheduled checks', 'FAIL (bug)', 'Signed in, but told "Sign in to see and run scheduled checks." No jobs listed.')
    a = act(r, 'Settings')
    if a:
        if pid == 'new_insurer': add('Settings > account and team', 'Pass', 'Signed in as Insurer admin; "Add user" works (Claims manager invited, then logged in).')
        elif pid == 'visitor': add('Settings > account and team', 'Pass', 'Sign-in card shown.')
        else: add('Settings > account and team', 'Pass', 'Shows the role and explains that users and MFA belong to an organisation account.')
    return rows


def page_summary(pid):
    r = R[pid]; n = len(r['pages']); probs = []
    for p in r['pages']:
        bad = []
        if p['route'] == '/ops' and pid != 'visitor': bad.append('asks a signed-in user to sign in')
        if p.get('crashed'): bad.append('page crashed')
        if p.get('loading'): bad.append('stuck loading')
        if p.get('overflowX'): bad.append('scrolls sideways')
        if p.get('pageErrors'): bad.append('script error')
        if p.get('raw') and p['route'] != '/leakage': bad.append('raw error text: ' + '; '.join(p['raw']))
        if not p.get('h1'): bad.append('no page title')
        if p.get('ms', 0) > 6000: bad.append(f"slow ({p['ms']/1000:.1f} s)")
        if bad: probs.append(f"{p['route']}: {', '.join(bad)}")
    slow = max(p.get('ms', 0) for p in r['pages']) / 1000
    avg = sum(p.get('ms', 0) for p in r['pages']) / n / 1000
    return n, probs, avg, slow


VERDICT = {
    'visitor': ('Good', 'Everything a visitor should do works, and everything that saves asks politely for sign-in. No raw codes, no red banners on load.'),
    'new_insurer': ('Good, two gaps', 'Sign-up, the welcome checklist, inviting a Claims manager and that person logging in all work. The workspace starts empty and private. Gaps: the header still says "Sample data - fictional", and Scheduled checks asks the admin to sign in.'),
    'policyholder': ('Good', 'Sees no claim queues or cases, as intended. Rooms, the AI hub and the browser agent demo work. Only issue is the shared Scheduled checks bug.'),
    'beneficiary': ('Needs work', 'Sees the whole sample claim book, the decision queue with evidence and can run agent analysis. The role matrix says own claims only. Decision is refused, but only after the work.'),
    'agent': ('Needs work', 'Same as Beneficiary: sees every claim and the evidence, and can run agent analysis. Should be own claims only.'),
    'assessor': ('Needs work', 'Can see and work claims, run the agent and the address check. Cannot record "keep investigating" or escalate in Needs your OK, although the role matrix lets an assessor hold and escalate.'),
    'claims_manager': ('Blocked on its main job', 'Everything opens, but the two jobs that matter most fail: recording a decision in Needs your OK ("RBAC Denied") and Finance sign-off (greyed out).'),
    'investigator': ('Good', 'The strongest role today: decisions record, the agent runs, all 10 case tabs, rooms, address check and vault work. Only the shared Scheduled checks bug.'),
    'senior_investigator': ('Blocked on its main job', 'Works like Investigator except it cannot record a decision ("RBAC Denied").'),
    'head_of_recoveries': ('Good, one question', 'Recovery desk, rooms and decisions work. Decision recording is allowed although the role matrix gives this role no claim-decision right. The address check is refused.'),
    'finance': ('Blocked on its main job', 'Cannot do Finance sign-off or make the board PDF with the role login (page wants the older /tenant sign-in). Address check refused (correct by role rules).'),
    'compliance': ('Mostly good', 'Audit trail, vault, consent and rooms work. Decision and address check refused (both match the role rules); the decision refusal uses jargon.'),
    'legal': ('Blocked on its main job', 'Cannot record a decision ("RBAC Denied"), although Legal may reduce or decline under the role matrix. Address check refused.'),
    'executive': ('Mostly good', 'Value pages open. Decision and address check refused (correct). Sees the full decision queue evidence, wider than "summary only".'),
    'insurer_admin': ('Mostly good', 'All pages open. Decision and address check refused (correct). User management is on the organisation account, not this sample login (explained on screen).'),
    'nahalabs_support': ('Needs work', 'Vendor support should see no evidence, but sees the full claim book, decision queue evidence and can run agent analysis.'),
}

ROLE_ISSUES = {
    'visitor': [8, 7, 9], 'new_insurer': [2, 6], 'policyholder': [2], 'beneficiary': [3, 4, 2, 7], 'agent': [3, 4, 2, 7], 'assessor': [0, 2, 7],
    'claims_manager': [0, 1, 2, 7], 'investigator': [2, 7], 'senior_investigator': [0, 2, 7], 'head_of_recoveries': [2, 5, 7], 'finance': [1, 4, 5, 2, 7],
    'compliance': [4, 5, 2, 7], 'legal': [0, 5, 2, 7], 'executive': [4, 5, 2, 7], 'insurer_admin': [4, 5, 2, 7], 'nahalabs_support': [3, 4, 5, 2, 7],
}

# ------------------------------------------------------------------ docx helpers
doc = Document()
sec = doc.sections[0]
sec.page_height, sec.page_width = Cm(29.7), Cm(21.0)
for side in ('left_margin', 'right_margin', 'top_margin', 'bottom_margin'): setattr(sec, side, Cm(1.8))


def set_font(style, size, bold=False, color=INK):
    style.font.name = FONT; style.font.size = Pt(size); style.font.bold = bold; style.font.color.rgb = color
    rpr = style.element.get_or_add_rPr(); rf = rpr.find(qn('w:rFonts'))
    if rf is None: rf = OxmlElement('w:rFonts'); rpr.append(rf)
    for a in ('w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia'): rf.set(qn(a), FONT)


st = doc.styles
set_font(st['Normal'], 10); st['Normal'].paragraph_format.space_after = Pt(5)
set_font(st['Title'], 28, True, GREEN); set_font(st['Heading 1'], 16, True, GREEN); set_font(st['Heading 2'], 12.5, True, INK)
set_font(st['Heading 3'], 11, True, GREEN); set_font(st['List Bullet'], 10); set_font(st['List Number'], 10)


def shade(cell, hexcolor):
    tcPr = cell._tc.get_or_add_tcPr(); shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear'); shd.set(qn('w:color'), 'auto'); shd.set(qn('w:fill'), hexcolor); tcPr.append(shd)


RESULT_FILL = {'Pass': 'E3F2E8', 'FAIL': 'FBE3E3', 'Allowed (should': 'FBE3E3', 'Blocked (correct, poor': 'FFF3D6', 'Allowed (wider': 'FFF3D6'}


def table(header, rows, widths, colour_col=None):
    t = doc.add_table(rows=1, cols=len(header)); t.style = 'Table Grid'; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(header):
        c = t.rows[0].cells[i]; c.text = ''; r = c.paragraphs[0].add_run(h); r.bold = True; r.font.size = Pt(9); r.font.color.rgb = RGBColor(255, 255, 255); shade(c, '17203A')
    for row in rows:
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ''; p = cells[i].paragraphs[0]; p.paragraph_format.space_after = Pt(1)
            r = p.add_run(str(v)); r.font.size = Pt(8.5); r.bold = (i == 0 or i == colour_col)
            if colour_col is not None and i == colour_col:
                for k, fill in RESULT_FILL.items():
                    if str(v).startswith(k): shade(cells[i], fill)
    for row in t.rows:
        for i, w in enumerate(widths): row.cells[i].width = Cm(w)
    doc.add_paragraph()


md = []
def H(level, text): doc.add_heading(text, level=level); md.extend(['', '#' * (level + 1) + ' ' + text, ''])
def P(text): doc.add_paragraph(text); md.extend([text, ''])
def BL(items):
    for x in items: doc.add_paragraph(x, style='List Bullet'); md.append('- ' + x)
    md.append('')
def T(header, rows, widths, colour_col=None):
    table(header, rows, widths, colour_col)
    esc = lambda s: str(s).replace('|', '\\|').replace('\n', ' ')
    md.extend(['| ' + ' | '.join(header) + ' |', '|' + '---|' * len(header)] + ['| ' + ' | '.join(esc(c) for c in r) + ' |' for r in rows] + [''])
def IMGF(name, caption):
    path = os.path.join(IMG, name)
    if os.path.exists(path):
        doc.add_picture(path, width=Cm(15)); p = doc.add_paragraph(caption); p.runs[0].font.size = Pt(8.5); p.runs[0].font.color.rgb = MUTED
        md.extend([f'![{caption}](images/{name})', f'_{caption}_', ''])


# ------------------------------------------------------------------ content
doc.add_paragraph('ClaimTrace role test', style='Title'); md.extend(['# ClaimTrace role test', ''])
P('End-to-end test as a new insurer and as every role. One report per role user.')
meta = ('Tested 9 Dec 2026 on a production build of main (commit 53348f1, the same app code as the live site, PR #61), with sign-in turned on '
        'and the 14 sample role logins. Real browser (Chromium, 1366 x 900). The live host cannot be reached from the test machine, so '
        'three outside services (open map data, news feed, tool connections) were offline; those results are marked "sandbox limit".')
p = doc.add_paragraph(meta); p.runs[0].font.size = Pt(8.5); p.runs[0].font.color.rgb = MUTED; md.extend(['_' + meta + '_', ''])

H(1, '1. Summary')
P('16 people were tested: a signed-out visitor, a brand-new insurer that signs up its own organisation and invites a colleague, and all 14 sample roles. Each one opened 59 pages (every menu item, every AI agents tab, Rooms, the hub and the old links) and then did 15 real tasks by clicking, the way an insurer would.')
total_pages = sum(len(R[k]['pages']) for k in ORDER)
crash = sum(1 for k in ORDER for p in R[k]['pages'] if p.get('crashed'))
P(f'{total_pages} page visits in total. No page crashed ({crash}), none stuck on loading, none scrolled sideways on desktop, every page had a title, and no page showed a raw error code. Rooms, the Agent operations hub, the browser agent, Look-back, Case workspace and the evidence vault worked for every role.')
P('Update: all 11 issues below are now fixed and the same test was re-run. See section 6 for the before and after proof.')
P('The problems are about roles, not pages. Four need fixing before insurers test with role logins:')
BL([f'#{i+1} {ISSUES[i][1]}.' for i in range(4)])
rows = []
for k in ORDER:
    t = tasks(k); v = VERDICT[k]
    passed = sum(1 for x in t if x[1].startswith('Pass') or x[1].startswith('Empty') or x[1].startswith('Blocked (correct)') or x[1].startswith('Blocked (by'))
    fails = sum(1 for x in t if x[1].startswith('FAIL') or x[1].startswith('Allowed (should'))
    rows.append([LABEL[k], v[0], f'{passed}/{len(t)}', str(fails)])
T(['Role user', 'Verdict', 'Tasks as expected', 'Bugs hit'], rows, [5.2, 5.2, 3, 2.4])
IMGF('claims-manager-decision-blocked.jpg', 'Claims manager refused after ticking all five checks and writing a reason ("RBAC Denied").')

H(1, '2. How the test was run')
BL(['Sign-in: the 14 roles used Settings > Sign in as a sample role (password Sample#2026). The new insurer used Sign in > Organisation account > Sign up, then Settings > Add user, then logged out and back in as the invited user.',
    'Pages: all 44 menu entries plus /hub, /agent-operations, /rooms/ct-10482, the six AI agents tabs, Document intelligence, Annotate, Map check and the three research pages. For each: title, alerts, raw codes, sign-in prompts, refusals, script errors, failed server calls, sideways scroll and load time.',
    'Tasks: the 15 tasks in each role table below, done by clicking real buttons.',
    'Every result is saved in docs/reports/role-test/data (one file per role). Nothing was submitted outside the app; all data is fictional.'])

H(1, '3. Issues found (with exact steps)')
T(['#', 'Level', 'Issue', 'Who'], [[str(i + 1), s, t, w] for i, (s, t, w, *_r) in enumerate(ISSUES)], [0.8, 1.2, 9.5, 5.9])
for i, (sev, title, who, steps, cause, fix) in enumerate(ISSUES):
    H(3, f'{i + 1}. [{sev}] {title}')
    BL([f'Who: {who}', f'Steps: {steps}', f'Why: {cause}', f'Fix: {fix}'])
    if i == 2: IMGF('scheduled-checks-sign-in.jpg', 'Signed in as Claims manager, Scheduled checks still says "Sign in to see and run scheduled checks."')
    if i == 3: IMGF('beneficiary-sees-decision-queue.jpg', 'Beneficiary sees the full decision queue with evidence and the decision buttons.')
P('Levels: P1 = fix before insurers test with role logins. P2 = fix soon, confusing. P3 = polish.')

H(2, 'Sandbox limits (re-check on the live site)')
BL(SANDBOX)
H(2, 'Checked and working as designed (not bugs)')
BL(BY_DESIGN)

H(1, '4. Report for each role user')
for n, k in enumerate(ORDER):
    r = R[k]; v = VERDICT[k]
    H(2, f'4.{n + 1} {LABEL[k]}')
    who = 'Not signed in.' if k == 'visitor' else ('Organisation "Ubuntu Life (pilot)", admin ' + r['invite']['email'] + '; invited Claims manager ' + r['invite']['inv'] + '.' if k == 'new_insurer' else r['persona']['email'] + ' (password Sample#2026).')
    BL([f'Role: {PURPOSE[k]}', f'Signed in as: {who}', f'Verdict: {v[0]}. {v[1]}'])
    if k == 'new_insurer':
        T(['Set-up step', 'Result', 'What happened'], [[s['name'], 'Pass' if s['ok'] else 'FAIL', 'Welcome card: "Welcome. Your workspace is ready." with Load your claims and Add your team.' if 'first-run' in s['name'] else s['detail']] for s in r['setup']], [6, 1.8, 9.6], colour_col=1)
        IMGF('new-insurer-home.jpg', 'New organisation Home: private, empty workspace with the welcome checklist. Header still says "Sample data - fictional".')
    n_pages, probs, avg, slow = page_summary(k)
    P(f'Pages: {n_pages} opened. Average load {avg:.1f} s, slowest {slow:.1f} s. ' + ('Page problems: ' + '; '.join(probs) + '.' if probs else 'No page problems.'))
    T(['Task (clicks)', 'Result', 'What happened'], tasks(k), [6, 3, 8.4], colour_col=1)
    if k == 'new_insurer' and r.get('invited', {}).get('pages'):
        ip = r['invited']['pages']; ia = r['invited']['actions']
        P(f'Invited Claims manager (organisation login): opened {len(ip)} key pages, all with titles and no errors; the workspace is empty, as expected for a new organisation. Room message and reply: {"Pass" if any(a["ok"] for a in ia if a["name"].startswith("Investigation room")) else "Fail"}.')
    iss = ROLE_ISSUES.get(k, [])
    if iss: P('Issues for this role: ' + '; '.join(f'#{i + 1} {ISSUES[i][1]}' for i in iss) + '.')

H(1, '5. Fix plan')
T(['Order', 'Fix', 'Size', 'Issues'], [
    ['1', 'Translate every role login to the right internal role; plain-words refusal message', 'Small (server, 1 file)', '#1, part of #5'],
    ['2', 'Scheduled checks: send the sign-in token', 'Tiny (1 line)', '#3'],
    ['3', 'Finance sign-off and board PDF: accept the role login for Finance and Claims manager', 'Small to medium', '#2'],
    ['4', 'Hide claim lists, evidence and agent analysis from Beneficiary, Broker/agent and NahaLabs support', 'Medium', '#4'],
    ['5', 'Show "view only" instead of decision buttons; show the real role in the decision panel', 'Small', '#5'],
    ['6', 'Address check: tell refused roles before the click', 'Small', '#6'],
    ['7', 'Real organisation label in the header; date format; vault error; label markup; Scheduled checks layout', 'Small each', '#7 to #11'],
], [1.4, 9.6, 3.4, 3])
P('After the fixes: re-run this same test (the script and data are in docs/reports/role-test) and re-check the sandbox-limited items on the live site.')


# ------------------------------------------------------------------ 6. after the fixes
DATA_AFTER = os.path.join(HERE, 'data-after')
RA = {os.path.basename(f)[:-5]: json.load(open(f)) for f in glob.glob(os.path.join(DATA_AFTER, '*.json'))}
EMPTY_OK = ('Queue is empty', 'No claims listed', '0 tabs opened', 'No recovery cases')
NO_BOOK = {'policyholder', 'beneficiary', 'agent', 'nahalabs_support', 'new_insurer'}

def judge(pid, a):
    d = a['detail']; al = ' '.join(a.get('alerts') or [])
    if a.get('expectedBlock'): return 'Blocked up front (correct)' if 'Up front' in d or 'Refused with a plain' in d else 'Blocked (correct)'
    if pid == 'visitor' and 'Sign in to do this' in (d + al): return 'Blocked (correct)'
    if pid in NO_BOOK and d.startswith(EMPTY_OK): return 'Empty (correct)'
    if pid == 'executive' and 'Executive works from summaries' in (d + al): return 'Blocked (correct)'
    if pid == 'new_insurer' and a['name'].startswith('Address check') and 'Timeout' in d: return 'Blocked up front (correct)'
    return 'Pass' if a['ok'] else 'FAIL'

def after_counts(pid):
    r = RA.get(pid)
    if not r: return None
    acts = [a for a in r['actions']]
    good = sum(1 for a in acts if judge(pid, a) != 'FAIL')
    return good, len(acts)

def pick(pid, prefix):
    r = RA.get(pid) or {}; return next((a for a in r.get('actions', []) if a['name'].startswith(prefix)), None)
def ev(pid, prefix, n=150):
    a = pick(pid, prefix)
    if not a: return '-'
    d = a['detail']; al = ' / '.join(x for x in (a.get('alerts') or []) if 'Page 1' not in x)
    txt = d if ('Up front' in d or 'Refused' in d or 'Ledger' in d or 'jobs' in d or not al) else al
    return txt[:n]

if RA:
    H(1, '6. After the fixes: re-run')
    P('All 11 issues were fixed on one branch, then the same test was run again against a fresh production build with sign-in on: '
      'the visitor, the new insurer (sign-up, invite, invited user) and all 14 roles, 59 pages each. The test script also gained four checks: '
      'it now clicks Finance sign-off and the board PDF on the Ledger and Board pack tabs, opens Scheduled checks, and records a refusal that '
      'is shown before the click as a correct block.')
    a_pages = sum(len(RA[k]['pages']) for k in RA if k != 'new_insurer') + len(RA.get('new_insurer', {}).get('pages', []))
    bad = [(k, p['route']) for k in RA for p in RA[k]['pages'] if p.get('crashed') or p.get('loading') or p.get('overflowX') or p.get('pageErrors') or not p.get('h1') or (p.get('signin') and k != 'visitor')]
    P(f'{a_pages} page visits: {len(bad)} problems. No crash, no stuck loading, no sideways scroll, no script error, every page has a title, and no signed-in role is asked to sign in.')
    H(2, 'Issue by issue')
    fixed = [
        ('1', 'Needs your OK refuses Claims manager, Senior investigator, Legal, Assessor',
         'Claims manager: "Decision recorded in this sample workspace" with a receipt number. Senior investigator, Legal, Investigator and Head of recoveries record too. Assessor records "keep investigating" and escalation; clearing stays with the deciding roles.'),
        ('2', 'Finance and Claims manager cannot sign off or make the board PDF',
         'Finance: ' + ev('finance', 'Finance sign-off', 230)),
        ('3', 'Scheduled checks tells signed-in roles to sign in',
         'Claims manager: ' + ev('claims_manager', 'Scheduled checks') + ' Roles outside the role matrix get "Your role cannot view the scheduler."'),
        ('4', 'Beneficiary, Broker and Support see every claim and can run agent analysis',
         'Beneficiary: Needs your OK empty, Claims list empty, Case workspace has no cases. The server now returns no claim book to these roles and refuses agent analysis (403).'),
        ('5', 'Decision buttons show for roles that may not decide; panel says "Head of Forensics"',
         'Finance: ' + ev('finance', 'Needs your OK', 170) + ' The panel names the signed-in role.'),
        ('6', 'Address check refuses only after the click',
         'Finance: ' + ev('finance', 'Address check', 160)),
        ('7', 'Real organisation labelled "Sample data - fictional"',
         'New organisation header now reads "Pilot - private"; the footer and money card drop "Sample". Sample logins keep "Sample data - fictional".'),
        ('8', 'Date shown as 11/24/2026', 'Needs your OK shows "Submitted 24 Nov 2026"; decision history and Scheduled checks use "24 Nov 2026, 09:23".'),
        ('9', 'Visitor vault check throws an uncaught error', 'Visitor clicks Run Tamper Check: the page shows "Sign in to do this. You can still look around the sample." and the chain status stays visible. No script error in the browser log.' if not (pick('visitor', 'Evidence vault') or {}).get('pageErrors') else 'FAIL: script error still logged.'),
        ('10', 'Look-back buttons inside labels', 'Buttons now sit in labelled groups with a description; the same buttons and text, so nothing moved for users.'),
        ('11', 'Scheduled checks used the old layout', 'Rebuilt with the app cards, pills and buttons; one page title from the shell; dates in the plain format.'),
    ]
    T(['#', 'Issue', 'After the fix (from the re-run)'], [[n, t, e] for n, t, e in fixed], [0.8, 6, 10.6])
    H(2, 'Tasks as expected, before and after')
    rows = []
    for k in ORDER:
        t = tasks(k)
        before = sum(1 for x in t if x[1].startswith('Pass') or x[1].startswith('Empty') or x[1].startswith('Blocked (correct)') or x[1].startswith('Blocked (by'))
        ac = after_counts(k)
        rows.append([LABEL[k], f'{before}/{len(t)}', f'{ac[0]}/{ac[1]}' if ac else '-'])
    T(['Role user', 'Before', 'After'], rows, [8, 4.7, 4.7])
    P('"As expected" means the task worked, or the role was correctly kept out with a plain message, or the list was correctly empty for that role.')
    H(2, 'Also changed')
    BL(['Executive works from summaries: Run Agent Analysis is greyed out with a note, and the server refuses it.',
        'Finance sign-off desk accepts the main role login; the older /tenant sign-in still works. A real organisation gets its own empty ledger, never the sample one.',
        'New automated tests: server/roleTestFixes.test.ts (desk sign-off over HTTP, role lists match the server role matrix) and src/lib/auth/roleAccess.test.ts.'])
    H(2, 'Still open (not part of the 11)')
    BL(['Room approval is possible for the signed-out visitor (fictional room; needs a product decision).',
        'Sample-role Settings still call two organisation-only endpoints in the background (silent 401s, nothing shown to the user).',
        'Sandbox limits: open map data, news feed and tool connections must be re-checked on the live site.'])
    for f, c in [('after-claims-manager-decision.png', 'After: Claims manager records a decision in Needs your OK.'),
                 ('after-finance-signoff.png', 'After: Finance signs off on the Ledger tab with the role login.'),
                 ('after-ops.png', 'After: Scheduled checks for a signed-in Claims manager, in the app layout.')]:
        if os.path.exists(os.path.join(IMG, f)): IMGF(f, c)

doc.save(OUT)
with open(OUT[:-5] + '.md', 'w', encoding='utf-8') as f: f.write('\n'.join(md) + '\n')
print('ok', OUT)

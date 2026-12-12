# -*- coding: utf-8 -*-
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from content import TITLE, SUBTITLE, META, S
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

GREEN = RGBColor(0x1F, 0x6B, 0x47)
INK = RGBColor(0x17, 0x20, 0x3A)
MUTED = RGBColor(0x5B, 0x64, 0x5F)
FONT = "Noto Sans"
OUT = sys.argv[1]

doc = Document()
sec = doc.sections[0]
sec.page_height, sec.page_width = Cm(29.7), Cm(21.0)
for side in ('left_margin', 'right_margin'):
    setattr(sec, side, Cm(2.0))
sec.top_margin = sec.bottom_margin = Cm(2.0)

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
set_font(st['Normal'], 10.5)
st['Normal'].paragraph_format.space_after = Pt(6)
st['Normal'].paragraph_format.line_spacing = 1.15
set_font(st['Heading 1'], 18, True, GREEN)
st['Heading 1'].paragraph_format.space_before = Pt(6)
st['Heading 1'].paragraph_format.space_after = Pt(10)
set_font(st['Heading 2'], 13.5, True, INK)
st['Heading 2'].paragraph_format.space_before = Pt(14)
set_font(st['Heading 3'], 11.5, True, GREEN)
st['Heading 3'].paragraph_format.space_before = Pt(10)
set_font(st['List Bullet'], 10.5)
set_font(st['Title'], 34, True, GREEN)

def shade(cell, hexcolor):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear'); shd.set(qn('w:color'), 'auto'); shd.set(qn('w:fill'), hexcolor)
    tcPr.append(shd)

def cell_text(cell, text, bold=False, size=9.5, color=INK):
    cell.text = ''
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run(text)
    r.bold = bold; r.font.size = Pt(size); r.font.color.rgb = color; r.font.name = FONT

def table(header, rows, widths=None):
    t = doc.add_table(rows=1, cols=len(header))
    t.style = 'Table Grid'
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(header):
        c = t.rows[0].cells[i]
        cell_text(c, h, True, 9.5, RGBColor(0xFF, 0xFF, 0xFF)); shade(c, '1E7A55')
    for ri, row in enumerate(rows):
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cell_text(cells[i], str(v), bold=(i == 0), size=9.5)
            if ri % 2 == 1: shade(cells[i], 'F6F7F5')
    # repeat header row
    trPr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement('w:tblHeader'); th.set(qn('w:val'), 'true'); trPr.append(th)
    if widths:
        for row in t.rows:
            for i, w in enumerate(widths):
                row.cells[i].width = Cm(w)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)

def note(text):
    t = doc.add_table(rows=1, cols=1)
    c = t.rows[0].cells[0]
    cell_text(c, text, False, 9.5, INK); shade(c, 'E6F2EC')
    doc.add_paragraph().paragraph_format.space_after = Pt(2)

def para(text):
    doc.add_paragraph(text)

def bullets(items):
    for it in items:
        doc.add_paragraph(it, style='List Bullet')

STATUS_FILL = {'LIVE': 'D7EFE3', 'SAMPLE': 'FFF1D6', 'PLANNED': 'E9ECEA'}

def features(F):
    current = None
    for (section, name, problem, does, deliver, example, tech, status) in F:
        if section != current:
            doc.add_heading(section, level=2); current = section
        doc.add_heading(name, level=3)
        t = doc.add_table(rows=0, cols=2); t.style = 'Table Grid'
        for k, v in [("Problem it solves", problem), ("What it does", does), ("Deliverable", deliver),
                     ("Use-case example", example), ("Technology", tech), ("Status", status)]:
            cells = t.add_row().cells
            cell_text(cells[0], k, True, 9.5, MUTED); shade(cells[0], 'F6F7F5')
            cell_text(cells[1], v, k == "Status", 9.5)
            if k == "Status":
                key = 'LIVE' if v.startswith('LIVE') else ('SAMPLE' if v.startswith('SAMPLE') else 'PLANNED')
                shade(cells[1], STATUS_FILL[key])
        for row in t.rows:
            row.cells[0].width = Cm(4.0); row.cells[1].width = Cm(13.0)
        doc.add_paragraph().paragraph_format.space_after = Pt(0)

def buttons(B):
    for page, items in B.items():
        doc.add_heading(page, level=2)
        table(["Button or click", "What happens"], [list(x) for x in items], widths=[7.0, 10.0])

# ---- cover
p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(120)
r = p.add_run("ClaimTrace"); r.font.size = Pt(14); r.font.color.rgb = MUTED; r.bold = True; r.font.name = FONT
doc.add_paragraph(TITLE, style='Title')
p = doc.add_paragraph(); r = p.add_run(SUBTITLE); r.font.size = Pt(15); r.font.color.rgb = INK; r.font.name = FONT
p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(24)
r = p.add_run(META); r.font.size = Pt(10); r.font.color.rgb = MUTED; r.font.name = FONT
p = doc.add_paragraph(); r = p.add_run("Sample data · Leads, not findings · A person decides."); r.bold = True; r.font.color.rgb = GREEN; r.font.name = FONT
doc.add_page_break()

# ---- contents
doc.add_heading("Contents", level=1)
for i, (h1, _) in enumerate(S, 1):
    doc.add_paragraph(f"{i}. {h1}")
doc.add_page_break()

for i, (h1, blocks) in enumerate(S, 1):
    doc.add_heading(f"{i}. {h1}", level=1)
    for b in blocks:
        kind = b[0]
        if kind == 'h2': doc.add_heading(b[1], level=2)
        elif kind == 'h3': doc.add_heading(b[1], level=3)
        elif kind == 'p': para(b[1])
        elif kind == 'bullets': bullets(b[1])
        elif kind == 'table': table(b[1], b[2])
        elif kind == 'note': note(b[1])
        elif kind == 'features': features(b[1])
        elif kind == 'buttons': buttons(b[1])
    if i < len(S): doc.add_page_break()

# footer
for s in doc.sections:
    fp = s.footer.paragraphs[0]
    fp.text = "ClaimTrace · No Stone Unturned · Sample data, leads not findings, a person decides."
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r in fp.runs: r.font.size = Pt(8); r.font.color.rgb = MUTED; r.font.name = FONT

doc.save(OUT)

# ---- markdown copy
md = [f"# {TITLE}", "", f"**{SUBTITLE}**", "", f"_{META}_", "", "**Sample data · Leads, not findings · A person decides.**", ""]
def mdt(h, rows):
    esc = lambda s: str(s).replace('|', '\\|')
    out = ["| " + " | ".join(map(esc, h)) + " |", "|" + "---|" * len(h)]
    out += ["| " + " | ".join(map(esc, r)) + " |" for r in rows]
    return out + [""]
for i, (h1, blocks) in enumerate(S, 1):
    md += [f"## {i}. {h1}", ""]
    for b in blocks:
        k = b[0]
        if k == 'h2': md += [f"### {b[1]}", ""]
        elif k == 'h3': md += [f"#### {b[1]}", ""]
        elif k == 'p': md += [b[1], ""]
        elif k == 'bullets': md += [f"- {x}" for x in b[1]] + [""]
        elif k == 'table': md += mdt(b[1], b[2])
        elif k == 'note': md += [f"> {b[1]}", ""]
        elif k == 'features':
            cur = None
            for (section, name, problem, does, deliver, example, tech, status) in b[1]:
                if section != cur: md += [f"### {section}", ""]; cur = section
                md += [f"#### {name}", "", f"- **Problem:** {problem}", f"- **What it does:** {does}", f"- **Deliverable:** {deliver}",
                       f"- **Example:** {example}", f"- **Technology:** {tech}", f"- **Status:** {status}", ""]
        elif k == 'buttons':
            for page, items in b[1].items():
                md += [f"### {page}", ""] + mdt(["Button or click", "What happens"], items)
open(OUT.replace('.docx', '.md'), 'w').write("\n".join(md))
print("ok", OUT)

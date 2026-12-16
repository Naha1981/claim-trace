# -*- coding: utf-8 -*-
"""Build ClaimTrace_Panel_Pitch.docx from ClaimTrace_Panel_Pitch.md.

Usage: python3 docs/pitch/source/panel_pitch_docx.py <in.md> <out.docx> [title] [footer] [page-break headings, separated by |]
Handles the small Markdown subset the script uses: #, ##, ###, paragraphs,
"- " bullets, pipe tables, **bold**, _italic_ and [stage directions].
"""
import re
import sys
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

GREEN = RGBColor(0x1F, 0x6B, 0x47)
INK = RGBColor(0x17, 0x20, 0x3A)
MUTED = RGBColor(0x5B, 0x64, 0x5F)
FONT = "Noto Sans"
SRC, OUT = sys.argv[1], sys.argv[2]
TITLE = sys.argv[3] if len(sys.argv) > 3 else 'ClaimTrace: the panel pitch'
FOOTER = sys.argv[4] if len(sys.argv) > 4 else 'ClaimTrace · Panel pitch · Sample data in the app is fictional'
BREAKS = tuple(sys.argv[5].split('|')) if len(sys.argv) > 5 else ('Questions the panel will ask, and how to answer', 'The numbers, on one page')

doc = Document()
sec = doc.sections[0]
sec.page_height, sec.page_width = Cm(29.7), Cm(21.0)
sec.left_margin = sec.right_margin = sec.top_margin = sec.bottom_margin = Cm(2.0)


def set_font(style, size, bold=False, color=INK):
    style.font.name = FONT
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.color.rgb = color
    rpr = style.element.get_or_add_rPr()
    rf = rpr.find(qn('w:rFonts'))
    if rf is None:
        rf = OxmlElement('w:rFonts')
        rpr.append(rf)
    for a in ('w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia'):
        rf.set(qn(a), FONT)


st = doc.styles
set_font(st['Normal'], 11)
st['Normal'].paragraph_format.space_after = Pt(7)
st['Normal'].paragraph_format.line_spacing = 1.25
set_font(st['Title'], 26, True, INK)
set_font(st['Heading 1'], 17, True, GREEN)
set_font(st['Heading 2'], 13.5, True, INK)
st['Heading 1'].paragraph_format.space_before = Pt(18)
st['Heading 2'].paragraph_format.space_before = Pt(14)
set_font(st['List Bullet'], 11)

TOKEN = re.compile(r'(\*\*[^*]+\*\*|\[[^\]]+\]|(?<![\w])_[^_]+_(?![\w]))')


def add_runs(p, text, base_italic=False, base_color=None):
    for part in TOKEN.split(text):
        if not part:
            continue
        if part.startswith('**') and part.endswith('**'):
            r = p.add_run(part[2:-2])
            r.bold = True
        elif part.startswith('[') and part.endswith(']'):
            r = p.add_run(part)
            r.italic = True
            r.font.color.rgb = GREEN
            r.font.size = Pt(10)
            continue
        elif part.startswith('_') and part.endswith('_'):
            r = p.add_run(part[1:-1])
            r.italic = True
        else:
            r = p.add_run(part)
        if base_italic:
            r.italic = True
        if base_color is not None:
            r.font.color.rgb = base_color


def shade(cell, hex_fill):
    tcpr = cell._tc.get_or_add_tcPr()
    sh = OxmlElement('w:shd')
    sh.set(qn('w:val'), 'clear')
    sh.set(qn('w:color'), 'auto')
    sh.set(qn('w:fill'), hex_fill)
    tcpr.append(sh)


def add_table(rows):
    cells = [[c.strip() for c in r.strip().strip('|').split('|')] for r in rows]
    cells = [r for r in cells if not all(re.fullmatch(r':?-{3,}:?', c) for c in r)]
    t = doc.add_table(rows=len(cells), cols=len(cells[0]))
    t.style = 'Table Grid'
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, r in enumerate(cells):
        for j, c in enumerate(r):
            cell = t.cell(i, j)
            cell.text = ''
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.line_spacing = 1.1
            add_runs(p, c)
            for run in p.runs:
                run.font.size = Pt(9.5)
                if i == 0:
                    run.bold = True
                    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            if i == 0:
                shade(cell, '1F6B47')
    doc.add_paragraph()


lines = open(SRC, encoding='utf-8').read().split('\n')
i = 0
while i < len(lines):
    line = lines[i]
    if line.startswith('|'):
        block = []
        while i < len(lines) and lines[i].startswith('|'):
            block.append(lines[i])
            i += 1
        add_table(block)
        continue
    if line.startswith('# '):
        doc.add_paragraph(line[2:], style='Title')
    elif line.startswith('## '):
        if line[3:] in BREAKS:
            doc.add_page_break()
        doc.add_paragraph(line[3:], style='Heading 1')
    elif line.startswith('### '):
        doc.add_paragraph(line[4:], style='Heading 2')
    elif line.startswith('- '):
        add_runs(doc.add_paragraph(style='List Bullet'), line[2:])
    elif line.strip():
        p = doc.add_paragraph()
        stripped = line.strip()
        if stripped.startswith('[') and stripped.endswith(']') and stripped.count('[') == 1:
            p.paragraph_format.left_indent = Cm(0.6)
        if stripped.startswith('_') and stripped.endswith('_'):
            add_runs(p, stripped[1:-1], base_italic=True, base_color=MUTED)
        else:
            add_runs(p, stripped)
    i += 1

footer = sec.footer.paragraphs[0]
footer.text = FOOTER
for r in footer.runs:
    r.font.size = Pt(8)
    r.font.color.rgb = MUTED
doc.core_properties.title = TITLE
doc.core_properties.author = 'NahaLabs'
doc.save(OUT)
print('wrote', OUT)

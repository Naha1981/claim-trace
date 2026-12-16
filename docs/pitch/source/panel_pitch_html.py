# -*- coding: utf-8 -*-
"""Render ClaimTrace_Panel_Pitch.md as print-ready HTML (for the PDF copy).

Usage: python3 docs/pitch/source/panel_pitch_html.py <in.md> <out.html> [title] [page-break headings, separated by |]
"""
import html
import re
import sys

SRC, OUT = sys.argv[1], sys.argv[2]
TITLE = sys.argv[3] if len(sys.argv) > 3 else 'ClaimTrace: the panel pitch'
BREAKS = tuple(sys.argv[4].split('|')) if len(sys.argv) > 4 else ('Questions the panel will ask, and how to answer', 'The numbers, on one page')
TOKEN = re.compile(r'(\*\*[^*]+\*\*|\[[^\]]+\]|(?<![\w])_[^_]+_(?![\w]))')


def inline(text):
    out = []
    for part in TOKEN.split(text):
        if not part:
            continue
        if part.startswith('**') and part.endswith('**'):
            out.append('<strong>%s</strong>' % html.escape(part[2:-2]))
        elif part.startswith('[') and part.endswith(']'):
            out.append('<span class="cue">%s</span>' % html.escape(part))
        elif part.startswith('_') and part.endswith('_'):
            out.append('<em>%s</em>' % html.escape(part[1:-1]))
        else:
            out.append(html.escape(part))
    return ''.join(out)


body, lines, i, in_list = [], open(SRC, encoding='utf-8').read().split('\n'), 0, False
while i < len(lines):
    line = lines[i]
    if not line.startswith('- ') and in_list:
        body.append('</ul>')
        in_list = False
    if line.startswith('|'):
        rows = []
        while i < len(lines) and lines[i].startswith('|'):
            cells = [c.strip() for c in lines[i].strip().strip('|').split('|')]
            if not all(re.fullmatch(r':?-{3,}:?', c) for c in cells):
                rows.append(cells)
            i += 1
        t = ['<table>']
        for n, r in enumerate(rows):
            tag = 'th' if n == 0 else 'td'
            t.append('<tr>' + ''.join('<%s>%s</%s>' % (tag, inline(c), tag) for c in r) + '</tr>')
        t.append('</table>')
        body.append(''.join(t))
        continue
    if line.startswith('# '):
        body.append('<h1>%s</h1>' % inline(line[2:]))
    elif line.startswith('## '):
        cls = ' class="break"' if line[3:] in BREAKS else ''
        body.append('<h2%s>%s</h2>' % (cls, inline(line[3:])))
    elif line.startswith('### '):
        body.append('<h3>%s</h3>' % inline(line[4:]))
    elif line.startswith('- '):
        if not in_list:
            body.append('<ul>')
            in_list = True
        body.append('<li>%s</li>' % inline(line[2:]))
    elif line.strip():
        s = line.strip()
        if s.startswith('[') and s.endswith(']') and s.count('[') == 1:
            body.append('<p class="cueline">%s</p>' % inline(s))
        elif s.startswith('_') and s.endswith('_'):
            body.append('<p class="meta">%s</p>' % inline(s[1:-1]))
        else:
            body.append('<p>%s</p>' % inline(s))
    i += 1
if in_list:
    body.append('</ul>')

CSS = """
@page { size: A4; margin: 18mm 18mm 20mm; }
body { font-family: 'Noto Sans', 'Segoe UI', Arial, sans-serif; color: #17203A; font-size: 11pt; line-height: 1.5; }
h1 { font-size: 24pt; margin: 0 0 4pt; }
h2 { color: #1F6B47; font-size: 15pt; margin: 20pt 0 6pt; border-bottom: 1px solid #d8e3dc; padding-bottom: 3pt; }
h2.break { page-break-before: always; }
h3 { font-size: 12.5pt; margin: 16pt 0 4pt; page-break-after: avoid; }
p { margin: 0 0 7pt; }
.meta { color: #5B645F; font-style: italic; font-size: 10pt; }
.cue { color: #1F6B47; font-style: italic; font-size: 9.5pt; }
.cueline { margin-left: 12pt; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 12pt; font-size: 9.5pt; page-break-inside: auto; }
th { background: #1F6B47; color: #fff; text-align: left; }
th, td { border: 1px solid #cfd8d3; padding: 4pt 6pt; vertical-align: top; }
tr { page-break-inside: avoid; }
ul { margin: 0 0 8pt 16pt; padding: 0; }
li { margin-bottom: 3pt; }
"""
open(OUT, 'w', encoding='utf-8').write('<!doctype html><html><head><meta charset="utf-8"><title>%s</title><style>%s</style></head><body>%s</body></html>' % (html.escape(TITLE), CSS, '\n'.join(body)))
print('wrote', OUT)

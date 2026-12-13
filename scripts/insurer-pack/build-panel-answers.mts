// Builds docs/ClaimTrace_Panel_Answers.xlsx from docs/insurer-pack/STAKEHOLDER_ANSWERS.md.
// One row per panel question. Answers are not edited here; the markdown is the source.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';

const root = process.cwd();
const src = path.join(root, 'docs/insurer-pack/STAKEHOLDER_ANSWERS.md');
const out = path.join(root, 'docs/ClaimTrace_Panel_Answers.xlsx');

// Number of "easy" questions at the top of each section, as listed by the panel.
const EASY: Record<string, number> = {
  'CEO': 3, 'CFO': 2, 'CRO': 2, 'Head of Claims': 2, 'Fraud / SIU': 2, 'IT': 2, 'CISO': 2,
  'Legal / POPIA': 2, 'Procurement': 2, 'Internal Audit': 1, 'AI governance': 1, 'Board': 1, 'Actuarial': 0,
};

type Row = { who: string; level: string; question: string; answer: string; supply: string };
const rows: Row[] = [];
let section = '';
let index = 0;
const facts: string[] = [];
let inFacts = false;
for (const line of fs.readFileSync(src, 'utf8').split('\n')) {
  if (line.startsWith('**The five honest facts')) { inFacts = true; continue; }
  if (line.startsWith('## ')) { section = line.slice(3).trim(); index = 0; inFacts = false; continue; }
  if (inFacts) { const f = line.match(/^\d+\.\s+(.*)$/); if (f) facts.push(f[1]); continue; }
  const m = line.match(/^- \*\*(.+?)\*\*\s*(.*)$/);
  if (!m || !section) continue;
  const question = m[1].replace(/:$/, '').trim();
  const answer = m[2].replace(/`/g, '').trim();
  const level = section === 'Asked by many' ? 'Asked by many' : (index < (EASY[section] ?? 0) ? 'Easy' : 'Tough');
  index += 1;
  rows.push({ who: section, level, question, answer, supply: /To supply|To agree|To sign/.test(answer) ? 'Yes' : '' });
}
if (rows.length < 100) throw new Error(`expected 100+ questions, parsed ${rows.length}`);

const wb = new ExcelJS.Workbook();
wb.creator = 'ClaimTrace';
const GREEN = 'FF355240';
const IVORY = 'FFFAF7F0';
const GOLD = 'FFF3EBDD';

const info = wb.addWorksheet('Read first');
info.getColumn(1).width = 110;
const lines = [
  'ClaimTrace: answers to the insurer panel',
  'SYNTHETIC DATA, no real people. Numbers prove the logic, not real-world detection rates.',
  'Pilot on real claims starts after the data-sharing agreement and POPIA sign-off.',
  '',
  'Five honest facts behind most answers:',
  ...facts.map((f, i) => `${i + 1}. ${f}`),
  '',
  `${rows.length} questions. Filter column E ("NahaLabs must fill in") to see business facts only NahaLabs can supply.`,
];
lines.forEach((t, i) => {
  const c = info.getCell(i + 1, 1);
  c.value = t;
  c.alignment = { wrapText: true };
  if (i === 0) c.font = { bold: true, size: 14, color: { argb: GREEN } };
});
const ws = wb.addWorksheet('Panel answers', { views: [{ state: 'frozen', ySplit: 1 }] });
ws.columns = [
  { header: 'Who asks', key: 'who', width: 16 },
  { header: 'Easy / Tough', key: 'level', width: 13 },
  { header: 'Question', key: 'question', width: 42 },
  { header: 'Answer', key: 'answer', width: 95 },
  { header: 'NahaLabs must fill in', key: 'supply', width: 14 },
];
for (const r of rows) ws.addRow(r);
ws.getRow(1).eachCell((c) => {
  c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
  c.alignment = { vertical: 'middle', wrapText: true };
});
ws.eachRow((row, n) => {
  if (n === 1) return;
  row.eachCell({ includeEmpty: true }, (c) => { c.alignment = { vertical: 'top', wrapText: true }; });
  row.getCell(1).font = { bold: true };
  if (row.getCell(5).value === 'Yes') {
    row.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GOLD } };
  }
  if (n % 2 === 0) for (const k of [1, 2, 3, 4]) row.getCell(k).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: IVORY } };
});
ws.autoFilter = { from: 'A1', to: 'E1' };

await wb.xlsx.writeFile(out);
const supply = rows.filter((r) => r.supply).length;
console.log(`wrote ${path.relative(root, out)}: ${rows.length} questions, ${supply} need NahaLabs to fill in`);

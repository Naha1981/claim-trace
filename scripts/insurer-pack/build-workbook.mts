// Builds docs/ClaimTrace_Insurer_Pack.xlsx from the content files and the measured runs.
//   tsx scripts/insurer-pack/build-workbook.mts
// Fails if any evidence path in the content does not exist in the repository.
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { BT, BNS, PA, PL, NB, STATUSES, STATUS_MEANING, SYN, MATRIX, SCENARIOS, RICA_ROWS } from './content-core.mts';
import { ANATOMY, FEATURE_STATUS, AGENT_ROWS, BROWSER_ROWS, VIDEO_ROWS, TECH_ROWS, TECH_LICENCE_OVERRIDES } from './content-tech.mts';
import { QANDA, LIMITS, CHEAT } from './content-people.mts';
import { NAV_SECTIONS } from '../../src/navigation';

const OUT = 'docs/ClaimTrace_Insurer_Pack.xlsx';
const RUN = JSON.parse(fs.readFileSync('docs/insurer-pack/runs/five-month-run.json', 'utf8'));
const CAP = JSON.parse(fs.readFileSync('docs/insurer-pack/runs/capacity.json', 'utf8'));
const TODAY = new Date().toISOString().slice(0, 10);

// ---------- honesty check: every evidence path must exist ----------
const missing = new Set<string>();
function checkEvidence(text: string) {
  for (const m of String(text).matchAll(/(?:^|[\s(;])((?:docs|src|server|scripts|tests|portal-runner|external-research|public)\/[\w./-]+|THIRD_PARTY\.md|render\.test\.yaml)/g)) {
    const p = m[1].replace(/[.,;)]+$/, '');
    if (!fs.existsSync(p) && !(p.startsWith('docs/adr/ADR-001') && fs.readdirSync('docs/adr').some((f) => f.startsWith('ADR-001')))) missing.add(p);
  }
}
const allText = JSON.stringify([MATRIX, SCENARIOS, RICA_ROWS, ANATOMY, FEATURE_STATUS, AGENT_ROWS, BROWSER_ROWS, VIDEO_ROWS, LIMITS, QANDA]);
checkEvidence(allText.replace(/\\"/g, ' ').replace(/"/g, ' '));
if (missing.size) { console.error('Evidence paths that do not exist:', [...missing]); process.exit(1); }

// ---------- styles ----------
const INK = 'FF1D241F', GREEN = 'FF355240', IVORY = 'FFFAF7F0', GOLD = 'FFC8AE82';
const STATUS_STYLE: Record<string, { fill: string; font: string }> = {
  [BT]: { fill: 'FF2E7D32', font: 'FFFFFFFF' },
  [BNS]: { fill: 'FFBBDEFB', font: 'FF0D3C61' },
  [PA]: { fill: 'FFFFC107', font: 'FF3E2A00' },
  [PL]: { fill: 'FFD9D9D9', font: 'FF333333' },
  [NB]: { fill: 'FFC62828', font: 'FFFFFFFF' },
};
const wb = new ExcelJS.Workbook();
wb.creator = 'ClaimTrace insurer pack (scripts/insurer-pack/build-workbook.mts)';
wb.created = new Date();

type Col = { header: string; key: string; width: number };
function banner(ws: ExcelJS.Worksheet, title: string, note: string, span: number) {
  ws.addRow([title]).font = { bold: true, size: 14, color: { argb: INK } };
  ws.mergeCells(1, 1, 1, Math.max(span, 1));
  const r2 = ws.addRow([note]);
  r2.font = { bold: true, color: { argb: 'FFB71C1C' } };
  r2.alignment = { wrapText: true, vertical: 'top' };
  ws.mergeCells(2, 1, 2, Math.max(span, 1));
  ws.getRow(2).height = 32;
}
function styleHeader(row: ExcelJS.Row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: IVORY } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
    c.alignment = { wrapText: true, vertical: 'middle' };
    c.border = { bottom: { style: 'thin', color: { argb: GOLD } } };
  });
  row.height = 34;
}
function paintStatuses(ws: ExcelJS.Worksheet) {
  ws.eachRow((row) => row.eachCell((c) => {
    const s = STATUS_STYLE[String(c.value ?? '')];
    if (s) { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: s.fill } }; c.font = { bold: true, color: { argb: s.font } }; }
  }));
}
/** A titled table sheet: banner rows 1-2, header row 3, frozen through row 3, filter on the table. */
function tableSheet(name: string, title: string, note: string, cols: Col[], rows: Array<Record<string, unknown>>, tabColor?: string) {
  const ws = wb.addWorksheet(name, { properties: { tabColor: tabColor ? { argb: tabColor } : undefined } });
  ws.columns = cols.map((c) => ({ key: c.key, width: c.width }));
  banner(ws, title, note, cols.length);
  styleHeader(ws.addRow(cols.map((c) => c.header)));
  for (const r of rows) {
    const row = ws.addRow(cols.map((c) => (r[c.key] ?? '') as ExcelJS.CellValue));
    row.alignment = { wrapText: true, vertical: 'top' };
  }
  ws.views = [{ state: 'frozen', ySplit: 3, xSplit: 1 }];
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + rows.length, column: cols.length } };
  paintStatuses(ws);
  return ws;
}
const fmt = (n: number) => n.toLocaleString('en-US');

// =====================================================================
// 1. READ ME
// =====================================================================
{
  const rows: Array<Record<string, unknown>> = [
    { a: 'What this is', b: 'The pack for the insurer meeting: what ClaimTrace does at each claim stage, what is built, what is not, and the evidence for each claim.' },
    { a: 'Date', b: `Built ${TODAY} from the repository (branch arena/d4ca1e25-claim-trace).` },
    { a: 'SYNTHETIC WARNING', b: `Every number from a run in this pack is from SYNTHETIC DATA, no real people. ${SYN}. No real insurer data has been used anywhere.` },
    { a: 'Release gate', b: 'Pilot on real claims starts after the data-sharing agreement and POPIA sign-off.' },
    { a: 'Thresholds', b: 'Every threshold is illustrative, not calibrated.' },
    { a: 'Words', b: 'This pack uses "lead", "indicator" and "pattern". A lead is something for a person to check, never a finding.' },
    { a: 'How to use it', b: 'Start with sheet 14 (DEMO CHEAT SHEET) and sheet 11 (CAPACITY) for tomorrow. Sheet 2 is the main sheet. Every sheet can be filtered: click the arrow in a header. Use the STATUS column to filter to what is built.' },
    { a: 'Evidence', b: 'Every row names a file, a test or a run in the repository, or says UNVERIFIED. The build script stops if a named file does not exist.' },
    { a: 'Companion PDF', b: 'docs/ClaimTrace_Sample_Final_Report.pdf: the board report exactly as the app makes it, from the 20,000-claim synthetic run, with SYNTHETIC added at the top and bottom of every page.' },
    { a: 'Capacity note', b: 'The live demo site could not be reached from the build machine, so capacity was measured on a local copy set up like the live one (production build, one processor core, 512 MB scan memory). Sheet 11 says what that does and does not tell you.' },
    { a: 'Rebuild', b: 'scripts/insurer-pack/five-month-run.mts, capacity-run.mts and build-workbook.mts regenerate everything with the same fixed seed.' },
    { a: '', b: '' },
    { a: 'STATUS', b: 'What it means' },
    ...STATUS_MEANING.map(([s, m]) => ({ a: s, b: m })),
    { a: '', b: '' },
    { a: 'Sheets', b: '1 READ ME · 2 CLAIM STAGE x FEATURE · 3 FRAUD SCENARIOS · 4 BEFORE vs AFTER · 5 FINAL REPORT ANATOMY · 6 FEATURE MAP · 7 AI AGENTS · 8 BROWSER TASKS · 9 VIDEO · 10 TECHNOLOGY · 11 CAPACITY · 12 STAKEHOLDER Q&A · 13 LIMITS AND GAPS · 14 DEMO CHEAT SHEET' },
  ];
  const ws = tableSheet('1 READ ME', 'ClaimTrace insurer pack', `SYNTHETIC DATA, no real people. ${SYN}.`, [{ header: 'Item', key: 'a', width: 28 }, { header: 'Plain English', key: 'b', width: 120 }], rows, GOLD);
  ws.views = [{ state: 'frozen', ySplit: 3 }];
  const statusHeader = 3 + rows.findIndex((r) => r.a === 'STATUS') + 1;
  styleHeader(ws.getRow(statusHeader));
}

// =====================================================================
// 2. CLAIM STAGE x FEATURE MATRIX
// =====================================================================
tableSheet('2 CLAIM STAGE x FEATURE', 'Claim stage x feature matrix (main sheet)', 'One row per feature at each claim stage. Tested means tested on SYNTHETIC data only.', [
  { header: 'Claim stage', key: 'stage', width: 22 }, { header: 'Feature', key: 'feature', width: 28 }, { header: 'What it does', key: 'action', width: 40 },
  { header: 'Insurer pain', key: 'pain', width: 28 }, { header: 'What fraud looks like', key: 'fraud', width: 32 }, { header: 'What a clean claim looks like', key: 'clean', width: 32 },
  { header: 'Rule or check (technical)', key: 'rule', width: 30 }, { header: 'Rule in plain English', key: 'rule_plain', width: 28 },
  { header: 'Data fields (technical)', key: 'fields', width: 28 }, { header: 'Data in plain English', key: 'fields_plain', width: 24 },
  { header: 'How it is built (technical)', key: 'built', width: 34 }, { header: 'How it is built (plain English)', key: 'built_plain', width: 26 },
  { header: 'Open-source parts', key: 'oss', width: 22 }, { header: 'STATUS', key: 'status', width: 20 },
  { header: 'Where a human decides', key: 'human', width: 30 }, { header: 'Where it appears in the report', key: 'report', width: 30 },
  { header: 'Evidence (file, test or run)', key: 'evidence', width: 44 }, { header: 'What the evidence shows', key: 'evidence_plain', width: 40 },
], MATRIX, GREEN);

// =====================================================================
// 3. FRAUD SCENARIOS
// =====================================================================
{
  const ws = tableSheet('3 FRAUD SCENARIOS', 'Fraud scenarios: before and after', 'BEFORE = checking one claim at a time. AFTER = what ClaimTrace adds. Every result is a lead for a person.', [
    { header: 'Scenario', key: 'scenario', width: 28 }, { header: 'BEFORE (today)', key: 'before', width: 40 }, { header: 'AFTER (with ClaimTrace)', key: 'after', width: 55 },
    { header: 'Rules (technical)', key: 'rules', width: 34 }, { header: 'Rules in plain English', key: 'rules_plain', width: 28 },
    { header: 'Innocent explanation', key: 'innocent', width: 34 }, { header: 'Next check', key: 'next', width: 34 }, { header: 'STATUS', key: 'status', width: 20 },
    { header: 'Honest limits', key: 'limits', width: 50 }, { header: 'Evidence', key: 'evidence', width: 44 },
  ], SCENARIOS as unknown as Array<Record<string, unknown>>, GREEN);
  ws.addRow([]);
  const h = ws.addRow(['RICA and SIM: what we can and cannot do', 'Can ClaimTrace do it?', 'STATUS', 'Outside data needed', 'Evidence']);
  styleHeader(h);
  for (const r of RICA_ROWS) ws.addRow([r.item, r.can, r.status, r.needs, r.evidence]).alignment = { wrapText: true, vertical: 'top' };
  paintStatuses(ws);
}

// =====================================================================
// 4. BEFORE vs AFTER (synthetic five-month run)
// =====================================================================
{
  const ws = wb.addWorksheet('4 BEFORE vs AFTER', { properties: { tabColor: { argb: 'FFB71C1C' } } });
  const widths = [26, 22, 18, 18, 18, 18, 16, 16, 18, 14, 16, 34, 34];
  ws.columns = widths.map((w) => ({ width: w }));
  banner(ws, `Before vs after: five months, ${fmt(RUN.rows)} claims (${RUN.first_claim_date} to ${RUN.last_claim_date})`, `${SYN}. SYNTHETIC DATA, no real people. Fixed seed ${RUN.seed}; planted patterns plus innocent look-alikes.`, 13);
  const s = RUN.scorecard;
  // Pattern scorecard (filtered table)
  styleHeader(ws.addRow(['Planted pattern', 'Rule that should find it', 'Claims involved', 'Found?', 'Found by rule', 'Payment held?', 'Lead id', 'Subject', '', '', '', 'Innocent explanation (from the rule)', 'Next check (from the rule)']));
  const ruleInfo = (r: string) => {
    const lead = RUN.leads.find((l: { rule: string }) => l.rule === r);
    return lead ? lead.plain : { innocent: '', next_check: '' };
  };
  const firstData = ws.rowCount + 1;
  for (const p of s.patterns) {
    const info = RUN.leads.find((l: { id: string }) => l.id === p.lead_id)?.plain ?? ruleInfo(p.rule);
    ws.addRow([p.label, `rule ${p.rule}`, p.refs.length, p.found ? 'Yes' : 'No', p.found_by ? `rule ${p.found_by}` : '', p.held ? 'Yes' : 'No', p.lead_id ?? '', p.subject, '', '', '', info.innocent ?? '', info.next_check ?? '']).alignment = { wrapText: true, vertical: 'top' };
  }
  for (const l of s.lookalike_results) {
    ws.addRow([`LOOK-ALIKE (innocent): ${l.label}`, 'should NOT be flagged', l.refs.length, l.flagged ? 'FLAGGED (wrong)' : 'Not flagged (right)', l.lead_rules.join(', '), 'No', '', l.subject, '', '', '', l.plain, '']).alignment = { wrapText: true, vertical: 'top' };
  }
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: ws.rowCount, column: 13 } };
  ws.views = [{ state: 'frozen', ySplit: 3, xSplit: 1 }];
  void firstData;

  ws.addRow([]);
  styleHeader(ws.addRow(['Scorecard', 'Result', 'Plain English']));
  const lb = RUN.lookback_engine;
  const score: Array<[string, string, string]> = [
    ['Claims in the file', fmt(RUN.rows), 'Five months of synthetic claims.'],
    ['Planted patterns', String(s.planted), 'Patterns we hid in the file on purpose.'],
    ['Planted patterns found', `${s.found} of ${s.planted}`, 'Every hidden pattern became a lead.'],
    ['Innocent look-alikes', String(s.lookalikes), 'Honest situations that look suspicious (busy doctor, slow rural office and others).'],
    ['Look-alikes wrongly flagged', `${s.lookalikes_flagged} of ${s.lookalikes}`, 'None of the honest look-alikes became a lead.'],
    ['Other leads (not planted)', String(s.other_leads), 'No extra leads on ordinary claims.'],
    ['Leads in total', String(RUN.leads.length), 'What an investigator would review.'],
    ['Claims with a payment hold', String(RUN.payment_hold_claims), 'Paused for a person to check; everything else stays in the normal lane.'],
    ['Claims in the normal lane', fmt(RUN.summary.in_lane), 'Paid as usual.'],
    ['Upload and read time', `${(RUN.upload_and_read_ms / 1000).toFixed(1)} s`, 'Through the app\'s own upload, on a local copy (see sheet 11).'],
    ['Scan time', `${(RUN.scan_ms / 1000).toFixed(1)} s`, `All ${RUN.summary.rules_run} cross-claim rules.`],
    ['Same check on the six-month version', `${RUN.six_month_check.found} of ${RUN.six_month_check.planted} found; ${RUN.six_month_check.lookalikes_flagged} of ${RUN.six_month_check.lookalikes} look-alikes flagged`, 'Squeezing six months into five changed nothing.'],
    ['Second engine (Look-back scan, per-claim rules) on the same file', `${fmt(lb.traffic_light.red.claims)} red, ${fmt(lb.traffic_light.amber.claims)} amber, ${fmt(lb.traffic_light.green.claims)} green`, `Fixed (commit 9119d93): before, a names-only check marked all ${fmt(RUN.rows)} claims; it now stands down when names repeat too often in a file. Most amber marks come from "claim soon after policy start" (${fmt(lb.flagged_by_rule['Claim soon after policy start'] ?? 0)}) and "funeral parlour across many claims" (${fmt(lb.flagged_by_rule['Funeral parlour across many claims'] ?? 0)}); both often have an innocent explanation. Not used for the scorecard above.`],
  ];
  for (const r of score) ws.addRow(r).alignment = { wrapText: true, vertical: 'top' };

  ws.addRow([]);
  const cols = ['claim_ref', 'insured_name', 'claimant_name', 'claimant_relationship', 'bank_account', 'phone', 'doctor', 'funeral_parlour', 'agent', 'province', 'claim_date', 'policy_inception_date'];
  styleHeader(ws.addRow(['BEFORE: sample rows, one claim at a time', ...cols.slice(1), 'Checks passed on its own', 'AFTER: rule that linked it']));
  for (const b of RUN.before_sample) {
    ws.addRow([b.row.claim_ref, ...cols.slice(1).map((c) => b.row[c]), `${b.solo_checks_passed} of ${b.solo_checks_total}`, b.after_rules.length ? b.after_rules.map((r: string) => `rule ${r}`).join(', ') : 'none (ordinary claim)']).alignment = { wrapText: true, vertical: 'top' };
  }

  ws.addRow([]);
  styleHeader(ws.addRow(['AFTER: leads found', 'Rule', 'Claims', 'Hold', 'What matched', '', '', '', '', '', '', 'Most likely innocent explanation', 'Next check']));
  for (const l of RUN.leads) {
    const r = ws.addRow([l.plain.title, `rule ${l.rule}`, l.claims, l.hold ? 'Hold' : 'No hold', l.plain.what_matched, '', '', '', '', '', '', l.plain.innocent, l.plain.next_check]);
    r.alignment = { wrapText: true, vertical: 'top' };
    ws.mergeCells(r.number, 5, r.number, 11);
  }

  ws.addRow([]);
  styleHeader(ws.addRow(['Three stories', 'What happened (plain English)', '', '', '', '', '', '', '', '', '', 'Innocent explanation', 'Next check']));
  const pick = (kind: string) => s.patterns.find((p: { kind: string }) => p.kind === kind);
  const lead = (p: { lead_id: string }) => RUN.leads.find((l: { id: string }) => l.id === p.lead_id).plain;
  const stories: Array<[string, string, string, string]> = [];
  const sb = pick('shared_bank');
  if (sb) stories.push([`1. One bank account, ${sb.refs.length} claims`, `Each of these ${sb.refs.length} claims passed its own checks. Looked at together: ${lead(sb).what_matched} Rule d made a lead and paused payment for a person to check.`, lead(sb).innocent, lead(sb).next_check]);
  const de = pick('doctor_early');
  if (de) stories.push(['2. A doctor on many early claims', `${lead(de).what_matched} A busy hospital doctor in the same file, who certifies many deaths at the normal early-claim rate, was not flagged.`, lead(de).innocent, lead(de).next_check]);
  const sp = pick('same_policy_twice');
  if (sp) stories.push(['3. The same death claimed twice on one policy', `${lead(sp).what_matched} The two claims had different claim references, so one-at-a-time checking would pay both. Rule a made a lead and held the payment.`, lead(sp).innocent, lead(sp).next_check]);
  for (const st of stories) {
    const r = ws.addRow([st[0], st[1], '', '', '', '', '', '', '', '', '', st[2], st[3]]);
    r.alignment = { wrapText: true, vertical: 'top' };
    r.height = 75;
    ws.mergeCells(r.number, 2, r.number, 11);
  }
}

// =====================================================================
// 5. FINAL REPORT ANATOMY
// =====================================================================
{
  const ws = tableSheet('5 FINAL REPORT ANATOMY', 'Final report anatomy (board PDF)', `Companion file: docs/ClaimTrace_Sample_Final_Report.pdf, ${RUN.pdf_pages} pages, made by the app's own buildBoardPdf from the 20,000-claim synthetic run. SYNTHETIC on every page.`, [
    { header: 'Section', key: 'section', width: 24 }, { header: 'What it shows', key: 'shows', width: 60 }, { header: 'Data source', key: 'source', width: 30 },
    { header: 'Feature', key: 'feature', width: 24 }, { header: 'Reader', key: 'reader', width: 20 }, { header: 'STATUS', key: 'status', width: 20 }, { header: 'Evidence', key: 'evidence', width: 50 },
  ], ANATOMY);
  void ws;
}

// =====================================================================
// 6. FEATURE-TO-DELIVERABLE MAP
// =====================================================================
{
  const pages = NAV_SECTIONS.flatMap((s) => s.pages.map((p) => ({ section: s.label, route: p.route, label: p.label, intro: p.intro, menu: p.tab ? 'Menu' : 'Search or link only' })));
  const rows = pages.map((p) => {
    const f = FEATURE_STATUS[p.route];
    if (!f) throw new Error(`No status for ${p.route}`);
    return { ...p, status: f[0], deliverable: f[1], evidence: f[2] };
  });
  tableSheet('6 FEATURE MAP', 'Feature-to-deliverable map: every page in the app', `${rows.length} pages from src/navigation.ts. "Sample" means fictional data.`, [
    { header: 'Section', key: 'section', width: 16 }, { header: 'Page', key: 'label', width: 28 }, { header: 'Address (technical)', key: 'route', width: 24 },
    { header: 'What it is (plain English)', key: 'intro', width: 50 }, { header: 'How to reach it', key: 'menu', width: 16 }, { header: 'Deliverable', key: 'deliverable', width: 40 },
    { header: 'STATUS', key: 'status', width: 20 }, { header: 'Evidence', key: 'evidence', width: 56 },
  ], rows);
}

// =====================================================================
// 7. AI AGENTS
// =====================================================================
tableSheet('7 AI AGENTS', 'AI agents', 'Five non-negotiables: bots only propose and a person approves; only approved sites; no chat in logs; a copy and storage per insurer; notices kept. Real AI stays off until the provider decision (D1).', [
  { header: 'Name', key: 'name', width: 26 }, { header: 'What it does', key: 'does', width: 36 }, { header: 'Stage', key: 'stage', width: 18 },
  { header: 'Inputs', key: 'inputs', width: 24 }, { header: 'Outputs', key: 'outputs', width: 24 }, { header: 'Model or service', key: 'model', width: 36 },
  { header: 'Data that leaves', key: 'leaves', width: 30 }, { header: 'Rules engine or language model', key: 'kind', width: 22 }, { header: 'Human check', key: 'human', width: 28 },
  { header: 'What happens if wrong', key: 'wrong', width: 32 }, { header: 'Deliverable', key: 'deliverable', width: 20 }, { header: 'STATUS', key: 'status', width: 20 }, { header: 'Evidence', key: 'evidence', width: 44 },
], AGENT_ROWS as unknown as Array<Record<string, unknown>>);

// =====================================================================
// 8. BROWSER-USE TASKS
// =====================================================================
tableSheet('8 BROWSER TASKS', 'Browser-use tasks', 'Nothing automated touches a public register. A person searches; ClaimTrace records.', [
  { header: 'Task', key: 'task', width: 26 }, { header: 'Site', key: 'site', width: 30 }, { header: 'Click by click', key: 'steps', width: 60 },
  { header: 'What it collects', key: 'collects', width: 22 }, { header: 'Report output', key: 'output', width: 22 }, { header: 'Safeguards', key: 'safeguards', width: 34 },
  { header: 'STATUS', key: 'status', width: 20 }, { header: 'Failure handling', key: 'failure', width: 28 }, { header: 'Evidence', key: 'evidence', width: 44 },
], BROWSER_ROWS as unknown as Array<Record<string, unknown>>);

// =====================================================================
// 9. VIDEO FEATURE
// =====================================================================
tableSheet('9 VIDEO', 'Video feature, step by step', 'No video is included in this pack.', [
  { header: 'Step', key: 'step', width: 22 }, { header: 'What happens', key: 'what', width: 44 }, { header: 'Technology and AI', key: 'tech', width: 34 },
  { header: 'Data', key: 'data', width: 24 }, { header: 'How it helps', key: 'helps', width: 26 }, { header: 'STATUS', key: 'status', width: 20 },
  { header: 'Limits', key: 'limits', width: 50 }, { header: 'Evidence', key: 'evidence', width: 44 },
], VIDEO_ROWS);

// =====================================================================
// 10. TECHNOLOGY AND COMPONENTS
// =====================================================================
{
  const plainLicence = (l: string) => {
    if (/AGPL/.test(l)) return 'Free to use. Changes run as a service must be shared; kept as a separate process.';
    if (/LGPL/.test(l)) return 'Free to use as a tool; changes to it must be shared.';
    if (/GPL/.test(l)) return 'Free to use; if we hand the program to others we must offer its source.';
    if (/OFL/.test(l)) return 'Free font licence.';
    if (/MIT|Apache|BSD|ISC/.test(l)) return 'Free to use commercially; keep the copyright notice.';
    if (/Commercial/.test(l)) return 'Paid service terms.';
    return 'See the licence file.';
  };
  const rows = TECH_ROWS.map((t) => {
    let licence = '', version = '';
    const over = TECH_LICENCE_OVERRIDES[t.name];
    if (over) [licence, version] = over;
    else {
      const pkg = t.name.split(' / ')[0];
      const f = `node_modules/${pkg}/package.json`;
      if (!fs.existsSync(f)) throw new Error(`missing ${f}`);
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      licence = String(j.license ?? 'see package'); version = String(j.version);
    }
    return { ...t, licence, licence_plain: plainLicence(licence), version };
  });
  tableSheet('10 TECHNOLOGY', 'Technology and components', 'Versions read from the installed packages on the build date. Notices: THIRD_PARTY.md.', [
    { header: 'Name', key: 'name', width: 34 }, { header: 'Use', key: 'use', width: 40 }, { header: 'Licence', key: 'licence', width: 26 }, { header: 'Licence in plain English', key: 'licence_plain', width: 40 },
    { header: 'Integration mode', key: 'mode', width: 28 }, { header: 'Version', key: 'version', width: 20 }, { header: 'Server-only or calls outside', key: 'outside', width: 34 }, { header: 'STATUS', key: 'status', width: 20 },
  ], rows);
}

// =====================================================================
// 11. CAPACITY
// =====================================================================
{
  type Run = { scenario: string; size: number; format: string; repeat: number; mb: number; upload_read_s: number | null; scan_s: number | null; total_s: number | null; peak_rss_mb: number; start_rss_mb: number; completed: boolean; error: string | null; planted_found: string | null; lookalikes_flagged: string | null };
  const runs: Run[] = CAP.runs;
  const LIMIT_MB = 512, MARGIN = 0.9;
  const fresh = runs.filter((r) => r.scenario.startsWith('fresh server per run'));
  const sizes = [...new Set(runs.map((r) => r.size))].sort((a, b) => a - b);
  const safe = sizes.filter((n) => { const f = fresh.filter((r) => r.size === n); return f.length >= 2 && f.every((r) => r.completed && r.peak_rss_mb <= LIMIT_MB * MARGIN); }).pop() ?? 0;
  const safePeak = Math.max(...fresh.filter((r) => r.size === safe).map((r) => r.peak_rss_mb));
  const b2b = runs.filter((r) => r.scenario.startsWith('back-to-back'));
  const largest512 = sizes.filter((n) => b2b.filter((r) => r.size === n && r.format === 'csv').every((r) => r.completed) && b2b.some((r) => r.size === n)).pop();
  const big = runs.filter((r) => r.scenario.includes('1.5 GB') && r.completed).map((r) => `${fmt(r.size)} ${r.format.toUpperCase()} in ${r.total_s} s`);
  const ws = wb.addWorksheet('11 CAPACITY', { properties: { tabColor: { argb: 'FFB71C1C' } } });
  ws.columns = [26, 12, 10, 10, 12, 12, 12, 14, 14, 12, 14, 14, 50].map((w) => ({ width: w }));
  banner(ws, `Safe number to demo tomorrow: ${fmt(safe)} claims`, `Measured on a LOCAL COPY, not the live site (the live site could not be reached from the build machine). SYNTHETIC DATA, no real people.`, 13);
  const facts: Array<[string, string]> = [
    ['Safe number to demo tomorrow', `${fmt(safe)} claims (CSV or Excel). Safety margin: the server peaked at ${safePeak} MB against the free plan's ${LIMIT_MB} MB, ${Math.round((1 - safePeak / LIMIT_MB) * 100)}% headroom.`],
    ['Why not more on the live site', `The server uses about ${Math.round(fresh.reduce((a, r) => a + r.start_rss_mb, 0) / fresh.length)} MB before any upload. From 5,000 claims up, a single upload pushed it above ${LIMIT_MB} MB locally. The live free plan may restart when it passes ${LIMIT_MB} MB. Not measured on the live site.`],
    ['Largest number tested', `${fmt(Math.max(...sizes))} claims. With 512 MB scan memory it stopped with a "split the file" message (server stayed up). With 1.5 GB scan memory (not the free plan) it finished: ${big.join('; ')}.`],
    ['Largest that finished every time at 512 MB scan memory', `${fmt(largest512 ?? 0)} claims as CSV. 50,000 as Excel finished 3 of 3 back-to-back but failed once on a fresh server, so treat it as unreliable.`],
    ['File size limit', `${Math.round(CAP.limits.upload_limit_bytes / 1048576)} MB per upload (can be raised to 250 MB by setting).`],
    ['Row limit', `${fmt(CAP.limits.max_rows_per_file)} rows per scan (CSV); Excel files stop at 150,000 rows (server/claimsFileParse.ts).`],
    ['Live site speed', 'The local copy had one full processor core. The live free plan has a fraction of one core, so expect it to be several times slower. Not measured.'],
    ['File scan versus Home Affairs checks', 'These times are for scanning a file inside ClaimTrace: no outside calls, no per-claim fee. Live Home Affairs checks are separate, slower (one request per person, through a provider) and paid per check (reference rate in the code: R10 per real-time check, to be confirmed). Live Home Affairs checks are not connected today.'],
    ['Setup', CAP.setup],
    ['Live site', 'https://claimtrace.nahalabs.co.za (Render, plan: free in render.test.yaml). Attempted from the build machine on the build date: connection reset (outbound access is limited there).'],
  ];
  styleHeader(ws.addRow(['Key fact', 'Plain English']));
  for (const [a, b] of facts) { const r = ws.addRow([a, b]); r.alignment = { wrapText: true, vertical: 'top' }; ws.mergeCells(r.number, 2, r.number, 13); r.height = 48; }
  ws.addRow([]);
  const head = ws.addRow(['Scenario', 'Claims', 'Format', 'Run', 'File MB', 'Upload + read (s)', 'Scan (s)', 'Total (s)', 'Server memory before (MB)', 'Peak server memory (MB)', 'Finished?', 'Planted found / look-alikes flagged', 'Result in plain English']);
  styleHeader(head);
  const tableStart = head.number;
  for (const r of runs) {
    const plain = r.completed
      ? `Finished in ${r.total_s} s. Peak memory ${r.peak_rss_mb} MB${r.peak_rss_mb > LIMIT_MB ? ` (above the free plan's ${LIMIT_MB} MB)` : ''}.`
      : `Did not finish: ${r.error}`;
    const row = ws.addRow([r.scenario, r.size, r.format.toUpperCase(), r.repeat, r.mb, r.upload_read_s ?? '', r.scan_s ?? '', r.total_s ?? '', r.start_rss_mb, r.peak_rss_mb, r.completed ? 'Yes' : 'No', r.completed ? `${r.planted_found} / ${r.lookalikes_flagged}` : '', plain]);
    row.alignment = { wrapText: true, vertical: 'top' };
    const done = row.getCell(11);
    done.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: r.completed ? 'FF2E7D32' : 'FFC62828' } };
    done.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    if (r.peak_rss_mb > LIMIT_MB) { const m = row.getCell(10); m.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC107' } }; }
  }
  ws.autoFilter = { from: { row: tableStart, column: 1 }, to: { row: ws.rowCount, column: 13 } };
  ws.views = [{ state: 'frozen', ySplit: 2 }];
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FF1B5E20' } };
}

// =====================================================================
// 12. STAKEHOLDER Q&A
// =====================================================================
tableSheet('12 STAKEHOLDER Q&A', 'Stakeholder questions and answers', 'Answers are three sentences or fewer. "What NOT to say" protects the meeting from claims we cannot back.', [
  { header: 'Group', key: 'group', width: 16 }, { header: 'Question', key: 'q', width: 40 }, { header: 'Answer (3 sentences or fewer)', key: 'a', width: 70 },
  { header: 'Evidence or screen to show', key: 'show', width: 40 }, { header: 'What NOT to say', key: 'dont', width: 40 },
], QANDA);

// =====================================================================
// 13. LIMITS AND GAPS
// =====================================================================
tableSheet('13 LIMITS AND GAPS', 'Limits and gaps', 'Say these before they are asked.', [
  { header: 'Gap', key: 'gap', width: 30 }, { header: 'Why', key: 'why', width: 46 }, { header: 'What it means', key: 'consequence', width: 46 },
  { header: 'STATUS', key: 'status', width: 20 }, { header: 'What would close it', key: 'needs', width: 36 }, { header: 'Evidence', key: 'evidence', width: 44 },
], LIMITS);

// =====================================================================
// 14. DEMO CHEAT SHEET
// =====================================================================
{
  const cap = wb.getWorksheet('11 CAPACITY')!;
  const safeLine = String(cap.getCell('A1').value);
  const rows: Array<Record<string, unknown>> = [
    { part: 'Safe size', n: '', text: `${safeLine}. Use the Six-month check screen. Bigger results: show the PDF and sheet 4.` },
    ...CHEAT.say.map((t, i) => ({ part: 'Say', n: i + 1, text: t })),
    ...CHEAT.never.map((t, i) => ({ part: 'Never say', n: i + 1, text: t })),
    ...CHEAT.fallback.map((t, i) => ({ part: 'Fallback', n: i + 1, text: t })),
  ];
  const ws = tableSheet('14 DEMO CHEAT SHEET', 'Demo cheat sheet', `SYNTHETIC DATA, no real people. ${SYN}.`, [
    { header: 'Part', key: 'part', width: 16 }, { header: '#', key: 'n', width: 5 }, { header: 'What to say or do', key: 'text', width: 120 },
  ], rows, GOLD);
  ws.eachRow((row, i) => {
    if (i <= 3) return;
    const part = String(row.getCell(1).value);
    const fill = part === 'Say' ? 'FFC8E6C9' : part === 'Never say' ? 'FFFFCDD2' : part === 'Fallback' ? 'FFFFF3C4' : 'FFBBDEFB';
    row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    row.getCell(1).font = { bold: true };
  });
}

// Every STATUS cell must be one of the five allowed values.
wb.eachSheet((ws) => {
  const header = ws.getRow(3);
  header.eachCell((c, col) => {
    if (String(c.value) !== 'STATUS') return;
    for (let r = 4; r <= ws.rowCount; r++) {
      const v = ws.getRow(r).getCell(col).value;
      if (v && !STATUSES.includes(String(v) as typeof STATUSES[number]) && ws.name !== '1 READ ME') throw new Error(`Bad status "${v}" on ${ws.name} row ${r}`);
    }
  });
});
// Banned words check across every cell.
const BANNED = [/fraudster/i, /fraud proven/i, /\bproof\b/i];
wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => {
  const v = String(c.value ?? '');
  for (const b of BANNED) if (b.test(v) && !/Never say|Do not|"It catches fraudsters" or "proof of fraud"/.test(v)) throw new Error(`Banned word in ${ws.name}: ${v.slice(0, 80)}`);
})));

await wb.xlsx.writeFile(OUT);
const counts: Record<string, number> = {};
for (const r of MATRIX) counts[r.status] = (counts[r.status] ?? 0) + 1;
console.log(`wrote ${OUT}: ${wb.worksheets.length} sheets; matrix ${MATRIX.length} rows ${JSON.stringify(counts)}; Q&A ${QANDA.length}`);
void [BT, BNS, PA, PL, NB];

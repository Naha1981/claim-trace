// Work for the six-month look-back screen, run on a worker thread so the server
// keeps answering while a large file is read (see lookbackLab.ts).
// Kinds: inspect (read headings), scan (run the rules on a mapped file), blind
// (hidden-pattern test), plant (add one pattern and re-scan), story (four
// linked claims), sample (a synthetic six-month file to download).
import ExcelJS from 'exceljs';
import { parseCsv } from '../src/lib/engine/leakageEngine';
import { ingestCsvText, type CanonicalColumn } from '../src/lib/engine/claimsFileIngest';
import { collisionRulesForRows, type CollisionResult, type NetLead, type RuleId } from '../src/lib/engine/collisionRules';
import { decodeClaimsBytes, detectDelimiter } from '../src/lib/engine/fileText';
import { suggestMapping, rulePlan, type ColumnMapping, type RulePlanLine } from '../src/lib/engine/columnMapping';
import { buildBlindBook, buildSizedBook, buildStoryBook, scoreBook, soloChecks, sharedFields, labCsv, leadsTouching, PATTERNS, type PatternKind, type LabBook } from '../src/lib/engine/patternLab';
import { rowsFromXlsx } from './claimsFileParse';

export type LabJob =
  | { kind: 'inspect'; fileName: string; bytes: Uint8Array }
  | { kind: 'scan'; fileName: string; text: string; mapping: ColumnMapping; now?: string }
  | { kind: 'blind'; seed: number; claims?: number; now?: string; withHold?: boolean }
  | { kind: 'plant'; seed: number; pattern: PatternKind; claims?: number; now?: string }
  | { kind: 'story'; now?: string }
  | { kind: 'sample'; claims: number; seed: number; format: 'csv' | 'xlsx' };

export type Progress = (phase: string, pct: number) => void;

/** Most claims one file may hold. Above this the screen asks for the file to be split. */
export const MAX_LOOKBACK_ROWS = 250_000;

const isExcel = (name: string) => /\.(xlsx|xlsm)$/i.test(name);
const RULE_PCT = (i: number, total: number, from: number, to: number) => Math.round(from + ((to - from) * i) / total);

function rowsWithoutBlankLines(text: string): number {
  let n = 0, inLine = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10) { if (inLine) n++; inLine = false; } else if (c !== 13 && c !== 32) inLine = true;
  }
  return n + (inLine ? 1 : 0);
}

/** Headings and claim count of a file. Excel workbooks are turned into CSV text here so the scan reads one format. */
async function inspect(job: Extract<LabJob, { kind: 'inspect' }>, progress: Progress) {
  progress('Reading the file', 10);
  let text: string;
  let format: 'csv' | 'xlsx';
  let sheet: string | null = null;
  if (isExcel(job.fileName)) {
    format = 'xlsx';
    const parsed = await rowsFromXlsx(Buffer.from(job.bytes.buffer, job.bytes.byteOffset, job.bytes.byteLength));
    progress('Reading the workbook', 60);
    sheet = parsed.sheet_name;
    const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [parsed.headers.map((h) => esc(String(h ?? '').trim())).join(',')];
    for (const r of parsed.rows) lines.push(parsed.headers.map((h) => esc(String(r[h] ?? ''))).join(','));
    text = lines.join('\n');
  } else {
    format = 'csv';
    const decoded = decodeClaimsBytes(job.bytes);
    text = decoded.text.charCodeAt(0) === 0xfeff ? decoded.text.slice(1) : decoded.text;
  }
  progress('Finding the column headings', 80);
  const firstLineEnd = text.search(/\r?\n/);
  const head = firstLineEnd < 0 ? text : text.slice(0, firstLineEnd);
  const headers = (parseCsv(head, detectDelimiter(text))[0] ?? []).map((h) => h.trim());
  if (headers.filter(Boolean).length < 2) throw new Error('No header row found. The first row of the file must hold the column headings.');
  const blank = headers.findIndex((h) => !h);
  if (blank >= 0) throw new Error(`Column ${blank + 1} has no heading. Give every column a heading and upload again.`);
  const dupes = headers.filter((h, i) => headers.findIndex((x) => x.toLowerCase() === h.toLowerCase()) !== i);
  if (dupes.length) throw new Error(`The heading "${dupes[0]}" appears twice. Give each column its own heading and upload again.`);
  const rows = Math.max(0, rowsWithoutBlankLines(text) - 1);
  if (rows === 0) throw new Error('The file has headings but no claim rows.');
  if (rows > MAX_LOOKBACK_ROWS) throw new Error(`This file has about ${rows.toLocaleString('en-ZA')} claims. The most one file can hold is ${MAX_LOOKBACK_ROWS.toLocaleString('en-ZA')}. Split it into two files by date (for example January to March, then April to June) and check each one.`);
  progress('Matching column headings', 95);
  return { result: { format, sheet_name: sheet, headers, rows, suggested: suggestMapping(headers) }, text };
}

export type ScanSummary = {
  claims_scanned: number;
  rows_read: number;
  columns_used: number;
  columns_found: string[];
  rules_run: number;
  rules_skipped: number;
  leads: number;
  payment_holds: number;
  in_lane: number;
  elapsed_ms: number;
};

function summarise(network: CollisionResult, rowsRead: number, columns: string[], elapsed: number): ScanSummary {
  return {
    claims_scanned: network.claims, rows_read: rowsRead, columns_used: columns.length, columns_found: columns,
    rules_run: network.rules.filter((r) => r.state === 'ran').length,
    rules_skipped: network.rules.filter((r) => r.state !== 'ran').length,
    leads: network.leads.length, payment_holds: network.lane.hold_claims.length, in_lane: network.lane.in_lane,
    elapsed_ms: elapsed,
  };
}

/** Plain reason for each rule that did not run, combining the column check with what the engine found in the data. */
function skippedReasons(network: CollisionResult, plan: RulePlanLine[]): Array<{ rule: RuleId; text: string }> {
  return network.rules.filter((r) => r.state !== 'ran').map((r) => {
    const line = plan.find((p) => p.rule === r.rule)!;
    if (!line.runs) return { rule: r.rule, text: line.text };
    return { rule: r.rule, text: `${line.text.replace(/ will run\.$/, '')} skipped: the column was chosen but its values could not be used. ${r.reason ?? ''}`.trim() };
  });
}

function scanRows(rows: Parameters<typeof collisionRulesForRows>[0], progress: Progress, opts: { now?: string; explain?: string[] } = {}) {
  return collisionRulesForRows(rows, {
    now: opts.now ? new Date(opts.now) : undefined,
    explain: opts.explain,
    onRule: (rule, i, total) => progress(`Checking rule ${rule}`, RULE_PCT(i, total, 50, 97)),
  });
}

async function scan(job: Extract<LabJob, { kind: 'scan' }>, progress: Progress) {
  const t0 = Date.now();
  progress('Reading claims', 15);
  const { rows, report } = ingestCsvText(job.text, job.fileName, parseCsv, job.mapping as Partial<Record<CanonicalColumn, string>>);
  progress('Joining claims that share people, accounts and providers', 45);
  const network = scanRows(rows, progress, { now: job.now });
  const plan = rulePlan(job.mapping);
  const columns = report.columns_mapped.map((c) => c.to);
  const ingest_report = { ...report, rejected_rows: (report.rejected_rows ?? []).slice(0, 50) };
  return { synthetic: false, file_name: job.fileName, ingest_report, network, plan, skipped: skippedReasons(network, plan), summary: summarise(network, report.rows_read, columns, Date.now() - t0) };
}

const ALL_COLUMNS: ColumnMapping = Object.fromEntries(['claim_ref', 'policy_ref', 'insured_id', 'insured_name', 'policyholder_id', 'claimant_id', 'claimant_name', 'claimant_relationship', 'beneficiary_name', 'bank_account', 'phone', 'address', 'household', 'funeral_parlour', 'informant', 'doctor', 'agent', 'province', 'dha_office', 'lawyer', 'death_province', 'amount_zar', 'claim_date', 'policy_inception_date', 'death_registered_date', 'status'].map((c) => [c, c]));

function scanBook(book: LabBook, progress: Progress, now?: string, explain?: string[]) {
  const t0 = Date.now();
  const network = scanRows(book.rows, progress, { now, explain });
  return { network, elapsed_ms: Date.now() - t0 };
}

const leadView = (l: NetLead) => l;

const HOLD_KINDS: readonly PatternKind[] = ['same_policy_twice', 'shared_bank'];

async function blind(job: Extract<LabJob, { kind: 'blind' }>, progress: Progress) {
  const t0 = Date.now();
  progress('Building a fresh synthetic book', 10);
  // withHold (Fairness screen): make sure the book has at least one payment hold to explain and release.
  const probe = job.withHold ? buildBlindBook({ seed: job.seed, claims: job.claims }) : null;
  const needsHold = !!probe && !probe.planted.some((p) => HOLD_KINDS.includes(p.kind));
  const book = needsHold ? buildBlindBook({ seed: job.seed, claims: job.claims, extra: ['same_policy_twice'] }) : (probe ?? buildBlindBook({ seed: job.seed, claims: job.claims }));
  progress('Scanning', 45);
  const explain = book.lookalikes.flatMap((l) => (l.kind === 'rural_office' ? [] : [l.subject]));
  const { network, elapsed_ms } = scanBook(book, progress, job.now, explain);
  const score = scoreBook(network, book);
  const plan = rulePlan(ALL_COLUMNS);
  return {
    synthetic: true, seed: job.seed, network, scorecard: score, scan_ms: elapsed_ms, total_ms: Date.now() - t0,
    summary: summarise(network, book.rows.length, Object.keys(ALL_COLUMNS), elapsed_ms), plan, skipped: skippedReasons(network, plan),
  };
}

async function plant(job: Extract<LabJob, { kind: 'plant' }>, progress: Progress) {
  progress('Adding your pattern to the synthetic book', 15);
  const book = buildBlindBook({ seed: job.seed, claims: job.claims, extra: [job.pattern] });
  const mine = book.planted[book.planted.length - 1];
  progress('Scanning again', 45);
  const { network, elapsed_ms } = scanBook(book, progress, job.now);
  const score = scoreBook(network, { planted: [mine], lookalikes: book.lookalikes });
  return {
    synthetic: true, seed: job.seed, pattern: { ...mine, plain: PATTERNS[job.pattern].plain },
    found: score.patterns[0].found, found_by: score.patterns[0].found_by,
    leads: leadsTouching(network.leads, mine.refs).map(leadView),
    lookalikes_flagged: score.lookalikes_flagged, claims: network.claims, scan_ms: elapsed_ms,
  };
}

async function story(job: Extract<LabJob, { kind: 'story' }>, progress: Progress) {
  progress('Building the story book', 20);
  const book = buildStoryBook();
  const { network, elapsed_ms } = scanBook(book, progress, job.now);
  const rows = book.story.rows.map((r) => ({
    claim_ref: r.claim_ref, deceased: `ID ••••${String(r.insured_id).slice(-4)}`, claimant_relationship: r.claimant_relationship,
    province: r.province, amount_zar: r.amount_zar, claim_date: r.claim_date, household: r.household,
    doctor: r.doctor, funeral_parlour: r.funeral_parlour, bank_account: `••••${String(r.bank_account).slice(-4)}`,
    address: `Address ••••${String(r.address).slice(-6)}`, checks: soloChecks(r),
  }));
  return {
    synthetic: true, claims: network.claims, scan_ms: elapsed_ms, rows,
    shared: sharedFields(book.story.rows),
    links: { doctor: book.story.doctor, funeral_parlour: book.story.parlour, bank_account: `••••${book.story.bank_account.slice(-4)}` },
    leads: leadsTouching(network.leads, book.story.refs),
    lane: { held: network.lane.hold_claims.length, in_lane: network.lane.in_lane },
  };
}

async function sample(job: Extract<LabJob, { kind: 'sample' }>, progress: Progress) {
  progress('Building the synthetic file', 20);
  const book = buildSizedBook({ seed: job.seed, claims: job.claims });
  if (job.format === 'csv') return { text: labCsv(book) };
  progress('Writing the workbook', 60);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Claims (synthetic)');
  ws.addRow(book.columns);
  for (const r of book.rows) ws.addRow(book.columns.map((c) => String(r[c] ?? '')));
  const buf = await wb.xlsx.writeBuffer();
  return { bytes: new Uint8Array(buf as ArrayBuffer) };
}

/** Runs one job. Exported for tests; the server runs it on a worker thread. */
export async function runLabJob(job: LabJob, progress: Progress = () => {}): Promise<{ result?: unknown; text?: string; bytes?: Uint8Array }> {
  switch (job.kind) {
    case 'inspect': return inspect(job, progress);
    case 'scan': return { result: await scan(job, progress) };
    case 'blind': return { result: await blind(job, progress) };
    case 'plant': return { result: await plant(job, progress) };
    case 'story': return { result: await story(job, progress) };
    case 'sample': return sample(job, progress);
  }
}

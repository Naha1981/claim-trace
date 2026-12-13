// Insurer pack: the synthetic five-month before/after run.
// SYNTHETIC DATA, no real people. Proves the logic, not real-world detection rates.
//
// 1. Builds a 20,000-claim book with the app's own pattern-lab generator (fixed seed),
//    with every planted pattern and every innocent look-alike.
// 2. Squeezes the claim dates into five months (1 May to 30 Sep 2026). Each claim's
//    policy start date and death registration date move by the same number of days,
//    so the gaps the rules measure (cover age, registration delay) stay the same.
// 3. Uploads the file to a running ClaimTrace server exactly as the browser does
//    (upload, column matching, scan) and times each step.
// 4. Scores planted patterns against leads, and also runs the look-back engine
//    (per-claim checks and risk tiers) on the same rows.
// 5. Writes docs/insurer-pack/runs/five-month-run.json and docs/ClaimTrace_Sample_Final_Report.pdf.
//
//   tsx scripts/insurer-pack/five-month-run.mts [baseUrl]
import fs from 'node:fs';
import path from 'node:path';
import { jsPDF } from 'jspdf';
import { buildSizedBook, labCsv, scoreBook, soloChecks, PATTERNS, LOOKALIKES, type LabBook } from '../../src/lib/engine/patternLab';
import { collisionRulesForRows } from '../../src/lib/engine/collisionRules';
import { analyseRows } from '../../src/lib/engine/leakageEngine';
import { buildSixMonthReview } from '../../src/lib/engine/sixMonthReview';
import { buildBoardPdf, plainLead, SYNTHETIC_BANNER, type LabScanResult, type PdfLike } from '../../src/lib/lookbackReport';

const BASE = process.argv[2] ?? 'http://127.0.0.1:3200';
export const SEED = 20_261_214;
export const CLAIMS = 20_000;
const OUT_DIR = 'docs/insurer-pack';
const RUN_DIR = path.join(OUT_DIR, 'runs');
fs.mkdirSync(RUN_DIR, { recursive: true });

const DAY = 86_400_000;
const START = Date.parse('2026-05-01');
const OLD_SPAN = 182; // the generator spreads claims over 1 May + 182 days
const NEW_SPAN = 151; // five months: 1 May to 30 Sep 2026
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Five-month book: claim dates squeezed into 152 days (1 May to 30 Sep); each claim's other dates move with it. */
export function fiveMonthBook(): LabBook {
  const book = buildSizedBook({ seed: SEED, claims: CLAIMS });
  for (const r of book.rows) {
    const c = Date.parse(String(r.claim_date));
    if (!Number.isFinite(c)) continue;
    const off = Math.round((c - START) / DAY);
    const shift = (Math.round((off * NEW_SPAN) / OLD_SPAN) - off) * DAY;
    r.claim_date = iso(c + shift);
    for (const f of ['policy_inception_date', 'death_registered_date'] as const) {
      const v = Date.parse(String(r[f] ?? ''));
      if (Number.isFinite(v)) r[f] = iso(v + shift);
    }
  }
  return book;
}

async function main() {
  const t0 = Date.now();
  const book = fiveMonthBook();
  const buildMs = Date.now() - t0;
  const dates = book.rows.map((r) => String(r.claim_date)).sort();
  const csv = labCsv(book);

  // Same check on the unsqueezed six-month book, in-process, to show the squeeze changes nothing that matters.
  const six = buildSizedBook({ seed: SEED, claims: CLAIMS });
  const sixScore = scoreBook(collisionRulesForRows(six.rows), six);

  // ---- through the server, as the browser does it ----
  const roles = await (await fetch(`${BASE}/api/auth/sample-roles`)).json() as { password: string; roles: Array<{ email: string; role: string }> };
  const who = roles.roles.find((r) => r.role === 'investigator')!;
  const login = await (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: who.email, password: roles.password }) })).json() as { access_token: string };
  const auth = { authorization: `Bearer ${login.access_token}`, origin: BASE };
  const poll = async (id: string) => {
    for (;;) {
      const j = await (await fetch(`${BASE}/api/lookback/jobs/${id}`, { headers: auth })).json() as Record<string, any>;
      if (j.state === 'done' || j.state === 'failed') return j;
      await new Promise((r) => setTimeout(r, 200));
    }
  };
  const fileName = 'synthetic-five-month-book-20000.csv';
  const u0 = Date.now();
  const up = await fetch(`${BASE}/api/lookback/files`, { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream', 'x-file-name': fileName }, body: new Uint8Array(Buffer.from(csv)) });
  const upBody = await up.json() as Record<string, any>;
  if (up.status !== 202) throw new Error(`upload refused ${up.status}: ${upBody.error}`);
  const inspected = await poll(upBody.id);
  if (inspected.state !== 'done') throw new Error(`read failed: ${inspected.error}`);
  const u1 = Date.now();
  const suggested = inspected.result.suggested as Array<{ column: string; header: string | null; how?: string }>;
  const mapping = Object.fromEntries(suggested.filter((m) => m.header).map((m) => [m.column, m.header]));
  const sc = await fetch(`${BASE}/api/lookback/jobs/${upBody.id}/scan`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ mapping }) });
  const scBody = await sc.json() as Record<string, any>;
  const done = await poll(scBody.id);
  if (done.state !== 'done') throw new Error(`scan failed: ${done.error}`);
  const u2 = Date.now();
  const result = done.result as LabScanResult & { plan: unknown };
  const score = scoreBook(result.network, book);

  // ---- the look-back engine (per-claim checks and tiers) on the same rows, in-process ----
  const l0 = Date.now();
  const analysis = analyseRows(book.rows);
  const review = buildSixMonthReview(book.rows, { analysis, synthetic: true });
  const lookbackMs = Date.now() - l0;
  const byRule: Record<string, number> = {};
  for (const f of analysis.findings as Array<{ rule: string }>) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
  const ss = review.suspicious_summary;
  const tiers = { High: ss.high, Medium: ss.medium, Low: ss.low };

  // ---- BEFORE sample: ordinary claims mixed with claims from planted patterns, unlabelled ----
  const plantedRefs = new Set(book.planted.flatMap((p) => p.refs));
  const lookRefs = new Set(book.lookalikes.flatMap((l) => l.refs));
  const pick = (kind: string, n: number) => (book.planted.find((p) => p.kind === kind)?.refs ?? []).slice(0, n);
  const sampleRefs = [...pick('shared_bank', 3), ...pick('doctor_early', 3), ...pick('many_policies', 2), ...pick('one_payer', 2)];
  const ordinary = book.rows.filter((r) => !plantedRefs.has(String(r.claim_ref)) && !lookRefs.has(String(r.claim_ref))).slice(0, 14);
  const byRef = new Map(book.rows.map((r) => [String(r.claim_ref), r]));
  const sampleRows = [...ordinary.slice(0, 5), ...sampleRefs.map((r) => byRef.get(r)!).filter(Boolean), ...ordinary.slice(5)]
    .slice(0, 24).sort((a, b) => String(a.claim_ref).localeCompare(String(b.claim_ref)));
  const flaggedRefs = new Map<string, string[]>();
  for (const l of result.network.leads) for (const r of l.claim_refs) flaggedRefs.set(r, [...(flaggedRefs.get(r) ?? []), l.rule]);
  const before = sampleRows.map((r) => ({
    row: Object.fromEntries(book.columns.map((c) => [c, r[c] ?? ''])),
    solo_checks_passed: soloChecks(r).filter((c) => c.ok).length,
    solo_checks_total: soloChecks(r).length,
    after_rules: [...new Set(flaggedRefs.get(String(r.claim_ref)) ?? [])],
  }));

  // ---- the board PDF, built by the same function the "Download PDF" button uses ----
  const holdRefs = new Set(result.network.leads.filter((l) => l.hold).flatMap((l) => l.claim_refs));
  const pdfInput: LabScanResult = { ...result, synthetic: true, file_name: fileName, summary: { ...result.summary, payment_holds: holdRefs.size } };
  const doc = buildBoardPdf(jsPDF as unknown as new () => PdfLike, pdfInput, new Date(u2)) as unknown as InstanceType<typeof jsPDF>;
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(170, 30, 30);
    doc.text(`${SYNTHETIC_BANNER.toUpperCase()} · SAMPLE REPORT FOR THE INSURER PACK`, 44, 24);
    doc.text(`${SYNTHETIC_BANNER.toUpperCase()} · SYNTHETIC, proves the logic, not real-world detection rates`, 44, 833);
    doc.setTextColor(90, 90, 90);
    doc.setFont('helvetica', 'normal');
    doc.text(`Page ${p} of ${pages}`, 551, 833, { align: 'right' });
    doc.setTextColor(0, 0, 0);
  }
  fs.writeFileSync(path.join('docs', 'ClaimTrace_Sample_Final_Report.pdf'), Buffer.from(doc.output('arraybuffer')));

  const out = {
    label: 'SYNTHETIC, proves the logic, not real-world detection rates',
    generated_at: new Date().toISOString(),
    server: BASE,
    seed: SEED,
    claims_requested: CLAIMS,
    rows: book.rows.length,
    file_bytes: Buffer.byteLength(csv),
    first_claim_date: dates[0],
    last_claim_date: dates[dates.length - 1],
    build_ms: buildMs,
    upload_and_read_ms: u1 - u0,
    scan_ms: u2 - u1,
    total_ms: u2 - u0,
    mapping_suggested: suggested,
    summary: result.summary,
    payment_hold_claims: holdRefs.size,
    skipped: result.skipped,
    ingest_report: result.ingest_report,
    rules: result.network.rules,
    honest_limits: result.network.honest_limits,
    scorecard: score,
    six_month_check: { found: sixScore.found, planted: sixScore.planted, lookalikes_flagged: sixScore.lookalikes_flagged, lookalikes: sixScore.lookalikes },
    leads: result.network.leads.map((l) => ({ id: l.id, rule: l.rule, hold: l.hold, claims: l.claim_refs.length, refs: l.claim_refs, plain: plainLead(l) })),
    lookback_engine: { ms: lookbackMs, findings: analysis.findings.length, by_rule: byRule, tiers, flagged_claims: ss.claims, flagged_by_rule: ss.by_rule, traffic_light: review.traffic_light },
    before_sample: before,
    patterns: Object.fromEntries(Object.entries(PATTERNS).map(([k, v]) => [k, v])),
    lookalikes_catalogue: LOOKALIKES,
    pdf_pages: pages,
  };
  fs.writeFileSync(path.join(RUN_DIR, 'five-month-run.json'), JSON.stringify(out, null, 1));
  console.log(`rows ${out.rows} dates ${out.first_claim_date}..${out.last_claim_date} upload+read ${out.upload_and_read_ms}ms scan ${out.scan_ms}ms`);
  console.log(`planted found ${score.found}/${score.planted}; look-alikes flagged ${score.lookalikes_flagged}/${score.lookalikes}; other leads ${score.other_leads}; leads ${result.network.leads.length}; hold claims ${holdRefs.size}`);
  console.log(`six-month control: ${sixScore.found}/${sixScore.planted}, look-alikes ${sixScore.lookalikes_flagged}/${sixScore.lookalikes}`);
  console.log(`look-back engine: ${analysis.findings.length} findings, ${review.suspicious.length} claims flagged, tiers ${JSON.stringify(tiers)} in ${lookbackMs}ms; pdf pages ${pages}`);
}

await main();

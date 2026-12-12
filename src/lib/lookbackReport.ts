// Board-ready wording for six-month check results: the summary, each lead in
// plain English, what was not checked, and the CSV export. Words used: lead,
// indicator, pattern. Thresholds are always "illustrative, not calibrated".
import type { CollisionResult, NetLead, RuleId } from './engine/collisionRules';
import { RULE_SHORT } from './engine/columnMapping';

export const THRESHOLD_NOTE = 'Thresholds are illustrative, not calibrated.';
export const PILOT_BANNER = 'Pilot on real claims starts after the data-sharing agreement and POPIA sign-off.';
export const SYNTHETIC_BANNER = 'SYNTHETIC DATA, no real people';
/** Words that must never appear in results or exports. */
export const BANNED_WORDS = /\b(fraud proven|fraudsters?|proof)\b/i;

export type BoardSummary = { claims_scanned: number; columns_used: number; rules_run: number; rules_skipped: number; leads: number; payment_holds: number };

export type LabScanResult = {
  synthetic: boolean;
  file_name?: string;
  network: CollisionResult;
  summary: BoardSummary & { in_lane: number; elapsed_ms: number; columns_found: string[]; rows_read: number };
  skipped: Array<{ rule: RuleId; text: string }>;
  ingest_report?: { rows_read: number; rows_used: number; duplicate_rows_retained?: number; rows_rejected?: number; warnings: string[]; columns_ignored: string[] };
};

const FIELD_WORDS: Record<string, string> = {
  bank_account: 'bank account', phone: 'phone number', email: 'e-mail address', address: 'address', person: 'ID number',
  funeral_parlour: 'funeral parlour', doctor: 'doctor', agent: 'agent', household: 'household',
};

/** "Matched on: bank account on 4 claims; doctor on 4 claims." */
export function matchedText(lead: Pick<NetLead, 'matched' | 'claim_refs'>): string {
  const by = new Map<string, Set<string>>();
  for (const m of lead.matched) {
    const word = m.role.replace(/_/g, ' ');
    if (!by.has(word)) by.set(word, new Set());
    by.get(word)!.add(m.claim_ref);
  }
  const parts = [...by.entries()].map(([w, refs]) => `${w} on ${refs.size} claim${refs.size === 1 ? '' : 's'}`);
  return parts.length ? `Matched on ${parts.join('; ')}.` : `${lead.claim_refs.length} claim${lead.claim_refs.length === 1 ? '' : 's'} involved.`;
}

export type PlainLead = { rule: RuleId; title: string; what_matched: string; innocent: string; next_check: string; strength: string; confidence: string; hold: string; claims: string };

export function plainLead(l: NetLead): PlainLead {
  return {
    rule: l.rule,
    title: `Rule ${l.rule} (${RULE_SHORT[l.rule]}): ${l.pattern}`,
    what_matched: `${l.measure.observed}${l.measure.baseline ? `, compared with ${l.measure.baseline}` : ''}. ${matchedText(l)}`,
    innocent: l.innocent,
    next_check: l.next_check,
    strength: l.strength === 'strong' ? 'Strong pattern' : 'Moderate pattern',
    confidence: `${Math.round(l.match_confidence * 100)}% sure the records are the same party (${l.match_basis})`,
    hold: l.hold ? `Hold payment: ${l.hold_reason ?? 'yes'}` : 'No hold: the payment stays in the 4-hour lane while this is checked.',
    claims: l.claim_refs.join(' '),
  };
}

/** What the scan did not look at, in plain English. */
export function notChecked(result: Pick<LabScanResult, 'network' | 'skipped' | 'ingest_report'>): string[] {
  const out = result.skipped.map((s) => s.text);
  out.push('Other insurers\' claims: this scan uses your own book only. Industry feeds need their own access and a data-sharing agreement.');
  out.push('Home Affairs, bank and doctor registers: no outside records were looked up in this scan.');
  out.push('Documents (death certificates, affidavits): not examined in this scan.');
  for (const t of result.network.honest_limits) out.push(t);
  const r = result.ingest_report;
  if (r && r.rows_rejected) out.push(`${r.rows_rejected.toLocaleString('en-ZA')} rows could not be read (for example no claim number) and were left out.`);
  return out;
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Leads as CSV, one row per lead, with the plain-English columns a board pack needs. */
export function leadsCsv(result: Pick<LabScanResult, 'network' | 'synthetic'>): string {
  const head = ['rule', 'pattern', 'strength', 'what matched', 'most likely innocent explanation', 'suggested next check', 'hold payment', 'match confidence', 'claims', 'thresholds', 'data'];
  const rows = result.network.leads.map((l) => {
    const p = plainLead(l);
    return [l.rule, l.pattern, p.strength, p.what_matched, p.innocent, p.next_check, l.hold ? 'yes' : 'no', p.confidence, p.claims, 'illustrative, not calibrated', result.synthetic ? SYNTHETIC_BANNER : 'uploaded file'];
  });
  return [head, ...rows].map((r) => r.map((c) => csvCell(String(c))).join(',')).join('\n');
}

export function summaryTiles(s: BoardSummary): Array<[string, string]> {
  const n = (x: number) => x.toLocaleString('en-ZA');
  return [
    ['Claims scanned', n(s.claims_scanned)],
    ['Columns used', n(s.columns_used)],
    ['Rules run', n(s.rules_run)],
    ['Rules skipped', n(s.rules_skipped)],
    ['Leads', n(s.leads)],
    ['Payment holds', n(s.payment_holds)],
  ];
}

/** Builds the board PDF. jsPDF is passed in so the library loads only when someone exports. */
export function buildBoardPdf(JsPDF: new (o?: { unit?: string; format?: string }) => PdfLike, result: LabScanResult, at = new Date()): PdfLike {
  const doc = new JsPDF({ unit: 'pt', format: 'a4' });
  const W = 595, M = 44, maxW = W - M * 2;
  let y = M;
  const line = (text: string, size = 10, bold = false, gap = 4) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    for (const part of doc.splitTextToSize(text, maxW) as string[]) {
      if (y > 800) { doc.addPage(); y = M; }
      doc.text(part, M, y);
      y += size * 1.3;
    }
    y += gap;
  };
  line('Six-month look-back: results for the board', 16, true, 6);
  if (result.synthetic) line(`${SYNTHETIC_BANNER}.`, 11, true);
  line(PILOT_BANNER, 10, true);
  line(`${result.file_name ?? 'Synthetic book'} · prepared ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC · ${THRESHOLD_NOTE}`, 9);
  line('Summary', 13, true);
  for (const [k, v] of summaryTiles(result.summary)) line(`${k}: ${v}`, 10, false, 0);
  y += 6;
  line(`Every result is a lead for a person to check: an indicator, never a finding. ${result.summary.in_lane.toLocaleString('en-ZA')} claims stay in the 4-hour lane; ${result.summary.payment_holds} wait for a hold to be checked.`, 10);
  line('Leads', 13, true);
  if (!result.network.leads.length) line('No patterns across claims in this file.', 10);
  result.network.leads.slice(0, 80).forEach((l, i) => {
    const p = plainLead(l);
    line(`${i + 1}. ${p.title}`, 10.5, true, 1);
    line(`What matched: ${p.what_matched}`, 9.5, false, 1);
    line(`Most likely innocent explanation: ${p.innocent}`, 9.5, false, 1);
    line(`Suggested next check: ${p.next_check}`, 9.5, false, 1);
    line(`${p.strength} · ${p.confidence} · ${p.hold}`, 9, false, 6);
  });
  if (result.network.leads.length > 80) line(`… and ${result.network.leads.length - 80} more leads in the CSV export.`, 9.5);
  line('What we did NOT check', 13, true);
  for (const t of notChecked(result)) line(`• ${t}`, 9.5, false, 1);
  y += 6;
  line(`${THRESHOLD_NOTE} Set them on your own past claims before relying on any number.`, 9);
  return doc;
}

export type PdfLike = {
  setFont(name: string, style: string): unknown;
  setFontSize(n: number): unknown;
  splitTextToSize(t: string, w: number): unknown;
  text(t: string, x: number, y: number): unknown;
  addPage(): unknown;
  output(type: 'blob'): Blob;
};

import { deathCause, isFirstYear, policyAge, WAITING_PERIOD_MONTHS, waitingRuleApplies } from './policyAge';
import {
  DEATH_VERIFICATION_CHECKLIST,
  TRACING_SOURCES,
} from './tracingSources';
import { bankAccountProblem, GENDER_WORD, moneyOrNull, normaliseContact, normaliseGender, normaliseProviderName, parseSaId, yesNo } from './claimDataChecks';

// Retrospective claims-file leakage review.
// Read-only and in-memory: an uploaded CSV is analysed and discarded. Nothing is
// stored, shared or actioned. Every finding is a lead for a human investigator.

export type ClaimRow = Record<string, string>;

export const LEAKAGE_COLUMNS = [
  'claim_ref',
  'policy_ref',
  'insured_id',
  'insured_name',
  'policyholder_id',
  'claimant_name',
  'beneficiary_name',
  'bank_account',
  'phone',
  'document_hash',
  'funeral_parlour',
  'doctor',
  'agent',
  'amount_zar',
  'claim_date',
  'policy_inception_date',
  'status',
  'household',
];

export const SHORT_WINDOW_DAYS = 365; // first year; the bands themselves are set in policyAge.ts
export const OUTLIER_MIN_CLAIMS = 8; // illustrative, not calibrated
export const OUTLIER_MULTIPLE = 5; // illustrative, not calibrated
export const LATE_REPORT_DAYS = 180; // illustrative, not calibrated
export const AGENT_MIN_CLAIMS = 5; // illustrative, not calibrated
export const AGENT_MIN_SHARE = 0.3; // illustrative, not calibrated
export const PROVIDER_MIN_CLAIMS = 3; // illustrative, not calibrated
/** One month of cover plus a 30-day grace period. Illustrative; the policy schedule decides. */
export const LAPSE_GRACE_DAYS = 60;
export const REINSTATEMENT_WINDOW_DAYS = 90;
export const LATE_REGISTRATION_DAYS = 30;
export const OFFICE_MIN_LATE = 5;

/**
 * What kind of money question a finding raises. Leakage is money paid out
 * that should not have been, with nobody suspecting anything; a fraud signal is
 * a pattern that needs an investigator; a data check is a file that
 * contradicts itself; customer means the family may have been underpaid.
 */
export type FindingCategory = 'leakage' | 'fraud_signal' | 'data_check' | 'customer';

export const RULE_CATEGORY: Record<string, FindingCategory> = {
  'Possible duplicate payment': 'leakage',
  'Paid twice under one claim reference': 'leakage',
  'Unnatural death without a SAPS case number': 'data_check',
  'SAPS case number is not in the usual format': 'data_check',
  'SAPS case opened before the death': 'data_check',
  'Same insured, date and amount on different references': 'leakage',
  'Same insured identity paid more than once': 'leakage',
  'Paid above the cover amount': 'leakage',
  'Paid more than the benefit due': 'leakage',
  'Premium arrears not deducted from the payout': 'leakage',
  'Paid while premiums had stopped': 'leakage',
  'Parlour paid more than its invoice': 'leakage',
  'Excess not recovered': 'leakage',
  'Salvage not recovered': 'leakage',
  'Third-party recovery not claimed': 'leakage',
  'Paid less than the benefit due': 'customer',
  'ID number fails its check digit': 'data_check',
  'ID gender digit differs from the recorded gender': 'data_check',
  'Birth date differs from the ID number': 'data_check',
  'Bank account number cannot be valid': 'data_check',
};
export const categoryOf = (rule: string): FindingCategory => RULE_CATEGORY[rule] ?? 'fraud_signal';

export const PROVIDER_MIN_SHARE = 0.05; // illustrative; applied only to files of 100+ claims so a big book is not all flagged

export type Finding = {
  id: string;
  rule: string;
  subject: string;
  claim_refs: string[];
  amount_flagged_zar: number;
  amount_unknown_rows: number;
  reason: string;
  innocent_explanation: string;
  next_check: string;
  death_checklist: boolean;
  tracing: boolean;
  evidence_rows: ClaimRow[];
  status: 'Needs human investigation';
  evidence_class?: 'Inference';
  /** Leakage, fraud signal, data check or customer. */
  category?: FindingCategory;
  /** Rands at stake on this finding: the overpaid part for leakage, the paid value otherwise. */
  exposure_zar?: number;
};

export function parseCsv(text: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (inQuotes) throw new Error('Unclosed CSV quote; no partial analysis was performed.');
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (s: string = '') => s.trim().toLowerCase().replace(/[\s-]+/g, '_');

export function rowsFromCsv(text: string): ClaimRow[] {
  const table = parseCsv(text);
  if (table.length < 2) throw new Error('CSV needs a header row and at least one claim row');
  const header = table[0].map(norm);
  if (!header.includes('claim_ref')) throw new Error("CSV must include a 'claim_ref' column");
  return table.slice(1).map((cells) => {
    const row: ClaimRow = {};
    header.forEach((h, i) => {
      row[h] = (cells[i] ?? '').trim();
    });
    return row;
  });
}

export function parseAmount(s: string): number {
  let t = String(s).replace(/[Rr\s]/g, '');
  if (t.includes(',') && t.includes('.')) {
    t = t.replace(/,/g, ''); // 1,250.00
  } else if (t.includes(',')) {
    const parts = t.split(',');
    t = parts.length === 2 && parts[1].length === 2 ? parts[0] + '.' + parts[1] : t.replace(/,/g, ''); // SA decimal comma vs thousands
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

const dayMs = 86400000;
const days = (a: string, b: string) => {
  const da = Date.parse(a);
  const db = Date.parse(b);
  if (Number.isNaN(da) || Number.isNaN(db)) return NaN;
  return Math.round((db - da) / dayMs);
};

// Source labels are not bank verification. Recognise only explicit paid/settled;
// missing, approved, reversed and novel labels remain unknown, not pending.
export type PaymentStatusKind = 'paid' | 'rejected' | 'pending' | 'unknown';
export const claimStatusKind = (status: string): PaymentStatusKind => {
  const s = norm(status || '');
  if (/^(paid|settled)$/.test(s)) return 'paid';
  if (/^(declined|rejected|repudiated)$/.test(s)) return 'rejected';
  if (/^(pending|open|in_progress|inprogress|under_review|awaiting|awaiting_documents|referred)$/.test(s)) return 'pending';
  return 'unknown';
};
export type ClaimPaymentStatus = { status: PaymentStatusKind; conflict: boolean; source_status_kinds: PaymentStatusKind[] };
/** Exact ingested references only. No source chronology or alias adjudication. */
export function claimPaymentStatusIndex(rows: ClaimRow[]): Map<string, ClaimPaymentStatus> {
  const grouped = new Map<string, Set<PaymentStatusKind>>();
  for (const row of rows) {
    if (!row.claim_ref) continue;
    if (!grouped.has(row.claim_ref)) grouped.set(row.claim_ref, new Set());
    grouped.get(row.claim_ref)!.add(claimStatusKind(row.status));
  }
  return new Map([...grouped].map(([reference, kinds]) => {
    const source_status_kinds = [...kinds].sort();
    return [reference, { status: source_status_kinds.length === 1 ? source_status_kinds[0] : 'unknown', conflict: source_status_kinds.length > 1, source_status_kinds }];
  }));
}
const sourcePaid = (r: ClaimRow) => claimStatusKind(r.status || '') === 'paid';
const ref = (r: ClaimRow, i: number) => r.claim_ref || `row-${i + 1}`;
const householdOf = (r: ClaimRow) => norm(r.household || '') || `unknown-life-${norm(r.insured_id || r.claim_ref)}`;

/** Prior-insurer continuity waiver (PPR continuity of cover): valid only when the
 * file supplies the prior policy's end date, a verified continuity flag, and the
 * gap between that end date and this policy's inception is 0-31 days. Missing or
 * unverified fields never waive the waiting period. */
export function continuityWaiverApplies(r: ClaimRow): boolean {
  const priorEnd = Date.parse(String(r.prior_policy_end_date ?? '').trim());
  const inception = Date.parse(String(r.policy_inception_date ?? '').trim());
  if (!Number.isFinite(priorEnd) || !Number.isFinite(inception)) return false;
  if (!/^(true|yes|y|1)$/i.test(String(r.continuity_verified ?? '').trim())) return false;
  const gapDays = Math.round((inception - priorEnd) / 86_400_000);
  return gapDays >= 0 && gapDays <= 31;
}

function sumPaid(rows: ClaimRow[]): number {
  return Math.round(rows.filter(sourcePaid).reduce((t, r) => t + parseAmount(r.amount_zar), 0) * 100) / 100;
}

export function demoCsv(): string {
  const H = LEAKAGE_COLUMNS.join(',');
  const r = (v: (string | number)[]) => v.join(',');
  const rows: (string | number)[][] = [];
  // Clean baseline claims (fictional), Jun-Nov 2026.
  for (let i = 1; i <= 18; i++) {
    const pad = String(i).padStart(3, '0');
    rows.push([
      `SYN-CLM-${pad}`,
      `SYN-POL-${pad}`,
      `SYN-INS-${pad}`,
      `Fictional insured ${pad}`,
      `SYN-HDR-${pad}`,
      `Fictional claimant ${pad}`,
      `Fictional beneficiary ${pad}`,
      `SYN-ACC-${pad}`,
      `SYN-PH-${pad}`,
      `SYN-DOC-${pad}`,
      `Fictional Parlour P${pad}`,
      `Fictional Dr D${pad}`,
      i % 4 === 0 ? 'Fictional agent R' : `Fictional agent ${(i % 3) + 1}`,
      120000 + i * 5000,
      `2026-${String(6 + (i % 6)).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
      `2024-${String((i % 12) + 1).padStart(2, '0')}-15`,
      i === 7 || i === 12 ? 'declined' : 'paid',
      `SYN-HH-${pad}`,
    ]);
  }
  // Innocent control: one family shares a phone and a household. Must not flag.
  rows.push(
    ['SYN-CLM-019', 'SYN-POL-019', 'SYN-INS-019', 'Fictional insured 019', 'SYN-HDR-019', 'Fictional claimant 019', 'Fictional beneficiary 019', 'SYN-ACC-019', 'SYN-PH-FAMILY', 'SYN-DOC-019', 'Fictional Parlour South', 'Fictional Dr M', 'Fictional agent 2', 180000, '2026-09-02', '2023-02-10', 'paid', 'SYN-HH-FAMILY'],
    ['SYN-CLM-020', 'SYN-POL-020', 'SYN-INS-020', 'Fictional insured 020', 'SYN-HDR-020', 'Fictional claimant 020', 'Fictional beneficiary 019', 'SYN-ACC-020', 'SYN-PH-FAMILY', 'SYN-DOC-020', 'Fictional Parlour South', 'Fictional Dr M', 'Fictional agent 2', 165000, '2026-09-20', '2023-03-11', 'paid', 'SYN-HH-FAMILY'],
  );
  // Pattern 1: duplicate payment of the same claim reference.
  rows.push(
    ['SYN-CLM-021', 'SYN-POL-021', 'SYN-INS-021', 'Fictional insured 021', 'SYN-HDR-021', 'Fictional claimant 021', 'Fictional beneficiary 021', 'SYN-ACC-021', 'SYN-PH-021', 'SYN-DOC-021', 'Fictional Parlour North', 'Fictional Dr K', 'Fictional agent 1', 240000, '2026-10-05', '2024-01-20', 'paid', 'SYN-HH-021'],
    ['SYN-CLM-021', 'SYN-POL-021', 'SYN-INS-021', 'Fictional insured 021', 'SYN-HDR-021', 'Fictional claimant 021', 'Fictional beneficiary 021', 'SYN-ACC-021', 'SYN-PH-021', 'SYN-DOC-021', 'Fictional Parlour North', 'Fictional Dr K', 'Fictional agent 1', 240000, '2026-10-05', '2024-01-20', 'paid', 'SYN-HH-021'],
  );
  // Pattern 2: one bank account paid for two unrelated claimants.
  rows.push(
    ['SYN-CLM-022', 'SYN-POL-022', 'SYN-INS-022', 'Fictional insured 022', 'SYN-HDR-022', 'Fictional claimant 022', 'Fictional beneficiary 022', 'SYN-ACC-MULE', 'SYN-PH-022', 'SYN-DOC-022', 'Fictional Parlour West', 'Fictional Dr L', 'Fictional agent 2', 195000, '2026-08-14', '2023-06-01', 'paid', 'SYN-HH-022'],
    ['SYN-CLM-023', 'SYN-POL-023', 'SYN-INS-023', 'Fictional insured 023', 'SYN-HDR-023', 'Fictional claimant 023', 'Fictional beneficiary 023', 'SYN-ACC-MULE', 'SYN-PH-023', 'SYN-DOC-023', 'Fictional Parlour East', 'Fictional Dr K', 'Fictional agent 3', 210000, '2026-10-30', '2022-11-19', 'paid', 'SYN-HH-023'],
  );
  // Pattern 3: one beneficiary across two unrelated deceased lives.
  rows.push(
    ['SYN-CLM-024', 'SYN-POL-024', 'SYN-INS-101', 'Fictional insured 101', 'SYN-HDR-024', 'Fictional claimant 024', 'Fictional beneficiary NINE', 'SYN-ACC-024', 'SYN-PH-024', 'SYN-DOC-024', 'Fictional Parlour North', 'Fictional Dr K', 'Fictional agent 1', 320000, '2026-07-11', '2021-04-01', 'paid', 'SYN-HH-024'],
    ['SYN-CLM-025', 'SYN-POL-025', 'SYN-INS-102', 'Fictional insured 102', 'SYN-HDR-025', 'Fictional claimant 025', 'Fictional beneficiary NINE', 'SYN-ACC-025', 'SYN-PH-025', 'SYN-DOC-025', 'Fictional Parlour West', 'Fictional Dr L', 'Fictional agent 2', 280000, '2026-11-02', '2022-08-15', 'paid', 'SYN-HH-025'],
  );
  // Pattern 4: the same document digest on three unrelated claims.
  rows.push(
    ['SYN-CLM-026', 'SYN-POL-026', 'SYN-INS-026', 'Fictional insured 026', 'SYN-HDR-026', 'Fictional claimant 026', 'Fictional beneficiary 026', 'SYN-ACC-026', 'SYN-PH-026', 'SYN-DOC-REUSED', 'Fictional Parlour North', 'Fictional Dr K', 'Fictional agent 1', 150000, '2026-08-25', '2024-05-05', 'paid', 'SYN-HH-026'],
    ['SYN-CLM-027', 'SYN-POL-027', 'SYN-INS-027', 'Fictional insured 027', 'SYN-HDR-027', 'Fictional claimant 027', 'Fictional beneficiary 027', 'SYN-ACC-027', 'SYN-PH-027', 'SYN-DOC-REUSED', 'Fictional Parlour East', 'Fictional Dr L', 'Fictional agent 2', 175000, '2026-09-29', '2024-07-07', 'paid', 'SYN-HH-027'],
    ['SYN-CLM-028', 'SYN-POL-028', 'SYN-INS-028', 'Fictional insured 028', 'SYN-HDR-028', 'Fictional claimant 028', 'Fictional beneficiary 028', 'SYN-ACC-028', 'SYN-PH-028', 'SYN-DOC-REUSED', 'Fictional Parlour West', 'Fictional Dr K', 'Fictional agent 3', 160000, '2026-11-15', '2024-09-09', 'paid', 'SYN-HH-028'],
  );
  // Pattern 5: claims shortly after policy start (two, same fictional policyholder, other lives).
  rows.push(
    ['SYN-CLM-029', 'SYN-POL-029', 'SYN-INS-029', 'Fictional insured 029', 'SYN-HDR-HOLD', 'Fictional claimant 029', 'Fictional beneficiary 029', 'SYN-ACC-029', 'SYN-PH-029', 'SYN-DOC-029', 'Fictional Parlour North', 'Fictional Dr K', 'Fictional agent R', 400000, '2026-10-20', '2026-08-01', 'paid', 'SYN-HH-029'],
    ['SYN-CLM-030', 'SYN-POL-030', 'SYN-INS-030', 'Fictional insured 030', 'SYN-HDR-HOLD', 'Fictional claimant 030', 'Fictional beneficiary 030', 'SYN-ACC-030', 'SYN-PH-030', 'SYN-DOC-030', 'Fictional Parlour West', 'Fictional Dr L', 'Fictional agent R', 350000, '2026-11-18', '2026-05-01', 'paid', 'SYN-HH-030'],
  );
  // Pattern 6: the same insured identity paid on two different claims.
  rows.push(
    ['SYN-CLM-031', 'SYN-POL-031', 'SYN-INS-105', 'Fictional insured 105', 'SYN-HDR-031', 'Fictional claimant 031', 'Fictional beneficiary 031', 'SYN-ACC-031', 'SYN-PH-031', 'SYN-DOC-031', 'Fictional Parlour North', 'Fictional Dr K', 'Fictional agent R', 260000, '2026-06-21', '2020-01-15', 'paid', 'SYN-HH-031'],
    ['SYN-CLM-032', 'SYN-POL-032', 'SYN-INS-105', 'Fictional insured 105', 'SYN-HDR-032', 'Fictional claimant 032', 'Fictional beneficiary 032', 'SYN-ACC-032', 'SYN-PH-032', 'SYN-DOC-032', 'Fictional Parlour East', 'Fictional Dr L', 'Fictional agent R', 245000, '2026-09-08', '2021-02-20', 'paid', 'SYN-HH-032'],
  );
  // Pattern 7: originator concentration (fictional agent R already has 2 above + these 5).
  for (let i = 33; i <= 37; i++) {
    rows.push([
      `SYN-CLM-0${i}`,
      `SYN-POL-0${i}`,
      `SYN-INS-0${i}`,
      `Fictional insured 0${i}`,
      `SYN-HDR-0${i}`,
      `Fictional claimant 0${i}`,
      `Fictional beneficiary 0${i}`,
      `SYN-ACC-0${i}`,
      `SYN-PH-0${i}`,
      `SYN-DOC-0${i}`,
      i % 2 ? 'Fictional Parlour West' : 'Fictional Parlour North',
      i % 2 ? 'Fictional Dr K' : 'Fictional Dr L',
      'Fictional agent R',
      130000 + i * 3000,
      `2026-0${6 + (i % 4)}-1${i % 9}`,
      '2023-01-01',
      'paid',
      `SYN-HH-0${i}`,
    ]);
  }
  return H + '\n' + rows.map(r).join('\n') + '\n';
}

export function analyseLeakage(csvText: string) {
  return analyseRows(rowsFromCsv(csvText));
}

// Analysis over canonical claim rows, however they arrived (clean template CSV
// or a messy insurer export already mapped by claimsFileIngest).
/** Above this share of named claims sharing a beneficiary name across unrelated lives, a name match is not used (illustrative, not calibrated). */
export const NAME_ONLY_MAX_SHARE = 0.2;

export function analyseRows(rows: ClaimRow[]) {
  const paymentStatuses = claimPaymentStatusIndex(rows);
  // Source totals stay source totals. Inferred financial positions/candidates
  // must not choose one status from a contradictory claim's rows.
  const paid = (row: ClaimRow) => sourcePaid(row) && !paymentStatuses.get(row.claim_ref)?.conflict;
  const findings: Finding[] = [];
  const checksNotUsed: { rule: string; reason: string }[] = [];
  const rowIndices = new Map(rows.map((row, index) => [row, index]));
  const add = (
    rule: string,
    subject: string,
    group: ClaimRow[],
    reason: string,
    innocent_explanation: string,
    next_check: string,
    death_checklist: boolean,
    tracing: boolean,
    exposure?: number,
  ) => {
    const refs = [...new Set(group.map((r, i) => ref(r, rowIndices.get(r) ?? 0)))];
    const paidRows = group.filter(paid);
    const flaggedPaid = sumPaid(paidRows);
    const amounts = paidRows.map((r) => parseAmount(r.amount_zar));
    const amountUnknownRows = paidRows.filter((r) => moneyOrNull(r.amount_zar) === null).length;
    const repeatOnly = rule === 'Possible duplicate payment' || rule === 'Paid twice under one claim reference' || rule === 'Same insured, date and amount on different references' || rule === 'Same insured identity paid more than once';
    findings.push({
      id: `LEAK-${String(findings.length + 1).padStart(3, '0')}`,
      rule,
      subject,
      claim_refs: refs,
      amount_flagged_zar: flaggedPaid,
      amount_unknown_rows: amountUnknownRows,
      category: categoryOf(rule),
      exposure_zar: Math.round((exposure ?? (repeatOnly && amounts.length > 1 ? flaggedPaid - Math.max(...amounts) : flaggedPaid)) * 100) / 100,
      reason,
      innocent_explanation,
      next_check,
      death_checklist,
      tracing,
      evidence_rows: group,
      status: 'Needs human investigation',
      evidence_class: 'Inference',
    });
  };

  const by = (key: (r: ClaimRow) => string) => {
    const m = new Map<string, ClaimRow[]>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    return m;
  };
  const distinct = (vals: string[]) => new Set(vals.filter(Boolean)).size;

  // 1. Possible duplicate payment: same claim reference more than once, or the
  // same insured, date and amount twice.
  for (const [k, g] of by((r) => norm(r.claim_ref))) {
    const payRefs = new Set(g.filter(paid).map((r) => norm(r.payment_ref || '')).filter(Boolean));
    if (k && payRefs.size > 1) {
      add('Paid twice under one claim reference', g[0].claim_ref || k, g, `Claim reference ${k} was paid ${payRefs.size} times under different payment references.`, 'A second benefit on the same claim (for example a parlour payment and a family payment) can carry its own payment reference.', 'Match each payment reference to the bank statement; if one claim was paid twice, open a recovery.', false, true);
      continue;
    }
    if (k && g.length > 1) {
      add('Possible duplicate payment', g[0].claim_ref || k, g, `Claim reference ${k} appears ${g.length} times in the file. Repeated rows may describe one payment or multiple benefits; no duplicate settlement is established.`, 'A corrected re-submission or a system export duplication can look identical. Check payment run IDs.', 'Match both rows to bank payment runs; if one claim was paid twice, quantify and start recovery.', false, true);
    }
  }
  for (const [k, g] of by((r) => r.insured_id && r.claim_date && r.amount_zar ? [norm(r.insured_id), norm(r.claim_date), String(parseAmount(r.amount_zar))].join('|') : '')) {
    const refs = new Set(g.map((r) => norm(r.claim_ref)));
    if (k && g.length > 1 && refs.size > 1) {
      add('Same insured, date and amount on different references', g[0].insured_name || g[0].insured_id, g, `${g.length} differently referenced claims share one insured identity, date and amount. This is how duplicates hide after re-capture.`, 'Two genuine benefits (for example funeral and life) can pay on the same day. Check policy types.', 'Compare the supporting documents line by line before treating one as a duplicate.', false, true);
    }
  }

  // 2. Shared bank account across unrelated claimants.
  for (const [acc, g] of by((r) => norm(r.bank_account))) {
    const lives = g.map((r) => norm(r.insured_id || r.insured_name || r.claim_ref));
    const households = g.map(householdOf);
    if (distinct(lives) >= 2 && distinct(households) >= 2) {
      add('Shared bank account across unrelated claims', g[0].bank_account, g, `One bank account received money for ${distinct(lives)} claim/life aliases with different or unknown household links. This needs verification, not an allegation.`, 'Family representatives, funeral schemes and administrators lawfully receive money for others.', 'Confirm the account holder and their relationship to each claimant; trace with the free sources below.', false, true);
    }
  }

  // 3. Beneficiary across unrelated deceased lives. Matched on the name alone, so first check that names
  //    tell people apart in this file: when many unrelated claims share a beneficiary name (common names,
  //    or a file with few distinct names), a name match says nothing and the check is not used.
  const benGroups = [...by((r) => norm(r.beneficiary_name))].filter(([b, g]) => b && distinct(g.map((r) => norm(r.insured_id || r.insured_name))) >= 2 && distinct(g.map(householdOf)) >= 2);
  const named = rows.filter((r) => norm(r.beneficiary_name)).length;
  const nameShared = benGroups.reduce((t, [, g]) => t + g.length, 0);
  const nameShare = named ? nameShared / named : 0;
  if (nameShare > NAME_ONLY_MAX_SHARE) {
    checksNotUsed.push({
      rule: 'Beneficiary across unrelated lives',
      reason: `Beneficiary names repeat across unrelated lives on ${nameShared.toLocaleString('en-ZA')} of ${named.toLocaleString('en-ZA')} named claims (${Math.round(nameShare * 100)}%). In this file a name alone does not tell people apart, so this check was not used. Shared bank accounts, phones and addresses are still checked.`,
    });
  }
  for (const [, g] of nameShare > NAME_ONLY_MAX_SHARE ? [] : benGroups) {
    const lives = distinct(g.map((r) => norm(r.insured_id || r.insured_name)));
    add('Beneficiary across unrelated lives', g[0].beneficiary_name, g, `One fictional beneficiary is named on claims over ${lives} different or unverified insured-life aliases. Names alone do not establish distinct identity. A repeat pattern needs source verification first.`, 'Executors, family representatives and funeral schemes appear on several claims lawfully.', 'Verify identity and relationship on each claim; run the death-verification checklist for each life.', true, true);
  }

  // 4. Reused document digest.
  for (const [doc, g] of by((r) => norm(r.document_hash))) {
    if (doc && g.length >= 2 && new Set(g.map((r) => norm(r.claim_ref))).size >= 2) {
      add('Reused document across claims', g[0].document_hash, g, `One document digest supports ${g.length} unrelated fictional claims. Reused or edited certificates are a forgery lead.`, 'Template documents and batch scans can collide; the digest proves sameness, not forgery.', 'Pull the original document for each claim and compare certificates against issuer records.', true, false);
    }
  }

  // 5. Claim in the first year of the policy, split into the waiting-period
  // band (months 1-6) and months 7-12. See policyAge.ts.
  for (const r of rows) {
    const age = policyAge(r);
    if (!isFirstYear(age.band)) continue;
    const bandText = age.band === 'waiting'
      ? `inside the first ${WAITING_PERIOD_MONTHS} months, when a funeral policy normally pays accidental death only`
      : 'in months 7 to 12, when premium history is still short';
    add('Claim soon after policy start', r.policy_ref || r.claim_ref, [r], `Claim is dated ${age.days} days after the policy started (${age.label}), ${bandText}. Early claims are often valid; timing alone proves nothing.`, 'Genuine early loss happens. Waiting periods, waivers and policy terms decide validity, not this review.', 'Check application date disclosures and run the death-verification checklist if this is a death claim.', true, paid(r));
  }

  // 5a. Natural death inside the waiting period. Only fires when the file has a
  // cause-of-death column that says natural; accidental death is covered from
  // the first premium and is never flagged here. Funeral cover only: a row
  // whose product is plainly life cover is left out. A verified prior-insurer
  // continuity waiver (prior policy ended within 31 days before this one
  // started) auto-evaluates the waiting period away and is never flagged red.
  for (const r of rows) {
    const age = policyAge(r);
    if (age.band !== 'waiting' || deathCause(r.cause_of_death) !== 'natural' || !waitingRuleApplies(r.product)) continue;
    if (continuityWaiverApplies(r)) continue;
    add('Natural death inside the waiting period', r.policy_ref || r.claim_ref, [r], `Natural death recorded ${age.days} days after the policy started, inside the first ${WAITING_PERIOD_MONTHS} months. In that window a funeral policy normally pays accidental death only, so either a waiver applies or a date or cause does not hold.`, 'A waiting-period waiver (for example cover continued from another insurer), a shorter waiting period on this product, a wrong inception date, or a cause of death captured wrongly.', 'Confirm the waiting period and any waiver on the policy schedule, the first premium date and premiums received, and the cause of death on the death notification and medical certificate.', true, paid(r));
  }

  // 5b. Amount far above the file's typical claim. Compared with the median of
  // paid claims in the same product (or the whole file when no product column).
  {
    const seen = new Set<string>();
    const pool = new Map<string, ClaimRow[]>();
    for (const r of rows) {
      if (!paid(r) || r.duplicate_export_row === 'true') continue;
      if (!(parseAmount(r.amount_zar) > 0)) continue;
      const k = JSON.stringify([r.claim_ref, r.payment_ref ?? '', r.amount_zar]);
      if (r.claim_ref && seen.has(k)) continue;
      seen.add(k);
      const key = norm(r.product || '') || 'all';
      if (!pool.has(key)) pool.set(key, []);
      pool.get(key)!.push(r);
    }
    for (const [key, g] of pool) {
      if (g.length < OUTLIER_MIN_CLAIMS) continue;
      const sorted = g.map((r) => parseAmount(r.amount_zar)).sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      if (!(median > 0)) continue;
      for (const r of g) {
        const amt = parseAmount(r.amount_zar);
        if (amt >= median * OUTLIER_MULTIPLE) {
          add('Amount far above typical claim', r.claim_ref || r.policy_ref, [r], `Paid amount R${amt.toLocaleString('en-ZA')} is ${(amt / median).toFixed(1)} times the median of R${median.toLocaleString('en-ZA')} across ${g.length} paid claims${key === 'all' ? '' : ' in this product'}. Illustrative threshold: ${OUTLIER_MULTIPLE} times the median.`, 'A large sum assured, a bundled benefit, a data entry slip or a legitimately bigger policy can explain it.', 'Compare the paid amount with the policy schedule and the approval record. Check for a keying error or an added benefit.', false, false);
        }
      }
    }
  }

  // 5c. Claim reported long after the event. Needs a report-date column.
  for (const r of rows) {
    if (!r.report_date) continue;
    const d = days(r.claim_date, r.report_date);
    if (!Number.isNaN(d) && d > LATE_REPORT_DAYS) {
      add('Claim reported long after the event', r.claim_ref || r.policy_ref, [r], `The claim was reported ${d} days after the event date. Illustrative threshold: ${LATE_REPORT_DAYS} days.`, 'Families may wait for estate steps, a missing certificate or a delayed death registration before claiming.', 'Ask when the family first knew of the policy. Check the death registration date and any earlier contact. Run the death-verification checklist.', true, paid(r));
    }
  }

  // 6. Cover held over another person's life.
  for (const [holder, g] of by((r) => (r.policyholder_id && norm(r.policyholder_id) !== norm(r.insured_id) ? norm(r.policyholder_id) : ''))) {
    const lives = distinct(g.map((r) => norm(r.insured_id)));
    if (holder && lives >= 2) {
      add("Cover held over another person's life", g[0].policyholder_id || holder, g, `One fictional policyholder holds cover over ${lives} other lives. Policies on another person's life are common and lawful; concentrated holding is a review lead only.`, 'Family cover, employer key-person policies or lawful insurable interest.', 'Confirm insurable interest and consent for each policy; run the death-verification checklist on paid claims.', true, g.some(paid));
    }
  }

  // 7. Same insured identity paid on more than one claim.
  for (const [ins, g] of by((r) => norm(r.insured_id))) {
    const paidClaims = g.filter(paid);
    if (ins && paidClaims.length >= 2 && new Set(paidClaims.map((r) => norm(r.claim_ref))).size >= 2) {
      add('Same insured identity paid more than once', g[0].insured_name || ins, paidClaims, `One fictional insured identity was paid out on ${paidClaims.length} claims. Separate policies and rider benefits can lawfully pay for one death; verify entitlement before any action.`, 'Rider benefits or two genuine policies can both pay. Check whether both claims are death claims.', 'Verify the death once through Home Affairs, then reconcile every policy that paid.', true, true);
    }
  }

  // 8. Originator concentration.
  const paidRows = rows.filter(paid);
  for (const [agent, g] of by((r) => norm(r.agent))) {
    const agentPaid = g.filter(paid);
    if (agent && agentPaid.length >= AGENT_MIN_CLAIMS && agentPaid.length / Math.max(paidRows.length, 1) >= AGENT_MIN_SHARE) {
      add('Originator concentration', g[0].agent, agentPaid, `${agentPaid.length} of ${paidRows.length} paid fictional claims (${Math.round((agentPaid.length / paidRows.length) * 100)}%) came through one originator. Illustrative thresholds only.`, 'Book size, product mix and servicing changes can explain a large share.', 'Compare against the originator book and interview a sample of policyholders.', false, false);
    }
  }

  // 9. Service provider concentration (funeral parlour or doctor).
  for (const [field, label] of [['funeral_parlour', 'Funeral parlour across many claims'], ['doctor', 'Certifying doctor across many claims']] as const) {
    for (const [k, g] of by((r) => normaliseProviderName(r[field]))) {
      if (k && g.length >= PROVIDER_MIN_CLAIMS && distinct(g.map(householdOf)) >= PROVIDER_MIN_CLAIMS && (rows.length < 100 || g.length / rows.length >= PROVIDER_MIN_SHARE)) {
        add(label, g[0][field], g, `One fictional ${field.replace('_', ' ')} appears on ${g.length} unrelated claims. Association is not wrongdoing.`, 'High service volume or a popular provider explains most concentrations.', 'Confirm each service directly with the provider using independently found contact details.', true, false);
      }
    }
  }

  // ---------- Checks the file can settle by itself ----------
  // 10. SA ID numbers: check digit, gender digit, birth date. Only 13-digit
  // values are read; internal references are skipped.
  for (const r of rows) {
    for (const [col, who] of [['insured_id', 'insured'], ['claimant_id', 'claimant']] as const) {
      const id = parseSaId(r[col] || '', r.claim_date || undefined);
      if (!id) continue;
      if (!id.checksum_ok) {
        add('ID number fails its check digit', `${r.claim_ref}: ${who} ID`, [r], `The ${who} ID number on this claim fails the Home Affairs check digit, so at least one digit is wrong.`, 'A typing slip when the number was captured is the usual cause.', `Compare the ${who} ID number with the certified ID copy on file, then confirm it with Home Affairs before payment.`, who === 'insured', false);
        continue;
      }
      if (who !== 'insured') continue;
      const recorded = normaliseGender(r.insured_gender);
      if (recorded && recorded !== id.gender) {
        add('ID gender digit differs from the recorded gender', r.claim_ref, [r], `Digits 7 to 10 of the ID number (${id.id.slice(6, 10)}) mean ${GENDER_WORD[id.gender]}, but the claim records the insured as ${GENDER_WORD[recorded]}. Both cannot be right.`, 'A capture slip in the gender field, or a person whose ID was reissued after a legal change of gender.', 'Check the certified ID copy and the death certificate. Confirm the ID with Home Affairs before payment.', true, false);
      }
      const dob = r.insured_birth_date || '';
      if (dob && id.birth_date && dob !== id.birth_date) {
        add('Birth date differs from the ID number', r.claim_ref, [r], `The ID number gives a birth date of ${id.birth_date}, but the claim records ${dob}.`, 'A capture slip in either field. Very old IDs can carry a different date from other records.', 'Check the certified ID copy and the death certificate, then confirm with Home Affairs.', true, false);
      }
    }
  }

  // 11. Bank account numbers that cannot exist (from the file alone).
  for (const r of rows) {
    const problem = bankAccountProblem(r.bank_account);
    if (problem) add('Bank account number cannot be valid', r.claim_ref, [r], `The payout account number ${problem}.`, 'A capture slip, or a placeholder typed while the real number was awaited.', 'Get a bank confirmation letter and run an account verification with the bank before any payment.', false, paid(r));
  }

  // 12. One ID number under different names.
  for (const [id, g] of by((r) => (parseSaId(r.insured_id || '') ? norm(r.insured_id) : ''))) {
    const names = new Set(g.map((r) => norm(r.insured_name).replace(/_/g, ' ')).filter(Boolean));
    if (id && names.size >= 2) add('One ID number under different names', g[0].insured_id, g, `One ID number appears under ${names.size} different insured names.`, 'Spelling differences, a married name or initials against a full name.', 'Compare the names with the ID copy; confirm with Home Affairs which person holds this ID number.', true, true);
  }

  // 13. A phone number, e-mail or address shared by unrelated claimants.
  // Groups where every claim came through one funeral parlour are left out:
  // parlours often lodge claims for families and give their own contact details.
  for (const [kind, label] of [['phone', 'phone number'], ['email', 'e-mail address'], ['address', 'address']] as const) {
    for (const [k, g] of by((r) => normaliseContact(kind, r[kind]))) {
      if (!k) continue;
      const claimants = distinct(g.map((r) => norm(r.claimant_name || r.beneficiary_name || r.claim_ref)));
      const households = distinct(g.map(householdOf));
      const parlours = new Set(g.map((r) => normaliseProviderName(r.funeral_parlour)));
      if (claimants < 2 || households < 2) continue;
      if (parlours.size === 1 && !parlours.has('')) continue;
      add(`Shared ${label} across unrelated claims`, g[0][kind], g, `One ${label} is given by ${claimants} different claimants on ${new Set(g.map((r) => r.claim_ref)).size} claims, with no household link between them.`, kind === 'address' ? 'Flats, hostels, care homes and family homes house several claimants lawfully.' : 'A family member, a broker or a parlour may have lodged the claims for several families.', `Phone or write to each claimant on details found independently and ask who the ${label} belongs to.`, false, true);
    }
  }

  // ---------- Leakage: money paid out that nobody questioned ----------
  for (const r of rows) {
    if (!paid(r)) continue;
    const amount = parseAmount(r.amount_zar);
    const cover = moneyOrNull(r.sum_assured_zar);
    const due = moneyOrNull(r.benefit_due_zar);
    const arrears = moneyOrNull(r.premium_arrears_zar);
    if (cover !== null && cover > 0 && amount > cover + 0.5) {
      add('Paid above the cover amount', r.claim_ref, [r], `Paid R${amount.toLocaleString('en-ZA')} against cover of R${cover.toLocaleString('en-ZA')} on the policy.`, 'A second benefit or rider paid in the same line, or a cover increase not yet in this extract.', 'Compare the payment with the policy schedule and any rider; if it was overpaid, open a recovery.', false, true, amount - cover);
    }
    if (due !== null && due > 0 && amount > due + 0.5 && !(cover !== null && amount > cover + 0.5)) {
      add('Paid more than the benefit due', r.claim_ref, [r], `Paid R${amount.toLocaleString('en-ZA')} where the benefit due was R${due.toLocaleString('en-ZA')}.`, 'Interest on a late payment, or a benefit recalculated after this extract.', 'Recalculate the benefit from the policy schedule; if it was overpaid, open a recovery.', false, true, amount - due);
    }
    if (due !== null && due > 0 && amount + 0.5 < due && (arrears === null || Math.abs(due - amount - arrears) > 0.5)) {
      add('Paid less than the benefit due', r.claim_ref, [r], `Paid R${amount.toLocaleString('en-ZA')} where the benefit due was R${due.toLocaleString('en-ZA')}. The family may be owed R${(due - amount).toLocaleString('en-ZA')}.`, 'Premium arrears, a parlour payment made separately, or a lawful deduction.', 'Check what was deducted and why. Underpaying a family is a Treating Customers Fairly risk.', false, false, 0);
    }
    if (arrears !== null && arrears > 0 && ((cover !== null && amount >= cover - 0.5) || (due !== null && amount >= due - 0.5))) {
      add('Premium arrears not deducted from the payout', r.claim_ref, [r], `R${arrears.toLocaleString('en-ZA')} of premiums were outstanding, but the full benefit was paid.`, 'The policy may waive arrears, or the arrears were collected separately.', 'Check the policy terms on arrears and the collection history.', false, true, arrears);
    }
    if (r.last_premium_date && r.claim_date) {
      const gap = days(r.last_premium_date, r.claim_date);
      if (Number.isFinite(gap) && gap > LAPSE_GRACE_DAYS) {
        add('Paid while premiums had stopped', r.claim_ref, [r], `The last premium was received ${gap} days before the date of death. Illustrative grace: ${LAPSE_GRACE_DAYS} days (one month of cover plus 30 days).`, 'A premium holiday, a paid-up policy, a payroll deduction not in this extract, or a longer grace period on this product.', 'Check the premium history and the policy status on the date of death.', false, true, amount);
      }
    }
    const invoice = moneyOrNull(r.parlour_invoice_zar);
    const toParlour = moneyOrNull(r.parlour_paid_zar);
    if (invoice !== null && toParlour !== null && toParlour > invoice + 0.5) {
      add('Parlour paid more than its invoice', `${r.claim_ref}: ${r.funeral_parlour || 'parlour'}`, [r], `The parlour was paid R${toParlour.toLocaleString('en-ZA')} against an invoice of R${invoice.toLocaleString('en-ZA')}.`, 'A second invoice for extra services may not be in this extract.', 'Ask the parlour for every invoice on this funeral and reconcile them with the payments.', false, true, toParlour - invoice);
    }
    for (const [due2, got, label, why] of [
      [moneyOrNull(r.excess_zar), moneyOrNull(r.excess_recovered_zar), 'Excess not recovered', 'The excess may have been waived under the policy.'],
      [moneyOrNull(r.salvage_value_zar), moneyOrNull(r.salvage_recovered_zar), 'Salvage not recovered', 'The salvage may still be at auction, or its value was revised.'],
    ] as const) {
      if (due2 !== null && due2 > 0 && (got ?? 0) + 0.5 < due2) {
        add(label, r.claim_ref, [r], `${label.split(' ')[0]} of R${due2.toLocaleString('en-ZA')} with R${(got ?? 0).toLocaleString('en-ZA')} recovered.`, why, 'Check the recovery file and start collection if it was missed.', false, true, due2 - (got ?? 0));
      }
    }
    if (yesNo(r.third_party_liable) === 'yes' && !(moneyOrNull(r.third_party_recovered_zar) ?? 0)) {
      add('Third-party recovery not claimed', r.claim_ref, [r], 'The file marks a third party as liable, but nothing has been recovered from them.', 'A recovery may be open with attorneys and not yet in this extract.', 'Check the recovery register; send the claim to the recoveries team if no claim was lodged.', false, true, amount);
    }
  }

  // 14. Policy reinstated shortly before the death.
  for (const r of rows) {
    if (!r.reinstatement_date || !r.claim_date) continue;
    const gap = days(r.reinstatement_date, r.claim_date);
    if (Number.isFinite(gap) && gap >= 0 && gap <= REINSTATEMENT_WINDOW_DAYS) {
      add('Policy reinstated shortly before death', r.claim_ref, [r], `The policy was reinstated ${gap} days before the date of death. Illustrative window: ${REINSTATEMENT_WINDOW_DAYS} days.`, 'Families often bring a lapsed policy up to date when a relative falls ill, which the policy may allow.', 'Check whether a new waiting period applied after reinstatement and what health questions were asked.', true, paid(r));
    }
  }

  // 15. Many late death registrations from one Home Affairs office.
  if (rows.some((r) => r.dha_office && r.death_registered_date)) {
    const late = (r: ClaimRow) => { const d = days(r.claim_date, r.death_registered_date); return Number.isFinite(d) && d > LATE_REGISTRATION_DAYS; };
    const withDates = rows.filter((r) => r.dha_office && r.death_registered_date && r.claim_date);
    const allLate = withDates.filter(late).length;
    for (const [office, g] of by((r) => (r.death_registered_date && r.claim_date ? norm(r.dha_office) : ''))) {
      const lateHere = g.filter(late);
      const peerN = withDates.length - g.length;
      const peerRate = peerN ? (allLate - lateHere.length) / peerN : 0;
      if (office && lateHere.length >= OFFICE_MIN_LATE && lateHere.length / g.length >= Math.max(0.3, peerRate * 3)) {
        add('Many late death registrations at one Home Affairs office', g[0].dha_office, lateHere, `${lateHere.length} of ${g.length} deaths registered at this office were registered more than ${LATE_REGISTRATION_DAYS} days after the date of death, against ${(peerRate * 100).toFixed(0)}% at other offices.`, 'Rural offices, backlogs and late registrations by headmen (DHA-1680) are common.', 'Ask Home Affairs to confirm each registration; check the notification of death (BI-1663) for each claim.', true, false);
      }
    }
  }

  // SAPS case number on unnatural deaths. Only when the file carries case
  // numbers at all, so a file without the column is never flagged for it.
  if (rows.some((r) => (r.saps_case_number || '').trim())) {
    for (const r of rows) {
      if (deathCause(r.cause_of_death) !== 'accidental') continue;
      const raw = (r.saps_case_number || '').trim();
      if (!raw) {
        add('Unnatural death without a SAPS case number', r.claim_ref, [r], 'The cause of death is unnatural but no SAPS case number is recorded.', 'The case number may be on the paper file and not captured, or the inquest is still being registered.', 'Ask the claimant for the case number and station, then confirm it with the station before payment.', true, paid(r));
        continue;
      }
      const m = /^(?:cas\s*)?(\d{1,5})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/i.exec(raw);
      if (!m) {
        add('SAPS case number is not in the usual format', r.claim_ref, [r], `Case number "${raw}" is not in the usual CAS number/month/year form.`, 'An inquest or accident report number, or a capturing typo.', 'Confirm the case number and station directly with SAPS before payment.', true, paid(r));
        continue;
      }
      const caseMonth = `${m[3]}-${m[2].padStart(2, '0')}`;
      if (/^\d{4}-\d{2}/.test(r.claim_date || '') && caseMonth < r.claim_date.slice(0, 7)) {
        add('SAPS case opened before the death', r.claim_ref, [r], `The case number is from ${caseMonth}, before the date of death ${r.claim_date}.`, 'An existing case (for example an assault) to which the death was later added, or a wrong date of death.', 'Confirm with the station what the case is about and when the death was added to it.', true, paid(r));
      }
    }
  }

  // Peer-relative early-claim review. Illustrative 90-day window, not a
  // waiting-period ruling. Require sample support and peers outside the group.
  const early = (row: ClaimRow) => { const age = days(row.policy_inception_date, row.claim_date); return Number.isFinite(age) && age >= 0 && age <= 90; };
  const dated = rows.filter(row => Number.isFinite(days(row.policy_inception_date, row.claim_date)));
  const totalEarly = dated.filter(early).length;
  for (const field of ['agent', 'funeral_parlour', 'doctor'] as const) {
    for (const [key, group] of by(row => norm(row[field]))) {
      const usable = group.filter(row => Number.isFinite(days(row.policy_inception_date, row.claim_date)));
      const earlyGroup = usable.filter(early);
      const peerN = dated.length - usable.length;
      const peerEarly = totalEarly - earlyGroup.length;
      const peerRate = peerN ? peerEarly / peerN : 0;
      if (key && usable.length >= 10 && peerN >= 30 && earlyGroup.length >= 5 && earlyGroup.length / usable.length >= 0.5 && earlyGroup.length / usable.length >= peerRate + 0.3) {
        add('Elevated early-claim rate against peers', `${field}: ${group[0][field]}`, earlyGroup,
          `${earlyGroup.length}/${usable.length} dated records fall within an illustrative 90-day window versus ${peerEarly}/${peerN} outside this group. Not adjusted for product or book mix.`,
          'New distribution books, product mix, genuine early deaths and incomplete inception dates can explain the rate.',
          'Obtain exposure denominators, match product/tenure/region cohorts and independently review original policy terms and death-event evidence. Do not infer conduct or guilt from concentration.', false, false);
      }
    }
  }

  // Post-payment recovery candidates: paid claims inside any finding, grouped by claimant.
  const flaggedRefs = new Map<ClaimRow, Set<string>>();
  const recoveryRefs = new Map<ClaimRow, Set<string>>();
  for (const f of findings) {
    for (const r of f.evidence_rows) {
      if (!flaggedRefs.has(r)) flaggedRefs.set(r, new Set());
      flaggedRefs.get(r)!.add(f.rule);
      if (f.tracing) {
        if (!recoveryRefs.has(r)) recoveryRefs.set(r, new Set());
        recoveryRefs.get(r)!.add(f.rule);
      }
    }
  }
  const candidates = new Map<string, { subject: string; claims: Set<string>; paid_zar: number; amount_unknown_rows: number; rules: Set<string> }>();
  const candidateSource = new Set<string>();
  const financialKey = (r: ClaimRow) => r.payment_ref ? JSON.stringify([r.claim_ref, r.payment_ref]) : JSON.stringify(Object.entries(r).filter(([key]) => !['source_row', 'duplicate_export_row'].includes(key)).sort(([a], [b]) => a.localeCompare(b)));
  for (const [r, rules] of recoveryRefs) {
    if (!paid(r) || r.duplicate_export_row === 'true') continue;
    const sourceKey = financialKey(r);
    if (candidateSource.has(sourceKey)) continue;
    candidateSource.add(sourceKey);
    const key = norm(r.claimant_name) || 'unknown';
    if (!candidates.has(key)) candidates.set(key, { subject: r.claimant_name || 'Unknown claimant', claims: new Set(), paid_zar: 0, amount_unknown_rows: 0, rules: new Set() });
    const c = candidates.get(key)!;
    c.claims.add(r.claim_ref);
    c.paid_zar += parseAmount(r.amount_zar);
    if (moneyOrNull(r.amount_zar) === null) c.amount_unknown_rows++;
    for (const x of rules) c.rules.add(x);
  }
  const recovery_candidates = [...candidates.values()]
    .map((c) => ({
      ...c,
      claims: [...c.claims],
      rules: [...c.rules],
      paid_zar: Math.round(c.paid_zar * 100) / 100,
      suggested_next_step: 'Capture asset and tenure fields, then run the Recovery NRV triage before any legal spend. Trace first with the free sources below.',
    }))
    .sort((a, b) => b.paid_zar - a.paid_zar);

  const flaggedPaidRefs = new Set<string>();
  for (const [r] of flaggedRefs) if (paid(r)) flaggedPaidRefs.add(r.claim_ref);
  const flaggedSource = new Set<string>();
  let flaggedValue = 0;
  for (const r of rows) {
    if (!paid(r) || !flaggedPaidRefs.has(r.claim_ref) || r.duplicate_export_row === 'true') continue;
    const key = financialKey(r); if (flaggedSource.has(key)) continue;
    flaggedSource.add(key); flaggedValue += parseAmount(r.amount_zar);
  }
  const flaggedPaidZar = Math.round(flaggedValue * 100) / 100;

  const by_rule: Record<string, number> = {};
  for (const f of findings) by_rule[f.rule] = (by_rule[f.rule] ?? 0) + 1;
  // Rands per category. A claim can sit in several findings; exposure is added
  // per finding, so the categories are not summed into one headline figure.
  const by_category: Record<FindingCategory, { findings: number; claims: number; exposure_zar: number }> = {
    leakage: { findings: 0, claims: 0, exposure_zar: 0 }, fraud_signal: { findings: 0, claims: 0, exposure_zar: 0 },
    data_check: { findings: 0, claims: 0, exposure_zar: 0 }, customer: { findings: 0, claims: 0, exposure_zar: 0 },
  };
  const claimsByCategory = new Map<FindingCategory, Set<string>>();
  for (const f of findings) {
    const c = f.category ?? 'fraud_signal';
    by_category[c].findings++;
    by_category[c].exposure_zar = Math.round((by_category[c].exposure_zar + (f.exposure_zar ?? 0)) * 100) / 100;
    if (!claimsByCategory.has(c)) claimsByCategory.set(c, new Set());
    for (const r of f.claim_refs) claimsByCategory.get(c)!.add(r);
  }
  for (const [c, set] of claimsByCategory) by_category[c].claims = set.size;

  return {
    summary: {
      claims_analysed: rows.length,
      paid_claims: rows.filter(sourcePaid).length,
      conflicting_payment_status_claims: [...paymentStatuses.values()].filter(s => s.conflict).length,
      unknown_status_claims: rows.filter(r => claimStatusKind(r.status) === 'unknown').length,
      unknown_amount_rows: rows.filter(r => moneyOrNull(r.amount_zar) === null).length,
      unknown_status_value_zar: Math.round(rows.filter(r => claimStatusKind(r.status) === 'unknown').reduce((t, r) => t + parseAmount(r.amount_zar), 0) * 100) / 100,
      total_paid_zar: sumPaid(rows),
      flagged_claims: flaggedPaidRefs.size,
      flagged_paid_zar: flaggedPaidZar,
      findings_count: findings.length,
      by_rule,
      by_category,
    },
    findings,
    /** Checks that did not run on this file, each with a plain reason (never silently dropped). */
    checks_not_used: checksNotUsed,
    recovery_candidates,
    death_checklist: DEATH_VERIFICATION_CHECKLIST,
    tracing_sources: TRACING_SOURCES,
    limits: [
      'Leads, not findings. Every finding needs a human investigator before any decision.',
      'Amounts come from the supplied file only; no external data is joined.',
      'Only explicit paid or settled source statuses contribute to source-paid totals; missing or unrecognised statuses remain unknown, not pending. Contradictory statuses on one exact claim reference are excluded from inferred financial positions and recovery candidates. Source labels are not bank verification.',
      'Thresholds are illustrative and not calibrated to any insurer book.',
      'Uploaded files are analysed in memory and discarded; nothing is stored.',
      'No automated recovery, contact or payment action is taken.',
    ],
  };
}

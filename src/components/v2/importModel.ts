// UX v2 import, step 2 (confirm column mapping). Pure helpers, no React, so a test can run them.
// The first guess uses the same column matching the server uses; a person confirms or changes it,
// and the server then reads only the confirmed columns. Missing values are never guessed.
import { CANONICAL_COLUMNS, EXTRA_DATE_COLUMNS, mapHeaders, parseClaimDate, type CanonicalColumn } from '../../lib/engine/claimsFileIngest';

export const FIELD_LABEL: Partial<Record<CanonicalColumn, string>> = {
  claim_ref: 'Claim reference', policy_ref: 'Policy number', insured_id: 'Deceased ID', insured_name: 'Deceased name',
  policyholder_id: 'Policyholder ID', claimant_name: 'Claimant name', beneficiary_name: 'Beneficiary name', bank_account: 'Bank account',
  phone: 'Phone number', document_hash: 'Document fingerprint', funeral_parlour: 'Funeral parlour', doctor: 'Certifying doctor',
  agent: 'Agent or broker', amount_zar: 'Claim amount (R)', claim_date: 'Claim date', date_of_death: 'Date of death', policy_inception_date: 'Policy start date',
  report_date: 'Date reported', status: 'Claim status', household: 'Household', product: 'Product', payment_ref: 'Payment reference',
  payment_date: 'Payment date', payment_run_id: 'Payment run', payment_amount_zar: 'Payment amount (R)', cause_of_death: 'Cause of death',
  insured_gender: 'Deceased gender', insured_birth_date: 'Deceased birth date', claimant_id: 'Claimant ID', email: 'Email', address: 'Address',
  account_holder: 'Account holder', bank_branch_code: 'Branch code', claimant_relationship: 'Claimant relationship', informant: 'Informant',
  prior_policy_end_date: 'Prior policy end date', continuity_verified: 'Continuity verified',
  assessor_id: 'Assessor ID', approved_by: 'Approved by', beneficiary_section: 'Beneficiary section',
  proposer_ne_assured: 'Proposer is not the life assured', payer_ne_assured: 'Payer is not the life assured',
  consent_record_exists: 'Consent record exists', independent_contact_on_file: 'Independent contact on file',
  consent_via_independent_channel: 'Consent via independent channel',
};
export const fieldLabel = (c: CanonicalColumn) => FIELD_LABEL[c] ?? c.replace(/_zar$/, ' (R)').replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
export const ALL_FIELDS: readonly CanonicalColumn[] = CANONICAL_COLUMNS;

const DATE_FIELDS = new Set<string>(['claim_date', 'date_of_death', 'policy_inception_date', 'report_date', 'payment_date', ...EXTRA_DATE_COLUMNS.filter((c) => c !== 'insured_birth_date')]);

/** Header line and up to `limit` rows of a CSV, quote-aware. Comma or semicolon. */
export function previewCsv(text: string, limit = 50): { headers: string[]; rows: string[][] } {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const firstLine = t.slice(0, t.indexOf('\n') === -1 ? t.length : t.indexOf('\n'));
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const out: string[][] = [];
  let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < t.length && out.length <= limit; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  const [h = [], ...rows] = out.filter((r) => r.some((c) => c.trim() !== ''));
  return { headers: h.map((x) => x.trim()), rows: rows.slice(0, limit) };
}

export type Mapping = Record<string, CanonicalColumn | ''>;

/** The server's own first guess, one field per column. */
export function guessMapping(headers: string[]): Mapping {
  const { matched } = mapHeaders(headers);
  const out: Mapping = Object.fromEntries(headers.map((h) => [h, '']));
  for (const [col, h] of Object.entries(matched)) if (h) out[h] = col as CanonicalColumn;
  return out;
}

/** Choosing a field for one column clears it from any other column: one column feeds one field. */
export function assign(m: Mapping, header: string, field: CanonicalColumn | ''): Mapping {
  const next: Mapping = { ...m };
  if (field) for (const h of Object.keys(next)) if (next[h] === field) next[h] = '';
  next[header] = field;
  return next;
}

export type ColumnStatus = 'matched' | 'unused' | 'check_date';
export function columnStatus(m: Mapping, header: string, preview: { headers: string[]; rows: string[][] }): ColumnStatus {
  const f = m[header];
  if (!f) return 'unused';
  if (DATE_FIELDS.has(f)) {
    const i = preview.headers.indexOf(header);
    const values = preview.rows.map((r) => (r[i] ?? '').trim()).filter(Boolean);
    if (values.some((v) => parseClaimDate(v) === null)) return 'check_date';
    // Step 3: a date of death in the future is flagged here, before upload; the
    // server also rejects such rows to the exceptions log.
    if (f === 'date_of_death') {
      const today = new Date().toISOString().slice(0, 10);
      if (values.some((v) => { const p = parseClaimDate(v); return p !== null && p > today; })) return 'check_date';
    }
  }
  return 'matched';
}

/** What goes to the server: field -> column, confirmed by a person. */
export function overrideOf(m: Mapping): Partial<Record<CanonicalColumn, string>> {
  const o: Partial<Record<CanonicalColumn, string>> = {};
  for (const [h, f] of Object.entries(m)) if (f) o[f] = h;
  return o;
}

export const hasClaimRef = (m: Mapping) => Object.values(m).includes('claim_ref');

/**
 * Step 3: a blank template a person can download before uploading, so the file
 * arrives with the columns ClaimTrace reads — including a date-of-death column
 * of its own. Headings only: no claim row is pre-filled, so an untouched
 * template uploads nothing.
 */
export const TEMPLATE_HEADINGS = [
  'Claim No', 'Policy No', 'Deceased ID', 'Deceased name', 'Claimant name',
  'Beneficiary name', 'Bank account', 'Claim date', 'Date of death',
  'Policy start date', 'Amount (R)', 'Status',
] as const;
export const templateCsv = (): string => `${TEMPLATE_HEADINGS.join(',')}\n`;

// Document reading: recognise what a claim document is and pull its named
// fields out of the text layer, so the checks that already exist (pack
// consistency, ID checksum/birth date, balance maths) can run on the document
// itself instead of on facts a person retypes into boxes.
//
// Deterministic label matching only — no model, no network. Every value here
// is an unverified claim by the document: extraction says "the page shows X",
// never "X is true". Missing labels stay missing; they are never invented.

import { checkPack, namesAgree, type PackFacts, type StatementLine } from '../engine/documentConsistency';
import { serialFindings, type DocumentFinding } from '../engine/docForensics';
import { parseSaId } from '../engine/claimDataChecks';

export type RecognisedDocumentType = 'death_certificate' | 'id_document' | 'bank_statement' | 'invoice' | 'claim_form' | 'unknown';

export interface ExtractedDocument {
  type: RecognisedDocumentType;
  /** Canonical field name -> raw extracted text (dates normalised to ISO when recognised). */
  values: Record<string, string>;
  /** Bank statement transaction lines, when the layout could be read. */
  transactions: StatementLine[];
  /** Invoice line-item amounts in rand, when read (excludes the total line). */
  invoiceLineAmounts: number[];
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** A real calendar date as ISO yyyy-mm-dd, or null. Accepts ISO, SA day-first numeric, and "2 May 1979" shapes. */
export function parseDocumentDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  const real = (y: number, m: number, d: number): string | null => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return date.toISOString().slice(0, 10);
  };
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/) ?? s.match(/^(\d{4})\/(\d{2})\/(\d{2})/);
  if (m) return real(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m) return real(Number(m[3]), Number(m[2]), Number(m[1])); // South African day-first
  const dayFirst = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (dayFirst) {
    const name = dayFirst[2].toLowerCase();
    const month = MONTHS[name] ?? MONTHS[name.slice(0, 3)];
    if (month) return real(Number(dayFirst[3]), month, Number(dayFirst[1]));
  }
  const monthFirst = s.match(/^[A-Za-z]+\s+(\d{1,2}),?\s+(\d{4})/);
  if (monthFirst) {
    const name = (s.match(/[A-Za-z]+/)?.[0] ?? '').toLowerCase();
    const month = MONTHS[name] ?? MONTHS[name.slice(0, 3)];
    if (month) return real(Number(monthFirst[2]), month, Number(monthFirst[1]));
  }
  return null;
}

/** "R4 812.44" / "R180 000" / "1 234,56" -> rand number, or null when not a plain amount. */
export function parseRandValue(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  let s = raw.trim().replace(/^R\s*/i, '');
  let negative = false;
  if (/^-/.test(s)) { negative = true; s = s.slice(1); }
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  s = s.replace(/\s/g, '');
  if (/,\d{2}$/.test(s) && !/\.\d{2}$/.test(s)) s = s.replace(/,(\d{2})$/, '.$1');
  s = s.replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const value = Number(s);
  return negative ? -value : value;
}

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();

const TITLE_PHRASES: Record<Exclude<RecognisedDocumentType, 'unknown'>, string[]> = {
  death_certificate: ['death certificate', 'notification of death', 'death registration'],
  id_document: ['smart id', 'identity document', 'id card'],
  bank_statement: ['bank statement'],
  invoice: ['invoice'],
  claim_form: ['claim form'],
};

/** Keyword scoring over the whole text. A document is named only on positive evidence. */
export function recogniseDocumentType(text: string): RecognisedDocumentType {
  const t = norm(text);
  const has = (needle: string) => t.includes(needle);
  const score: Record<Exclude<RecognisedDocumentType, 'unknown'>, number> = {
    death_certificate:
      (has('death certificate') ? 3 : 0) + (has('bi-1663') || has('bi-1680') || has('dha-1663') || has('dha-1680') ? 3 : 0)
      + (has('notification of death') ? 2 : 0) + (has('registration of death') ? 2 : 0) + (has('date of death') ? 1 : 0),
    id_document:
      (has('smart id') ? 3 : 0) + (has('identity document') || has('id card') ? 2 : 0)
      + (has('surname') && has('date of birth') ? 2 : 0),
    bank_statement:
      (has('bank statement') ? 3 : 0) + (has('account holder') ? 2 : 0) + (has('opening balance') ? 2 : 0) + (has('closing balance') ? 2 : 0),
    invoice:
      (has('funeral invoice') ? 3 : 0) + (has('invoice total') ? 2 : 0) + (has('invoice') ? 2 : 0),
    claim_form:
      (has('claim form') ? 3 : 0) + (has('tr4716') ? 2 : 0) + (has('amount claimed') ? 1 : 0) + (has('payout bank account') ? 1 : 0),
  };
  // A claim form's checklist mentions death certificates and BI forms, which
  // would outscore the form itself. The document's own title (first lines)
  // is weighted, and exact ties go to the type named earliest in the text.
  const head = norm(text.split(/\r?\n/).slice(0, 3).join(' '));
  let best: RecognisedDocumentType = 'unknown';
  let bestScore = 2; // at least 3 points of positive evidence required
  let bestIdx = Number.POSITIVE_INFINITY;
  for (const [type, points0] of Object.entries(score) as Array<[Exclude<RecognisedDocumentType, 'unknown'>, number]>) {
    const phrases = TITLE_PHRASES[type];
    const points = points0 + (phrases.some((p) => head.includes(p)) ? 4 : 0);
    const idx = Math.min(...phrases.map((p) => { const i = t.indexOf(p); return i < 0 ? Number.POSITIVE_INFINITY : i; }));
    if (points > bestScore || (points === bestScore && points >= 3 && idx < bestIdx)) { best = type; bestScore = points; bestIdx = idx; }
  }
  return best;
}

type LabelMap = Record<string, string[]>;
const LABELS: Record<Exclude<RecognisedDocumentType, 'unknown'>, LabelMap> = {
  death_certificate: {
    deceased_name: ['deceased full names', 'name of deceased', 'deceased', 'full names'],
    id_number: ['id number'],
    date_of_birth: ['date of birth'],
    date_of_death: ['date of death'],
    place_of_death: ['place of death'],
    cause_of_death: ['cause of death'],
    certifier: ['certifying practitioner', 'certifying doctor', 'certifier'],
    certificate_number: ['certificate number'],
    date_of_issue: ['date of issue', 'issued'],
  },
  id_document: {
    surname: ['surname'],
    names: ['names', 'first names'],
    name: ['full names', 'name'],
    id_number: ['id number'],
    date_of_birth: ['date of birth'],
    gender: ['gender', 'sex'],
  },
  bank_statement: {
    account_holder: ['account holder', 'account name'],
    account_number: ['account number'],
    account_type: ['account type'],
    opening_balance: ['opening balance'],
    closing_balance: ['closing balance'],
    statement_period: ['statement period', 'period'],
  },
  invoice: {
    invoice_number: ['invoice number', 'invoice no', 'invoice'],
    deceased_name: ['deceased'],
    service_date: ['service date', 'date of service'],
    total: ['invoice total', 'total'],
    parlour: ['funeral parlour', 'parlour'],
  },
  claim_form: {
    claim_ref: ['claim number', 'claim no', 'claim reference'],
    policy_number: ['policy number'],
    deceased_name: ['insured (deceased)', 'insured', 'deceased'],
    id_number: ['id number (as written on form)', 'id number'],
    claimant_id_number: ['claimant id number'],
    date_of_birth: ['date of birth'],
    date_of_death: ['date of death'],
    cause_of_death: ['cause of death'],
    payee_name: ['payee', 'beneficiary', 'claimant'],
    bank_account: ['payout bank account', 'bank account'],
    amount_claimed: ['amount claimed', 'claim amount'],
    signature_date: ['signature date', 'date signed', 'signed'],
  },
};

const DATE_KEYS = new Set(['date_of_birth', 'date_of_death', 'date_of_issue', 'service_date', 'signature_date']);
const MONEY_KEYS = new Set(['opening_balance', 'closing_balance', 'total', 'amount_claimed']);

/** Value on the same line after a label ("ID number  7905…"), matched on whitespace/case-normalised text. */
function valueAfterLabel(lines: string[], labels: string[]): string | undefined {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lower = norm(line);
    for (const label of labels) {
      if (lower === label || lower.startsWith(label + ' ') || lower.startsWith(label + ':')) {
        // The normalised line starts with the label's words, so the value is
        // whatever words follow them on the original line.
        const rest = line.trim().split(/\s+/).slice(label.split(' ').length).join(' ').replace(/^[:\-]+/, '').trim();
        if (rest) return rest;
        // Label stands alone: the value may be on the next line, but never
        // swallow a banner/footer line as if it were the value.
        const next = lines[i + 1]?.trim();
        if (next && !/synthetic|fictional demonstration/i.test(next)) return next;
      }
    }
  }
  return undefined;
}

function parseStatementTransactions(lines: string[]): StatementLine[] {
  const out: StatementLine[] = [];
  for (const raw of lines) {
    const cells = raw.split(/\t|\||\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (cells.length < 3) continue;
    const dateIdx = cells.findIndex((c) => parseDocumentDate(c) !== null);
    if (dateIdx < 0) continue;
    const rest = cells.slice(dateIdx + 1);
    const amounts: Array<{ text: string; value: number }> = [];
    for (const c of rest) {
      const v = parseRandValue(c);
      if (v !== null) amounts.push({ text: c, value: v });
    }
    if (!amounts.length) continue;
    const hasBalance = amounts.length >= 2;
    const amount = (hasBalance ? amounts[0] : amounts[amounts.length - 1]).value;
    const balance = hasBalance ? amounts[amounts.length - 1].value : null;
    const amountText = (hasBalance ? amounts[0] : amounts[amounts.length - 1]).text;
    const description = rest.filter((c) => c !== amountText && !(hasBalance && c === amounts[amounts.length - 1].text)).join(' ').trim() || 'Transaction';
    out.push({ date: parseDocumentDate(cells[dateIdx])!, description, amount, balance });
  }
  return out;
}

export function extractDocument(text: string): ExtractedDocument {
  const type = recogniseDocumentType(text);
  const lines = text.split(/\r?\n/);
  const values: Record<string, string> = {};
  if (type !== 'unknown') {
    for (const [key, labels] of Object.entries(LABELS[type])) {
      let value = valueAfterLabel(lines, labels);
      if (value === undefined) continue;
      if (key === 'id_number' || key === 'claimant_id_number') {
        const digits = value.replace(/[\s-]/g, '').match(/\d{13}/)?.[0] ?? value;
        value = digits;
      }
      if (DATE_KEYS.has(key)) value = parseDocumentDate(value) ?? value;
      if (key === 'invoice_number') value = value.match(/^[A-Za-z0-9][A-Za-z0-9\-/]*/)?.[0] ?? value;
      if (key === 'bank_account' || key === 'account_number') value = value.replace(/\s+/g, ' ').trim();
      values[key] = value;
    }
    // Fallback: a 13-digit string anywhere is an ID-shaped value worth checking,
    // even when the label layout differs from the maps above.
    if (!values.id_number && type !== 'bank_statement') {
      const found = text.replace(/[\s-]/g, ' ').match(/\b\d{13}\b/)?.[0];
      if (found) values.id_number = found;
    }
  }
  const transactions = type === 'bank_statement' ? parseStatementTransactions(lines) : [];
  const invoiceLineAmounts: number[] = [];
  if (type === 'invoice') {
    for (const line of lines) {
      if (/total/i.test(line)) continue;
      const m = line.match(/^(.*?)\s{2,}R\s*([\d\s,.]+)$/) ?? line.match(/^(.*?)\s+(R\s*[\d\s,.]+)$/);
      const amount = m ? parseRandValue(m[2] ?? m[0]) : null;
      if (amount !== null && amount > 0 && !/^(invoice|deceased|service)/i.test(line.trim())) invoiceLineAmounts.push(amount);
    }
  }
  return { type, values, transactions, invoiceLineAmounts };
}

let seq = 0;
const fid = () => `df_extract_${(++seq).toString(36).padStart(3, '0')}_${Date.now().toString(36)}`;
const REVIEW = 'A person reviews the source document and the claim file side by side before acting on this.';

/** Findings from one document alone: ID checksum/birth date, printed-vs-encoded birth date, invoice line maths. */
export function extractionFindings(doc: ExtractedDocument, label: string): DocumentFinding[] {
  const out: DocumentFinding[] = [...serialFindings({ claim_id: '', document_label: label, sa_id_number: doc.values.id_number })];
  const idNumber = doc.values.id_number;
  const printedDob = doc.values.date_of_birth;
  if (idNumber && printedDob && /^\d{4}-\d{2}-\d{2}$/.test(printedDob)) {
    const parsed = parseSaId(idNumber);
    if (parsed?.birth_date && parsed.birth_date !== printedDob) {
      out.push({
        finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
        summary: `The birth date printed on ${label} (${printedDob}) differs from the date in the ID number (${parsed.birth_date}), an inconsistency to review.`,
        details: { document_label: label, printed_birth_date: printedDob, id_birth_date: parsed.birth_date },
        innocent_explanations: ['OCR misread or a capturing typo on either the printed date or the ID number.'],
        next_human_step: 'A person re-checks both against the physical ID document.',
      });
    }
  }
  if (doc.type === 'invoice' && doc.invoiceLineAmounts.length >= 2) {
    const total = parseRandValue(doc.values.total);
    if (total !== null) {
      const sum = doc.invoiceLineAmounts.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - total) > 0.005) {
        out.push({
          finding_id: fid(), kind: 'balance_math_mismatch', severity: 'review', evidence_class: 'verified_fact',
          summary: `The line items on ${label} add up to R${sum.toFixed(2)} but the invoice total shows R${total.toFixed(2)}, an inconsistency to review.`,
          details: { document_label: label, computed_total: sum, stated_total: total },
          innocent_explanations: ['A line item missed by the text reading, or a discount shown only in the total.'],
          next_human_step: REVIEW,
        });
      }
    }
  }
  return out;
}

/** Map extracted documents onto the facts the pack-consistency checks already consume. First document of each type wins. */
export function packFactsFromExtracted(docs: ExtractedDocument[]): PackFacts {
  const by = (t: RecognisedDocumentType) => docs.find((d) => d.type === t);
  // Prefer a claim form that actually carries claim fields over a stray
  // form-shaped document (e.g. a nomination mentioning "the claim form").
  const forms = docs.filter((d) => d.type === 'claim_form');
  const form = forms.find((d) => d.values.date_of_death || d.values.amount_claimed) ?? forms[0];
  const dc = by('death_certificate'), idDoc = by('id_document'), st = by('bank_statement');
  const periodDates = st?.values.statement_period?.match(/\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]+\s+\d{4}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}/g) ?? [];
  const idNameRaw = idDoc ? ([idDoc.values.surname, idDoc.values.names ?? idDoc.values.name].filter(Boolean).join(' ') || undefined) : undefined;
  // The pack checks compare the ID name with the PAYEE. When the uploaded ID
  // is the deceased's (it agrees with the insured, not the payee), judging it
  // against the payee would manufacture a disagreement — leave the name out
  // (id_name becomes cannot_verify) while checksum/birth-date checks still run.
  const idName = idNameRaw && namesAgree(idNameRaw, form?.values.payee_name) === false && namesAgree(idNameRaw, form?.values.deceased_name ?? dc?.values.deceased_name) === true
    ? undefined
    : idNameRaw;
  return {
    claim: {
      insured_name: form?.values.deceased_name ?? dc?.values.deceased_name,
      date_of_death: form?.values.date_of_death ?? dc?.values.date_of_death,
      submitted_at: form?.values.signature_date,
      payee_name: form?.values.payee_name,
      payee_id: form?.values.claimant_id_number ?? form?.values.id_number,
      payee_gender: form?.values.gender,
      bank_account: form?.values.bank_account?.replace(/\D/g, '') || undefined,
    },
    statement: st ? {
      account_holder: st.values.account_holder,
      account_number: st.values.account_number,
      period_start: periodDates[0] ? parseDocumentDate(periodDates[0]) ?? undefined : undefined,
      period_end: periodDates[1] ? parseDocumentDate(periodDates[1]) ?? undefined : undefined,
      opening_balance: parseRandValue(st.values.opening_balance),
      closing_balance: parseRandValue(st.values.closing_balance),
      lines: st.transactions,
    } : undefined,
    id_document: idDoc ? { id_number: idDoc.values.id_number, name: idName, gender: idDoc.values.gender, birth_date: idDoc.values.date_of_birth } : undefined,
    death_certificate: dc ? { name: dc.values.deceased_name, date_of_death: dc.values.date_of_death, issued: dc.values.date_of_issue } : undefined,
  };
}

/** Run the existing pack checks plus within-document and invoice-vs-claim money checks over extracted documents. */
export function assessExtractedDocuments(docs: Array<{ label: string; doc: ExtractedDocument }>) {
  const findings: DocumentFinding[] = [];
  for (const { label, doc } of docs) findings.push(...extractionFindings(doc, label));
  const form = docs.find((d) => d.doc.type === 'claim_form')?.doc;
  const invoice = docs.find((d) => d.doc.type === 'invoice')?.doc;
  const claimed = parseRandValue(form?.values.amount_claimed);
  const invoiced = parseRandValue(invoice?.values.total);
  if (claimed !== null && invoiced !== null && Math.abs(claimed - invoiced) > 0.005) {
    findings.push({
      finding_id: fid(), kind: 'balance_math_mismatch', severity: 'review', evidence_class: 'verified_fact',
      summary: `The amount claimed (R${claimed.toFixed(2)}) differs from the funeral invoice total (R${invoiced.toFixed(2)}), an inconsistency to review.`,
      details: { claimed, invoice_total: invoiced },
      innocent_explanations: ['The claim may include costs the parlour invoice does not cover, or the invoice may have been re-issued.'],
      next_human_step: REVIEW,
    });
  }
  return { pack: checkPack(packFactsFromExtracted(docs.map((d) => d.doc))), findings };
}

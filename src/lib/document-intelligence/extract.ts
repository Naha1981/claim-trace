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

export type RecognisedDocumentType =
  | 'death_certificate' | 'id_document' | 'bank_statement' | 'invoice' | 'claim_form'
  | 'beneficiary_nomination' | 'medical_certificate' | 'burial_order' | 'third_party_payment_declaration'
  | 'saps_report' | 'postmortem_report' | 'policy_schedule' | 'physician_statement' | 'employer_details'
  | 'birth_certificate' | 'student_proof' | 'marriage_certificate' | 'divorce_decree'
  | 'letters_of_executorship' | 'will' | 'trust_deed' | 'deed_of_cession' | 'proof_of_residence'
  | 'unknown';

export interface ExtractedDocument {
  type: RecognisedDocumentType;
  /** Canonical field name -> raw extracted text (dates normalised to ISO when recognised). */
  values: Record<string, string>;
  /** Bank statement transaction lines, when the layout could be read. */
  transactions: StatementLine[];
  /** Invoice line-item amounts in rand, when read (excludes the total line). */
  invoiceLineAmounts: number[];
  /** Fields whose label was found but whose value could not be read (the text
   * beside the label was another label, or not a date/amount where one was
   * required). Omitted from `values`; surfaced as info findings so the reader
   * says plainly what it could not read instead of inventing a value. */
  unreadLabels?: string[];
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** Full month names and their common abbreviations ("Nov", "Sept") both resolve. */
function monthNumber(name: string): number | undefined {
  const n = name.toLowerCase().replace(/[^a-z]/g, '');
  if (MONTHS[n]) return MONTHS[n];
  if (n.length >= 3) {
    const hit = Object.entries(MONTHS).find(([full]) => full.startsWith(n));
    if (hit) return hit[1];
  }
  return undefined;
}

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
  const dayFirst = s.match(/^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})/);
  if (dayFirst) {
    const month = monthNumber(dayFirst[2]);
    if (month) return real(Number(dayFirst[3]), month, Number(dayFirst[1]));
  }
  const monthFirst = s.match(/^[A-Za-z]+\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (monthFirst) {
    const month = monthNumber(s.match(/[A-Za-z]+/)?.[0] ?? '');
    if (month) return real(Number(monthFirst[2]), month, Number(monthFirst[1]));
  }
  return null;
}

/** "R4 812.44" / "R180 000" / "1 234,56" -> rand number, or null when not a plain amount. */
export function parseRandValue(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  let s = raw.trim().replace(/^R\s*/i, '');
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }
  s = s.replace(/^R\s*/i, '');
  if (/^-/.test(s)) { negative = true; s = s.slice(1); }
  // SA statements mark direction in words: "33 250,00 CR" (credit) / "12 400,00 DR".
  s = s.replace(/\s*(CR|DR)\s*$/i, (_m, dir: string) => { if (/DR/i.test(dir)) negative = true; return ''; });
  if (/^DR\s+/i.test(s)) { negative = true; s = s.replace(/^DR\s+/i, ''); }
  else s = s.replace(/^CR\s+/i, '');
  s = s.replace(/\s/g, '');
  if (/,\d{2}$/.test(s) && !/\.\d{2}$/.test(s)) s = s.replace(/,(\d{2})$/, '.$1');
  s = s.replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const value = Number(s);
  return negative ? -value : value;
}

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();

const TITLE_PHRASES: Record<Exclude<RecognisedDocumentType, 'unknown'>, string[]> = {
  death_certificate: ['death certificate', 'certificate of death', 'notification of death', 'death registration'],
  id_document: ['smart id', 'identity document', 'id card'],
  bank_statement: ['bank statement', 'statement of account'],
  invoice: ['invoice'],
  claim_form: ['claim form', 'funeral claim'],
  beneficiary_nomination: ['beneficiary nomination', 'nomination and amendment', 'amendment history'],
  medical_certificate: ['medical certificate of cause of death', 'medical certificate'],
  burial_order: ['burial order'],
  third_party_payment_declaration: ['third-party payment declaration', 'third party payment declaration', 'payment declaration'],
  saps_report: ['saps accident report', 'accident report', 'saps report'],
  postmortem_report: ['post-mortem', 'postmortem', 'forensic pathology'],
  policy_schedule: ['policy schedule', 'schedule of benefits'],
  physician_statement: ['attending physician statement', 'physician statement', 'attending physician'],
  employer_details: ['employer details', 'payslip', 'pay slip'],
  birth_certificate: ['birth certificate', 'unabridged birth'],
  student_proof: ['student registration', 'disability proof', 'registration proof'],
  marriage_certificate: ['marriage certificate', 'customary marriage'],
  divorce_decree: ['divorce decree', 'decree of divorce', 'divorce order'],
  letters_of_executorship: ['letters of executorship', 'executorship'],
  will: ['last will and testament', 'will and testament'],
  trust_deed: ['trust deed', 'letters of authority'],
  deed_of_cession: ['deed of cession'],
  proof_of_residence: ['proof of residence', 'proof of address'],
};

/** Titles that settle the type on their own in the first lines: these
 * documents routinely mention the type they were previously mistaken for
 * (a burial order references the death certificate; a payment declaration
 * carries an invoice reference), so keyword scoring alone misnames them. */
const EARLY_TITLE_TYPES: Array<{ type: Exclude<RecognisedDocumentType, 'unknown'>; phrases: string[] }> = [
  { type: 'burial_order', phrases: ['burial order'] },
  { type: 'third_party_payment_declaration', phrases: ['payment declaration'] },
  { type: 'beneficiary_nomination', phrases: ['beneficiary nomination'] },
];

/** Keyword scoring over the whole text. A document is named only on positive evidence. */
export function recogniseDocumentType(text: string): RecognisedDocumentType {
  const t = norm(text);
  const has = (needle: string) => t.includes(needle);
  const score: Record<Exclude<RecognisedDocumentType, 'unknown'>, number> = {
    death_certificate:
      (has('death certificate') || has('certificate of death') ? 3 : 0) + (has('bi-1663') || has('bi-1680') || has('dha-1663') || has('dha-1680') ? 3 : 0)
      + (has('notification of death') ? 2 : 0) + (has('registration of death') || has('death registration') ? 2 : 0) + (has('date of death') ? 1 : 0),
    id_document:
      (has('smart id') ? 3 : 0) + (has('identity document') || has('id card') ? 2 : 0)
      + (has('surname') && has('date of birth') ? 2 : 0),
    bank_statement:
      (has('bank statement') ? 3 : 0) + (has('statement of account') ? 2 : 0) + (has('account holder') ? 2 : 0) + (has('opening balance') ? 2 : 0) + (has('closing balance') ? 2 : 0),
    invoice:
      (has('funeral invoice') ? 3 : 0) + (has('invoice total') ? 2 : 0) + (has('invoice') ? 2 : 0),
    claim_form:
      (has('claim form') ? 3 : 0) + (has('funeral claim') ? 2 : 0) + (has('tr4716') ? 2 : 0) + (has('amount claimed') ? 1 : 0) + (has('payout bank account') ? 1 : 0),
    beneficiary_nomination:
      (has('beneficiary nomination') ? 3 : 0) + (has('amendment history') ? 2 : 0) + (has('nominated beneficiary') || has('new beneficiary') ? 2 : 0) + (has('beneficiary') && has('policy number') ? 1 : 0),
    medical_certificate:
      (has('medical certificate') ? 3 : 0) + (has('cause of death') ? 1 : 0) + (has('certifying practitioner') || has('medical practitioner') ? 1 : 0),
    burial_order:
      (has('burial order') ? 3 : 0) + (has('order for burial') ? 2 : 0) + (has('cemetery') ? 1 : 0),
    third_party_payment_declaration:
      (has('payment declaration') ? 3 : 0) + (has('declarant') ? 2 : 0) + (has('third-party') || has('third party') ? 1 : 0),
    saps_report:
      (has('saps') ? 2 : 0) + (has('cas number') || has('cas no') ? 2 : 0) + (has('accident report') ? 2 : 0) + (has('investigating officer') ? 1 : 0),
    postmortem_report:
      (has('post-mortem') || has('postmortem') ? 3 : 0) + (has('manner of death') ? 2 : 0) + (has('forensic') ? 1 : 0),
    policy_schedule:
      (has('policy schedule') ? 3 : 0) + (has('sum assured') ? 2 : 0) + (has('inception date') ? 1 : 0),
    physician_statement:
      (has('attending physician') ? 3 : 0) + (has('physician statement') ? 3 : 0) + (has('diagnosis') ? 1 : 0) + (has('application date') ? 1 : 0),
    employer_details:
      (has('payslip') || has('pay slip') ? 3 : 0) + (has('employer') && has('employee number') ? 2 : 0) + (has('gross') && has('deductions') ? 2 : 0),
    birth_certificate:
      (has('birth certificate') ? 3 : 0) + (has('unabridged') ? 2 : 0) + (has('registering office') ? 1 : 0),
    student_proof:
      (has('student registration') ? 3 : 0) + (has('disability proof') || has('registration proof') ? 2 : 0) + (has('registrar') ? 1 : 0) + (has('accreditation') ? 1 : 0),
    marriage_certificate:
      (has('marriage certificate') ? 3 : 0) + (has('customary marriage') ? 2 : 0) + (has('spouse') ? 1 : 0),
    divorce_decree:
      (has('decree of divorce') ? 3 : 0) + (has('divorce decree') || has('divorce order') ? 3 : 0) + (has('case number') && has('court') ? 1 : 0),
    letters_of_executorship:
      (has('letters of executorship') ? 3 : 0) + (has('executor') ? 1 : 0) + (has('master') && has('estate') ? 1 : 0),
    will:
      (has('last will') || has('will and testament') ? 3 : 0) + (has('testator') ? 2 : 0) + (has('witness') ? 1 : 0),
    trust_deed:
      (has('trust deed') ? 3 : 0) + (has('letters of authority') ? 2 : 0) + (has('trustee') ? 1 : 0),
    deed_of_cession:
      (has('deed of cession') ? 3 : 0) + (has('cession') ? 2 : 0) + (has('lender') ? 1 : 0),
    proof_of_residence:
      (has('proof of residence') ? 3 : 0) + (has('guardianship') ? 1 : 0) + (has('consent') && has('cell') ? 1 : 0),
  };
  // A claim form's checklist mentions death certificates and BI forms, which
  // would outscore the form itself. The document's own title (first lines)
  // is weighted, and exact ties go to the type named earliest in the text.
  const head = norm(text.split(/\r?\n/).slice(0, 3).join(' '));
  for (const early of EARLY_TITLE_TYPES) {
    if (early.phrases.some((p) => head.includes(p))) return early.type;
  }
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
    nationality: ['nationality'],
    marital_status: ['marital status'],
  },
  bank_statement: {
    account_holder: ['account holder', 'account name'],
    account_number: ['account number'],
    account_type: ['account type'],
    opening_balance: ['opening balance', 'balance brought forward', 'brought forward', 'opening bal', 'b/fwd'],
    closing_balance: ['closing balance', 'carried forward', 'balance carried forward', 'closing bal', 'c/fwd', 'final balance'],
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
    deceased_name: ['insured (deceased)', 'insured', 'deceased', 'full names'],
    id_number: ['id number (as written on form)', 'id number'],
    claimant_id_number: ['claimant id number'],
    date_of_birth: ['date of birth'],
    date_of_death: ['date of death'],
    cause_of_death: ['cause of death'],
    payee_name: ['payee', 'beneficiary', 'claimant'],
    bank_account: ['payout bank account', 'bank account'],
    amount_claimed: ['amount claimed', 'claim amount'],
    signature_date: ['signature date', 'date signed', 'signed', 'date'],
    nationality: ['nationality'],
    marital_status: ['marital status'],
  },
  beneficiary_nomination: {
    beneficiary_name: ['beneficiary full names', 'new beneficiary', 'nominated beneficiary', 'beneficiary name', 'beneficiary'],
    previous_beneficiary: ['previous beneficiary', 'former beneficiary'],
    date_of_change: ['date of change', 'date of amendment', 'amendment date', 'effective date'],
    nomination_date: ['date of nomination', 'nomination date'],
    channel: ['nomination channel', 'channel', 'method of nomination'],
    policy_number: ['policy number', 'policy no'],
  },
  medical_certificate: {
    deceased_name: ['deceased full names', 'name of deceased', 'deceased', 'patient name', 'patient'],
    date_of_death: ['date of death'],
    place_of_death: ['place of death'],
    cause_of_death: ['cause of death', 'underlying cause', 'immediate cause'],
    certifier: ['certifying practitioner', 'medical practitioner', 'certified by', 'doctor', 'physician'],
    registration_number: ['registration number', 'mp number', 'practice number', 'hpcsa number'],
    date_of_certification: ['date of certification', 'date certified', 'certification date'],
  },
  burial_order: {
    deceased_name: ['deceased full names', 'name of deceased', 'deceased'],
    id_number: ['id number'],
    date_of_death: ['date of death'],
    burial_date: ['date of burial', 'burial date'],
    cemetery: ['cemetery', 'place of burial', 'burial place'],
    order_number: ['burial order number', 'order number', 'order no'],
    issuing_authority: ['issuing authority', 'issued by'],
  },
  third_party_payment_declaration: {
    declarant: ['name of declarant', 'declarant', 'declared by'],
    payer: ['third party', 'payer', 'paid by'],
    reference: ['payment reference', 'reference'],
    amount: ['authorised amount', 'authorized amount', 'amount authorised', 'amount authorized', 'amount paid', 'payment amount', 'amount'],
    policy_number: ['policy number', 'policy no'],
    beneficiary_name: ['paid to', 'beneficiary name', 'name of beneficiary', 'new beneficiary', 'nominated beneficiary', 'beneficiary', 'payee name', 'name of payee', 'payee'],
    payee_account_number: ['payee account number', 'payee account no', 'payee account'],
    bank_name: ['payee bank', 'bank name', 'name of bank'],
    declaration_date: ['date of declaration', 'declaration date', 'date'],
  },
  saps_report: {
    cas_number: ['cas number', 'cas no', 'cas ref', 'docket number', 'docket no'],
    accident_date: ['date of accident', 'accident date', 'date of incident', 'incident date'],
    place: ['place of accident', 'place of incident', 'place'],
    investigating_officer: ['investigating officer', 'officer in charge', 'reported by'],
    deceased_name: ['deceased full names', 'deceased'],
    description: ['description', 'circumstances'],
  },
  postmortem_report: {
    deceased_name: ['deceased full names', 'deceased', 'subject'],
    postmortem_date: ['date of post-mortem', 'post-mortem date', 'date of postmortem', 'examination date'],
    cas_number: ['cas number', 'cas no'],
    manner_of_death: ['manner of death', 'manner'],
    cause_of_death: ['cause of death'],
    findings: ['post-mortem findings', 'examination findings', 'findings'],
  },
  policy_schedule: {
    policy_number: ['policy number', 'policy no'],
    policyholder: ['policyholder', 'policy holder', 'main member', 'insured member'],
    inception_date: ['inception date', 'commencement date', 'start date', 'effective date'],
    sum_assured: ['sum assured', 'sum insured', 'cover amount', 'benefit amount'],
    premium: ['monthly premium', 'premium'],
    waiting_period: ['waiting period'],
    lapse_date: ['lapse date', 'date of lapse'],
    reinstatement_date: ['reinstatement date', 'date of reinstatement'],
    policy_status: ['policy status', 'status'],
    premium_arrears: ['premium arrears', 'premiums in arrears', 'arrears'],
    sum_assured_increase_date: ['sum assured increase date', 'date of sum assured increase', 'increase date'],
    previous_sum_assured: ['previous sum assured', 'former sum assured'],
  },
  physician_statement: {
    applicant_name: ['applicant name', 'name of applicant', 'patient name', 'applicant'],
    diagnosis: ['diagnosis', 'diagnoses', 'condition'],
    diagnosis_date: ['date of diagnosis', 'diagnosis date'],
    application_date: ['application date', 'date of application'],
    medical_history: ['medical history', 'previous illness', 'disclosure'],
    certifier: ['attending physician', 'physician', 'doctor'],
  },
  employer_details: {
    employer_name: ['name of employer', 'employer name', 'employer'],
    employee_number: ['employee number', 'payroll number', 'staff number'],
    employee_name: ['name of employee', 'employee name', 'employee'],
    gross_pay: ['gross pay', 'gross earnings', 'total earnings', 'gross'],
    deductions: ['total deductions', 'deductions'],
    net_pay: ['net pay', 'take-home pay', 'net earnings', 'net'],
    contact_domain: ['email domain', 'contact domain', 'email'],
  },
  birth_certificate: {
    child_name: ['full names of child', 'name of child', 'child full names', 'child'],
    child_id_number: ['child id number', 'id number of child'],
    father_name: ['full names of father', 'name of father', 'father'],
    father_id_number: ['father id number', 'id number of father'],
    mother_name: ['full names of mother', 'name of mother', 'mother'],
    mother_id_number: ['mother id number', 'id number of mother'],
    date_of_birth: ['date of birth'],
    registration_date: ['date of registration', 'registration date', 'registered on'],
    registering_office: ['registering office', 'office of registration', 'registration office'],
  },
  student_proof: {
    institution: ['institution name', 'tertiary institution', 'institution', 'university', 'college'],
    student_name: ['student name', 'full names of student', 'student'],
    registration_date: ['date of registration', 'registration date'],
    letter_date: ['letter date', 'date'],
    registrar_contact: ['registrar contact', 'registrar', 'contact person'],
    accreditation: ['accredited by', 'accreditation'],
  },
  marriage_certificate: {
    spouse1_name: ['full names of spouse 1', 'first spouse', 'spouse 1', 'husband', 'groom'],
    spouse1_id_number: ['spouse 1 id number', 'husband id number', 'id number of spouse 1'],
    spouse2_name: ['full names of spouse 2', 'second spouse', 'spouse 2', 'wife', 'bride'],
    spouse2_id_number: ['spouse 2 id number', 'wife id number', 'id number of spouse 2'],
    marriage_date: ['date of marriage', 'marriage date'],
    marriage_place: ['place of marriage', 'married at', 'place'],
    affidavit_date: ['date of affidavit', 'affidavit date'],
  },
  divorce_decree: {
    case_number: ['case number', 'case no', 'court case number'],
    court: ['court name', 'court'],
    order_date: ['date of decree', 'decree date', 'date of order', 'order date'],
    party1_name: ['plaintiff', 'applicant', 'first party'],
    party1_id_number: ['plaintiff id number', 'applicant id number'],
    party2_name: ['defendant', 'respondent', 'second party'],
    party2_id_number: ['defendant id number', 'respondent id number'],
  },
  letters_of_executorship: {
    masters_office: ["master's office", 'masters office', 'office of the master', 'master of the high court'],
    appointment_date: ['date of appointment', 'appointment date'],
    executor_name: ['appointed executor', 'executor name', 'executor'],
    estate_account: ['estate account number', 'estate account', 'estate number', 'estate file number'],
    deceased_name: ['deceased full names', 'name of deceased', 'deceased'],
  },
  will: {
    testator_name: ['name of testator', 'testator', 'i the undersigned'],
    signature_date: ['date signed', 'date of signing', 'signed at', 'date'],
    witness1_name: ['first witness', 'witness 1'],
    witness2_name: ['second witness', 'witness 2'],
    beneficiaries: ['beneficiaries', 'beneficiary'],
    policy_proceeds_clause: ['policy proceeds', 'insurance proceeds', 'proceeds of the policy'],
  },
  trust_deed: {
    trust_name: ['name of trust', 'trust name'],
    trustee_names: ['first trustee', 'trustees', 'trustee'],
    appointment_date: ['date of appointment', 'appointment date'],
    resignation_date: ['date of resignation', 'resignation date'],
    trust_account: ['trust bank account', 'trust account number', 'trust account'],
  },
  deed_of_cession: {
    lender_name: ['name of lender', 'lender', 'cessionary'],
    cession_date: ['date of cession', 'cession date', 'date'],
    settlement_amount: ['settlement amount', 'release amount', 'settlement sum'],
    release_letter: ['release letter', 'letter of release'],
  },
  proof_of_residence: {
    address: ['residential address', 'residence address', 'address'],
    consent_signatory: ['consent signatory', 'signed by', 'consent by'],
    cell_number: ['cell number', 'cellphone number', 'cellphone', 'contact number'],
    guardianship_evidence: ['guardianship evidence', 'guardianship', 'guardian'],
  },
};

const DATE_KEYS = new Set([
  'date_of_birth', 'date_of_death', 'date_of_issue', 'service_date', 'signature_date',
  'date_of_change', 'nomination_date', 'date_of_certification', 'burial_date', 'declaration_date',
  'accident_date', 'postmortem_date', 'inception_date', 'lapse_date', 'reinstatement_date',
  'diagnosis_date', 'application_date', 'registration_date', 'letter_date', 'marriage_date',
  'affidavit_date', 'order_date', 'appointment_date', 'resignation_date', 'cession_date',
  'sum_assured_increase_date',
]);
const MONEY_KEYS = new Set([
  'opening_balance', 'closing_balance', 'total', 'amount_claimed',
  'sum_assured', 'premium', 'gross_pay', 'deductions', 'net_pay', 'settlement_amount', 'amount',
  'premium_arrears', 'previous_sum_assured',
]);

// Every label phrase any extractor looks for, plus the usual neighbours on
// two-column forms. A candidate value that is itself one of these strings is
// never a value: on a two-column layout the text after a label in reading
// order is routinely the NEXT label, and accepting it silently corrupts
// every downstream check (id_number "Date of birth", payee "Cause of death").
const EXTRA_KNOWN_LABELS = [
  'sex', 'age', 'marital status', 'nationality', 'country of birth', 'country of residence',
  'occupation', 'title', 'initials', 'relationship', 'code', 'branch name', 'branch code',
  'reference', 'date',
  'name of bank', 'name of account holder', 'payable to', 'account type', 'signature',
  'postal code', 'contact number', 'cell number', 'telephone number', 'employer',
  'payee account', 'payee account number', 'payee account no', 'payee bank',
  'authorised amount', 'authorized amount', 'amount authorised', 'amount authorized',
  'bank name', 'passport number', 'visa number', 'date of expiry', 'expiry date', 'place of issue',
];
export const KNOWN_LABELS: string[] = [...new Set([
  ...Object.values(LABELS).flatMap((m) => Object.values(m).flat()),
  ...EXTRA_KNOWN_LABELS,
])].sort((a, b) => b.length - a.length);

/** True when the candidate text is (or starts with) a known form label rather than a value. */
export function isKnownLabelText(candidate: string): boolean {
  const n = norm(candidate).replace(/:$/, '');
  return KNOWN_LABELS.some((l) => n === l || n.startsWith(`${l} `) || n.startsWith(`${l}:`));
}

const escRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LABEL_BOUNDARY_RES = KNOWN_LABELS.map((l) => new RegExp(`\\s+${escRe(l)}(?=[\\s:\\-]|$)`, 'i'));
/** Lines that are titles, not data rows: short lines containing a document
 * title phrase ("Beneficiary Nomination and Amendment History", "Funeral
 * Invoice & Registration"). Labels matched inside them produce title
 * fragments as values, so label searches skip these lines entirely. */
const TITLE_PHRASE_SET = new Set(Object.values(TITLE_PHRASES).flat());
const isTitleLine = (line: string): boolean => {
  const n = norm(line);
  if (!n || n.split(' ').length > 8 || /\d/.test(n)) return false;
  for (const phrase of TITLE_PHRASE_SET) if (n.includes(phrase)) return true;
  return false;
};

/** Cells of a reading line: runs separated by tabs, pipes or 2+ spaces (the
 * column joins the PDF reader emits). A label counts only at the start of a
 * cell — the first cell of a row, or a later column cell — never as a
 * substring inside a cell of running prose. */
const cellsOf = (line: string): string[] => line.split(/\t|\||\s{2,}/).map((c) => c.trim()).filter((c) => c.length > 0);
const cellStartsWith = (cellNorm: string, label: string): boolean =>
  cellNorm === label || cellNorm.startsWith(`${label} `) || cellNorm.startsWith(`${label}:`) || cellNorm.startsWith(`${label}-`);
const startsWithKnownLabel = (text: string): boolean => {
  const first = cellsOf(text)[0];
  if (!first) return false;
  const n = norm(first);
  return KNOWN_LABELS.some((l) => cellStartsWith(n, l));
};

/** A heading groups the fields under it; it is never a label or a value:
 * section-letter lines ("A. Policyholder / claimant / beneficiary"), or a
 * short line with a spaced slash between words and no value beside it. */
const isHeadingLine = (line: string): boolean => {
  const t = line.trim();
  if (!t) return false;
  if (/^[A-Z]\.\s+/.test(t)) return true;
  const words = t.split(/\s+/).length;
  return words <= 9 && /\s\/\s/.test(t) && !/\d/.test(t);
};

/** Section heading for splitting multi-part documents (passport + visa +
 * death certificate pages in one file): a section letter, a title-phrase
 * line, or a short line followed by label rows. */
function isSectionHeading(line: string, nextLine: string | undefined): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/^[A-Z]\.\s+/.test(t)) return true;
  const words = t.split(/\s+/).length;
  if (words > 8) return false;
  const n = norm(t);
  for (const phrase of TITLE_PHRASE_SET) if (n.includes(phrase)) return true;
  return words <= 3 && nextLine !== undefined && startsWithKnownLabel(nextLine);
}

const PART_KEYWORDS: Array<{ part: string; re: RegExp }> = [
  { part: 'passport', re: /\bpassport\b/i },
  { part: 'visa', re: /\bvisa\b/i },
  { part: 'death certificate', re: /death certificate|certificate of death|notification of death|bi-1663|bi-1680|dha-1663|dha-1680/i },
  { part: 'claim form', re: /\bclaim form\b/i },
  { part: 'bank statement', re: /bank statement|statement of account/i },
  { part: 'identity document', re: /identity document|smart id|id card/i },
  { part: 'invoice', re: /\binvoice\b/i },
  { part: 'medical certificate', re: /medical certificate/i },
];
/** A short line naming a document part ("Passport", "Visa") starts that part
 * of a multi-part file. A label row ("Passport number …") never does. */
const partOfHeading = (line: string): string | null => {
  const t = line.trim();
  if (!t || t.split(/\s+/).length > 6 || /\d/.test(t) || startsWithKnownLabel(t)) return null;
  for (const part of PART_KEYWORDS) if (part.re.test(t)) return part.part;
  return null;
};
const OWN_PART_OF_TYPE: Partial<Record<RecognisedDocumentType, string>> = {
  death_certificate: 'death certificate',
  medical_certificate: 'medical certificate',
  claim_form: 'claim form',
  bank_statement: 'bank statement',
  id_document: 'identity document',
  invoice: 'invoice',
};

/**
 * A value ends where the next known label begins — never take text across a
 * label boundary. ("Radebe Names Themba Elias" -> surname "Radebe";
 * "M Nationality RSA" -> gender "M"; "…Pretoria, Cause of death Natural
 * causes" -> place of death "…Pretoria".)
 */
export function trimAtNextLabel(rest: string, ownLabels?: string[] | string): string {
  const own = new Set(Array.isArray(ownLabels) ? ownLabels : ownLabels ? [ownLabels] : []);
  let cut = rest.length;
  KNOWN_LABELS.forEach((l, i) => {
    if (own.has(l)) return;
    const m = LABEL_BOUNDARY_RES[i].exec(rest);
    if (m && m.index > 0 && m.index < cut) cut = m.index;
  });
  return rest.slice(0, cut).replace(/[\s:,;-]+$/, '').trim();
}

/**
 * The value for a label, bound to its label position. A label counts only
 * at the start of a row cell (first cell of a row, or the start of a later
 * column on the same baseline) — never inside running prose, a heading, a
 * title line, or as the tail of a longer label. The value is the rest of
 * that cell plus following cells on the row, trimmed where the next known
 * label begins and never continued across a label boundary. A value may
 * wrap onto one following line inside its own cell; that wrapped line is
 * kept only when it does not itself start with a label/heading and the
 * combined text still validates. A label standing alone takes its value
 * from the next line only when that line does not start with a known
 * label — never the next label's first word. Anything else is `unread`.
 */
function valueAfterLabel(lines: string[], labels: string[], validate?: (v: string) => boolean, acceptLine?: (i: number) => boolean): { value?: string; unread?: boolean } {
  let unread = false;
  type Judge = { ok: true; value: string } | { ok: false; reason: 'empty' | 'label' | 'invalid' };
  const stripAnnotations = (v: string): string =>
    v.replace(/\s*\[(?:synthetic|fictional)[^\]]*\]\s*$/i, '')
      .replace(/\s*\[(?:synthetic|fictional)[^\]]*$/i, '')
      .replace(/\s*\((?:synthetic|fictional)(?:[^)]*)\)\s*$/i, '').trim();
  const judge = (candidate: string, ownLabels?: string[] | string): Judge => {
    const trimmed = stripAnnotations(trimAtNextLabel(candidate, ownLabels));
    if (!trimmed) return { ok: false, reason: 'empty' };
    if (isKnownLabelText(trimmed)) return { ok: false, reason: 'label' };
    if (validate && !validate(trimmed)) return { ok: false, reason: 'invalid' };
    return { ok: true, value: trimmed };
  };
  const isBanner = (l: string): boolean =>
    isTitleLine(l) || isHeadingLine(l) || (/synthetic|fictional/i.test(l) && !startsWithKnownLabel(l));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isBanner(line)) continue;
    if (acceptLine && !acceptLine(i)) continue;
    const cells = cellsOf(line);
    // The occurrence on this row: first cell starting with one of our labels
    // (longest label within that cell). Cells starting with a LONGER known
    // label belong to that other field ("Employee number" is not "Employee").
    let hit: { cell: number; label: string; atEnd: boolean } | undefined;
    for (let j = 0; j < cells.length && !hit; j++) {
      const cellNorm = norm(cells[j]);
      let matched: string | undefined;
      for (const label of labels) {
        if (!cellStartsWith(cellNorm, label)) continue;
        if (KNOWN_LABELS.some((l) => l.length > label.length && l.startsWith(`${label} `) && cellStartsWith(cellNorm, l))) continue;
        if (!matched || label.length > matched.length) matched = label;
      }
      if (matched) { hit = { cell: j, label: matched, atEnd: false }; break; }
      // A label glued at the END of a cell, its value in the next cell
      // ("…, Pretoria, Cause of death" | "Natural causes"): a label
      // position with the value beside it. Mid-cell mentions are not.
      let endMatched: string | undefined;
      for (const label of labels) {
        if (cellNorm === label || cellNorm.endsWith(` ${label}`) || cellNorm.endsWith(`${label}:`)) {
          // "Previous beneficiary" is that field's label, not "beneficiary".
          if (KNOWN_LABELS.some((l) => l.length > label.length && l.endsWith(` ${label}`) && /^(previous|former|old) /.test(l) && cellNorm.endsWith(l))) continue;
          if (!endMatched || label.length > endMatched.length) endMatched = label;
        }
      }
      if (endMatched) hit = { cell: j, label: endMatched, atEnd: true };
    }
    if (!hit) continue;
    const remainder = hit.atEnd ? '' : cells[hit.cell].slice(hit.label.length).replace(/^[\s:\-]+/, '').trim();
    const sameRow = [remainder, ...cells.slice(hit.cell + 1)].filter((c) => c.length > 0);
    if (sameRow.length) {
      const judged = judge(sameRow.join(' '), labels);
      if (!judged.ok) { unread = true; continue; }
      let value = judged.value;
      // A bracketed qualifier is not the value: "Cause of death (medical
      // practitioner)" with the answer on the next line takes the next
      // line, never the qualifier.
      const paren = value.match(/^\(([^)]*)\)\s*[:.\-]?\s*(.*)$/);
      if (paren && !/\d/.test(paren[1])) {
        if (paren[2].trim()) {
          const stripped = judge(paren[2].trim(), labels);
          if (stripped.ok) value = stripped.value; else { unread = true; continue; }
        } else {
          const nextLine = lines[i + 1]?.trim();
          const alone = nextLine && !isBanner(nextLine) && !startsWithKnownLabel(nextLine) ? judge(nextLine, labels) : undefined;
          if (alone?.ok) return { value: alone.value };
          unread = true;
          continue;
        }
      }
      // One wrapped continuation line inside the same cell, kept only when
      // it is not itself a label/heading row and the combined value still
      // validates (so a following field row is never swallowed).
      const next = lines[i + 1];
      if (next && next.trim() && (!acceptLine || acceptLine(i + 1)) && next.trim().split(/\s+/).length <= 6 && !isBanner(next) && !startsWithKnownLabel(next)) {
        const combined = judge(`${value} ${next.trim()}`, labels);
        if (combined.ok) value = combined.value;
      }
      return { value };
    }
    // Label stands alone in the last cell: value may be on the next line,
    // unless that line starts with a known label (it is the next field).
    const next = lines[i + 1]?.trim();
    if (next && (!acceptLine || acceptLine(i + 1)) && !isBanner(next) && !startsWithKnownLabel(next)) {
      const judged = judge(next, labels);
      if (judged.ok) return { value: judged.value };
    }
    unread = true;
  }
  return unread ? { unread: true } : {};
}

/** Money tokens in a single-spaced line, re-joining space-separated thousands ("1 500,00"). */
function moneyTokens(tokens: string[]): Array<{ index: number; text: string; value: number }> {
  const out: Array<{ index: number; text: string; value: number }> = [];
  for (let i = 0; i < tokens.length; i++) {
    const joined = /^\d{1,3}$/.test(tokens[i]) && tokens[i + 1] && /^\d{3}([.,]\d{2})?$/.test(tokens[i + 1])
      ? `${tokens[i]}${tokens[i + 1]}` : null;
    const text = joined ?? tokens[i];
    const value = parseRandValue(text);
    if (value !== null) { out.push({ index: i, text, value }); if (joined) i++; }
  }
  return out;
}

function parseStatementTransactions(lines: string[], openingBalance: number | null = null): StatementLine[] {
  // Debit/credit column order from the header row, when the statement splits
  // direction into two columns ("Debit | Credit | Balance" is the common SA
  // order; some banks reverse it). Without a header, a lone amount column is
  // signed by its own "-" / parentheses.
  let debitFirst: boolean | null = null;
  let debitCol = -1, creditCol = -1, balanceCol = -1;
  for (const raw of lines) {
    const lower = raw.toLowerCase();
    const d = lower.indexOf('debit');
    const c = lower.indexOf('credit');
    if (d >= 0 && c >= 0) { debitFirst = d < c; break; }
  }
  const hasDebitCredit = debitFirst !== null;
  // Header cell positions, when the layout preserves columns (tabs/pipes or
  // blank cells kept): direction then comes from the COLUMN a value sits in,
  // never from compacting the money tokens together (a blank credit cell
  // would otherwise promote the printed balance into the credit column).
  for (const raw of lines) {
    const hc = raw.split(/\t|\||\s{2,}/).map((c) => c.trim());
    const di = hc.findIndex((c) => /^debit/i.test(c));
    const ci = hc.findIndex((c) => /^credit/i.test(c));
    if (di >= 0 && ci >= 0) { debitCol = di; creditCol = ci; balanceCol = hc.findIndex((c) => /balance/i.test(c)); break; }
  }
  // Single amount column whose direction is printed as a neighbouring word
  // ("3 200.00 DR", a "Debit" cell beside the amount): the word signs it.
  const adjacentSign = (amount: number, neighbours: Array<string | undefined>): number => {
    if (amount <= 0) return amount;
    for (const n of neighbours) {
      if (!n) continue;
      if (/^(dr|debit)$/i.test(n.trim())) return -amount;
      if (/^(cr|credit)$/i.test(n.trim())) return amount;
    }
    return amount;
  };
  const explicitSign = (text: string): boolean => /^-|^-|\(|\bDR\b/.test(text.trim()) || text.trim().startsWith('(');
  type Row = StatementLine & { ambiguous?: boolean };
  const out: Row[] = [];
  for (const raw of lines) {
    const cells = raw.split(/\t|\||\s{2,}/).map((c) => c.trim());
    const dateIdx = cells.findIndex((c) => c !== '' && parseDocumentDate(c) !== null);
    if (dateIdx >= 0) {
      const rest = cells.slice(dateIdx + 1);
      const parsed = rest.map((c) => (c === '' ? null : parseRandValue(c)));
      const moneyIdxs = parsed.map((v, i) => (v !== null ? i : -1)).filter((i) => i >= 0);
      if (moneyIdxs.length) {
        const first = moneyIdxs[0];
        const lastMoney = moneyIdxs[moneyIdxs.length - 1];
        let amount: number;
        let ambiguous = false;
        let balance: number | null = null;
        let spanStart = first;
        const moneyVals = moneyIdxs.map((i) => parsed[i]!);
        if (debitCol >= 0 && cells.length > Math.max(debitCol, creditCol, balanceCol)) {
          // Columns preserved (tabs/pipes/blanks): read the debit and credit
          // cells by their header positions; a blank cell is the empty side.
          const debit = parseRandValue(cells[debitCol]) ?? 0;
          const credit = parseRandValue(cells[creditCol]) ?? 0;
          amount = credit - debit;
          balance = balanceCol >= 0 ? parseRandValue(cells[balanceCol]) : parsed[lastMoney];
          spanStart = Math.min(debitCol, creditCol) - dateIdx - 1;
        } else if (hasDebitCredit && moneyVals.length >= 3) {
          // Reading order collapsed the blanks: money tokens are
          // [one side, other side-or-blank, balance] in header order.
          const debit = debitFirst ? moneyVals[moneyVals.length - 3] : moneyVals[moneyVals.length - 2];
          const credit = debitFirst ? moneyVals[moneyVals.length - 2] : moneyVals[moneyVals.length - 3];
          amount = credit - debit;
          balance = moneyVals[moneyVals.length - 1];
        } else if (moneyVals.length >= 2) {
          const amountIdx = moneyIdxs[moneyIdxs.length - 2];
          amount = adjacentSign(parsed[amountIdx] ?? 0, [rest[amountIdx - 1], rest[amountIdx + 1]]);
          balance = parsed[lastMoney];
          ambiguous = hasDebitCredit && amount === (parsed[amountIdx] ?? 0) && !explicitSign(rest[amountIdx]);
        } else {
          amount = adjacentSign(moneyVals[0], [rest[first - 1], rest[first + 1]]);
          balance = null;
          ambiguous = hasDebitCredit && amount === moneyVals[0];
        }
        const usedTexts = new Set<string>();
        for (const t of rest.slice(Math.max(0, spanStart))) if (t && parseRandValue(t) !== null) usedTexts.add(t);
        if (balance !== null) for (const t of rest) if (t && parseRandValue(t) === balance) usedTexts.add(t);
        const description = rest.filter((c) => c !== '' && !usedTexts.has(c)).join(' ').trim() || 'Transaction';
        out.push({
          date: parseDocumentDate(cells[dateIdx])!,
          description,
          amount,
          balance,
          ...(ambiguous ? { ambiguous } : {}),
        });
        continue;
      }
    }
    // Fallback for single-spaced lines (one text item per line, as many PDF
    // generators emit): tokenise. Date first (possibly "22 November 2026"),
    // then description words, then the money tokens.
    const tokens = raw.trim().split(/\s+/).filter(Boolean);
    if (tokens.length < 4) continue;
    let date: string | null = parseDocumentDate(tokens[0]);
    let consumed = 1;
    if (!date && /^\d{1,2}$/.test(tokens[0]) && monthNumber(tokens[1] ?? '') && /^\d{4}$/.test(tokens[2] ?? '')) {
      date = parseDocumentDate(`${tokens[0]} ${tokens[1]} ${tokens[2]}`);
      consumed = 3;
    }
    if (!date) continue;
    const money = moneyTokens(tokens.slice(consumed)).map((m) => ({ ...m, index: m.index + consumed }));
    if (!money.length) continue;
    let amount: number;
    let balance: number | null = null;
    let ambiguous = false;
    let amountEnd: number;
    if (hasDebitCredit && money.length >= 3) {
      const debit = debitFirst ? money[money.length - 3].value : money[money.length - 2].value;
      const credit = debitFirst ? money[money.length - 2].value : money[money.length - 3].value;
      amount = credit - debit;
      balance = money[money.length - 1].value;
      amountEnd = money[money.length - 1].index;
    } else if (money.length >= 2) {
      amount = adjacentSign(money[money.length - 2].value, [tokens[money[money.length - 2].index - 1], tokens[money[money.length - 2].index + 1]]);
      balance = money[money.length - 1].value;
      amountEnd = money[money.length - 2].index;
      ambiguous = hasDebitCredit && amount === money[money.length - 2].value && !explicitSign(tokens[money[money.length - 2].index]);
    } else {
      amount = adjacentSign(money[0].value, [tokens[money[0].index - 1], tokens[money[0].index + 1]]);
      amountEnd = money[0].index;
      ambiguous = hasDebitCredit && amount === money[0].value;
    }
    const description = tokens.slice(consumed, amountEnd).join(' ').trim() || 'Transaction';
    out.push({ date, description, amount, balance, ...(ambiguous ? { ambiguous } : {}) });
  }
  // A lone amount in a debit/credit statement carries no sign of its own
  // (the blank opposite column leaves no trace in the text). Where the
  // printed balances either side are known, the sign is arithmetic on
  // printed numbers — balance minus previous balance — not a guess. Rows
  // whose sign still cannot be derived keep their unsigned amount and the
  // running-balance check will say so.
  let prev = openingBalance;
  for (const row of out) {
    if (row.ambiguous && row.balance !== null && prev !== null) row.amount = Math.round((row.balance - prev) * 100) / 100;
    if (row.balance !== null) prev = row.balance;
    delete row.ambiguous;
  }
  return out;
}

export function extractDocument(text: string): ExtractedDocument {
  const type = recogniseDocumentType(text);
  const lines = text.split(/\r?\n/);
  const values: Record<string, string> = {};
  const unreadLabels: string[] = [];
  // Multi-part files (passport + visa + death certificate in one PDF): a
  // field binds only to its own part. Lines before the first part heading
  // are preamble and stay available; in a multi-part file a value beside a
  // label in another part is never substituted (fault: a passport issue
  // date landing in the death certificate's date-of-issue field).
  const sectionPartOfLine: Array<string | null> = [];
  {
    let current: string | null = null;
    for (let i = 0; i < lines.length; i++) {
      const part = partOfHeading(lines[i]);
      if (part !== null) current = part;
      sectionPartOfLine.push(current);
    }
  }
  const partsPresent = new Set(sectionPartOfLine.filter((x): x is string => x !== null));
  const ownPart = OWN_PART_OF_TYPE[type];
  const acceptLine = (idx: number): boolean => {
    const part = sectionPartOfLine[idx];
    if (!part) return true;
    if (ownPart && part === ownPart) return true;
    if (partsPresent.size >= 2) return false;
    if (!ownPart && (part === 'passport' || part === 'visa')) return false;
    return true;
  };
  if (type !== 'unknown') {
    for (const [key, labels] of Object.entries(LABELS[type])) {
      const isNameKey = /(^|_)(name|names|surname)$/.test(key) || key === 'declarant' || key === 'payer' || key === 'policyholder';
      const validate = DATE_KEYS.has(key)
        ? (v: string) => parseDocumentDate(v) !== null
        : MONEY_KEYS.has(key)
          ? (v: string) => parseRandValue(v) !== null
          : isNameKey
            // A person's name never carries an account number: reject the
            // occurrence so the scan continues to the real name line.
            ? (v: string) => !/\d[\d\s\-]{5,}\d/.test(v)
            : key === 'invoice_number'
            // "Funeral Invoice & Registration" mentions the word; the number
            // line ("Invoice FN-2026-4471 …") carries a code-like value.
            ? (v: string) => /^[A-Za-z0-9]/.test(v) && /\d/.test(v)
            : undefined;
      const { value: rawValue, unread } = valueAfterLabel(lines, labels, validate, acceptLine);
      if (rawValue === undefined) { if (unread) unreadLabels.push(key); continue; }
      let value = rawValue;
      if (key === 'id_number' || key === 'claimant_id_number') {
        // A passport number is a legitimate ID-field value; only SA ID digits
        // get normalised. (A value that was really the next label was already
        // rejected by the guard in valueAfterLabel.)
        value = value.replace(/[\s-]/g, '').match(/\d{13}/)?.[0] ?? value;
      }
      if (DATE_KEYS.has(key)) {
        const iso = parseDocumentDate(value);
        if (!iso) { unreadLabels.push(key); continue; }
        value = iso;
      }
      if (MONEY_KEYS.has(key) && parseRandValue(value) === null) { unreadLabels.push(key); continue; }
      if (key === 'invoice_number') value = value.match(/^[A-Za-z0-9][A-Za-z0-9\-/]*/)?.[0] ?? value;
      if (key === 'bank_account' || key === 'account_number') value = value.replace(/\s+/g, ' ').trim();
      values[key] = value;
    }
    // Fallback: a 13-digit string anywhere is an ID-shaped value worth checking,
    // even when the label layout differs from the maps above.
    if (!values.id_number && type !== 'bank_statement') {
      const found = text.replace(/[\s-]/g, ' ').match(/\b\d{13}\b/)?.[0];
      if (found) {
        values.id_number = found;
        // The digits were found after all — the field is read, not unread.
        const at = unreadLabels.indexOf('id_number');
        if (at >= 0) unreadLabels.splice(at, 1);
      }
    }
  }
  const transactions = type === 'bank_statement' ? parseStatementTransactions(lines, parseRandValue(values.opening_balance)) : [];
  const invoiceLineAmounts: number[] = [];
  if (type === 'invoice') {
    for (const line of lines) {
      if (/total/i.test(line)) continue;
      const m = line.match(/^(.*?)\s{2,}R\s*([\d\s,.]+)$/) ?? line.match(/^(.*?)\s+(R\s*[\d\s,.]+)$/);
      const amount = m ? parseRandValue(m[2] ?? m[0]) : null;
      if (amount !== null && amount > 0 && !/^(invoice|deceased|service)/i.test(line.trim())) invoiceLineAmounts.push(amount);
    }
  }
  return { type, values, transactions, invoiceLineAmounts, ...(unreadLabels.length ? { unreadLabels } : {}) };
}

let seq = 0;
const fid = () => `df_extract_${(++seq).toString(36).padStart(3, '0')}_${Date.now().toString(36)}`;
const REVIEW = 'A person reviews the source document and the claim file side by side before acting on this.';

/** Findings from one document alone: ID checksum/birth date, printed-vs-encoded birth date, invoice line maths. */
export function extractionFindings(doc: ExtractedDocument, label: string): DocumentFinding[] {
  const out: DocumentFinding[] = [];
  // Every ID-shaped field on the document (deceased, child, parents, spouses,
  // parties) gets the same checksum / birth-date scrutiny as the main ID.
  for (const [key, value] of Object.entries(doc.values)) {
    if (/id/i.test(key) && /^\d{13}$/.test(value.replace(/[\s-]/g, ''))) {
      out.push(...serialFindings({ claim_id: '', document_label: label, sa_id_number: value.replace(/[\s-]/g, '') }));
    }
  }
  if (doc.type === 'employer_details') {
    const gross = parseRandValue(doc.values.gross_pay);
    const deductions = parseRandValue(doc.values.deductions);
    const net = parseRandValue(doc.values.net_pay);
    if (gross !== null && deductions !== null && net !== null && Math.abs(gross - deductions - net) > 0.005) {
      out.push({
        finding_id: fid(), kind: 'balance_math_mismatch', severity: 'review', evidence_class: 'verified_fact',
        summary: `On ${label} the gross pay (R${gross.toFixed(2)}) less deductions (R${deductions.toFixed(2)}) does not equal the net pay (R${net.toFixed(2)}), an inconsistency to review.`,
        details: { document_label: label, gross, deductions, net },
        innocent_explanations: ['A deduction line was missed by the text reading, or the payslip shows a different pay period.'],
        next_human_step: REVIEW,
      });
    }
  }
  if (doc.type === 'physician_statement') {
    const diagnosisDate = doc.values.diagnosis_date;
    const applicationDate = doc.values.application_date;
    const isoDate = (d?: string) => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
    if (isoDate(diagnosisDate) && isoDate(applicationDate) && diagnosisDate! < applicationDate!) {
      const deniedHistory = /^\s*(none|no|nil|not applicable|no previous)/i.test(doc.values.medical_history ?? '');
      out.push({
        finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
        summary: `On ${label} the diagnosis is dated ${diagnosisDate}, before the application date ${applicationDate}${deniedHistory ? ', although the medical history answer reads as none' : ''}, an inconsistency to review.`,
        details: { document_label: label, diagnosis_date: diagnosisDate, application_date: applicationDate, diagnosis: doc.values.diagnosis },
        innocent_explanations: ['The diagnosis date may record when symptoms were first noted rather than when the condition was diagnosed, or the application date may capture when the form was processed.'],
        next_human_step: 'A person compares the application answers with the diagnosis history and decides; this never auto-rejects a claim.',
      });
    }
  }
  if (doc.type === 'employer_details') {
    const contact = doc.values.contact_domain ?? '';
    const domain = contact.match(/@([A-Za-z0-9.\-]+)/)?.[1] ?? contact.match(/\b([A-Za-z0-9\-]+\.[A-Za-z]{2,})\b/)?.[1].toLowerCase();
    if (domain && /(^|\.)(gmail|yahoo|hotmail|outlook|live|msn|icloud|protonmail|googlemail)\./i.test(domain)) {
      out.push({
        finding_id: fid(), kind: 'contact_domain_review', severity: 'review', evidence_class: 'verified_fact',
        summary: `The employer contact on ${label} uses a free-mail domain (${domain}), so the employer's identity cannot be taken from the address, an inconsistency to review.`,
        details: { document_label: label, contact_domain: domain },
        innocent_explanations: ['A small employer may genuinely run its mail through a free provider.'],
        next_human_step: 'A person confirms the employer through an independently sourced telephone number or registration record.',
      });
    }
  }
  for (const key of doc.unreadLabels ?? []) {
    out.push({
      finding_id: fid(), kind: 'field_unread', severity: 'info', evidence_class: 'verified_fact',
      summary: `${label}: the label for “${key.replace(/_/g, ' ')}” was found but no readable value sits beside it, so that field was left unread. Checks that need it will report cannot verify.`,
      details: { document_label: label, field: key },
      innocent_explanations: ['The value may sit in a box or column that the text reading could not pair with its label.'],
      next_human_step: 'A person reads the field off the document itself.',
    });
  }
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
  // A medical certificate of cause of death is death evidence in the same
  // slot as the BI-1663/abridged certificate when no certificate is present.
  const dc = by('death_certificate') ?? by('medical_certificate'), idDoc = by('id_document'), st = by('bank_statement');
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
    // Claim facts come from the claim form only. Falling back to the death
    // certificate's own values compared the certificate with itself and
    // reported "Agrees" on packs with no claim form (live pack, Jan 2027).
    claim: {
      insured_name: form?.values.deceased_name,
      date_of_death: form?.values.date_of_death,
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
    has_claim_form: form !== undefined,
  };
}

/** "Natural" vs accident/unnatural manner, from the words on the page. Unnatural is checked first: it contains "natural". */
export function causeCategory(raw: string | undefined): 'natural' | 'unnatural' | null {
  if (!raw) return null;
  const s = raw.toLowerCase();
  const word = 'unnatural|natural|accident|suicide|homicide|murder';
  const catOf = (w: string): 'natural' | 'unnatural' => (w === 'natural' ? 'natural' : 'unnatural');
  // Checkbox forms list every option ("[X] Natural [ ] Accident [ ] Suicide"):
  // the marked option is the answer, not whichever word appears first.
  const marked: Array<'natural' | 'unnatural'> = [];
  for (const m of s.matchAll(new RegExp(`[\\[(]\\s*[x✓✔✕✗]\\s*[\\])]\\s*(${word})`, 'g'))) marked.push(catOf(m[1]));
  if (marked.length) {
    const distinct = new Set(marked);
    return distinct.size === 1 ? marked[0] : null;
  }
  if (/unnatural|accident|homicide|suicide|murder/.test(s)) return 'unnatural';
  if (/natural/.test(s)) return 'natural';
  return null;
}

const SERIAL_LINE = /(?:serial|certificate number|cert\.?\s*no\.?|cas\s*(?:no\.?|number|ref\.?)|form\s*serial)\b[^\nA-Za-z0-9]{0,20}([A-Za-z0-9][A-Za-z0-9\-/]{2,})/i;

/** Serial-like references found per page (e.g. a BI-1663 whose page 3 serial differs from pages 1–2: a swapped page). */
export function serialsByPage(pages: string[]): string[][] {
  return pages.map((page) => {
    const found: string[] = [];
    for (const line of page.split(/\r?\n/)) {
      const m = line.match(SERIAL_LINE);
      if (m) found.push(m[1].toUpperCase());
    }
    return [...new Set(found)];
  });
}

export function serialMismatchFindings(label: string, pages: string[]): DocumentFinding[] {
  const byPage = serialsByPage(pages)
    .map((serials, i) => ({ page: i + 1, serials }))
    .filter((x) => x.serials.length > 0);
  const distinct = [...new Set(byPage.flatMap((x) => x.serials))];
  if (byPage.length < 2 || distinct.length < 2) return [];
  return [{
    finding_id: fid(), kind: 'serial_mismatch', severity: 'review', evidence_class: 'verified_fact',
    summary: `Serial numbers differ between pages of ${label} (${byPage.map((x) => `page ${x.page}: ${x.serials.join(', ')}`).join('; ')}), an inconsistency to review: a page may have been swapped or substituted.`,
    details: { document_label: label, serials_by_page: byPage },
    innocent_explanations: ['A multi-page form reprinted on a new serial, with one old page left in the pack.'],
    next_human_step: 'A person checks every page against the issuing authority copy.',
  }];
}

const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Run the existing pack checks plus within-document and cross-document money/date/manner checks over extracted documents. */
export function assessExtractedDocuments(docs: Array<{ label: string; doc: ExtractedDocument }>) {
  const findings: DocumentFinding[] = [];
  for (const { label, doc } of docs) findings.push(...extractionFindings(doc, label));
  const form = docs.find((d) => d.doc.type === 'claim_form')?.doc;
  const formLabel = docs.find((d) => d.doc.type === 'claim_form')?.label ?? 'the claim form';
  const dcEntry = docs.find((d) => d.doc.type === 'death_certificate') ?? docs.find((d) => d.doc.type === 'medical_certificate');
  const pmEntry = docs.find((d) => d.doc.type === 'postmortem_report');
  const mcEntry = docs.find((d) => d.doc.type === 'medical_certificate');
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
  // Manner of death must tell the same story on the form and the death
  // evidence (certificate, medical certificate, post-mortem report).
  const formCause = causeCategory(form?.values.cause_of_death);
  const causeVoices: Array<{ label: string; cause: string; source: string }> = [];
  if (dcEntry?.doc.values.cause_of_death) causeVoices.push({ label: dcEntry.label, cause: dcEntry.doc.values.cause_of_death, source: 'death_certificate_cause' });
  if (mcEntry && mcEntry !== dcEntry && mcEntry.doc.values.cause_of_death) causeVoices.push({ label: mcEntry.label, cause: mcEntry.doc.values.cause_of_death, source: 'medical_certificate_cause' });
  if (pmEntry?.doc.values.manner_of_death) causeVoices.push({ label: pmEntry.label, cause: pmEntry.doc.values.manner_of_death, source: 'postmortem_manner' });
  else if (pmEntry?.doc.values.cause_of_death) causeVoices.push({ label: pmEntry.label, cause: pmEntry.doc.values.cause_of_death, source: 'postmortem_cause' });
  for (const voice of causeVoices) {
    const voiceCause = causeCategory(voice.cause);
    if (formCause && voiceCause && formCause !== voiceCause) {
      findings.push({
        finding_id: fid(), kind: 'cause_mismatch', severity: 'review', evidence_class: 'verified_fact',
        summary: `${formLabel} records the cause of death as “${form!.values.cause_of_death}” but ${voice.label} records “${voice.cause}”, an inconsistency to review.`,
        details: { claim_form_cause: form!.values.cause_of_death, [voice.source]: voice.cause },
        innocent_explanations: ['The manner was reclassified after a post-mortem, and one document still shows the earlier wording.'],
        next_human_step: 'A person confirms the manner of death against the medical certificate and Home Affairs record.',
      });
    }
  }
  const facts = packFactsFromExtracted(docs.map((d) => d.doc));
  // A claim form signed long after the death deserves a second look at its date.
  const signed = form?.values.signature_date;
  const dod = facts.claim.date_of_death;
  if (signed && /^\d{4}-\d{2}-\d{2}$/.test(signed) && dod && /^\d{4}-\d{2}-\d{2}$/.test(dod)) {
    const days = daysBetween(dod, signed);
    if (days > 30) {
      findings.push({
        finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
        summary: `${formLabel} was signed on ${signed}, ${days} days after the date of death (${dod}), an inconsistency to review.`,
        details: { signature_date: signed, date_of_death: dod, days_after_death: days },
        innocent_explanations: ['Families often sign claim forms weeks later, once documents are gathered; the date may also have been captured wrongly.'],
        next_human_step: REVIEW,
      });
    }
  }
  // A payee statement that ends long before the death may not show the account at claim time.
  const periodEnd = facts.statement?.period_end;
  const reference = dod ?? facts.claim.submitted_at;
  if (periodEnd && reference && /^\d{4}-\d{2}-\d{2}$/.test(periodEnd) && /^\d{4}-\d{2}-\d{2}$/.test(reference)) {
    const days = daysBetween(periodEnd, reference);
    if (days > 92) {
      findings.push({
        finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
        summary: `The bank statement ends on ${periodEnd}, ${days} days before the claim event (${reference}) — older than three months, an inconsistency to review.`,
        details: { statement_period_end: periodEnd, reference_date: reference, days_before: days },
        innocent_explanations: ['The claimant supplied the most recent statement they had; a newer one may exist.'],
        next_human_step: 'A person requests a current statement directly from the bank with the customer’s consent.',
      });
    }
  }
  // Fault-6 checks: the four document types whose fields now carry a check,
  // plus the declaration's authorised amount read as its own comparable field.
  const isoOk = (d?: string) => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));
  const addMonths = (iso: string, months: number): string => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
  };
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'policy_schedule')) {
    const v = doc.values;
    if (isoOk(v.inception_date) && isoOk(dod)) {
      const wait = v.waiting_period?.match(/\b(\d+)\s*(months?|years?|days?)\b/i);
      if (wait) {
        const n = Number(wait[1]);
        const unit = wait[2].toLowerCase();
        const waitingEnd = unit.startsWith('day')
          ? new Date(Date.parse(`${v.inception_date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
          : addMonths(v.inception_date!, unit.startsWith('year') ? n * 12 : n);
        if (dod! < waitingEnd) {
          findings.push({
            finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
            summary: `${label} shows cover starting ${v.inception_date} with a waiting period (${v.waiting_period}) running to ${waitingEnd}, but the death occurred on ${dod}, inside the waiting period, an inconsistency to review.`,
            details: { inception_date: v.inception_date, waiting_period: v.waiting_period, waiting_end: waitingEnd, date_of_death: dod },
            innocent_explanations: ['Waiting periods sometimes waive on accidental death, or run from an earlier inception date than the schedule prints.'],
            next_human_step: 'A person reads the waiting-period clause in the policy wording before deciding.',
          });
        }
      }
    }
    if (isoOk(dod)) {
      const lapsedAtDeath = isoOk(v.lapse_date) && isoOk(v.reinstatement_date) && v.lapse_date! <= dod! && dod! < v.reinstatement_date!
        || /lapsed|cancelled|terminated|expired/i.test(v.policy_status ?? '') && !(isoOk(v.reinstatement_date) && v.reinstatement_date! <= dod!);
      if (lapsedAtDeath) {
        const lapseDetail = [
          v.lapse_date ? `lapsed ${v.lapse_date}` : '',
          v.reinstatement_date ? `reinstated ${v.reinstatement_date}` : '',
          v.policy_status ? `status: ${v.policy_status}` : '',
        ].filter(Boolean).join(', ');
        findings.push({
          finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
          summary: `${label} shows the policy was not in force at the death on ${dod} (${lapseDetail}), an inconsistency to review.`,
          details: { lapse_date: v.lapse_date, reinstatement_date: v.reinstatement_date, policy_status: v.policy_status, date_of_death: dod },
          innocent_explanations: ['Premiums paid to a broker may not yet reflect on the schedule, and reinstatement may predate the printed date.'],
          next_human_step: 'A person confirms the premium and reinstatement record with the insurer’s own ledger.',
        });
      }
      if (isoOk(v.sum_assured_increase_date) && v.sum_assured_increase_date! < dod!) {
        const days = daysBetween(v.sum_assured_increase_date!, dod!);
        if (days <= 365) {
          findings.push({
            finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
            summary: `${label} shows the sum assured was increased on ${v.sum_assured_increase_date}, ${days} days before the death on ${dod}, an inconsistency to review.`,
            details: { sum_assured_increase_date: v.sum_assured_increase_date, previous_sum_assured: v.previous_sum_assured, sum_assured: v.sum_assured, date_of_death: dod },
            innocent_explanations: ['Cover increases often follow life events such as a birth or a bond, unrelated to health.'],
            next_human_step: 'A person reviews the increase instruction and the underwriting behind it.',
          });
        }
      }
    }
    const arrears = parseRandValue(v.premium_arrears);
    if (arrears !== null && arrears > 0) {
      findings.push({
        finding_id: fid(), kind: 'balance_math_mismatch', severity: 'review', evidence_class: 'verified_fact',
        summary: `${label} shows premiums in arrears of R${arrears.toFixed(2)}, an inconsistency to review.`,
        details: { premium_arrears: arrears },
        innocent_explanations: ['A debit order may have failed once and been honored later, or the arrears may already be cured.'],
        next_human_step: 'A person checks the premium ledger and any grace-period clause.',
      });
    }
  }
  const nominations = docs.filter((d) => d.doc.type === 'beneficiary_nomination');
  for (const { label, doc } of nominations) {
    const v = doc.values;
    if (isoOk(v.date_of_change) && isoOk(dod)) {
      const days = daysBetween(v.date_of_change!, dod!);
      if (days >= 0 && days <= 180) {
        findings.push({
          finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact',
          summary: `${label} changed the beneficiary on ${v.date_of_change}, ${days} days before the death on ${dod}, an inconsistency to review.`,
          details: { date_of_change: v.date_of_change, date_of_death: dod, beneficiary_name: v.beneficiary_name },
          innocent_explanations: ['Families legitimately update nominations after a marriage, birth or relocation.'],
          next_human_step: 'A person confirms the change instruction directly with the policyholder’s recorded channel.',
        });
      }
    }
    if (/agent|broker|intermediary/i.test(v.channel ?? '')) {
      findings.push({
        finding_id: fid(), kind: 'nomination_review', severity: 'review', evidence_class: 'verified_fact',
        summary: `${label} records the nomination channel as “${v.channel}”, so the change reached the insurer through an intermediary, an inconsistency to review.`,
        details: { nomination_channel: v.channel, beneficiary_name: v.beneficiary_name },
        innocent_explanations: ['Agent-assisted changes are routine where the policyholder asked for help completing the form.'],
        next_human_step: 'A person verifies the instruction with the policyholder through an independently sourced contact.',
      });
    }
  }
  const stacked = new Map<string, Array<{ label: string; policy?: string }>>();
  for (const { label, doc } of nominations) {
    const name = doc.values.beneficiary_name?.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1).join(' ');
    if (name) stacked.set(name, [...(stacked.get(name) ?? []), { label, policy: doc.values.policy_number }]);
  }
  for (const [name, entries] of stacked) {
    const policies = new Set(entries.map((e) => e.policy).filter(Boolean));
    if (entries.length >= 2 && policies.size >= 2) {
      findings.push({
        finding_id: fid(), kind: 'nomination_review', severity: 'review', evidence_class: 'verified_fact',
        summary: `The same beneficiary (${name}) is nominated on ${entries.length} policies in this pack (${[...policies].join(', ')}), which may mean the same benefit is stacked, an inconsistency to review.`,
        details: { beneficiary_name: name, policies: [...policies] },
        innocent_explanations: ['One person can legitimately be the beneficiary on several policies held by the same policyholder.'],
        next_human_step: 'A person checks the policy register for duplicate or overlapping cover on the same life.',
      });
    }
  }
  const declaration = docs.find((d) => d.doc.type === 'third_party_payment_declaration')?.doc;
  const declared = parseRandValue(declaration?.values.amount);
  if (declared !== null && invoiced !== null && Math.abs(declared - invoiced) > 0.005) {
    findings.push({
      finding_id: fid(), kind: 'balance_math_mismatch', severity: 'review', evidence_class: 'verified_fact',
      summary: `The third-party declaration amount (R${declared.toFixed(2)}) differs from the funeral invoice total (R${invoiced.toFixed(2)}), an inconsistency to review.`,
      details: { declared_amount: declared, invoice_total: invoiced },
      innocent_explanations: ['The third party may have paid part of the invoice, with the balance settled another way.'],
      next_human_step: REVIEW,
    });
  }
  // Remaining pack types (04, 08, 10, 12, 13, 14, 18, 19, 21, 22, 23, 24, 25,
  // 26, 28 — and 20/27 where the death-certificate checks already apply):
  // every comparison fires only on positive evidence, both values read and
  // disagreeing. A missing or unread field abstains; it never reports
  // agreement. Fields the reader does not already extract for a type are
  // never invented here (e.g. no ID field is read on declarations, SAPS
  // reports or letters of executorship; no accredited-institution list,
  // claim address, or cross-claim register exists in the pack, so those
  // comparisons abstain and are noted in the PR).
  const certDoc = docs.find((d) => d.doc.type === 'death_certificate')?.doc;
  const packIdDoc = docs.find((d) => d.doc.type === 'id_document')?.doc;
  const digitsOf = (v?: string) => (v ?? '').replace(/\D/g, '');
  const idDisagrees = (a?: string, b?: string) => {
    const x = digitsOf(a), y = digitsOf(b);
    return x.length === 13 && y.length === 13 && x !== y;
  };
  const accountDigits = (v?: string) => { const d = digitsOf(v); return d.length >= 6 ? d : null; };
  const mismatchFinding = (summary: string, details: Record<string, unknown>, innocent: string[]) => {
    findings.push({ finding_id: fid(), kind: 'document_mismatch', severity: 'review', evidence_class: 'verified_fact', summary, details, innocent_explanations: innocent, next_human_step: REVIEW });
  };
  const dateFinding = (summary: string, details: Record<string, unknown>, innocent: string[]) => {
    findings.push({ finding_id: fid(), kind: 'date_conflict', severity: 'review', evidence_class: 'verified_fact', summary, details, innocent_explanations: innocent, next_human_step: REVIEW });
  };
  const deceasedName = form?.values.deceased_name ?? certDoc?.values.deceased_name;
  const deceasedId = form?.values.id_number ?? certDoc?.values.id_number;
  const deathDate = dod ?? certDoc?.values.date_of_death;
  const REVIEW_NAME = 'The two documents may use different name forms (initials, maiden or married names); a person compares them against the ID document.';

  // 04 BI/DHA-1680 and 27 interim proof: both read as death-certificate
  // documents, so pairwise disagreement between death documents is the
  // check (final certificate vs interim proof; home-death vs hospital).
  const deathDocs = docs.filter((d) => d.doc.type === 'death_certificate');
  const homeWords = (v?: string) => /\b(home|residence|domicile)\b/i.test(v ?? '');
  const hospitalWords = (v?: string) => /hospital|clinic|medical centre|medical center/i.test(v ?? '');
  for (let i = 0; i < deathDocs.length; i++) {
    for (let j = i + 1; j < deathDocs.length; j++) {
      const a = deathDocs[i], b = deathDocs[j];
      if (namesAgree(a.doc.values.deceased_name, b.doc.values.deceased_name) === false) {
        mismatchFinding(`${a.label} and ${b.label} name different deceased persons, an inconsistency to review.`, { documents: [a.label, b.label], names: [a.doc.values.deceased_name, b.doc.values.deceased_name] }, [REVIEW_NAME, 'One document may be an interim proof captured before the final certificate was issued.']);
      }
      if (idDisagrees(a.doc.values.id_number, b.doc.values.id_number)) {
        mismatchFinding(`${a.label} and ${b.label} carry different ID numbers for the deceased, an inconsistency to review.`, { documents: [a.label, b.label] }, ['A digit may have been misread or captured on one document.']);
      }
      if (a.doc.values.date_of_death && b.doc.values.date_of_death && a.doc.values.date_of_death !== b.doc.values.date_of_death) {
        dateFinding(`${a.label} and ${b.label} give different dates of death (${a.doc.values.date_of_death} and ${b.doc.values.date_of_death}), an inconsistency to review.`, { documents: [a.label, b.label], dates_of_death: [a.doc.values.date_of_death, b.doc.values.date_of_death] }, ['An interim proof may carry the date the death was reported rather than the date of death.']);
      }
      if ((homeWords(a.doc.values.place_of_death) && hospitalWords(b.doc.values.place_of_death)) || (homeWords(b.doc.values.place_of_death) && hospitalWords(a.doc.values.place_of_death))) {
        mismatchFinding(`${a.label} and ${b.label} disagree on the place of death: one records a home death and the other a hospital death, an inconsistency to review.`, { documents: [a.label, b.label], places_of_death: [a.doc.values.place_of_death, b.doc.values.place_of_death] }, ['A person taken to hospital who died shortly after arrival may be recorded either way.']);
      }
    }
  }

  // 08 declaration, beyond the amount comparison above.
  if (declaration) {
    const dv = declaration.values;
    const declLabel = docs.find((d) => d.doc.type === 'third_party_payment_declaration')?.label ?? 'the declaration';
    if (isoOk(dv.declaration_date) && deathDate && dv.declaration_date! < deathDate) {
      dateFinding(`${declLabel} is dated ${dv.declaration_date}, before the date of death (${deathDate}), an inconsistency to review.`, { declaration_date: dv.declaration_date, date_of_death: deathDate }, ['The date may be a capture or system date rather than the signing date.']);
    }
    if (namesAgree(dv.beneficiary_name, form?.values.payee_name) === false) {
      mismatchFinding(`${declLabel} names the beneficiary as “${dv.beneficiary_name}” but the claim pays “${form!.values.payee_name}”, an inconsistency to review.`, { beneficiary_name: dv.beneficiary_name, payee_name: form!.values.payee_name }, [REVIEW_NAME]);
    }
    const normRef = (v?: string) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (normRef(dv.reference).length >= 4 && normRef(invoice?.values.invoice_number).length >= 4 && normRef(dv.reference) !== normRef(invoice!.values.invoice_number)) {
      mismatchFinding(`${declLabel} carries reference ${dv.reference} but the invoice on file is numbered ${invoice!.values.invoice_number}, an inconsistency to review.`, { declaration_reference: dv.reference, invoice_number: invoice!.values.invoice_number }, ['The declaration may cite the payment reference while the invoice carries its own number.']);
    }
  }

  // 10 medical certificate: date/name against claim and certificate, and a
  // registration-number sanity check (no practice-place field is extracted,
  // so no province comparison is possible).
  if (mcEntry) {
    const mv = mcEntry.doc.values;
    if (isoOk(mv.date_of_death) && deathDate && mv.date_of_death !== deathDate) {
      dateFinding(`${mcEntry.label} gives the date of death as ${mv.date_of_death}, but the pack records ${deathDate}, an inconsistency to review.`, { date_of_death: mv.date_of_death, pack_date_of_death: deathDate }, ['The certificate may record the date death was certified rather than when it occurred.']);
    }
    if (namesAgree(mv.deceased_name, deceasedName) === false) {
      mismatchFinding(`${mcEntry.label} is for “${mv.deceased_name}” but the pack's deceased is “${deceasedName}”, an inconsistency to review.`, { medical_certificate_name: mv.deceased_name, deceased_name: deceasedName }, [REVIEW_NAME]);
    }
    const reg = mv.registration_number;
    if (reg && (!/\d{4,}/.test(reg.replace(/[\s-]/g, '')) || parseDocumentDate(reg) !== null)) {
      mismatchFinding(`${mcEntry.label} shows certifier registration “${reg}”, which does not look like a practice number, an inconsistency to review.`, { registration_number: reg }, ['Older or provincial registration formats may differ from the usual pattern.']);
    }
  }

  // 12 burial order against certificate and claim.
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'burial_order')) {
    const bv = doc.values;
    if (namesAgree(bv.deceased_name, deceasedName) === false) {
      mismatchFinding(`${label} is for “${bv.deceased_name}” but the pack's deceased is “${deceasedName}”, an inconsistency to review.`, { burial_order_name: bv.deceased_name, deceased_name: deceasedName }, [REVIEW_NAME]);
    }
    if (idDisagrees(bv.id_number, deceasedId)) {
      mismatchFinding(`${label} carries a different ID number for the deceased than the rest of the pack, an inconsistency to review.`, { burial_order_id: bv.id_number }, ['A digit may have been misread on the order.']);
    }
    if (isoOk(bv.date_of_death) && deathDate && bv.date_of_death !== deathDate) {
      dateFinding(`${label} gives the date of death as ${bv.date_of_death}, but the pack records ${deathDate}, an inconsistency to review.`, { date_of_death: bv.date_of_death, pack_date_of_death: deathDate }, ['The order may repeat a capturing date.']);
    }
    if (isoOk(bv.burial_date) && deathDate && bv.burial_date! < deathDate) {
      dateFinding(`${label} records burial on ${bv.burial_date}, before the death on ${deathDate}, an inconsistency to review.`, { burial_date: bv.burial_date, date_of_death: deathDate }, ['The printed date may be the issue date of the order rather than the burial date.']);
    }
  }

  // 13 SAPS + 14 post-mortem: CAS numbers against each other, dates, names.
  const sapsEntry = docs.find((d) => d.doc.type === 'saps_report');
  const normCas = (v?: string) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (sapsEntry && pmEntry && normCas(sapsEntry.doc.values.cas_number).length >= 4 && normCas(pmEntry.doc.values.cas_number).length >= 4 && normCas(sapsEntry.doc.values.cas_number) !== normCas(pmEntry.doc.values.cas_number)) {
    findings.push({
      finding_id: fid(), kind: 'serial_mismatch', severity: 'review', evidence_class: 'verified_fact',
      summary: `The CAS number on ${sapsEntry.label} (${sapsEntry.doc.values.cas_number}) differs from the CAS number on ${pmEntry.label} (${pmEntry.doc.values.cas_number}), an inconsistency to review.`,
      details: { saps_cas_number: sapsEntry.doc.values.cas_number, postmortem_cas_number: pmEntry.doc.values.cas_number },
      innocent_explanations: ['A second docket may have been opened at the mortuary or a neighbouring station.'],
      next_human_step: REVIEW,
    });
  }
  if (sapsEntry) {
    const av = sapsEntry.doc.values.accident_date;
    if (isoOk(av) && deathDate && av! > deathDate) {
      dateFinding(`${sapsEntry.label} dates the accident ${av}, after the date of death (${deathDate}), an inconsistency to review.`, { accident_date: av, date_of_death: deathDate }, ['The report date may have been captured in place of the accident date.']);
    }
  }
  if (pmEntry) {
    const pv = pmEntry.doc.values;
    if (isoOk(pv.postmortem_date) && deathDate && pv.postmortem_date! < deathDate) {
      dateFinding(`${pmEntry.label} is dated ${pv.postmortem_date}, before the death on ${deathDate}, an inconsistency to review.`, { postmortem_date: pv.postmortem_date, date_of_death: deathDate }, ['The printed date may be the admission date.']);
    }
    if (namesAgree(pv.deceased_name, deceasedName) === false) {
      mismatchFinding(`${pmEntry.label} is for “${pv.deceased_name}” but the pack's deceased is “${deceasedName}”, an inconsistency to review.`, { postmortem_name: pv.deceased_name, deceased_name: deceasedName }, [REVIEW_NAME]);
    }
    const certCause = causeCategory(certDoc?.values.cause_of_death);
    const pmCause = causeCategory(pv.manner_of_death ?? pv.cause_of_death);
    if (certCause && pmCause && certCause !== pmCause) {
      findings.push({
        finding_id: fid(), kind: 'cause_mismatch', severity: 'review', evidence_class: 'verified_fact',
        summary: `${pmEntry.label} records the manner as “${pv.manner_of_death ?? pv.cause_of_death}” but the death certificate records “${certDoc!.values.cause_of_death}”, an inconsistency to review.`,
        details: { postmortem_manner: pv.manner_of_death ?? pv.cause_of_death, certificate_cause: certDoc!.values.cause_of_death },
        innocent_explanations: ['The manner was reclassified after the post-mortem, and one document shows the earlier wording.'],
        next_human_step: 'A person confirms the manner against the medical certificate and Home Affairs record.',
      });
    }
  }

  // 18 birth certificate: child ID against claimant/insured where the names match.
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'birth_certificate')) {
    const bv = doc.values;
    if (idDisagrees(bv.child_id_number, form?.values.claimant_id_number)) {
      mismatchFinding(`${label}'s child ID number differs from the claimant ID number on the claim form, an inconsistency to review.`, { child_id_number: bv.child_id_number }, ['The child on the certificate may not be the claimant; the names should be compared.']);
    }
    if (namesAgree(bv.child_name, deceasedName) === true && idDisagrees(bv.child_id_number, deceasedId)) {
      mismatchFinding(`${label}'s child (“${bv.child_name}”) matches the insured person by name but the ID numbers differ, an inconsistency to review.`, { child_name: bv.child_name, child_id_number: bv.child_id_number }, ['The birth certificate may use a late-registered ID that was later replaced.']);
    }
    const packIdName = packIdDoc ? [packIdDoc.values.surname, packIdDoc.values.names ?? packIdDoc.values.name].filter(Boolean).join(' ') : undefined;
    for (const [role, nameKey, idKey] of [['father', 'father_name', 'father_id_number'], ['mother', 'mother_name', 'mother_id_number']] as const) {
      if (namesAgree(bv[nameKey], packIdName) === true && idDisagrees(bv[idKey], packIdDoc?.values.id_number)) {
        mismatchFinding(`${label}'s ${role} (“${bv[nameKey]}”) matches the ID document by name but the ID numbers differ, an inconsistency to review.`, { [nameKey]: bv[nameKey] }, ['A parent ID may have been reissued or captured with a typing slip.']);
      }
    }
  }

  // 19 student letter: letter date after death; registrar contact read?
  // (No accredited-institution list exists in the pack, so the institution
  // itself cannot be compared against one here.)
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'student_proof')) {
    const sv = doc.values;
    if (isoOk(sv.letter_date) && deathDate && sv.letter_date! > deathDate) {
      dateFinding(`${label} is dated ${sv.letter_date}, after the date of death (${deathDate}), an inconsistency to review.`, { letter_date: sv.letter_date, date_of_death: deathDate }, ['The institution may have issued a confirmation letter after the death at the family request.']);
    }
    if (!sv.registrar_contact) {
      mismatchFinding(`No registrar contact was read on ${label}, so the letter cannot be confirmed with the institution from the document itself, an inconsistency to review.`, { student_name: sv.student_name, institution: sv.institution }, ['The contact may sit in a letterhead or signature block the text reading did not pair with its label.']);
    }
  }

  // 21 marriage certificate: spouse IDs where a spouse is the insured or claimant.
  const marriages = docs.filter((d) => d.doc.type === 'marriage_certificate');
  const spouseByFirstId = new Map<string, Set<string>>();
  for (const { label, doc } of marriages) {
    const mv = doc.values;
    const spouses: Array<{ name?: string; id?: string; slot: string }> = [
      { name: mv.spouse1_name, id: mv.spouse1_id_number, slot: 'first spouse' },
      { name: mv.spouse2_name, id: mv.spouse2_id_number, slot: 'second spouse' },
    ];
    for (const sp of spouses) {
      if (namesAgree(sp.name, deceasedName) === true && idDisagrees(sp.id, deceasedId)) {
        mismatchFinding(`${label}'s ${sp.slot} (“${sp.name}”) matches the insured person by name but the ID numbers differ, an inconsistency to review.`, { spouse_name: sp.name }, ['A spouse ID may have been captured with a typing slip.']);
      }
      if (namesAgree(sp.name, form?.values.payee_name) === true && idDisagrees(sp.id, form?.values.claimant_id_number)) {
        mismatchFinding(`${label}'s ${sp.slot} (“${sp.name}”) matches the payee by name but the ID number differs from the claimant ID on the claim form, an inconsistency to review.`, { spouse_name: sp.name }, ['The claimant ID on the form may carry a typing slip.']);
      }
    }
    const first = digitsOf(mv.spouse1_id_number), second = digitsOf(mv.spouse2_id_number);
    if (first.length === 13 && first === second) {
      mismatchFinding(`${label} shows the same ID number for both spouses, an inconsistency to review.`, { spouse_id_number: mv.spouse1_id_number }, ['One spouse ID may have been captured twice in error.']);
    }
    if (first.length === 13 && second.length === 13) {
      const seen = spouseByFirstId.get(first) ?? new Set<string>();
      seen.add(second);
      spouseByFirstId.set(first, seen);
    }
  }
  for (const [firstId, seconds] of spouseByFirstId) {
    if (seconds.size >= 2) {
      mismatchFinding(`Marriage certificates in this pack claim different second spouses (${[...seconds].join(', ')}) for the same first-spouse ID number, an inconsistency to review.`, { first_spouse_id_number: firstId, second_spouse_id_numbers: [...seconds] }, ['A prior marriage may have ended by divorce or death; the dates and decrees should be compared.']);
    }
  }

  // 22 divorce decree: order after death; party IDs for the insured/claimant.
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'divorce_decree')) {
    const dv = doc.values;
    if (isoOk(dv.order_date) && deathDate && dv.order_date! > deathDate) {
      dateFinding(`${label} is dated ${dv.order_date}, after the date of death (${deathDate}), an inconsistency to review.`, { order_date: dv.order_date, date_of_death: deathDate }, ['The printed date may be the date the order was granted versus captured.']);
    }
    const parties: Array<{ name?: string; id?: string; slot: string }> = [
      { name: dv.party1_name, id: dv.party1_id_number, slot: 'first party' },
      { name: dv.party2_name, id: dv.party2_id_number, slot: 'second party' },
    ];
    for (const party of parties) {
      if (namesAgree(party.name, deceasedName) === true && idDisagrees(party.id, deceasedId)) {
        mismatchFinding(`${label}'s ${party.slot} (“${party.name}”) matches the insured person by name but the ID numbers differ, an inconsistency to review.`, { party_name: party.name }, ['A party ID may have been captured with a typing slip.']);
      }
      if (namesAgree(party.name, form?.values.payee_name) === true && idDisagrees(party.id, form?.values.claimant_id_number)) {
        mismatchFinding(`${label}'s ${party.slot} (“${party.name}”) matches the payee by name but the ID number differs from the claimant ID on the claim form, an inconsistency to review.`, { party_name: party.name }, ['The claimant ID on the form may carry a typing slip.']);
      }
    }
  }

  // 23 letters of executorship: deceased name; payout account vs estate account.
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'letters_of_executorship')) {
    const lv = doc.values;
    if (namesAgree(lv.deceased_name, deceasedName) === false) {
      mismatchFinding(`${label} is for “${lv.deceased_name}” but the pack's deceased is “${deceasedName}”, an inconsistency to review.`, { letters_deceased_name: lv.deceased_name, deceased_name: deceasedName }, [REVIEW_NAME]);
    }
    const estateAcc = accountDigits(lv.estate_account), claimAcc = accountDigits(form?.values.bank_account);
    if (estateAcc && claimAcc && estateAcc !== claimAcc) {
      mismatchFinding(`The claim's payout account differs from the estate account on ${label}, so payment may be directed to a personal account rather than the estate account, an inconsistency to review.`, { estate_account: lv.estate_account }, ['The estate account may have been replaced since the letters were issued.']);
    }
  }

  // 24 will: signed shortly before death; witness who is also a beneficiary.
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'will')) {
    const wv = doc.values;
    if (isoOk(wv.signature_date) && deathDate) {
      const days = daysBetween(wv.signature_date!, deathDate);
      if (days >= 0 && days <= 90) {
        dateFinding(`${label} was signed on ${wv.signature_date}, ${days} days before the death on ${deathDate}, an inconsistency to review.`, { signature_date: wv.signature_date, date_of_death: deathDate }, ['People often put their affairs in order after a diagnosis or a family event.']);
      }
    }
    for (const [slot, key] of [['first witness', 'witness1_name'], ['second witness', 'witness2_name']] as const) {
      if (namesAgree(wv[key], wv.beneficiaries) === true) {
        mismatchFinding(`${label}'s ${slot} (“${wv[key]}”) is also named among the beneficiaries, an inconsistency to review.`, { witness_name: wv[key], beneficiaries: wv.beneficiaries }, ['The will may have been executed in a jurisdiction or form where this is permitted; legal advice governs.']);
      }
    }
  }

  // 25 trust deed: payout to a trustee personally instead of the trust account.
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'trust_deed')) {
    const tv = doc.values;
    const trustAcc = accountDigits(tv.trust_account), claimAcc = accountDigits(form?.values.bank_account);
    if (trustAcc && claimAcc && trustAcc !== claimAcc && namesAgree(form?.values.payee_name, tv.trustee_names) === true) {
      mismatchFinding(`The payee on the claim is a trustee under ${label}, but the payout account differs from the trust account on the deed, so payment may go to a trustee's personal account, an inconsistency to review.`, { trust_account: tv.trust_account }, ['The trust bank account may have changed since the deed was drawn.']);
    }
  }

  // 26 deed of cession: cession on file, beneficiary paid, no release read.
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'deed_of_cession')) {
    const cv = doc.values;
    const released = /yes|attached|released|provid|enclosed/i.test(cv.release_letter ?? '');
    if (form?.values.payee_name && !released) {
      mismatchFinding(`${label} records a cession to ${cv.lender_name ?? 'a lender'} and no release letter was read, but the claim pays the beneficiary, an inconsistency to review: while a cession stands the lender is paid first.`, { lender_name: cv.lender_name, cession_date: cv.cession_date }, ['The loan may already have been settled and the release letter simply not included in this pack.']);
    }
  }

  // 28 proof of residence / consent: consent signer; shared cell numbers.
  const cellUse = new Map<string, string[]>();
  for (const { label, doc } of docs.filter((d) => d.doc.type === 'proof_of_residence')) {
    const pv = doc.values;
    const signer = pv.consent_signatory;
    if (signer && deceasedName && namesAgree(signer, deceasedName) !== true && namesAgree(signer, form?.values.payee_name) !== true) {
      mismatchFinding(`${label}'s consent is signed by “${signer}”, not by the life assured or the claimant, an inconsistency to review.`, { consent_signatory: signer }, ['A guardian or family member may legitimately sign consent on behalf of the claimant.']);
    }
    const cell = digitsOf(pv.cell_number);
    if (cell.length >= 9) cellUse.set(cell, [...(cellUse.get(cell) ?? []), label]);
  }
  for (const [cell, labels] of cellUse) {
    if (labels.length >= 2) {
      mismatchFinding(`The same cell number (${cell}) appears on ${labels.join(' and ')}, which may mean one contact is being used across claims, an inconsistency to review.`, { cell_number: cell, documents: labels }, ['Family members commonly share a contact number.']);
    }
  }

  return { pack: checkPack(facts), findings };
}

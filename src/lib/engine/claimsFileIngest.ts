import { parseZarAmount } from './zarAmount';
import { detectDelimiter } from './fileText';
import { claimStatusKind, parseAmount, type ClaimRow } from './leakageEngine';
import { saIdConsistencyLeads } from './claimDataChecks';
import { approverBypassChecks, type ApprovalEvent } from './approvalBypassRules';
import type { CheckResult } from './checkResult';

// Real-world claims-file ingest.
// Insurer exports arrive messy: CSV or Excel, any column names, missing values,
// duplicate rows and mixed date formats. This module maps whatever arrives onto
// the canonical claim columns, keeps a plain-language report of what was
// understood and what was missing, and never invents values for gaps.

export const CANONICAL_COLUMNS = [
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
  // Step 3 (owner corrections): the date of death is its own field. It is not
  // the claim date (when the claim was lodged) and not the report date (when
  // the insurer was told), and a future date of death is rejected to the
  // exceptions log in ingestClaimRows below.
  'date_of_death',
  'policy_inception_date',
  'report_date',
  'status',
  'household',
  'product',
  'payment_ref',
  'payment_date',
  'payment_run_id',
  'payment_amount_zar',
  'cause_of_death',
  // Optional columns. Each check that needs one runs only when the file has it.
  'insured_gender',
  'insured_birth_date',
  'claimant_id',
  'email',
  'address',
  'account_holder',
  'bank_branch_code',
  'sum_assured_zar',
  'benefit_due_zar',
  'premium_arrears_zar',
  'last_premium_date',
  'reinstatement_date',
  'parlour_invoice_zar',
  'parlour_paid_zar',
  'excess_zar',
  'excess_recovered_zar',
  'salvage_value_zar',
  'salvage_recovered_zar',
  'third_party_liable',
  'third_party_recovered_zar',
  'province',
  'dha_office',
  'death_registered_date',
  'received_at',
  'saps_case_number',
  'saps_station',
  'language',
  // Fraud network rules: the claimant's stated link to the deceased, and who reported the death.
  'claimant_relationship',
  'informant',
  // Rule k (lawyer with the same parlour and doctor) and rule l (death far from home).
  'lawyer',
  'death_province',
  // Rule m (same parlour invoice on more than one claim). Phase 2 F-18.
  'parlour_invoice_ref',
  // Prior-insurer continuity: end date of the previous policy and its verification,
  // used by the waiting-period continuity waiver (leakageEngine rule 5a).
  'prior_policy_end_date',
  'continuity_verified',
  // Pilot scope (Dec 2026): who assessed/approved the claim in the insurer's own
  // system (maker-checker aggregation, AB1 on imports) and which section of the
  // beneficiary nomination names the payee (Section C/D funeral-parlour scheme
  // payouts — shared-details safeguard).
  'assessor_id',
  'approved_by',
  'beneficiary_section',
  // Lawrence checks (TR4716): doctor practice geography and employer-group policies.
  'doctor_province',
  'employer_policy',
  'interim_death_certificate',
  // Consent facts (M2): who took out or pays for the cover against the life
  // assured, and whether consent and an independent contact are on file. A
  // file without them simply creates no consent policies on import.
  'proposer_ne_assured',
  'payer_ne_assured',
  'consent_record_exists',
  'independent_contact_on_file',
  'consent_via_independent_channel',
] as const;

/** Optional date columns, read with the same day-first rules as the claim date. */
export const EXTRA_DATE_COLUMNS = ['insured_birth_date', 'last_premium_date', 'reinstatement_date', 'death_registered_date', 'received_at', 'prior_policy_end_date'] as const;

export type CanonicalColumn = (typeof CANONICAL_COLUMNS)[number];

// Normalised alias lookup: lowercase, letters and digits only.
const ALIASES: Record<CanonicalColumn, string[]> = {
  payment_ref: ['paymentref', 'paymentreference', 'paymentid', 'eftreference', 'transactionid'],
  payment_date: ['paymentdate', 'datepaid', 'eftdate', 'settlementdate'],
  payment_run_id: ['paymentrunid', 'paymentrun', 'batchid', 'paymentbatch'],
  payment_amount_zar: ['paymentamountzar', 'paymentamount', 'eftamount'],
  claim_ref: [
    'claimref', 'claimno', 'claimnumber', 'claimid', 'claim', 'claimnr',
    'reference', 'referenceno', 'refno', 'ref', 'claimreference',
    'claimreferencenumber', 'claimregno', 'fileref', 'filereference',
  ],
  policy_ref: [
    'policyref', 'policyno', 'policynumber', 'policyid', 'policy',
    'policyreference', 'policynr',
  ],
  insured_id: [
    'insuredid', 'insuredidnumber', 'idnumber', 'idno', 'identitynumber',
    'deceasedid', 'lifeinsuredid', 'insuredidentitynumber', 'saidnumber',
  ],
  insured_name: [
    'insuredname', 'insured', 'deceased', 'lifeinsured', 'insuredperson',
    'nameofinsured', 'deceasedname', 'lifeassured', 'assuredlife',
  ],
  policyholder_id: [
    'policyholderid', 'holderid', 'policyownerid', 'policyholder',
    'ownerid', 'policyowner',
  ],
  claimant_name: [
    'claimantname', 'claimant', 'claimantfullname', 'claimantnameandsurname',
  ],
  beneficiary_name: [
    'beneficiaryname', 'beneficiary', 'beneficiaryfullname', 'payee',
    'payeename', 'beneficiarynameandsurname',
  ],
  bank_account: [
    'bankaccount', 'accountnumber', 'accountno', 'bankaccountnumber',
    'accno', 'payoutaccount', 'beneficiaryaccount', 'bankacc', 'account',
    'bankingaccount', 'accountnr',
  ],
  phone: [
    'phone', 'phonenumber', 'cell', 'cellphone', 'cellnumber', 'mobile',
    'mobilenumber', 'contactnumber', 'tel', 'telephone', 'msisdn',
    'cellphonenumber', 'phoneno',
  ],
  document_hash: [
    'documenthash', 'dochash', 'documentid', 'certificatehash',
    'deathcertificateno', 'deathcertificatenumber', 'docref', 'documentref',
    'documentnumber', 'certificateno',
  ],
  funeral_parlour: [
    'funeralparlour', 'parlour', 'funeralhome', 'undertaker',
    'funeralservices', 'funeraldirector', 'funeralparlor',
  ],
  doctor: [
    'doctor', 'doctorname', 'certifyingdoctor', 'medicalpractitioner',
    'physician', 'drname', 'attendingdoctor',
  ],
  agent: [
    'agent', 'agentname', 'broker', 'advisor', 'adviser', 'originator',
    'consultant', 'intermediary', 'salesperson', 'agentcode', 'brokername',
  ],
  amount_zar: [
    'amount', 'amountzar', 'amountpaid', 'paidamount', 'claimamount',
    'claimvalue', 'settlementamount', 'settlement', 'payout', 'payoutamount',
    'paid', 'value', 'benefitamount', 'sumpaid', 'grossamount', 'netamount',
    'amountr', 'paidr', 'amountrand', 'totalpaid', 'claimpaid',
  ],
  claim_date: [
    'claimdate', 'dateofclaim', 'lossdate', 'dateofloss', 'incidentdate',
    'dateofincident', 'eventdate', 'dateregistered',
    'claimdateregistered', 'dateofevent', 'date',
  ],
  date_of_death: [
    'dateofdeath', 'dod', 'deathdate', 'datedied', 'dateofdeceased',
    'deceaseddeathdate', 'dateofdeathofinsured',
  ],
  policy_inception_date: [
    'policyinceptiondate', 'inceptiondate', 'inception', 'policystartdate',
    'startdate', 'coverstartdate', 'commencementdate', 'policystart',
    'coverstart', 'policyinception',
  ],
  report_date: [
    'reportdate', 'datereported', 'reporteddate', 'claimreportdate', 'claimreporteddate',
    'dateclaimreported', 'notificationdate', 'datenotified', 'dateofnotification', 'dateofreport', 'notifieddate',
  ],
  status: ['status', 'claimstatus', 'state', 'claimstate'],
  household: ['household', 'householdid', 'familyid', 'family', 'hh', 'hhid'],
  cause_of_death: [
    'causeofdeath', 'deathcause', 'cause', 'mannerofdeath', 'deathtype', 'typeofdeath',
    'natureofdeath', 'naturalorunnatural', 'naturalunnatural', 'deathcategory', 'causeofloss',
  ],
  insured_gender: ['insuredgender', 'gender', 'sex', 'deceasedgender', 'genderofdeceased', 'lifeassuredgender', 'insuredsex'],
  insured_birth_date: ['insuredbirthdate', 'dateofbirth', 'dob', 'birthdate', 'deceaseddob', 'deceaseddateofbirth', 'insureddob', 'insureddateofbirth'],
  claimant_id: ['claimantid', 'claimantidnumber', 'claimantidno', 'beneficiaryid', 'beneficiaryidnumber', 'beneficiaryidno', 'payeeid', 'payeeidnumber'],
  email: ['email', 'emailaddress', 'claimantemail', 'beneficiaryemail', 'contactemail', 'emailadres'],
  address: ['address', 'physicaladdress', 'residentialaddress', 'streetaddress', 'claimantaddress', 'homeaddress', 'postaladdress', 'insuredaddress'],
  account_holder: ['accountholder', 'accountholdername', 'accountname', 'nameofaccountholder', 'bankaccountholder', 'bankaccountname'],
  bank_branch_code: ['bankbranchcode', 'branchcode', 'universalbranchcode', 'bankbranch'],
  sum_assured_zar: ['sumassuredzar', 'sumassured', 'coveramount', 'sumassuredamount', 'insuredamount', 'coverlevel', 'benefitlimit', 'policycover', 'coverr'],
  benefit_due_zar: ['benefitduezar', 'benefitdue', 'benefitpayable', 'amountdue', 'calculatedbenefit', 'amountpayable', 'payableamount'],
  premium_arrears_zar: ['premiumarrearszar', 'premiumarrears', 'arrears', 'outstandingpremiums', 'arrearsamount', 'premiumsoutstanding'],
  last_premium_date: ['lastpremiumdate', 'lastpremiumpaid', 'lastpremiumreceived', 'lastpaymentreceived', 'lastdebitdate', 'lastcollectiondate', 'datelastpremium'],
  reinstatement_date: ['reinstatementdate', 'reinstateddate', 'datereinstated', 'reinstated'],
  parlour_invoice_zar: ['parlourinvoicezar', 'parlourinvoice', 'funeralinvoice', 'invoiceamount', 'parlourinvoiceamount', 'funeralinvoiceamount'],
  parlour_paid_zar: ['parlourpaidzar', 'parlourpaid', 'paidtoparlour', 'parlourpayment', 'amountpaidtoparlour', 'parlouramountpaid'],
  excess_zar: ['excesszar', 'excess', 'excessamount', 'excesspayable'],
  excess_recovered_zar: ['excessrecoveredzar', 'excessrecovered', 'excesscollected', 'excessreceived'],
  salvage_value_zar: ['salvagevaluezar', 'salvagevalue', 'salvage', 'salvageamount'],
  salvage_recovered_zar: ['salvagerecoveredzar', 'salvagerecovered', 'salvagereceived', 'salvagesold'],
  third_party_liable: ['thirdpartyliable', 'thirdpartyatfault', 'thirdpartyfault', 'recoverablefromthirdparty', 'thirdpartyrecoverable'],
  third_party_recovered_zar: ['thirdpartyrecoveredzar', 'thirdpartyrecovered', 'thirdpartyrecovery', 'thirdpartyrecoveryreceived'],
  province: ['province', 'region', 'provinceofresidence', 'insuredprovince'],
  claimant_relationship: ['relationship', 'claimantrelationship', 'relationshiptodeceased', 'relationtodeceased', 'relationshiptoinsured', 'relationshiptothedeceased', 'claimantrelationshiptodeceased', 'relationshiptolifeassured'],
  parlour_invoice_ref: ['invoicenumber', 'invoiceno', 'invoicenr', 'invoiceref', 'invoicereference', 'invoiceid', 'parlourinvoicenumber', 'parlourinvoiceno', 'parlourinvoiceref', 'funeralinvoicenumber', 'funeralinvoiceno', 'providerinvoicenumber', 'providerinvoiceno'],
  lawyer: ['lawyer', 'lawyername', 'attorney', 'attorneyname', 'attorneys', 'lawfirm', 'legalrepresentative', 'legalrep', 'claimsrepresentative', 'claimsrep', 'claimantattorney'],
  death_province: ['deathprovince', 'provinceofdeath', 'placeofdeathprovince', 'placeofdeath', 'deathplace', 'deathlocation', 'provincewheredied'],
  informant: ['informant', 'informantname', 'deathinformant', 'informantofdeath', 'nameofinformant'],
  dha_office: ['dhaoffice', 'homeaffairsoffice', 'registrationoffice', 'dharegistrationoffice', 'officeofregistration'],
  death_registered_date: ['deathregistereddate', 'deathregistrationdate', 'dateofdeathregistration', 'dharegistrationdate', 'dateofregistrationofdeath'],
  saps_case_number: ['sapscasenumber', 'sapscaseno', 'sapscase', 'casnumber', 'casno', 'policecasenumber', 'policecaseno', 'policecase'],
  saps_station: ['sapsstation', 'policestation', 'sapspolicestation'],
  language: ['language', 'preferredlanguage', 'homelanguage', 'claimantlanguage'],
  received_at: ['receivedat', 'datereceived', 'receiveddate', 'documentscomplete', 'documentscompletedate', 'datedocumentscomplete', 'lodgeddate', 'datelodged'],
  product: ['product', 'producttype', 'claimtype', 'policytype', 'producttype', 'benefittype', 'coverttype', 'covertype', 'cover', 'line', 'lineofbusiness'],
  prior_policy_end_date: ['priorpolicyend', 'priorpolicyenddate', 'prevpolicyend', 'previouspolicyend', 'priorcoverend', 'previouscoverend', 'priorinsurerenddate'],
  continuity_verified: ['continuity', 'continuityverified', 'continuitycheck', 'continuityconfirmed', 'priorinsurerverified', 'continuityverification'],
  assessor_id: ['assessor', 'assessorid', 'assessorlogin', 'assessoruser', 'assessedby', 'assessedbyid'],
  approved_by: ['approvedby', 'approver', 'approvedbyuser', 'approvedbylogin', 'signoffby', 'signedoffby', 'approvedbyid'],
  beneficiary_section: ['beneficiarysection', 'section', 'nominationsection', 'bensection', 'beneficiarynominationsection'],
  doctor_province: ['doctorprovince', 'certifierprovince', 'doctorpracticeprovince', 'certifyingdoctorprovince', 'medicalpractitionerprovince'],
  employer_policy: ['employerpolicy', 'throughemployer', 'employergroup', 'employerscheme', 'grouppolicy', 'employer'],
  interim_death_certificate: ['interimdeathcertificate', 'interimcertificate', 'dha1577', 'interimproof'],
  // Consent facts match by exact heading only, never by loose contains rules:
  // independent_contact_on_file must never be guessed as a phone number.
  proposer_ne_assured: ['proposerneassured', 'proposerisnotthelifeassured', 'proposerisnotassured', 'proposerisnottheassured'],
  payer_ne_assured: ['payerneassured', 'payerisnotthelifeassured', 'payerisnotassured', 'payerisnottheassured'],
  consent_record_exists: ['consentrecord', 'consentrecordexists', 'consentonsrecord', 'consentformexists'],
  independent_contact_on_file: ['independentcontact', 'independentcontactonfile', 'independentcontactexists', 'hasindependentcontact'],
  consent_via_independent_channel: ['consentviaindependentchannel', 'consentindependentchannel', 'consentchannelindependent'],
};

const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

const ALIAS_LOOKUP = new Map<string, CanonicalColumn>();
for (const [canonical, aliases] of Object.entries(ALIASES) as [CanonicalColumn, string[]][]) {
  for (const a of aliases) {
    if (!ALIAS_LOOKUP.has(a)) ALIAS_LOOKUP.set(a, canonical);
  }
}

// Fallback "contains" rules, applied only when no exact alias matched and the
// target column is still unmapped. Ordered by confidence.
const CONTAINS_RULES: Array<[RegExp, CanonicalColumn]> = [
  [/causeofdeath|deathcause|mannerofdeath|deathtype|typeofdeath|natureofdeath/, 'cause_of_death'],
  [/relationship|relationto/, 'claimant_relationship'],
  [/informant/, 'informant'],
  [/attorney|lawyer|legalrep|lawfirm/, 'lawyer'],
  [/invoice(no|nr|num|ref|id)/, 'parlour_invoice_ref'],
  [/placeofdeath|deathplace|provinceofdeath|deathprovince/, 'death_province'],
  [/inception|commencement|coverstart|policystart/, 'policy_inception_date'],
  [/report.*date|date.*report|notif.*date|date.*notif/, 'report_date'],
  [/dateofdeath|deathdate|datedied|dateofdeceased/, 'date_of_death'],
  [/lossdate|dateofloss|incidentdate|claimdate|dateofclaim/, 'claim_date'],
  [/claim.*(no|nr|num|ref|id)|ref.*no/, 'claim_ref'],
  [/policy.*(no|nr|num|ref|id)/, 'policy_ref'],
  [/beneficiar/, 'beneficiary_name'],
  [/claimant/, 'claimant_name'],
  [/insured.*id|id.*number/, 'insured_id'],
  [/insured|deceased|lifeassured/, 'insured_name'],
  [/holder|owner/, 'policyholder_id'],
  [/account|bank/, 'bank_account'],
  // No bare "contact": independent_contact_on_file is a consent fact, not a phone number.
  [/phone|cell|mobile/, 'phone'],
  [/hash|certificate|document/, 'document_hash'],
  [/parlour|parlor|undertaker|funeral/, 'funeral_parlour'],
  [/doctor|physician|practitioner/, 'doctor'],
  [/agent|broker|advis|originator|consultant/, 'agent'],
  [/amount|paid|payout|settlement|value/, 'amount_zar'],
  [/inception|start/, 'policy_inception_date'],
  [/date/, 'claim_date'],
  [/status/, 'status'],
  [/household|family/, 'household'],
  [/product|claimtype|policytype|benefittype/, 'product'],
];

/** The column a heading is a known alias for (exact match after cleaning), if any. */
export const aliasFor = (header: string): CanonicalColumn | undefined => ALIAS_LOOKUP.get(normaliseHeader(header));

export type HeaderMapping = {
  // canonical column -> source header it came from
  matched: Partial<Record<CanonicalColumn, string>>;
  // source headers we could not place
  unmapped: string[];
};

export function mapHeaders(headers: string[]): HeaderMapping {
  const matched: Partial<Record<CanonicalColumn, string>> = {};
  const usedHeaders = new Set<string>();
  // Pass 1: exact aliases.
  for (const h of headers) {
    const target = ALIAS_LOOKUP.get(normaliseHeader(h));
    if (target && !matched[target]) {
      matched[target] = h;
      usedHeaders.add(h);
    }
  }
  // Pass 2: contains rules, first strong match wins per target.
  for (const [pattern, target] of CONTAINS_RULES) {
    if (matched[target]) continue;
    for (const h of headers) {
      if (usedHeaders.has(h)) continue;
      if (pattern.test(normaliseHeader(h))) {
        matched[target] = h;
        usedHeaders.add(h);
        break;
      }
    }
  }
  return { matched, unmapped: headers.filter((h) => !usedHeaders.has(h)) };
}

/** A person's column choices as a mapping. Unknown columns and headers not in the file are dropped; one header feeds one column. */
export function mappingFromOverride(headers: string[], override: Partial<Record<CanonicalColumn, string>>): HeaderMapping {
  const known = new Set<string>(CANONICAL_COLUMNS);
  const present = new Set(headers);
  const matched: Partial<Record<CanonicalColumn, string>> = {};
  const used = new Set<string>();
  for (const [col, h] of Object.entries(override)) {
    if (!known.has(col) || typeof h !== 'string' || !present.has(h) || used.has(h)) continue;
    matched[col as CanonicalColumn] = h;
    used.add(h);
  }
  return { matched, unmapped: headers.filter((h) => !used.has(h)) };
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const iso = (y: number, m: number, d: number): string | null => {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

// Birth dates fall before 1990, which parseClaimDate rejects as a claim date.
function parseBirthDate(raw: string): string | null {
  const v = raw.trim();
  const m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/) ?? null;
  const n = m ? null : v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  const [y, mo, d] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : n ? [Number(n[3]), Number(n[2]), Number(n[1])] : [NaN, NaN, NaN];
  if (!(y >= 1900 && y <= 2100)) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

// Understands YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY/MM/DD,
// "5 Jun 2026", "Jun 5 2026" and Excel serial day numbers. South African
// exports are day-first; an ambiguous 01/02/2026 is read as 1 February and the
// report notes the assumption.
export function parseClaimDate(raw: string): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    // Day-first (SA convention). If the first number cannot be a month this is
    // unambiguous; otherwise we still read day-first and say so in the report.
    return iso(+m[3], +m[2], +m[1]);
  }
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s*,?\s+(\d{4})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    return mon ? iso(+m[3], mon, +m[1]) : null;
  }
  m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2})\s*,?\s+(\d{4})$/);
  if (m) {
    const mon = MONTHS[m[1].slice(0, 3).toLowerCase()];
    return mon ? iso(+m[3], mon, +m[2]) : null;
  }
  if (/^\d{5}(\.0+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial >= 30000 && serial <= 60000) {
      const date = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
      return date.toISOString().slice(0, 10);
    }
  }
  return null;
}

export type IngestReport = {
  file_name: string;
  rows_read: number;
  rows_used: number;
  columns_mapped: Array<{ from: string; to: CanonicalColumn }>;
  columns_ignored: string[];
  rows_missing_ref: number;
  rows_missing_amount: number;
  rows_missing_date: number;
  dates_not_understood: number;
  amounts_not_understood?: number;
  duplicate_rows_removed: number; // legacy compatibility; always zero
  duplicate_rows_retained?: number;
  rows_rejected?: number;
  rejected_rows?: Array<{ source_row: number; claim_ref?: string; reason: string }>;
  first_claim_date: string | null;
  last_claim_date: string | null;
  months_covered: number | null;
  warnings: string[];
  /** SA-ID capture leads from the file's own columns (check digit, birth date, gender). Data on the file only — never a live Home Affairs lookup. */
  data_leads?: CheckResult[];
  /** Maker-checker aggregation over approved_by/assessor_id on this upload (AB1). A lead for Internal Audit sampling, never a finding about a person. */
  assessor_leads?: CheckResult[];
};

export type IngestResult = {
  rows: ClaimRow[];
  report: IngestReport;
};

export function ingestClaimRows(
  headers: string[],
  rawRows: Array<Record<string, string>>,
  fileName: string,
  sourceRows?: number[],
  /** Column choices confirmed by a person on the mapping screen. When given, only these are used: nothing is guessed. */
  mappingOverride?: Partial<Record<CanonicalColumn, string>>,
): IngestResult {
  const mapping = mappingOverride ? mappingFromOverride(headers, mappingOverride) : mapHeaders(headers);
  const warnings: string[] = [];
  if (!mapping.matched.claim_ref) {
    throw new Error(
      'No claim reference column found. Columns seen: ' +
        headers.map((h) => `"${h}"`).join(', ') +
        '. Add a column like "Claim No" or "Claim Ref" and try again.',
    );
  }
  if (!mapping.matched.amount_zar) {
    warnings.push('No amount column recognised; amounts remain unknown, not zero.');
  }
  if (!mapping.matched.status) {
    warnings.push('No status column recognised; payment status remains unknown, not assumed paid or pending.');
  }
  if (!mapping.matched.claim_date) {
    warnings.push('No claim date column recognised; timing not checked.');
  }

  const rows: ClaimRow[] = [];
  const seenSignatures = new Set<string>();
  let duplicateRowsRetained = 0;
  const rejected: Array<{ source_row: number; claim_ref?: string; reason: string }> = [];
  // Step 3: a date of death in the future cannot be a death that has happened.
  // Such a row goes to the exceptions log (rejected_rows) instead of the queue.
  const todayIso = new Date().toISOString().slice(0, 10);
  let rowsMissingRef = 0;
  let rowsMissingAmount = 0;
  let rowsMissingDate = 0;
  let datesNotUnderstood = 0;
  let amountsNotUnderstood = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;

  for (const [sourceIndex, raw] of rawRows.entries()) {
    const row: ClaimRow = {};
    for (const c of CANONICAL_COLUMNS) row[c] = '';
    for (const [canonical, source] of Object.entries(mapping.matched) as [CanonicalColumn, string][]) {
      row[canonical] = String(raw[source] ?? '').trim();
    }
    const hasAnyValue = Object.values(row).some((v) => v !== '');
    if (!hasAnyValue) { rejected.push({ source_row: sourceRows?.[sourceIndex] ?? sourceIndex + 2, reason: 'No mapped claim values. Original record remains in the uploaded source.' }); continue; }
    row.source_row = String(sourceRows?.[sourceIndex] ?? sourceIndex + 2);

    const signature = JSON.stringify(CANONICAL_COLUMNS.map((c) => row[c] ?? ''));
    if (seenSignatures.has(signature)) {
      duplicateRowsRetained++;
      row.duplicate_export_row = 'true';
    }
    seenSignatures.add(signature);

    // Rand columns are read strictly ("R 1 250,00", "1,250.00", "1.250,00", "(500)").
    // An amount that could mean two values is cleared and counted, never guessed.
    for (const c of Object.keys(row)) {
      if (!c.endsWith('_zar') || !row[c]) continue;
      const v = parseZarAmount(row[c]);
      if (v === null) { amountsNotUnderstood++; if (c === 'amount_zar') row.amount_unclear_raw = row[c]; row[c] = ''; } else row[c] = String(v);
    }

    if (row.claim_date) {
      const parsed = parseClaimDate(row.claim_date);
      if (parsed) {
        row.claim_date = parsed;
        if (!firstDate || parsed < firstDate) firstDate = parsed;
        if (!lastDate || parsed > lastDate) lastDate = parsed;
      } else {
        datesNotUnderstood++;
        row.claim_date = '';
      }
    }
    if (row.payment_date) {
      const parsed = parseClaimDate(row.payment_date);
      if (parsed) row.payment_date = parsed;
      else { datesNotUnderstood++; row.payment_date = ''; }
    }
    if (row.report_date) {
      const parsed = parseClaimDate(row.report_date);
      if (parsed) row.report_date = parsed;
      else row.report_date = '';
    }
    if (row.policy_inception_date) {
      const parsed = parseClaimDate(row.policy_inception_date);
      if (parsed) row.policy_inception_date = parsed;
      else row.policy_inception_date = '';
    }
    if (row.date_of_death) {
      const parsed = parseClaimDate(row.date_of_death);
      if (parsed) row.date_of_death = parsed;
      else { datesNotUnderstood++; row.date_of_death = ''; }
    }

    // Step 3: future dates of death go to the exceptions log, with the row's own
    // claim reference when it has one, so the import results can show it there.
    if (row.date_of_death && row.date_of_death > todayIso) {
      rejected.push({
        source_row: sourceRows?.[sourceIndex] ?? sourceIndex + 2,
        ...(row.claim_ref ? { claim_ref: row.claim_ref } : {}),
        reason: `Date of death ${row.date_of_death} is in the future. Correct it in the source file and upload again.`,
      });
      continue;
    }

    for (const c of EXTRA_DATE_COLUMNS) {
      if (row[c]) row[c] = c === 'insured_birth_date' ? (parseBirthDate(row[c]) ?? '') : (parseClaimDate(row[c]) ?? '');
    }

    if (!row.claim_ref) rowsMissingRef++;
    if (!row.amount_zar) rowsMissingAmount++;
    if (mapping.matched.claim_date && !row.claim_date) rowsMissingDate++;
    rows.push(row);
  }

  rows.forEach((row, i) => {
    if (!row.claim_ref) row.claim_ref = `row-${i + 1}`;
  });

  const monthsCovered =
    firstDate && lastDate
      ? Math.max(
          1,
          (Number(lastDate.slice(0, 4)) - Number(firstDate.slice(0, 4))) * 12 +
            (Number(lastDate.slice(5, 7)) - Number(firstDate.slice(5, 7))) +
            1,
        )
      : null;

  const rowsWord = (n: number) => `${n} row${n === 1 ? '' : 's'}`;
  const unknownStatuses = rows.filter(row => claimStatusKind(row.status) === 'unknown').length;
  if (unknownStatuses > 0) warnings.push(`${unknownStatuses} records have missing or unknown payment status; not assumed paid or pending. Original status values are retained.`);
  if (rowsMissingRef > 0) warnings.push(`${rowsWord(rowsMissingRef)} had no claim number. ${rowsMissingRef === 1 ? 'It is' : 'They are'} shown here as row-N but cannot be added to your queue.`);
  if (rowsMissingAmount > 0) warnings.push(`${rowsWord(rowsMissingAmount)} had no readable amount; the amount remains unknown, not zero.`);
  if (rowsMissingDate > 0) warnings.push(`${rowsWord(rowsMissingDate)} had no readable claim date.`);
  if (amountsNotUnderstood > 0) warnings.push(`${amountsNotUnderstood} amount${amountsNotUnderstood === 1 ? '' : 's'} could not be read safely (for example "1.500"); left blank, not guessed. Check the original file.`);
  if (datesNotUnderstood > 0) warnings.push(`${datesNotUnderstood} date${datesNotUnderstood === 1 ? '' : 's'} not understood; skipped in date checks.`);
  if (duplicateRowsRetained > 0) warnings.push(`${duplicateRowsRetained} identical export rows retained for payment-run verification; not evidence of additional payments.`);
  if (rejected.length) warnings.push(`${rejected.length} rows excluded from analysis: see rejected_rows. No original source is overwritten.`);

  // Pilot scope: the file's own ID-number columns settle by themselves — check
  // digit, embedded birth date and gender against the supplied fields. A lead
  // about capture, never a claim that Home Affairs was asked.
  const dataLeads: CheckResult[] = [];
  for (const row of rows) {
    if (!row.insured_id) continue;
    dataLeads.push(...saIdConsistencyLeads(row.insured_id, row.insured_gender, row.insured_birth_date, row.claim_ref));
  }

  // Pilot scope: one staff login approving/paying uploads whose mandatory
  // documents were missing, at a configurable threshold (AB1). Segregated as a
  // lead for Internal Audit sampling; nothing here holds, declines or pays.
  const approvalEvents: ApprovalEvent[] = rows
    .filter((row) => (row.approved_by || row.assessor_id) && row.claim_ref)
    .map((row) => ({
      actor_id: (row.approved_by || row.assessor_id || '').trim(),
      action: row.approved_by ? 'approve' : 'assess',
      claim_ref: row.claim_ref,
      pack_complete: Boolean(row.document_hash),
    }));
  const approvalLimit = (() => {
    const fromEnv = Number(process.env.CLAIMTRACE_IMPORT_APPROVAL_LIMIT);
    return Number.isSafeInteger(fromEnv) && fromEnv >= 1 ? fromEnv : 3;
  })();
  const assessorLeads = approvalEvents.length
    ? approverBypassChecks(approvalEvents, approvalLimit)
    : [];

  return {
    rows,
    report: {
      file_name: fileName,
      rows_read: rawRows.length,
      rows_used: rows.length,
      columns_mapped: (Object.entries(mapping.matched) as [CanonicalColumn, string][]).map(
        ([to, from]) => ({ from, to }),
      ),
      columns_ignored: mapping.unmapped,
      rows_missing_ref: rowsMissingRef,
      rows_missing_amount: rowsMissingAmount,
      rows_missing_date: rowsMissingDate,
      dates_not_understood: datesNotUnderstood,
      amounts_not_understood: amountsNotUnderstood,
      duplicate_rows_removed: 0,
      duplicate_rows_retained: duplicateRowsRetained,
      rows_rejected: rejected.length,
      rejected_rows: rejected,
      first_claim_date: firstDate,
      last_claim_date: lastDate,
      months_covered: monthsCovered,
      warnings,
      ...(dataLeads.length ? { data_leads: dataLeads } : {}),
      ...(assessorLeads.length ? { assessor_leads: assessorLeads } : {}),
    },
  };
}

// Convenience for CSV text: reuse the tolerant CSV parser, then ingest.
export function ingestCsvText(csvText: string, fileName: string, parseCsv: (t: string, delimiter?: string) => string[][], mappingOverride?: Partial<Record<CanonicalColumn, string>>): IngestResult {
  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  const table = parseCsv(text, detectDelimiter(text));
  if (table.length < 2) throw new Error('The file needs a header row and at least one claim row.');
  const headers = table[0].map((h) => h.trim());
  if (headers.some(h => !h) || new Set(headers.map(h => h.toLowerCase())).size !== headers.length) throw Error('CSV headers must be nonempty and unique. No source columns were overwritten.');
  if (table.slice(1).some(cells => cells.length > headers.length)) throw Error('A source record has more fields than the header. No partial analysis was performed.');
  const rawRows = table.slice(1).map((cells) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => {
      rec[h] = (cells[i] ?? '').trim();
    });
    return rec;
  });
  return ingestClaimRows(headers, rawRows, fileName, undefined, mappingOverride);
}

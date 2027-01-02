import test from 'node:test';
import assert from 'node:assert/strict';
import { assessExtractedDocuments, extractDocument, parseDocumentDate, parseRandValue, recogniseDocumentType, serialMismatchFindings, isKnownLabelText, causeCategory } from './extract';
import { syntheticValidSaId } from '../engine/syntheticSaId';

// Fictional layouts mirror the worked-example documents (label, then value).
// ID numbers are built at run time; no real person's details anywhere.
const ID = syntheticValidSaId('790502461208'); // 1979-05-02, female digits

const BI1663 = [
  'Department of Home Affairs (fictional mock-up)',
  'BI-1663 Notification of Death',
  `Deceased full names  Thandiwe Mokoena`,
  `ID number  ${ID}`,
  'Date of birth  2 May 1979',
  'Date of death  22 November 2026',
  'Place of death  Johannesburg, Gauteng (fictional)',
  'Cause of death  Natural - myocardial infarction (fictional)',
].join('\n');

const SMART_ID = [
  'Department of Home Affairs (fictional mock-up)',
  'Smart ID Card - Deceased (copy)',
  'Surname  MOKOENA',
  'Names  THANDIWE',
  `ID number  ${ID}`,
  'Date of birth  2 May 1979',
  'Citizenship  South African',
].join('\n');

const STATEMENT = [
  'Sample Bank (fictional)',
  'Bank Statement - Payout Account',
  'Statement period  1 - 30 November 2026 - fictional',
  'Account holder  T MOKOENA',
  'Account number  **** **** 5001 (SYN-ACC-5001)',
  'Opening balance  R1 000.00',
  '2026-11-01  Opening deposit  500.00  1500.00',
  '2026-11-05  Funeral parlour payment  -400.00  1100.00',
  'Closing balance  R1 100.00',
].join('\n');

const INVOICE = [
  'Serenity Funeral Parlour (fictional)',
  'Funeral Invoice & Registration',
  'Invoice FN-2026-4471 - fictional',
  'Deceased  Thandiwe Mokoena',
  'Service date  29 November 2026',
  'Funeral service  R42 500',
  'Coffin and decor  R14 000',
  'Transport  R8 000',
  'Invoice total  R64 500',
].join('\n');

const CLAIM_FORM = [
  'Safrican Funeral Assurance (fictional)',
  'TR4716 Claim Form',
  'Policy number  SYN-5101',
  'Insured (deceased)  Thandiwe Mokoena',
  `ID number (as written on form)  ${ID}`,
  'Date of death  21 November 2026',
  'Claimant  Sipho Mokoena (brother)',
  'Beneficiary  Sipho Mokoena',
  'Payout bank account  Sample Bank ****5001 (SYN-ACC-5001)',
  'Amount claimed  R64 500',
].join('\n');

test('recognition names each document kind on positive evidence, and leaves a letter unknown', () => {
  assert.equal(recogniseDocumentType(BI1663), 'death_certificate');
  assert.equal(recogniseDocumentType(SMART_ID), 'id_document');
  assert.equal(recogniseDocumentType(STATEMENT), 'bank_statement');
  assert.equal(recogniseDocumentType(INVOICE), 'invoice');
  assert.equal(recogniseDocumentType(CLAIM_FORM), 'claim_form');
  assert.equal(recogniseDocumentType('Dear sir,\nThank you for your letter about the policy.'), 'unknown');
  // A claim form whose checklist mentions death certificates and BI forms is
  // still a claim form: its own title outranks the checklist mentions.
  const checklistForm = [
    'FUNERAL CLAIM FORM',
    'Fictional mock-up - SYNTHETIC',
    'To expedite your claim, kindly forward all claim documents listed below:',
    '1. Copy of the official death certificate. 2. Completed BI/DHA-1663 form. 3. Claimant bank statement.',
    'Date of death  14 October 2026',
    'Amount claimed  R50 000',
  ].join('\n');
  assert.equal(recogniseDocumentType(checklistForm), 'claim_form');
});

test('dates and rand amounts parse from the shapes documents actually carry', () => {
  assert.equal(parseDocumentDate('22 November 2026'), '2026-11-22');
  assert.equal(parseDocumentDate('2026-11-22'), '2026-11-22');
  assert.equal(parseDocumentDate('22/11/2026'), '2026-11-22');
  assert.equal(parseDocumentDate('1963/13/22'), null, 'month 13 is not a date');
  assert.equal(parseDocumentDate('30 February 2026'), null);
  assert.equal(parseRandValue('R4 812.44'), 4812.44);
  assert.equal(parseRandValue('R180 000'), 180000);
  assert.equal(parseRandValue('-400.00'), -400);
  assert.equal(parseRandValue('R64 500'), 64500);
  assert.equal(parseRandValue('not money'), null);
  // Shapes found by probing real-world variants of the same documents.
  assert.equal(parseDocumentDate('22 Nov 2026'), '2026-11-22', 'abbreviated month name');
  assert.equal(parseDocumentDate('5 Feb. 2026'), '2026-02-05', 'abbreviated month with full stop');
  assert.equal(parseRandValue('(400,00)'), -400, 'parenthesised negative, decimal comma');
  assert.equal(parseRandValue('R(1 000,00)'), -1000);
});

test('BI-1663 fields are pulled by label, dates normalised', () => {
  const doc = extractDocument(BI1663);
  assert.equal(doc.type, 'death_certificate');
  assert.equal(doc.values.deceased_name, 'Thandiwe Mokoena');
  assert.equal(doc.values.id_number, ID);
  assert.equal(doc.values.date_of_birth, '1979-05-02');
  assert.equal(doc.values.date_of_death, '2026-11-22');
  assert.match(doc.values.cause_of_death ?? '', /myocardial/);
});

test('smart ID: printed birth date that disagrees with the ID digits is a finding; agreement is silent', () => {
  const agree = assessExtractedDocuments([{ label: 'the smart ID', doc: extractDocument(SMART_ID) }]);
  assert.equal(agree.findings.filter((f) => f.kind === 'date_conflict').length, 0);
  const wrongPrint = SMART_ID.replace('2 May 1979', '4 May 1979');
  const disagree = assessExtractedDocuments([{ label: 'the smart ID', doc: extractDocument(wrongPrint) }]);
  const conflict = disagree.findings.find((f) => f.kind === 'date_conflict');
  assert.ok(conflict, 'printed 4 May vs encoded 2 May is flagged');
  assert.match(conflict.summary, /1979-05-04.*1979-05-02/);
  assert.equal(disagree.pack.checks.find((c) => c.id === 'id_birth')?.result, 'inconsistent');
});

test('month-13 ID inside a recognised document still produces the birth-date finding', () => {
  const impossible = syntheticValidSaId('631322020208');
  const text = SMART_ID.replace(ID, impossible).replace('2 May 1979', '1963/13/22');
  const { findings } = assessExtractedDocuments([{ label: 'the smart ID', doc: extractDocument(text) }]);
  assert.ok(findings.some((f) => f.kind === 'invalid_id_birth_date'));
});

test('bank statement: balances, holder and transaction lines are read; broken arithmetic is caught by the existing checks', () => {
  const doc = extractDocument(STATEMENT);
  assert.equal(doc.type, 'bank_statement');
  assert.equal(doc.values.account_holder, 'T MOKOENA');
  assert.equal(doc.transactions.length, 2);
  assert.equal(doc.transactions[1].amount, -400);
  assert.equal(doc.transactions[1].balance, 1100);
  const clean = assessExtractedDocuments([{ label: 'the statement', doc }]);
  assert.equal(clean.pack.checks.find((c) => c.id === 'statement_total')?.result, 'consistent');
  assert.equal(clean.pack.checks.find((c) => c.id === 'running_balance')?.result, 'consistent');

  const brokenText = STATEMENT.replace('R1 100.00', 'R11 100.00');
  const broken = assessExtractedDocuments([{ label: 'the statement', doc: extractDocument(brokenText) }]);
  assert.equal(broken.pack.checks.find((c) => c.id === 'statement_total')?.result, 'inconsistent', 'R10 000 unexplained gap (pack fault 07 shape)');
});

test('invoice: line items are read and summed against the stated total', () => {
  const doc = extractDocument(INVOICE);
  assert.equal(doc.type, 'invoice');
  assert.equal(doc.values.invoice_number, 'FN-2026-4471');
  assert.deepEqual(doc.invoiceLineAmounts, [42500, 14000, 8000]);
  const clean = assessExtractedDocuments([{ label: 'the invoice', doc }]);
  assert.equal(clean.findings.filter((f) => f.kind === 'balance_math_mismatch').length, 0);
  const wrong = extractDocument(INVOICE.replace('R64 500', 'R60 000'));
  const flagged = assessExtractedDocuments([{ label: 'the invoice', doc: wrong }]);
  assert.ok(flagged.findings.some((f) => f.kind === 'balance_math_mismatch' && /add up to R64500/.test(f.summary)));
});

test('a statement with balances but no readable transaction lines cannot verify arithmetic (never a false mismatch)', () => {
  const summaryOnly = [
    'Sample Bank (fictional)', 'Bank Statement - Payout Account',
    'Account holder  T MOKOENA', 'Opening balance  R4 812.44', 'Closing balance  R3 129.87',
  ].join('\n');
  const { pack } = assessExtractedDocuments([{ label: 'the statement', doc: extractDocument(summaryOnly) }]);
  assert.equal(pack.checks.find((c) => c.id === 'statement_total')?.result, 'cannot_verify');
});

test('cross-document: claim-form date of death one day off the BI-1663 fails dc_date; claim amount vs invoice total is flagged', () => {
  const docs = [
    { label: 'the claim form', doc: extractDocument(CLAIM_FORM) },
    { label: 'the BI-1663', doc: extractDocument(BI1663) },
    { label: 'the invoice', doc: extractDocument(INVOICE) },
  ];
  const { pack, findings } = assessExtractedDocuments(docs);
  assert.equal(pack.checks.find((c) => c.id === 'dc_date')?.result, 'inconsistent', '21 Nov on form vs 22 Nov on BI-1663');
  assert.equal(pack.checks.find((c) => c.id === 'dc_name')?.result, 'consistent');
  assert.equal(findings.filter((f) => f.kind === 'balance_math_mismatch').length, 0, 'claimed R64 500 equals invoice total');

  const inflated = assessExtractedDocuments([
    { label: 'the claim form', doc: extractDocument(CLAIM_FORM.replace('R64 500', 'R180 000')) },
    { label: 'the invoice', doc: extractDocument(INVOICE) },
  ]);
  assert.ok(inflated.findings.some((f) => f.summary.includes('amount claimed (R180000.00)')));
});

test('single-spaced statement lines and parenthesised negatives still read as transactions', () => {
  const text = [
    'Bank Statement - Payout Account',
    'Account holder T MOKOENA',
    'Opening balance R1 000,00',
    '2026-11-01 Deposit 500,00 1500,00',
    '2026-11-05 Payment (400,00) 1100,00',
    'Closing balance R1 100,00',
  ].join('\n');
  const doc = extractDocument(text);
  assert.equal(doc.type, 'bank_statement');
  assert.equal(doc.transactions.length, 2);
  assert.equal(doc.transactions[1].amount, -400);
  const { pack } = assessExtractedDocuments([{ label: 'the statement', doc }]);
  assert.equal(pack.checks.find((c) => c.id === 'running_balance')?.result, 'consistent');
  assert.equal(pack.checks.find((c) => c.id === 'statement_total')?.result, 'consistent');
});

test('abbreviated-month and next-line certificate values are read', () => {
  const text = [
    'Abridged Death Certificate',
    'Deceased',
    'Thandiwe Mokoena',
    'ID number',
    ID,
    'Date of death',
    '22 Nov 2026',
  ].join('\n');
  const doc = extractDocument(text);
  assert.equal(doc.type, 'death_certificate');
  assert.equal(doc.values.date_of_death, '2026-11-22');
  assert.equal(doc.values.deceased_name, 'Thandiwe Mokoena');
});

test('cause of death told two ways, and a form signed long after the death, are flagged', () => {
  const form = [
    'TR4716 Claim Form',
    'Insured (deceased)  Thandiwe Mokoena',
    `ID number  ${ID}`,
    'Cause of death  Accident',
    'Date of death  14 October 2026',
    'Signature date  31 December 2026',
  ].join('\n');
  const { findings, pack } = assessExtractedDocuments([
    { label: 'the claim form', doc: extractDocument(form) },
    { label: 'the BI-1663', doc: extractDocument(BI1663.replace('22 November 2026', '14 October 2026')) },
  ]);
  assert.ok(findings.some((f) => f.kind === 'cause_mismatch'), 'Accident on the form vs Natural on the certificate');
  assert.ok(findings.some((f) => f.kind === 'date_conflict' && /78 days after/.test(f.summary)), 'signed 78 days after death');
  assert.equal(pack.checks.find((c) => c.id === 'dc_date')?.result, 'consistent');
});

test('a statement ending long before the death is flagged as stale', () => {
  const form = [
    'TR4716 Claim Form',
    'Insured (deceased)  Thandiwe Mokoena',
    'Date of death  14 October 2026',
  ].join('\n');
  const stale = [
    'Bank Statement - Payout Account',
    'Account holder  T MOKOENA',
    'Statement period  2026-01-01 to 2026-01-31',
    'Opening balance  R1 000,00',
    '2026-01-10  Deposit  500,00  1500,00',
    'Closing balance  R1 500,00',
  ].join('\n');
  const { findings } = assessExtractedDocuments([
    { label: 'the claim form', doc: extractDocument(form) },
    { label: 'the statement', doc: extractDocument(stale) },
  ]);
  assert.ok(findings.some((f) => f.kind === 'date_conflict' && /bank statement ends on 2026-01-31/.test(f.summary)));
});

test('per-page serials: a swapped page is flagged, identical serials stay silent', () => {
  const pages = [
    'BI-1663 Notification of Death\nForm serial  BI-FIC-1663-004471\nDate of death  22 November 2026',
    'BI-1663 Notification of Death (continued)\nForm serial  BI-FIC-1663-004471',
    'BI-1663 Notification of Death (continued)\nForm serial  BI-FIC-1663-004417',
  ];
  const found = serialMismatchFindings('the BI-1663', pages);
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'serial_mismatch');
  assert.match(found[0].summary, /004471.*004417/);
  const same = serialMismatchFindings('the BI-1663', [pages[0], pages[1]]);
  assert.equal(same.length, 0);
});

// Two-column failure shape at text level: reading order gives each label the
// NEXT label as its "value". The guard must refuse those pairings, leave the
// fields unread, and say so — never present a label as a value.
test('label-as-value guard: a known label string is never accepted as a value', () => {
  assert.equal(isKnownLabelText('Date of birth'), true);
  assert.equal(isKnownLabelText('Sex'), true);
  assert.equal(isKnownLabelText('Cause of death  Accident'), true);
  assert.equal(isKnownLabelText('Thandiwe Mokoena'), false);
  assert.equal(isKnownLabelText('Natural causes'), false);

  const columnMajor = [
    'BI-1663 Notification of Death',
    'Deceased full names',
    'ID number',
    'Date of birth',
    'Date of death',
    'Sex',
    'Cause of death',
    'Thandiwe Mokoena',
    'ABC12345 (passport)',
    '2 May 1979',
    '22 November 2026',
    'Natural causes',
  ].join('\n');
  const doc = extractDocument(columnMajor);
  assert.equal(doc.values.deceased_name, undefined, 'must not read "ID number" as the name');
  assert.equal(doc.values.id_number, undefined, 'must not read "Date of birth" as the ID number');
  assert.equal(doc.values.date_of_death, undefined, 'must not read "Sex" as the date of death');
  assert.ok((doc.unreadLabels ?? []).includes('deceased_name'));
  assert.ok((doc.unreadLabels ?? []).includes('id_number'));
  assert.ok((doc.unreadLabels ?? []).includes('date_of_death'));

  const { findings, pack } = assessExtractedDocuments([{ label: 'the BI-1663', doc }]);
  assert.ok(findings.some((f) => f.kind === 'field_unread' && f.severity === 'info' && /left unread/.test(f.summary)));
  assert.equal(pack.checks.find((c) => c.id === 'dc_date')?.result, 'cannot_verify', 'unread is reported as cannot verify, never as a fact');
});

test('two-column text with values beside labels still reads every field', () => {
  const text = [
    'BI-1663 Notification of Death',
    `Deceased full names  Thandiwe Mokoena`,
    `ID number  ${ID}`,
    'Date of birth  2 May 1979',
    'Date of death  22 November 2026',
    'Sex  F',
    'Cause of death  Natural causes',
  ].join('\n');
  const doc = extractDocument(text);
  assert.equal(doc.values.id_number, ID);
  assert.equal(doc.values.date_of_death, '2026-11-22');
  assert.equal(doc.unreadLabels, undefined);
});

// Live-pack gluing shapes (Jan 2027): a value ends where the next known
// label begins, labels may sit mid-row, and "[X]" marks the chosen option.
test('glued rows split at label boundaries in both directions', () => {
  const dc = extractDocument([
    'BI-1663 Notification of Death',
    'Deceased full names  Themba Elias Radebe',
    `ID number  ${ID}`,
    'Date of death  14 October 2026',
    'Place of death  Fictional Provincial Hospital, Pretoria, Cause of death  Natural causes',
  ].join('\n'));
  assert.equal(dc.values.place_of_death, 'Fictional Provincial Hospital, Pretoria');
  assert.equal(dc.values.cause_of_death, 'Natural causes');

  const id = extractDocument([
    'Smart ID Card',
    'Surname  Radebe  Names  Themba Elias',
    `ID number  ${ID}`,
    'Gender  M  Nationality  RSA',
    'Date of birth  5 March 1981',
  ].join('\n'));
  assert.equal(id.values.surname, 'Radebe');
  assert.equal(id.values.names, 'Themba Elias');
  assert.equal(id.values.gender, 'M');
  assert.equal(id.values.nationality, 'RSA');

  const st = extractDocument([
    'Bank Statement - Payout Account',
    'Account holder  Ubuntu Farewell Services (Pty) Ltd  Account number  1000087109',
    'Opening balance  R1 000,00',
    'Closing balance  R1 100,00',
  ].join('\n'));
  assert.equal(st.values.account_holder, 'Ubuntu Farewell Services (Pty) Ltd');
  assert.equal(st.values.account_number, '1000087109');
});

test('bare "Date" beside "Signature of claimant" is the signature date; checkbox causes trim and mark correctly', () => {
  const form = extractDocument([
    'TR4716 Claim Form',
    'Insured (deceased)  Themba Elias Radebe',
    'Cause of death  [X] Natural [ ] Accident [ ] Suicide claimant',
    'Date of death  14 October 2026',
    'Signature of claimant  T E Radebe  Date  31 December 2026',
  ].join('\n'));
  assert.equal(form.values.cause_of_death, '[X] Natural [ ] Accident [ ] Suicide');
  assert.equal(form.values.signature_date, '2026-12-31');
  assert.equal(causeCategory(form.values.cause_of_death), 'natural');
  assert.equal(causeCategory('[ ] Natural [X] Accident [ ] Suicide'), 'unnatural');
  assert.equal(causeCategory('[X] Natural [X] Accident'), null, 'two marked options: ambiguous, say nothing');
  assert.equal(causeCategory('Natural causes'), 'natural');
});

test('a lone death certificate is never compared with itself', () => {
  const { pack } = assessExtractedDocuments([{ label: 'the BI-1663', doc: extractDocument(BI1663) }]);
  const dcDate = pack.checks.find((c) => c.id === 'dc_date');
  const dcName = pack.checks.find((c) => c.id === 'dc_name');
  assert.equal(dcDate?.result, 'cannot_verify');
  assert.match(dcDate?.detail ?? '', /no claim form in the pack/);
  assert.equal(dcName?.result, 'cannot_verify');
  assert.match(dcName?.detail ?? '', /no claim form in the pack/);
});

test('statement debit/credit columns carry the sign; CR/DR markers and balance aliases read', () => {
  assert.equal(parseRandValue('33 250,00 CR'), 33250);
  assert.equal(parseRandValue('12 400,00 DR'), -12400);
  const text = [
    'Bank Statement - Payout Account',
    'Account holder  Ubuntu Farewell Services (Pty) Ltd',
    'Account number  1000087109',
    'Balance brought forward  R42 350,00',
    'Date  Description  Debit  Credit  Balance',
    '2026-09-01  Bank charges  3 200,00     39 150,00',
    '2026-09-15  Premium received     6 500,00  45 650,00',
    '2026-09-29  Salaries  12 400,00     33 250,00',
    'Carried forward  R33 250,00',
  ].join('\n');
  const doc = extractDocument(text);
  assert.equal(doc.values.opening_balance, 'R42 350,00');
  assert.equal(doc.values.closing_balance, 'R33 250,00');
  assert.deepEqual(doc.transactions.map((t) => t.amount), [-3200, 6500, -12400]);
  const { pack } = assessExtractedDocuments([{ label: 'the statement', doc }]);
  assert.equal(pack.checks.find((c) => c.id === 'statement_total')?.result, 'consistent', '42,350 - 3,200 + 6,500 - 12,400 = 33,250');
  assert.equal(pack.checks.find((c) => c.id === 'running_balance')?.result, 'consistent');
});

test('all sixteen pack document types are recognised with fields, and the two misnamed types are fixed', () => {
  const cases: Array<[string, string[], Record<string, string>]> = [
    ['beneficiary_nomination', ['Beneficiary Nomination and Amendment History', 'Policy number  SYN-5101', 'Previous beneficiary  Old Person', 'Beneficiary  New Person', 'Date of change  3 September 2026'], { beneficiary_name: 'New Person', date_of_change: '2026-09-03' }],
    ['medical_certificate', ['Medical Certificate of Cause of Death', 'Deceased  Themba Elias Radebe', 'Date of death  14 October 2026', 'Cause of death  Natural causes', 'Registration number  MP-0414471'], { cause_of_death: 'Natural causes', registration_number: 'MP-0414471' }],
    ['saps_report', ['SAPS Accident Report', 'CAS number  CAS 412/09/2026', 'Date of accident  12 October 2026', 'Investigating officer  Sgt Dlamini'], { cas_number: 'CAS 412/09/2026', accident_date: '2026-10-12' }],
    ['postmortem_report', ['Post-Mortem and Forensic Report Summary', 'Date of post-mortem  16 October 2026', 'Manner of death  Natural'], { postmortem_date: '2026-10-16', manner_of_death: 'Natural' }],
    ['policy_schedule', ['Policy Schedule and Premium Ledger', 'Policy number  SYN-5101', 'Inception date  1 January 2020', 'Sum assured  R60 000'], { policy_number: 'SYN-5101', sum_assured: 'R60 000' }],
    ['physician_statement', ['Attending Physician Statement', 'Applicant  Themba Elias Radebe', 'Diagnosis  Hypertension', 'Application date  20 December 2019'], { applicant_name: 'Themba Elias Radebe', diagnosis: 'Hypertension' }],
    ['employer_details', ['Employer Details and Payslip', 'Employer  Fictional Logistics (Pty) Ltd', 'Employee number  EMP-7781', 'Gross pay  R25 000', 'Deductions  R4 000', 'Net pay  R21 000'], { employer_name: 'Fictional Logistics (Pty) Ltd', net_pay: 'R21 000' }],
    ['birth_certificate', ['Unabridged Birth Certificate', 'Full names of child  Naledi Radebe', 'Date of registration  9 May 2019', 'Registering office  Johannesburg Central'], { child_name: 'Naledi Radebe', registration_date: '2019-05-09' }],
    ['student_proof', ['Student Registration Proof', 'Student  Naledi Radebe', 'Institution  Fictional University'], { student_name: 'Naledi Radebe', institution: 'Fictional University' }],
    ['marriage_certificate', ['Marriage Certificate', 'Husband  Kabelo Radebe', 'Wife  Ayanda Radebe', 'Date of marriage  2 June 2018'], { spouse2_name: 'Ayanda Radebe', marriage_date: '2018-06-02' }],
    ['divorce_decree', ['Divorce Decree', 'Case number  1234/2025', 'Court  High Court, Pretoria', 'Date of order  30 May 2025'], { case_number: '1234/2025', order_date: '2025-05-30' }],
    ['letters_of_executorship', ['Letters of Executorship', 'Executor  Sipho Radebe', 'Date of appointment  11 November 2026', 'Estate account  EST-5519'], { executor_name: 'Sipho Radebe', estate_account: 'EST-5519' }],
    ['will', ['Last Will and Testament', 'I the undersigned  Themba Elias Radebe', 'Date signed  4 April 2024'], { testator_name: 'Themba Elias Radebe', signature_date: '2024-04-04' }],
    ['trust_deed', ['Trust Deed and Letters of Authority', 'Name of trust  Radebe Family Trust', 'Trustee  Sipho Radebe'], { trust_name: 'Radebe Family Trust', trustee_names: 'Sipho Radebe' }],
    ['deed_of_cession', ['Deed of Cession and Lender Release', 'Lender  Fictional Bank Ltd', 'Date of cession  8 August 2026'], { lender_name: 'Fictional Bank Ltd', cession_date: '2026-08-08' }],
    ['proof_of_residence', ['Proof of Residence', 'Address  12 Fictional Street, Johannesburg', 'Cell number  0821234567'], { address: '12 Fictional Street, Johannesburg', cell_number: '0821234567' }],
    ['burial_order', ['Burial Order', 'The death certificate must be presented with this order.', 'Deceased  Themba Elias Radebe', 'Date of burial  20 October 2026'], { deceased_name: 'Themba Elias Radebe', burial_date: '2026-10-20' }],
    ['third_party_payment_declaration', ['Third-Party Payment Declaration', 'Declarant  Ubuntu Farewell Services', 'Invoice reference  PAY-2210', 'Amount paid  R58 000'], { declarant: 'Ubuntu Farewell Services', amount: 'R58 000' }],
  ];
  for (const [expected, lines, fields] of cases) {
    const doc = extractDocument(lines.join('\n'));
    assert.equal(doc.type, expected, `${expected} recognised`);
    for (const [k, v] of Object.entries(fields)) assert.equal(doc.values[k], v, `${expected}.${k}`);
  }
  // The declaration's "Invoice reference" line must not become an invoice number.
  const declaration = extractDocument(cases[cases.length - 1][1].join('\n'));
  assert.notEqual(declaration.values.invoice_number, 'reference');
});

test('employer payslip arithmetic and parent-ID checks feed the existing findings', () => {
  const payslip = extractDocument([
    'Employer Details and Payslip',
    'Employer  Fictional Logistics (Pty) Ltd',
    'Gross pay  R25 000',
    'Deductions  R4 000',
    'Net pay  R21 500',
  ].join('\n'));
  const { findings } = assessExtractedDocuments([{ label: 'the payslip', doc: payslip }]);
  assert.ok(findings.some((f) => f.kind === 'balance_math_mismatch' && /net pay/.test(f.summary)), '25,000 - 4,000 != 21,500');

  const badFatherId = '8001015009085'; // valid-shaped, wrong check digit (gate-safe: invalid)
  const birth = extractDocument([
    'Unabridged Birth Certificate',
    'Full names of child  Naledi Radebe',
    `Father ID number  ${badFatherId}`,
  ].join('\n'));
  const birthFindings = assessExtractedDocuments([{ label: 'the birth certificate', doc: birth }]).findings;
  assert.ok(birthFindings.some((f) => f.kind === 'invalid_id_checksum'), 'parent ID checksum runs through the existing check');
});

test('fault 1: section headings are never labels or values', () => {
  const doc = extractDocument([
    'TR4716 Claim Form',
    'A. Policyholder / claimant / beneficiary',
    'Policyholder surname  Mokoena',
    'B. Details of deceased',
    'Full names  Thandiwe Mokoena',
    `ID number  ${ID}`,
    'Date of death  22 November 2026',
    'C. Settlement of benefit',
    'Payee  Sipho Mokoena',
    'Amount claimed  R58 000',
  ].join('\n'));
  assert.equal(doc.type, 'claim_form');
  assert.equal(doc.values.payee_name, 'Sipho Mokoena', 'heading "A. Policyholder / claimant / beneficiary" must not become the payee');
  assert.equal(doc.values.deceased_name, 'Thandiwe Mokoena', 'next-line label "Full names" must not contribute its first word');
  const { findings } = assessExtractedDocuments([{ label: 'the claim form', doc }]);
  assert.ok(!findings.some((f) => /account holder|dc_name/.test(f.summary)), 'no knock-on false accusations from heading fragments');
});

test('fault 2: a prose note mentioning "ID number" never beats the real label', () => {
  const card = (id: string) => [
    'Smart ID Card - Deceased (copy)',
    'Surname  MOKOENA',
    'Names  THANDIWE',
    'Month 13 in the ID number is deliberate so no real person can hold it',
    `ID number  ${id}`,
    'Date of birth  2 May 1979',
  ].join('\n');
  const clean = extractDocument(card(ID));
  assert.equal(clean.values.id_number, ID, 'the real label value is read');
  assert.equal(clean.values.names, 'THANDIWE', 'the prose sentence is not swallowed as a wrapped value');
  const cleanFindings = assessExtractedDocuments([{ label: 'the ID card', doc: clean }]).findings;
  assert.ok(!cleanFindings.some((f) => f.kind === 'invalid_id_checksum'), 'clean card has no ID finding');

  const changedDigit = ID.slice(0, 12) + String((Number(ID[12]) + 1) % 10);
  const fault = extractDocument(card(changedDigit));
  assert.equal(fault.values.id_number, changedDigit);
  const faultFindings = assessExtractedDocuments([{ label: 'the ID card', doc: fault }]).findings;
  assert.ok(faultFindings.some((f) => f.kind === 'invalid_id_checksum'), 'fault 05 (changed digit) is caught again');
});

test('fault 3: multi-part files bind fields to their own part', () => {
  const doc = extractDocument([
    'Passport',
    'Surname  MOKOENA',
    'Passport number  XH4471',
    'Date of issue  1 March 2019',
    'Date of expiry  28 February 2029',
    'Visa',
    'Visa number  V99182',
    'Date of issue  3 March 2019',
    'Death certificate',
    'Deceased full names  Thandiwe Mokoena',
    'Date of death  19 July 2026',
    'Date of issue  24 July 2026',
  ].join('\n'));
  assert.equal(doc.type, 'death_certificate');
  assert.equal(doc.values.date_of_issue, '2026-07-24', "the death certificate's own issue date, not the passport's 2019-03-01");
  const { pack } = assessExtractedDocuments([{ label: 'the death certificate', doc }]);
  assert.ok(!pack.checks.some((c) => c.id === 'dc_issued' && c.result === 'inconsistent'), 'no self-accusation from another part\'s date');

  const noOwnDate = extractDocument([
    'Passport', 'Date of issue  1 March 2019',
    'Death certificate', 'Deceased full names  Thandiwe Mokoena', 'Date of death  19 July 2026',
  ].join('\n'));
  assert.equal(noOwnDate.values.date_of_issue, undefined, 'missing section stays unread, never substituted from the passport part');
});

test('fault 4: tabular Debit/Credit columns carry signs; a tampered balance still breaks', () => {
  const lines = [
    'Bank Statement - Payout Account',
    'Account holder  Sipho Mokoena',
    'Opening balance  R42 350,00',
    'Date\tDescription\tDebit\tCredit\tBalance',
    '2026-10-01\tFee reversal\t3 200,00\t\t39 150,00',
    '2026-10-03\tSalary\t\t6 500,00\t45 650,00',
    '2026-10-05\tGroceries\t12 400,00\t\t33 250,00',
    '2026-10-07\tRefund\t\t8 000,00\t41 250,00',
    '2026-10-09\tDebit order\t4 150,00\t\t37 100,00',
    '2026-10-11\tTransfer in\t\t5 500,00\t42 600,00',
    '2026-10-13\tCash withdrawal\t7 600,00\t\t35 000,00',
    'Closing balance  R35 000,00',
  ];
  const doc = extractDocument(lines.join('\n'));
  assert.deepEqual(doc.transactions.map((t) => t.amount), [-3200, 6500, -12400, 8000, -4150, 5500, -7600]);
  const { pack } = assessExtractedDocuments([{ label: 'the statement', doc }]);
  assert.equal(pack.checks.find((c) => c.id === 'statement_total')?.result, 'consistent', '42,350.00 with signed movement reconciles to 35,000.00');
  assert.equal(pack.checks.find((c) => c.id === 'running_balance')?.result, 'consistent');

  const tamperedText = lines.map((l) => l.replace('33 250,00', '23 250,00')).join('\n').replace('R35 000,00', 'R23 250,00');
  const tampered = assessExtractedDocuments([{ label: 'the statement', doc: extractDocument(tamperedText) }]);
  assert.equal(tampered.pack.checks.find((c) => c.id === 'running_balance')?.result, 'inconsistent', 'a changed printed balance is still caught');
});

test('fault 5a: bracketed qualifier is not the cause; bracketed annotation leaves the certifier whole', () => {
  const doc = extractDocument([
    'BI-1663 Notification of Death',
    'Deceased full names  Thandiwe Mokoena',
    `ID number  ${ID}`,
    'Cause of death (medical practitioner)',
    'Natural causes',
    'Certifying practitioner  Dr Lerato Mahlangu [synthetic]',
    'Date of death  22 November 2026',
  ].join('\n'));
  assert.equal(doc.values.cause_of_death, 'Natural causes');
  assert.equal(doc.values.certifier, 'Dr Lerato Mahlangu');
});

test('fault 5b: declaration beneficiary ignores the payee-account block; authorised amount reads and compares', () => {
  const declaration = extractDocument([
    'Third-Party Payment Declaration',
    'Declarant  Ubuntu Farewell Services',
    'Payee account  Bank: Example Bank Ltd (FICTIONAL)  Account: 1000087109',
    'Beneficiary  Sipho Mokoena',
    'Authorised amount  R58 000',
    'Invoice reference  PAY-2210',
  ].join('\n'));
  assert.equal(declaration.values.beneficiary_name, 'Sipho Mokoena');
  assert.equal(declaration.values.amount, 'R58 000', 'authorised amount is its own comparable field');
  assert.match(declaration.values.payee_account_number ?? '', /1000087109/);

  const invoice = extractDocument([
    'Funeral Invoice & Registration', 'Invoice FN-2026-4471', 'Invoice total  R58 000',
  ].join('\n'));
  const matching = assessExtractedDocuments([
    { label: 'the declaration', doc: declaration }, { label: 'the invoice', doc: invoice },
  ]);
  assert.ok(!matching.findings.some((f) => /declaration amount/.test(f.summary)), 'matching amounts stay quiet');

  const shortPaid = extractDocument([
    'Third-Party Payment Declaration', 'Declarant  Ubuntu Farewell Services',
    'Beneficiary  Sipho Mokoena', 'Authorised amount  R24 500',
  ].join('\n'));
  const mismatched = assessExtractedDocuments([
    { label: 'the declaration', doc: shortPaid }, { label: 'the invoice', doc: invoice },
  ]);
  assert.ok(mismatched.findings.some((f) => f.kind === 'balance_math_mismatch' && /declaration amount/.test(f.summary)), 'R24,500 against a R58,000 invoice is flagged');
});

test('fault 6: policy schedule, physician statement, employer contact and nomination checks', () => {
  const form = extractDocument([
    'TR4716 Claim Form', 'Full names  Thandiwe Mokoena', 'Date of death  14 October 2026',
    'Payee  Sipho Mokoena', 'Amount claimed  R58 000', 'Signature date  20 October 2026',
  ].join('\n'));

  const waiting = extractDocument([
    'Policy Schedule and Premium Ledger', 'Policy number  SYN-5101',
    'Inception date  1 September 2026', 'Waiting period  6 months', 'Sum assured  R60 000',
  ].join('\n'));
  let findings = assessExtractedDocuments([
    { label: 'the claim form', doc: form }, { label: 'the policy schedule', doc: waiting },
  ]).findings;
  assert.ok(findings.some((f) => /waiting period/.test(f.summary) && /inside the waiting period/.test(f.summary)), 'death inside the waiting period is flagged');

  const lapsed = extractDocument([
    'Policy Schedule and Premium Ledger', 'Policy number  SYN-5101',
    'Inception date  1 January 2020', 'Lapse date  1 May 2026', 'Reinstatement date  1 January 2027',
    'Sum assured increase date  1 October 2026', 'Premium arrears  R1 500',
  ].join('\n'));
  findings = assessExtractedDocuments([
    { label: 'the claim form', doc: form }, { label: 'the policy schedule', doc: lapsed },
  ]).findings;
  assert.ok(findings.some((f) => /not in force at the death/.test(f.summary)), 'lapsed at death is flagged');
  assert.ok(findings.some((f) => /sum assured was increased/.test(f.summary)), 'late increase is flagged');
  assert.ok(findings.some((f) => /arrears/.test(f.summary)), 'premium arrears are flagged');

  const scheduleClean = extractDocument([
    'Policy Schedule and Premium Ledger', 'Policy number  SYN-5101',
    'Inception date  1 January 2020', 'Waiting period  6 months', 'Sum assured  R60 000', 'Policy status  Active',
  ].join('\n'));
  findings = assessExtractedDocuments([
    { label: 'the claim form', doc: form }, { label: 'the policy schedule', doc: scheduleClean },
  ]).findings;
  assert.equal(findings.length, 0, 'a clean schedule raises nothing');

  const physician = extractDocument([
    'Attending Physician Statement', 'Applicant  Thandiwe Mokoena',
    'Diagnosis  Hypertension', 'Date of diagnosis  3 March 2019',
    'Application date  20 December 2019', 'Medical history  None',
  ].join('\n'));
  findings = assessExtractedDocuments([{ label: 'the physician statement', doc: physician }]).findings;
  assert.ok(findings.some((f) => f.kind === 'date_conflict' && /before the application date/.test(f.summary)), 'pre-application diagnosis is flagged for human review, never auto-rejected');

  const employerFree = extractDocument([
    'Employer Details and Payslip', 'Employer  Fictional Logistics (Pty) Ltd',
    'Employee number  EMP-7781', 'Gross pay  R25 000', 'Deductions  R4 000', 'Net pay  R21 000',
    'Email  payroll.fictional@gmail.com',
  ].join('\n'));
  findings = assessExtractedDocuments([{ label: 'the payslip', doc: employerFree }]).findings;
  assert.ok(findings.some((f) => f.kind === 'contact_domain_review'), 'free-mail employer contact is flagged');

  const nomination = extractDocument([
    'Beneficiary Nomination and Amendment History', 'Policy number  SYN-5101',
    'Previous beneficiary  Old Person', 'Beneficiary  New Person', 'Date of change  18 September 2026',
  ].join('\n'));
  findings = assessExtractedDocuments([
    { label: 'the claim form', doc: form }, { label: 'the nomination', doc: nomination },
  ]).findings;
  assert.ok(findings.some((f) => /changed the beneficiary/.test(f.summary)), 'beneficiary change shortly before death is flagged');
});

const PACK_FORM = (over: string[] = []) => extractDocument([
  'TR4716 Claim Form', 'Full names  Thandiwe Mokoena', `ID number  ${ID}`,
  'Date of death  14 October 2026', 'Payee  Sipho Mokoena', 'Amount claimed  R58 000',
  'Signature date  20 October 2026', ...over,
].join('\n'));
const PACK_CERT = (over: string[] = []) => extractDocument([
  'BI-1663 Notification of Death', 'Deceased full names  Thandiwe Mokoena', `ID number  ${ID}`,
  'Date of death  14 October 2026', 'Place of death  Johannesburg', ...over,
].join('\n'));
const hasFinding = (docs: Array<{ label: string; doc: ReturnType<typeof extractDocument> }>, re: RegExp) =>
  assessExtractedDocuments(docs).findings.some((f) => re.test(f.summary));

test('fault 6 rest: death-document disagreement and home-vs-hospital place (04/27)', () => {
  const interim = extractDocument([
    'BI-1663 Notification of Death', 'Deceased full names  Thandiwe Mokoena', `ID number  ${ID}`,
    'Date of death  13 October 2026', 'Place of death  Home address, Soweto',
  ].join('\n'));
  const hospitalCert = extractDocument([
    'BI-1663 Notification of Death', 'Deceased full names  Thandiwe Mokoena', `ID number  ${ID}`,
    'Date of death  14 October 2026', 'Place of death  Helen Joseph Hospital',
  ].join('\n'));
  assert.ok(hasFinding([
    { label: 'the interim proof', doc: interim }, { label: 'the death certificate', doc: hospitalCert },
  ], /different dates of death/), 'final certificate disagreeing with interim proof is flagged');
  assert.ok(hasFinding([
    { label: 'the interim proof', doc: interim }, { label: 'the death certificate', doc: hospitalCert },
  ], /home death.*hospital death/), 'home-death report vs hospital place is flagged');
  assert.ok(!hasFinding([
    { label: 'the death certificate', doc: PACK_CERT() },
  ], /different dates of death|home death/), 'a single consistent certificate stays quiet');
});

test('fault 6 rest: declaration date, beneficiary and reference (08)', () => {
  const invoice = extractDocument(['Funeral Invoice & Registration', 'Invoice FN-2026-4471', 'Invoice total  R58 000'].join('\n'));
  const bad = extractDocument([
    'Third-Party Payment Declaration', 'Declarant  Ubuntu Farewell Services',
    'Beneficiary  Wrong Person', 'Authorised amount  R58 000',
    'Payment reference  PAY-9999', 'Date of declaration  1 October 2026',
  ].join('\n'));
  const docs = [
    { label: 'the claim form', doc: PACK_FORM() }, { label: 'the invoice', doc: invoice }, { label: 'the declaration', doc: bad },
  ];
  assert.ok(hasFinding(docs, /declaration is dated .* before the date of death/), 'pre-death declaration flagged');
  assert.ok(hasFinding(docs, /names the beneficiary as/), 'beneficiary vs payee mismatch flagged');
  assert.ok(hasFinding(docs, /carries reference PAY-9999/), 'reference vs invoice number mismatch flagged');

  const good = extractDocument([
    'Third-Party Payment Declaration', 'Declarant  Ubuntu Farewell Services',
    'Beneficiary  Sipho Mokoena', 'Authorised amount  R58 000',
    'Payment reference  FN-2026-4471', 'Date of declaration  20 October 2026',
  ].join('\n'));
  assert.ok(!hasFinding([
    { label: 'the claim form', doc: PACK_FORM() }, { label: 'the invoice', doc: invoice }, { label: 'the declaration', doc: good },
  ], /declaration is dated|names the beneficiary|carries reference/), 'consistent declaration stays quiet');
});

test('fault 6 rest: medical certificate cause/date/registration (10)', () => {
  const mc = (cause: string, dod: string, reg: string) => extractDocument([
    'Medical Certificate of Cause of Death', 'Deceased  Thandiwe Mokoena', `Date of death  ${dod}`,
    `Cause of death  ${cause}`, 'Certifying practitioner  Dr Lerato Mahlangu', `Registration number  ${reg}`,
  ].join('\n'));
  const formNatural = PACK_FORM(['Cause of death  Natural causes']);
  assert.ok(hasFinding([
    { label: 'the claim form', doc: formNatural }, { label: 'the death certificate', doc: PACK_CERT(['Cause of death  Natural causes']) },
    { label: 'the medical certificate', doc: mc('Accident', '14 October 2026', 'MP-0414471') },
  ], /cause of death|records the cause/), 'medical certificate cause disagreement flagged');
  assert.ok(hasFinding([
    { label: 'the claim form', doc: PACK_FORM() }, { label: 'the death certificate', doc: PACK_CERT() },
    { label: 'the medical certificate', doc: mc('Natural causes', '15 October 2026', 'MP-0414471') },
  ], /gives the date of death as 2026-10-15/), 'medical certificate date disagreement flagged');
  assert.ok(hasFinding([
    { label: 'the medical certificate', doc: mc('Natural causes', '14 October 2026', 'Dr Mahlangu') },
  ], /does not look like a practice number/), 'implausible registration format flagged');
  assert.ok(!hasFinding([
    { label: 'the claim form', doc: formNatural }, { label: 'the death certificate', doc: PACK_CERT(['Cause of death  Natural causes']) },
    { label: 'the medical certificate', doc: mc('Natural causes', '14 October 2026', 'MP-0414471') },
  ], /gives the date of death|practice number|records the cause/), 'consistent medical certificate stays quiet');
});

test('fault 6 rest: burial order, SAPS and post-mortem cross-checks (12/13/14)', () => {
  const burial = extractDocument([
    'Burial Order', 'Deceased  Wrong Person', `ID number  ${ID}`,
    'Date of death  14 October 2026', 'Cemetery  Avalon Cemetery',
  ].join('\n'));
  assert.ok(hasFinding([
    { label: 'the claim form', doc: PACK_FORM() }, { label: 'the death certificate', doc: PACK_CERT() }, { label: 'the burial order', doc: burial },
  ], /burial order is for/), 'burial order name mismatch flagged');

  const saps = extractDocument([
    'SAPS Accident Report', 'CAS number  CAS 412/09/2026', 'Date of accident  20 October 2026',
    'Accident report for Thandiwe Mokoena',
  ].join('\n'));
  const pm = extractDocument([
    'Post-Mortem and Forensic Report Summary', 'Deceased  Thandiwe Mokoena',
    'CAS number  CAS 999/01/2026', 'Manner of death  Natural', 'Date of post-mortem  10 October 2026',
  ].join('\n'));
  const docs = [
    { label: 'the claim form', doc: PACK_FORM() }, { label: 'the death certificate', doc: PACK_CERT(['Cause of death  Natural causes']) },
    { label: 'the SAPS report', doc: saps }, { label: 'the post-mortem report', doc: pm },
  ];
  assert.ok(hasFinding(docs, /CAS number on the SAPS report .* differs/), 'CAS mismatch flagged');
  assert.ok(hasFinding(docs, /dates the accident .* after the date of death/), 'accident after death flagged');
  assert.ok(hasFinding(docs, /post-mortem report is dated .* before the death/), 'pre-death post-mortem flagged');

  const sapsGood = extractDocument([
    'SAPS Accident Report', 'CAS number  CAS 412/09/2026', 'Date of accident  14 October 2026',
  ].join('\n'));
  const pmGood = extractDocument([
    'Post-Mortem and Forensic Report Summary', 'Deceased  Thandiwe Mokoena',
    'CAS number  CAS 412/09/2026', 'Manner of death  Natural', 'Date of post-mortem  16 October 2026',
  ].join('\n'));
  assert.ok(!hasFinding([
    { label: 'the claim form', doc: PACK_FORM() }, { label: 'the death certificate', doc: PACK_CERT(['Cause of death  Natural causes']) },
    { label: 'the SAPS report', doc: sapsGood }, { label: 'the post-mortem report', doc: pmGood },
  ], /CAS number|dates the accident|post-mortem report is dated/), 'consistent SAPS/post-mortem stays quiet');
});

test('fault 6 rest: student letter, will, executorship, divorce, trust, cession, residence (19/24/23/22/25/26/28)', () => {
  const base = [
    { label: 'the claim form', doc: PACK_FORM() }, { label: 'the death certificate', doc: PACK_CERT() },
  ];
  const studentLate = extractDocument([
    'Student Registration Proof', 'Student  Naledi Mokoena', 'Institution  Fictional University',
    'Letter date  20 November 2026',
  ].join('\n'));
  assert.ok(hasFinding([...base, { label: 'the student letter', doc: studentLate }], /student letter is dated .* after the date of death/), 'post-death student letter flagged');
  assert.ok(hasFinding([{ label: 'the student letter', doc: studentLate }], /No registrar contact was read/), 'missing registrar contact flagged');

  const will = extractDocument([
    'Last Will and Testament', 'I the undersigned  Thandiwe Mokoena', 'Date signed  1 October 2026',
    'First witness  Sipho Mokoena', 'Beneficiaries  Sipho Mokoena and Naledi Mokoena',
  ].join('\n'));
  assert.ok(hasFinding([...base, { label: 'the will', doc: will }], /was signed on .*13 days before/), 'deathbed will flagged');
  assert.ok(hasFinding([{ label: 'the will', doc: will }], /also named among the beneficiaries/), 'witness-beneficiary flagged');

  const letters = extractDocument([
    'Letters of Executorship', 'Executor  Sipho Mokoena', 'Estate account  6222333444555',
    'Deceased  Thandiwe Mokoena',
  ].join('\n'));
  const formOtherAccount = PACK_FORM(['Payout bank account  7998877665544']);
  assert.ok(hasFinding([
    { label: 'the claim form', doc: formOtherAccount }, { label: 'the letters', doc: letters },
  ], /payout account differs from the estate account/), 'non-estate payout account flagged');

  const divorce = extractDocument([
    'Divorce Decree', 'Case number  1234/2025', 'Court  High Court, Pretoria',
    'Date of decree  1 December 2026', 'Plaintiff  Kabelo Mokoena',
  ].join('\n'));
  assert.ok(hasFinding([...base, { label: 'the divorce decree', doc: divorce }], /divorce decree is dated .* after the date of death/), 'post-death decree flagged');

  const trust = extractDocument([
    'Trust Deed and Letters of Authority', 'Name of trust  Mokoena Family Trust',
    'Trustee  Sipho Mokoena', 'Trust account  6222333444555',
  ].join('\n'));
  assert.ok(hasFinding([
    { label: 'the claim form', doc: formOtherAccount }, { label: 'the trust deed', doc: trust },
  ], /trustee's personal account/), 'trustee personal payout flagged');

  const cession = extractDocument([
    'Deed of Cession and Lender Release', 'Lender  Fictional Bank Ltd', 'Date of cession  8 August 2026',
  ].join('\n'));
  assert.ok(hasFinding([...base, { label: 'the deed of cession', doc: cession }], /cession to .* Lender|while a cession stands/), 'unreleased cession flagged');

  const residence = extractDocument([
    'Proof of Residence', 'Address  12 Fictional Street, Johannesburg',
    'Consent signatory  Stranger Person', 'Cell number  0821234567',
  ].join('\n'));
  assert.ok(hasFinding([...base, { label: 'the proof of residence', doc: residence }], /not by the life assured or the claimant/), 'third-party consent flagged');

  const residence2 = extractDocument([
    'Proof of Residence', 'Address  3 Other Street, Johannesburg',
    'Consent signatory  Thandiwe Mokoena', 'Cell number  0821234567',
  ].join('\n'));
  assert.ok(hasFinding([
    { label: 'the residence one', doc: residence2 }, { label: 'the residence two', doc: residence2 },
  ], /same cell number/), 'shared cell across documents flagged');

  // Clean counterparts stay quiet.
  const willOld = extractDocument([
    'Last Will and Testament', 'I the undersigned  Thandiwe Mokoena', 'Date signed  4 April 2024',
    'First witness  Jan van der Merwe', 'Beneficiaries  Sipho Mokoena and Naledi Mokoena',
  ].join('\n'));
  assert.ok(!hasFinding([...base, { label: 'the will', doc: willOld }], /was signed on|also named among/), 'old will with independent witnesses stays quiet');
  const residenceGood = extractDocument([
    'Proof of Residence', 'Address  12 Fictional Street, Johannesburg',
    'Consent signatory  Thandiwe Mokoena', 'Cell number  0829998877',
  ].join('\n'));
  assert.ok(!hasFinding([...base, { label: 'the proof of residence', doc: residenceGood }], /not by the life assured/), 'life-assured consent stays quiet');
});

test('fault 6 rest: birth certificate and marriage certificate ID comparisons (18/21)', () => {
  const formWithClaimant = PACK_FORM([`Claimant ID number  ${syntheticValidSaId('900101500908')}`]);
  const birth = extractDocument([
    'Unabridged Birth Certificate', 'Full names of child  Naledi Mokoena',
    `Child ID number  ${syntheticValidSaId('150505500908')}`,
    'Full names of father  Kabelo Mokoena', 'Registering office  Johannesburg Central',
  ].join('\n'));
  assert.ok(hasFinding([
    { label: 'the claim form', doc: formWithClaimant }, { label: 'the birth certificate', doc: birth },
  ], /child ID number differs from the claimant ID/), 'child-vs-claimant ID mismatch flagged');

  const marriage = extractDocument([
    'Marriage Certificate', 'Husband  Thandiwe Mokoena', `Husband ID number  ${syntheticValidSaId('800101500908')}`,
    'Wife  Ayanda Mokoena', `Wife ID number  ${ID}`, 'Date of marriage  2 June 2018',
  ].join('\n'));
  // Wife carries the insured's own ID (runtime ID) while named differently:
  // the husband matches the insured by name but carries a different ID.
  assert.ok(hasFinding([
    { label: 'the claim form', doc: PACK_FORM() }, { label: 'the marriage certificate', doc: marriage },
  ], /first spouse .*matches the insured person by name but the ID numbers differ/), 'spouse ID mismatch flagged');
});

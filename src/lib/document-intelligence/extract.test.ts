import test from 'node:test';
import assert from 'node:assert/strict';
import { assessExtractedDocuments, extractDocument, parseDocumentDate, parseRandValue, recogniseDocumentType, serialMismatchFindings, isKnownLabelText } from './extract';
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

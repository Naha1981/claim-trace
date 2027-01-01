import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPack, namesAgree, parseStatementLines, scanFileMarkers } from './documentConsistency';
import { syntheticValidSaId } from './syntheticSaId';

const lines = parseStatementLines(`date, description, amount, balance
2026-09-01, Opening deposit, 1500.00, 2500.00
2026-09-05, Groceries, -420.50, 2079.50
2026-09-12, Salary, 6800.00, 8879.50
2026-09-20, Airtime, -99.00, 8780.50`);
const female = syntheticValidSaId('850412012308'); // digits 7-10 = 0123: female
const claim = { insured_name: 'Sipho Dlamini (fictional)', date_of_death: '2026-10-02', submitted_at: '2026-10-06', payee_name: 'Thandi Dlamini (fictional)', payee_gender: 'Female', payee_birth_date: '1985-04-12', bank_account: '62123456789' };

test('a clean pack agrees with itself, and still says that is not proof', () => {
  const v = checkPack({ claim, statement: { account_holder: 'Ms T Dlamini', account_number: '6212 3456 789', period_start: '2026-09-01', period_end: '2026-09-30', opening_balance: 1000, closing_balance: 8780.5, lines }, id_document: { id_number: female, name: 'Thandi Dlamini', gender: 'F' }, death_certificate: { name: 'Sipho Dlamini', date_of_death: '2026-10-02', issued: '2026-10-03' } });
  assert.equal(v.verdict, 'consistent', JSON.stringify(v.checks.filter((c) => c.result !== 'consistent')));
  assert.match(v.text, /does not prove/);
});

test('an ID whose first six digits are not a real date (month 13) is inconsistent even though its check digit passes', () => {
  const impossible = syntheticValidSaId('631322020208'); // 63/13/22, Luhn-valid
  const v = checkPack({ claim, id_document: { id_number: impossible, name: 'Thandi Dlamini' } });
  const byId = Object.fromEntries(v.checks.map((c) => [c.id, c]));
  assert.equal(byId.id_check_digit.result, 'consistent', 'the check digit itself really does agree');
  assert.equal(byId.id_birth.result, 'inconsistent');
  assert.match(byId.id_birth.detail, /not a real date of birth/);
  assert.equal(v.verdict, 'inconsistent');
});

test('an edited statement line, another holder and a male ID digit are all caught', () => {
  const edited = lines.map((l, i) => (i === 2 ? { ...l, amount: 16800 } : l)); // salary changed, balances left alone
  const v = checkPack({ claim, statement: { account_holder: 'Joe Soap', account_number: '62123456789', opening_balance: 1000, closing_balance: 8780.5, lines: edited }, id_document: { id_number: syntheticValidSaId('850412512308'), name: 'Thandi Dlamini', gender: 'Female' } });
  const bad = Object.fromEntries(v.checks.map((c) => [c.id, c.result]));
  assert.equal(v.verdict, 'inconsistent');
  assert.equal(bad.statement_total, 'inconsistent');
  assert.equal(bad.running_balance, 'inconsistent');
  assert.match(v.checks.find((c) => c.id === 'running_balance')!.detail, /Line 3 \(2026-09-12, Salary\)/);
  assert.equal(bad.account_holder, 'inconsistent');
  assert.equal(bad.id_gender, 'inconsistent');
});

test('what cannot be checked is flagged, not approved; dates after the claim are caught', () => {
  const v = checkPack({ claim: { ...claim, payee_name: undefined }, statement: { lines: [...lines, { date: '2026-02-30', description: 'Odd', amount: 1, balance: null }] } });
  assert.equal(v.verdict, 'inconsistent');
  assert.match(v.checks.find((c) => c.id === 'statement_dates')!.detail, /does not exist/);
  const u = checkPack({ claim: {}, statement: { lines } });
  assert.equal(u.verdict, 'not_verified');
  assert.match(u.text, /flagged, not approved/);
  assert.equal(checkPack({ claim: {} }).verdict, 'not_verified');
  const late = checkPack({ claim: { submitted_at: '2026-09-10' }, statement: { lines } });
  assert.match(late.checks.find((c) => c.id === 'statement_dates')!.detail, /after the claim was submitted/);
});

test('names agree on surname plus a given name, ignoring titles and initials', () => {
  assert.equal(namesAgree('Mrs Thandi Dlamini', 'Thandi Nomsa Dlamini'), true);
  assert.equal(namesAgree('Joe Soap', 'Thandi Dlamini'), false);
  assert.equal(namesAgree('', 'x'), null);
});

test('file markers: fonts added in a later edit and AI markers, honestly worded', () => {
  const pdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Type/Font/BaseFont/ABCDEF+Arial>>endobj\ntrailer<<>>\n%%EOF\n2 0 obj<</Type/Font/BaseFont/Calibri-Bold>>endobj\n%%EOF\n');
  const m = scanFileMarkers(pdf);
  assert.deepEqual(m.fonts, ['Arial', 'Calibri-Bold']);
  assert.deepEqual(m.fonts_added_in_edit, ['Calibri-Bold']);
  assert.match(m.notes.join(' '), /proves nothing/);
  const img = new TextEncoder().encode('\u00ff\u00d8 <x:xmpmeta><Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>');
  assert.deepEqual(scanFileMarkers(img).ai_markers, ['IPTC digital source type: made by AI']);
});

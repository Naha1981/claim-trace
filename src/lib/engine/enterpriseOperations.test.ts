import test from 'node:test';
import assert from 'node:assert/strict';
import {
  invoiceTotals,
  parseBankCsv,
  proposeBankMatches,
  zarToCents,
} from './enterpriseOperations';

const header = 'line_id,date,reference,amount\n';
test('enterprise currency parsing uses exact cents and rejects coercion and excess precision', () => {
  assert.equal(zarToCents('1234.56'), 123456);
  assert.equal(zarToCents('0.1'), 10);
  for (const bad of ['-1', 'NaN', 'Infinity', '1e2', '0.001', '1,000.00', ''])
    assert.throws(() => zarToCents(bad));
});
test('invoice sums exact line items with basis-point tax rounding once on subtotal', () => {
  assert.deepEqual(
    invoiceTotals({
      lines: [
        { description: 'Service one', quantity: 3, unit_cents: 3333 },
        { description: 'Service two', quantity: 1, unit_cents: 10000 },
      ],
      tax_basis_points: 1500,
    }),
    { subtotal_cents: 19999, tax_cents: 3000, total_cents: 22999 },
  );
  assert.deepEqual(
    invoiceTotals({
      lines: [{ description: 'Zero billed', quantity: 1, unit_cents: 0 }],
      tax_basis_points: 0,
    }),
    { subtotal_cents: 0, tax_cents: 0, total_cents: 0 },
  );
});
test('invoice rejects unsafe quantities, malformed prices, overflows and tax rates', () => {
  for (const line of [
    { description: 'x', quantity: 1, unit_cents: 1 },
    { description: 'Synthetic service', quantity: -1, unit_cents: 1 },
    { description: 'Synthetic service', quantity: 1.5, unit_cents: 1 },
    { description: 'Synthetic service', quantity: 1, unit_cents: 0.5 },
    {
      description: 'Synthetic service',
      quantity: 10000,
      unit_cents: 100000000000,
    },
  ])
    assert.throws(() => invoiceTotals({ lines: [line], tax_basis_points: 0 }));
  for (const rate of [-1, 10001, 0.1, NaN])
    assert.throws(() =>
      invoiceTotals({
        lines: [
          { description: 'Synthetic service', quantity: 1, unit_cents: 1 },
        ],
        tax_basis_points: rate,
      }),
    );
  assert.throws(() => invoiceTotals({ lines: [], tax_basis_points: 0 }));
});
test('bank CSV parses quoted references and CRLF, preserves exact source identifiers', () => {
  assert.deepEqual(
    parseBankCsv(
      'line_id,date,reference,amount\r\nL1,2026-11-29,"SYN, RECEIPT",1250.01\r\n',
    ),
    [
      {
        line_id: 'L1',
        date: '2026-11-29',
        reference: 'SYN, RECEIPT',
        amount_cents: 125001,
      },
    ],
  );
});
test('bank CSV rejects malformed quotes, invalid dates, duplicates, debits and excessive input', () => {
  for (const bad of [
    'L1,2026-02-31,REF,10',
    'L1,2026-11-29,REF,-1',
    'L1,2026-11-29,REF,0',
    'L1,2026-11-29,REF,1.111',
    'L1,2026-11-29,"REF,1',
    'L1,2026-11-29,"REF"x,1',
    'L1,2026-11-29,REF,1\nL1,2026-11-29,REF,1',
    'L1,2026-11-29,REF,1,extra',
  ])
    assert.throws(() => parseBankCsv(header + bad));
  assert.throws(() => parseBankCsv('wrong,header\nA,B'));
  assert.throws(() => parseBankCsv('x'.repeat(250001)));
  assert.throws(() =>
    parseBankCsv(
      header +
        Array.from({ length: 501 }, (_, i) => `L${i},2026-11-29,R${i},1`).join(
          '\n',
        ),
    ),
  );
});
test('exact bank proposals require unique reference plus cents, not approximate amounts', () => {
  const statements = parseBankCsv(
    header + 'L1,2026-11-29,REF1,1.00\nL2,2026-11-29,REF2,2.01',
  );
  const expected = parseBankCsv(
    header + 'E1,2026-11-29,ref1,1.00\nE2,2026-11-29,REF2,2.00',
  );
  assert.deepEqual(
    proposeBankMatches(statements, expected).map((row) => [
      row.status,
      row.expected_id,
    ]),
    [
      ['proposed', 'E1'],
      ['no_match', null],
    ],
  );
});
test('duplicates on either side of a bank match are ambiguous, never auto-cleared', () => {
  const one = parseBankCsv(header + 'L1,2026-11-29,REF1,1.00');
  const two = parseBankCsv(
    header + 'E1,2026-11-29,REF1,1.00\nE2,2026-11-29,REF1,1.00',
  );
  assert.equal(proposeBankMatches(one, two)[0].status, 'ambiguous');
  assert(
    proposeBankMatches(two, one).every(
      (row) => row.status === 'ambiguous' && row.expected_id === null,
    ),
  );
});

test('financial workbench formatting retains cents and negative amounts', async () => {
  const { formatCents } = await import('../enterprise/format');
  assert.equal(formatCents(23002), 'R 230.02');
  assert.equal(formatCents(-15000), '-R 150.00');
  assert.equal(formatCents(0), 'R 0.00');
  assert.equal(formatCents(NaN), 'Amount unavailable');
});

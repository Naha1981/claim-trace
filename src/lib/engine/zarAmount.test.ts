import test from 'node:test';
import assert from 'node:assert/strict';
import { parseZarAmount } from './zarAmount';

test('South African and English rand formats parse to the same amount', () => {
  const cases: Array<[string, number]> = [
    ['R 1 500,50', 1500.5], ['1.500,00', 1500], ['1500.50', 1500.5], ['R1 500', 1500], ['-45,00', -45],
    ['1500,50', 1500.5], ['1,250.00', 1250], ['R45,000', 45000], ['82000', 82000], ['R\u00a01\u00a0500,50', 1500.5],
    ['1 234 567,89', 1234567.89], ['1.500.000', 1500000], ['(250,00)', -250], ['ZAR 99.9', 99.9], ['R -10', -10], ['0', 0],
  ];
  for (const [input, expected] of cases) assert.equal(parseZarAmount(input), expected, input);
});

test('a comma decimal is never read as thousands (the old 1500,50 to 150050 fault)', () => {
  assert.equal(parseZarAmount('1500,50'), 1500.5);
  assert.notEqual(parseZarAmount('1500,50'), 150050);
});

test('anything that could mean two amounts, or no amount, is refused', () => {
  for (const input of ['1.500', '1,500.000', '1.500.00', '1,50,000', '1 50', '12abc', 'abc', '', '1,2,3', '1500.505', '- ', 'R']) {
    assert.equal(parseZarAmount(input), null, input);
  }
});

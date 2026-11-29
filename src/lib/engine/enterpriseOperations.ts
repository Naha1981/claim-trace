import type {
  BankLine,
  InvoiceInput,
  InvoiceTotals,
  MatchProposal,
} from '../enterprise/types';

const MAX_CENTS = 100_000_000_000;
/** Currency enters as decimal text and becomes integer cents without float parsing. */
export function zarToCents(value: string): number {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(value.trim()))
    throw Error(
      'Use a non-negative rand amount with at most two decimal places.',
    );
  const [whole, fraction = ''] = value.trim().split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS)
    throw Error('Amount is outside the supported range.');
  return cents;
}
export function invoiceTotals(input: InvoiceInput): InvoiceTotals {
  if (
    !input ||
    !Array.isArray(input.lines) ||
    !input.lines.length ||
    input.lines.length > 50 ||
    !Number.isInteger(input.tax_basis_points) ||
    input.tax_basis_points < 0 ||
    input.tax_basis_points > 10000
  )
    throw Error(
      'Provide 1–50 invoice lines and a tax rate between 0% and 100%.',
    );
  let subtotal_cents = 0;
  for (const line of input.lines) {
    if (
      typeof line.description !== 'string' ||
      line.description.trim().length < 2 ||
      line.description.length > 200 ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 10000 ||
      !Number.isSafeInteger(line.unit_cents) ||
      line.unit_cents < 0 ||
      line.unit_cents > MAX_CENTS
    )
      throw Error(
        'Each line needs a description, an integer quantity and a non-negative cents price.',
      );
    subtotal_cents += line.quantity * line.unit_cents;
    if (!Number.isSafeInteger(subtotal_cents) || subtotal_cents > MAX_CENTS)
      throw Error('Invoice total exceeds the supported range.');
  }
  // BigInt makes rounding deterministic even at the supported upper bound.
  const tax_cents = Number(
    (BigInt(subtotal_cents) * BigInt(input.tax_basis_points) + 5000n) / 10000n,
  );
  const total_cents = subtotal_cents + tax_cents;
  if (total_cents > MAX_CENTS)
    throw Error('Invoice total exceeds the supported range.');
  return { subtotal_cents, tax_cents, total_cents };
}

/** Strict, bounded CSV for positive receipt amounts. Quoted fields and CRLF supported. */
export function parseBankCsv(text: string): BankLine[] {
  if (typeof text !== 'string' || !text.trim() || text.length > 250000)
    throw Error('Supply a CSV file of at most 250,000 characters.');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let afterQuote = false;
  const cell = () => {
    row.push(field);
    field = '';
    afterQuote = false;
  };
  const record = () => {
    cell();
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else field += c;
    } else if (c === '"') {
      if (field || afterQuote) throw Error('Malformed CSV quote.');
      quoted = true;
    } else if (c === ',') cell();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      record();
    } else {
      if (afterQuote) throw Error('Unexpected text after a CSV quote.');
      field += c;
    }
    if (rows.length > 501 || row.length > 4)
      throw Error('Maximum 500 records and four columns.');
  }
  if (quoted) throw Error('Unclosed CSV quote.');
  if (field || row.length || afterQuote) record();
  const headers = rows
    .shift()
    ?.map((value) => value.trim().replace(/^\uFEFF/, ''));
  if (headers?.join(',') !== 'line_id,date,reference,amount')
    throw Error('Required header: line_id,date,reference,amount');
  if (!rows.length || rows.length > 500)
    throw Error('Supply between 1 and 500 records.');
  const ids = new Set<string>();
  return rows.map((values, index) => {
    if (values.length !== 4)
      throw Error(`Row ${index + 2} must have exactly four fields.`);
    const [line_id, date, reference, amount] = values.map((value) =>
      value.trim(),
    );
    if (
      !line_id ||
      line_id.length > 100 ||
      ids.has(line_id) ||
      !reference ||
      reference.length > 160
    )
      throw Error(
        `Row ${index + 2} needs a unique line ID and a bounded reference.`,
      );
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw Error(`Row ${index + 2} has an invalid ISO date.`);
    const amount_cents = zarToCents(amount);
    if (!amount_cents)
      throw Error(`Row ${index + 2} must have a positive receipt amount.`);
    ids.add(line_id);
    return { line_id, date, reference, amount_cents };
  });
}

/** Exact reference + cents, unique on BOTH sides; duplicate references never auto-match. */
export function proposeBankMatches(
  statement: BankLine[],
  expected: BankLine[],
): MatchProposal[] {
  const key = (row: BankLine) =>
    `${row.reference.trim().toUpperCase()}\u0000${row.amount_cents}`;
  return statement.map((row) => {
    const candidates = expected.filter((other) => key(other) === key(row));
    const repeated =
      statement.filter((other) => key(other) === key(row)).length > 1;
    const status =
      candidates.length === 0
        ? 'no_match'
        : candidates.length === 1 && !repeated
          ? 'proposed'
          : 'ambiguous';
    return {
      line_id: row.line_id,
      expected_id: status === 'proposed' ? candidates[0].line_id : null,
      status,
      amount_cents: row.amount_cents,
    };
  });
}

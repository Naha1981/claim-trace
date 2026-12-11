// Strict rand amount parser for uploaded claim files. South African exports
// use a decimal comma and space thousands ("R 1 500,50"); English exports use
// a decimal point and comma thousands ("1,500.50"). Anything that could mean
// two different amounts returns null so the row is skipped with a reason,
// never stored with a guessed value.

const SPACES = /[\s\u00a0\u202f]/g;

/** Rand amount from a cell, or null when it is not a clear amount. Cents never exceed two digits. */
export function parseZarAmount(input: string): number | null {
  let t = String(input ?? '').trim();
  if (!t) return null;
  let negative = false;
  if (/^\(.*\)$/.test(t)) { negative = true; t = t.slice(1, -1).trim(); }
  if (t.startsWith('-')) { negative = !negative; t = t.slice(1).trim(); }
  t = t.replace(/^(ZAR|R)\s*/i, '').replace(/\s*ZAR$/i, '');
  if (t.startsWith('-')) { negative = !negative; t = t.slice(1).trim(); }

  // Space thousands must sit between groups of three digits.
  if (/\d[\s\u00a0\u202f]+\d/.test(t)) {
    if (!/^\d{1,3}([\s\u00a0\u202f]\d{3})+([.,]\d{1,2})?$/.test(t)) return null;
    t = t.replace(SPACES, '');
  }
  if (SPACES.test(t)) return null;

  let value: number | null = null;
  const plain = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(t);
  if (plain) value = Number(`${plain[1]}.${plain[2] ?? '0'}`);
  else {
    const grouped = /^(\d{1,3})((?:([.,'])\d{3})(?:\3\d{3})*)(?:([.,])(\d{1,2}))?$/.exec(t);
    if (!grouped) return null;
    const [, head, groups, sep, decSep, cents] = grouped;
    if (decSep && decSep === sep) return null;
    // "1.500" alone could be one and a half or fifteen hundred.
    if (sep === '.' && !decSep && groups.length === 4) return null;
    value = Number(`${head}${groups.split(sep).join('')}.${cents ?? '0'}`);
  }
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

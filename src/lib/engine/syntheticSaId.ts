// Fictional SA ID numbers for samples and tests. The repository stores no
// checksum-valid ID number: where a flow needs one (for example a check that
// refuses invalid IDs before anyone pays), the check digit is computed here at
// run time from a 12-digit fictional base.

/** The Luhn check digit for a 12-digit SA ID base. */
export function saIdCheckDigit(base12: string): string {
  if (!/^\d{12}$/.test(base12)) throw Error('saIdCheckDigit needs 12 digits');
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    let d = Number(base12[11 - i]);
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

/** A fictional checksum-valid SA ID built at run time from a 12-digit base. */
export function syntheticValidSaId(base12: string): string {
  return base12 + saIdCheckDigit(base12);
}

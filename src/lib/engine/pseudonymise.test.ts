import test from 'node:test';
import assert from 'node:assert/strict';
import { newPseudonymKey, pseudonymiseRows } from './pseudonymise';
import { parseSaId } from './claimDataChecks';
import type { ClaimRow } from './leakageEngine';

// Synthetic only: 2 000 made-up ID numbers that share one birth date and gender, so an ID pseudonym
// (which keeps the birth date and gender digits) has few free digits and would often land on
// another row's real ID number if collisions were not refused.
const luhn = (first12: string) => {
  for (let d = 0; d <= 9; d++) {
    const id = first12 + d; let sum = 0;
    for (let i = 0; i < 13; i++) { let x = Number(id[12 - i]); if (i % 2 === 1) { x *= 2; if (x > 9) x -= 9; } sum += x; }
    if (sum % 10 === 0) return id;
  }
  throw new Error('no check digit');
};
const crowded: ClaimRow[] = Array.from({ length: 1000 }, (_, i) => ({
  claim_ref: `SYN-C-${i}`,
  insured_id: luhn(`850615${String(i).padStart(4, '0')}08`),
  claimant_id: luhn(`850615${String(i + 1000).padStart(4, '0')}08`),
  phone: `08${String(i).padStart(8, '0')}`,
}));

test('pseudonyms never equal a real ID number or phone number from the same file', () => {
  const real = new Set(crowded.flatMap((r) => [r.insured_id, r.claimant_id, r.phone]));
  for (let k = 0; k < 5; k++) {
    const { rows } = pseudonymiseRows(crowded, newPseudonymKey());
    for (const r of rows) for (const v of [r.insured_id, r.claimant_id, r.phone]) assert.ok(!real.has(v), `pseudonym equals a real value: ${v}`);
    // The ID checks still work on the pseudonyms: same birth date, gender and valid check digit.
    const p = parseSaId(rows[0].insured_id);
    assert.equal(p?.birth_date, parseSaId(crowded[0].insured_id)?.birth_date);
    assert.equal(p?.gender, 'F');
    assert.equal(p?.checksum_ok, true);
    // Different people still get different pseudonyms.
    assert.equal(new Set(rows.map((r) => r.insured_id)).size, crowded.length);
  }
});

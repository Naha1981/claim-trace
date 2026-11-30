import test from 'node:test';
import assert from 'node:assert/strict';
import { ROI, FEE_ROWS } from './workedExample';
test('worked example: fee, net benefit, multiple and percentage are computed from the figures', () => {
  const fee = FEE_ROWS.reduce((a, r) => a + r.feeCents, 0);
  assert.equal(fee, ROI.feeCents);
  assert.equal(ROI.totalValueCents - fee, ROI.netBenefitCents);
  assert.equal((ROI.netBenefitCents / fee).toFixed(2), ROI.multiple.replace('x', ''));
  assert.equal(Math.round((ROI.netBenefitCents / fee) * 100) + '%', ROI.roiPct);
  assert.equal(ROI.roiPct, '534%');
});

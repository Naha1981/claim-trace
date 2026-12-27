// Prompt 2 F-20 + NEW-P2-01 regressions, runnable in the normal suite:
// (1) the Savings screen's confirmed figure comes from the canonical claims-system
//     ledger endpoint (GET /api/v1/savings-ledger), summarised in the view itself;
// (2) fee/money figures render exact cents via formatZarExact (R 118 462.50 on
//     R 789 750 creditable), never rounded whole rand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { formatZarExact } from '../../utils/format';
import { fromRandInput } from '../money';

test('F-20: SavingsLedgerView fetches the canonical ledger and drives State 2 from it', () => {
  const view = fs.readFileSync(new URL('../../components/SavingsLedgerView.tsx', import.meta.url), 'utf8');
  assert.match(view, /fetch\('\/api\/v1\/savings-ledger'/);
  assert.match(view, /summariseApiSavings\(j\.items/);
  assert.match(view, /apiSummary\.confirmed_cents \/ 100/, 'State 2 amount is the API confirmed total');
  assert.match(view, /<ApiSavingsPanel summary=\{apiSummary\} note=\{apiNote\} \/>/);
  const panel = fs.readFileSync(new URL('../../components/ApiSavingsPanel.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /fetch\(/, 'panel is presentational — one fetch, in the view');
  assert.match(panel, /summary: ApiSavingsSummary \| null/);
});

test('NEW-P2-01: fee figures render exact cents, matching the integer-cents engine math', () => {
  // 15% of R 789 750 creditable is R 118 462.50 exactly — never R 118 463.
  const fee = formatZarExact(fromRandInput(789750 * 0.15));
  assert.ok(fee.startsWith('R 118'), fee);
  assert.ok(fee.endsWith('462.50'), fee);
  assert.ok(!fee.includes('463'), fee);
  assert.ok(formatZarExact(fromRandInput(789750)).endsWith('.00'));
  assert.equal(formatZarExact(fromRandInput(0)), 'R 0.00');
  assert.ok(formatZarExact(fromRandInput(-2775)).startsWith('-R 2'), formatZarExact(fromRandInput(-2775)));
  assert.ok(formatZarExact(fromRandInput(-2775)).endsWith('.00'));
});

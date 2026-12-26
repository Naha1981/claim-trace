// Phase 2 F-20: a saving confirmed through the claims API must show on the Savings ledger screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { summariseApiSavings, randsFromCents } from './apiSavingsSummary';

test('confirmed, waiting and reversed entries are summed separately in exact cents', () => {
  const s = summariseApiSavings([
    { status: 'confirmed', kind: 'saving', gross_cents: 1_000_000, credited_cents: 1_000_000, fee_cents: 150_000 },
    { status: 'confirmed', kind: 'protected', gross_cents: 250_050, credited_cents: 250_050, fee_cents: 0 },
    { status: 'proposed', kind: 'saving', gross_cents: 500_000, credited_cents: 500_000, fee_cents: 75_000 },
    { status: 'reversed', kind: 'saving', gross_cents: 999_999, credited_cents: 999_999, fee_cents: 1 },
  ]);
  assert.deepEqual(s, { confirmed_cents: 1_250_050, confirmed_count: 2, awaiting_cents: 500_000, awaiting_count: 1, reversed_count: 1, fee_cents: 150_000 });
  assert.match(randsFromCents(1_250_050), /^R 12.500\.50$/);
  assert.equal(summariseApiSavings([]).confirmed_cents, 0);
});

test('the Savings ledger screen shows the claims-system ledger, labelled, on the Position tab', () => {
  // F-20 single source (Prompt 2 hardening): the view itself fetches the canonical
  // endpoint once, summarises it, drives State 2 from it, and passes the summary
  // to the presentational panel.
  const view = fs.readFileSync(new URL('../../components/SavingsLedgerView.tsx', import.meta.url), 'utf8');
  const start = view.indexOf('id="sl-panel-position"');
  const end = view.indexOf('id="sl-panel-reconciliation"');
  assert.ok(start > 0);
  assert.match(view.slice(start, end > start ? end : undefined), /<ApiSavingsPanel summary=\{apiSummary\} note=\{apiNote\} \/>/);
  assert.match(view, /fetch\('\/api\/v1\/savings-ledger'/);
  assert.match(view, /authHeader\(\)/);
  assert.match(view, /apiSummary\.confirmed_cents \/ 100/);
  const panel = fs.readFileSync(new URL('../../components/ApiSavingsPanel.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /fetch\(/);
  assert.match(panel, /Human-confirmed protected figure above is this ledger/);
});

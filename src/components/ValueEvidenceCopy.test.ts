import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExecutiveBoard } from './ExecutiveBoard';
import { TodayHero } from './TodayHero';
import { summarizeLedger } from '../lib/engine/ledger';
import { SYNTHETIC_LEDGER_ENTRIES } from '../../db/seeds/syntheticData';
test('executive headline retains calculations but explicitly refuses unsupported bank and outcome proof', () => {
  const html = renderToStaticMarkup(React.createElement(ExecutiveBoard, { summary: summarizeLedger(SYNTHETIC_LEDGER_ENTRIES, 0) }));
  assert.match(html, /not independently proven outcomes/); assert.match(html, /not authenticated bank evidence/);
  assert.match(html, /Recorded bank-reconciled cash/); assert.match(html, /Not added to net attributable value/);
});
test('today copy no longer describes a sample bank flag as money already back or temporary holds as proven savings', () => {
  const html = renderToStaticMarkup(React.createElement(TodayHero, { exposure: 100, protectedLive: 20, savedAvoided: 0, recoveredCash: 10, caseCount: 1, claims: [], awaitingSignoffCount: 0, vaultVerification: { valid: false, merkle_root: null, checked_count: 0, failed_index: null, failed_evidence_id: null, reason: null }, evidenceCount: 0 }));
  assert.match(html, /Sample recorded figures/); assert.match(html, /not authenticated bank cash/); assert.match(html, /temporary holds are not proven savings/);
  assert.doesNotMatch(html, /is already back|held while people check them|Confirmed amounts only/);
});

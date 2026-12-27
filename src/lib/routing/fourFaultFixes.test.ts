// Phase-4 four-fault regression contracts (GO fix set):
//   MONEY   the Claims Queue light strip shows the SAME rand exposure as the Daily Triage
//           tiles for the same light (the 100x cents-as-rands bug is dead, permanently)
//   DESIGN  one design everywhere: no browser-stored v1/v2 toggle can split the product
//   LABELS  D5: only claims ClaimTrace itself created as sample data carry sample wording;
//           an insurer's own uploaded claim never reads as "Synthetic example", and raw
//           status codes (UPLOADED_SAMPLE) never reach the screen
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LightStrip } from '../../components/RiskLight';
import { exposureText } from '../../lib/routing/triage';
import { formatZar, formatZarExact } from '../../utils/format';
import { plainStatus } from '../../lib/plainLabels';
import { isSampleClaim } from '../../components/claims/SampleBookCard';
import { resolveUi } from '../../components/v2/flag';
import { fromRandInput } from '../money';

// ---- MONEY: queue strip == triage tiles, to the exact rand ------------------------------------
const CENTS: Record<'red' | 'amber' | 'green' | 'not_assessed', number> = {
  red: 113_700_000, amber: 45_250_000, green: 12_000_000, not_assessed: 3_333_333,
};
const counts = { red: 10, amber: 4, green: 8, not_assessed: 6, value: CENTS } as never;

test('MONEY: the Claims Queue light strip matches Daily Triage exposureText exactly (100x bug regression)', () => {
  const html = renderToStaticMarkup(React.createElement(LightStrip, {
    counts, label: 'Claims by route', active: null, onPick: () => {},
  } as never));
  for (const [light, cents] of Object.entries(CENTS)) {
    const expected = exposureText(cents as number);
    assert.ok(html.includes(expected), `${light} must render ${expected}`);
    const wrong = formatZar(cents(cents as number)); // the old bug: cents fed to the rand formatter
    assert.ok(!html.includes(wrong), `${light} must never render the 100x figure ${wrong}`);
  }
  // aria-label carries the same corrected figure (screen readers got the 100x number too).
  assert.ok(html.includes(`10 claims, ${exposureText(CENTS.red)}`));
});

test('MONEY: one formatter family — exposureText is cents-aware, formatZar is rand-first, exact cents stay exact', () => {
  assert.equal(exposureText(113_700_000), formatZar(fromRandInput(1137000)), 'tiles and rand formatter agree on the same rands');
  assert.equal(exposureText(null), 'Amount not shown for your role');
  assert.ok(formatZar(fromRandInput(1137000)).startsWith('R 1'), 'formatZar takes rands, never cents');
  assert.ok(formatZarExact(fromRandInput(118462.5)).includes('118') && formatZarExact(fromRandInput(118462.5)).includes('462.50'), 'exact cents never round away');
});

// ---- DESIGN: one design everywhere ------------------------------------------------------------
test('DESIGN: resolveUi is v2 for every input, and the toggle machinery is gone from the source', () => {
  assert.equal(resolveUi(), 'v2');
  assert.equal(resolveUi('v1', 'off'), 'v2');
  const flag = fs.readFileSync(path.join(import.meta.dirname, '../../components/v2/flag.ts'), 'utf8');
  for (const gone of ['claimtrace-ui-preview', 'claimtrace-ui-server', '/api/ui-flags', 'previewFromSearch']) {
    assert.ok(!flag.includes(gone), `${gone} must not exist in the retired switch`);
  }
  const app = fs.readFileSync(path.join(import.meta.dirname, '../../App.tsx'), 'utf8');
  assert.ok(app.includes('useUiVersion'), 'App keeps its single ui hook');
});

// ---- LABELS: D5 provenance wording -------------------------------------------------------------
test('LABELS: raw status codes never display; sample wording only on ClaimTrace-created sample claims', () => {
  assert.equal(plainStatus('UPLOADED_SAMPLE'), 'Added from your file');
  assert.equal(plainStatus('some_unknown_code'), 'some unknown code', 'unknown codes are humanised, never shown raw');
  assert.equal(isSampleClaim({ sample_book: true }), true);
  assert.equal(isSampleClaim({}), false, 'an uploaded claim is never treated as ClaimTrace sample data');
  const view = fs.readFileSync(path.join(import.meta.dirname, '../../components/CaseWorkspaceView.tsx'), 'utf8');
  assert.ok(!view.includes("{insurerData ? '' : ' \u00b7 Synthetic example'}"), 'the host-level synthetic stamp is gone');
  assert.ok(view.includes("isSampleClaim(claim) ? ' \u00b7 Synthetic example'"), 'sample wording is claim-provenance gated');
  assert.ok(view.includes('plainStatus(claim.status)'), 'case status renders plain words, not raw codes');
});

test('NAV: the sidebar reads as four sections — Work, Risk and value, Assurance, Platform', async () => {
  const { V2_NAV, V2_NAV_GROUPS } = await import('../../components/v2/nav');
  assert.deepEqual(V2_NAV_GROUPS.map((g) => g.label), ['Work', 'Risk and value', 'Assurance', 'Platform']);
  const grouped = V2_NAV_GROUPS.flatMap((g) => g.items);
  // Every primary destination is grouped exactly once (the groups may reorder; the display
  // order is the group order: Work first, Platform last).
  assert.deepEqual([...grouped].sort(), [...V2_NAV.map((n) => n.id)].sort());
  assert.equal(new Set(grouped).size, grouped.length, 'no destination appears twice');
  // Daily Triage is the first item of the first section (the landing route leads the menu).
  assert.equal(grouped[0], 'triage');
  assert.equal(V2_NAV_GROUPS[V2_NAV_GROUPS.length - 1].label, 'Platform');
});

test('DECISION: the inspection sequence guides and is recorded, never blocks; the 409 refusal names the next step', async () => {
  const view = fs.readFileSync(path.join(import.meta.dirname, '../../components/NeedsOkView.tsx'), 'utf8');
  const server = fs.readFileSync(path.join(import.meta.dirname, '../../../server/claimRouting.ts'), 'utf8');
  // The written reason stays a hard requirement (the audit record needs it)...
  assert.ok(view.includes('const ready = reason.trim().length >= 10 && !busy;'), 'written reason still gates the button');
  // ...but the five ticks are guidance: they are sent to the server and recorded, not enforced.
  assert.ok(view.includes('inspection_steps_done: checked.filter(Boolean).length'), 'unticked steps travel with the decision');
  assert.ok(!/const ready = allChecked/.test(view), 'the checklist no longer gates the decision button');
  assert.ok(server.includes('inspection_steps_done: entry.inspection_steps_done, inspection_total: entry.inspection_total'), 'the server records the walkthrough on the audit trail');
  // A disabled action explains itself next to the button; a 409 refusal is visible and links to the review.
  assert.ok(view.includes('needs-ok-why-disabled') && view.includes('needs-ok-review-hold'), 'both requirements render');
  assert.ok(view.includes('This claim has an open review. Close the review or ask the approver to release it'), 'the ruled 409 wording');
});

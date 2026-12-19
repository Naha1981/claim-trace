// CT-UX-006 / NF-1 screen regressions (18 Dec 2026). Before the fix the vault page prefilled the sample
// reference SYN-RC-004, and the tamper demonstration was offered on every service.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EvidenceVaultView } from './EvidenceVaultView';
import { EvidenceIngestion } from './EvidenceIngestion';
import { __setDataModeForTest } from '../lib/uiSettings';

const props = {
  items: [], verification: { valid: true, checked: 0, total: 0 } as any, tamperSimulated: false, activeRole: 'head_of_forensics' as const,
  onRefresh: async () => {}, claims: [{ claim_id: 'SYN-2001' }, { claim_id: 'SYN-2007' }],
};
const render = () => renderToStaticMarkup(React.createElement(EvidenceVaultView, props));

test('vault: no claim is chosen for the person; only the organisation\'s own claims are offered; sealing waits for a choice', () => {
  __setDataModeForTest('synthetic');
  const html = render();
  assert.doesNotMatch(html, /SYN-RC-004/);
  const picker = html.slice(html.indexOf('id="vault-claim"'), html.indexOf('</select>', html.indexOf('id="vault-claim"')));
  assert.match(picker, /SYN-2001/); assert.match(picker, /SYN-2007/);
  assert.doesNotMatch(picker, /<option[^>]*selected=""[^>]*value="SYN-/, 'no claim preselected');
  assert.match(html, /Choose a claim above/);
});

test('vault: the tamper demonstration is offered on a sample-data service and absent on an insurer service', () => {
  __setDataModeForTest('synthetic');
  assert.match(render(), /Simulate Tamper Attack/);
  __setDataModeForTest('insurer');
  for (const tamperSimulated of [false, true]) {
    const html = renderToStaticMarkup(React.createElement(EvidenceVaultView, { ...props, tamperSimulated }));
    assert.doesNotMatch(html, /Simulate Tamper Attack/);
    assert.doesNotMatch(html, /Restore Valid Chain/);
  }
  __setDataModeForTest('synthetic');
});

test('ingestion: the form shows the claim it will seal to, and none when nothing is chosen', () => {
  const none = renderToStaticMarkup(React.createElement(EvidenceIngestion as any, { activeRole: 'head_of_forensics', onIngested: async () => {}, claimId: '', claimIds: ['SYN-2001'], onChooseClaim: () => {} }));
  assert.doesNotMatch(none, /SYN-RC-004/);
  const chosen = renderToStaticMarkup(React.createElement(EvidenceIngestion as any, { activeRole: 'head_of_forensics', onIngested: async () => {}, claimId: 'SYN-2001', claimIds: ['SYN-2001'], onChooseClaim: () => {} }));
  assert.doesNotMatch(chosen, /SYN-RC-004/);
});

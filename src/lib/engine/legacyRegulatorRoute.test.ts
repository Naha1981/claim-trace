import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyWorkforceRedirectHref } from '../../routes';

test('the old regulator-proof link opens Proposed internal controls', () => {
  assert.equal(legacyWorkforceRedirectHref('/regulator-proof', '', ''), '/proposed-internal-controls');
  assert.equal(legacyWorkforceRedirectHref('/regulator-proof', '?month=2026-11', '#trend', '/claim-trace/'), '/claim-trace/proposed-internal-controls?month=2026-11#trend');
});

test('the new page does not redirect again', () => {
  assert.equal(legacyWorkforceRedirectHref('/proposed-internal-controls', '', ''), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { safeExternalHref } from './safeLink';

test('only plain https addresses become links', () => {
  assert.equal(safeExternalHref('https://www.dha.gov.za/index.php/civic-services'), 'https://www.dha.gov.za/index.php/civic-services');
  assert.equal(safeExternalHref('https://example.org/a?b=1#c'), 'https://example.org/a?b=1#c');
  for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<b>x</b>', 'http://example.org', 'https://user:pw@example.org', '//example.org', 'not a url', '', 42, null, undefined, 'https://' + 'a'.repeat(2050)]) {
    assert.equal(safeExternalHref(bad), undefined, String(bad).slice(0, 40));
  }
});

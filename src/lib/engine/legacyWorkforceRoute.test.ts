import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyWorkforceRedirectHref } from '../../routes';

test('legacy workforce links retain the document, chat and command fragments exactly', () => {
  for (const hash of ['', '#workforce-tools', '#agent-chat', '#commands', '#SYN-unknown-tool']) {
    assert.equal(legacyWorkforceRedirectHref('/workforce', '', hash), '/ai-agents/team' + hash);
    assert.equal(legacyWorkforceRedirectHref('/workforce', '?source=SYN-link&mode=review', hash), '/ai-agents/team?source=SYN-link&mode=review' + hash);
  }
});

test('redirects stay local and preserve a configured application subpath', () => {
  const search = '?next=https%3A%2F%2Fexample.invalid%2Fprivate&source=SYN';
  assert.equal(legacyWorkforceRedirectHref('/workforce', search, '#workforce-tools', '/claim-trace/'), '/claim-trace/ai-agents/team' + search + '#workforce-tools');
  for (const base of ['https://example.invalid/', '//example.invalid/', '/bad?query', '/bad#fragment', '/bad\\path']) {
    assert.throws(() => legacyWorkforceRedirectHref('/workforce', '', '', base), /local application base/);
  }
  assert.throws(() => legacyWorkforceRedirectHref('/workforce', 'next=bad', ''), /URL search/);
  assert.throws(() => legacyWorkforceRedirectHref('/workforce', '', 'bad'), /URL search/);
});

test('unrelated routes and the canonical destination do not redirect again', () => {
  for (const route of ['/ai-agents', '/claims', '/voice', '/manager', '/address-verification'] as const) {
    assert.equal(legacyWorkforceRedirectHref(route, '?source=SYN', '#workforce-tools'), null);
  }
});

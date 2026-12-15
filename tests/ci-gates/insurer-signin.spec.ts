// Gate (pre-ship torture test, 14 Dec 2026). On a real insurer-mode server a signed-out insurer
// opening "/" saw a red "signed out" error, "Retry Connection", "Open the public sample review" and
// a fictional AI Workforce page instead of a sign-in form: the screen matched the words
// "Sign-in is required", but the friendly message had been reworded. On /login the main form used
// the older named-user sign-in, which does not hold insurer accounts, so insurers were told
// "Email or password is wrong". These tests pin the fixed behaviour in both data modes.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isSignInError } from '../../src/lib/auth/signInError';
import { SIGN_IN_MESSAGE } from '../../src/lib/friendlyError';
import { __setDataModeForTest } from '../../src/lib/uiSettings';
import { LoginView } from '../../src/components/LoginView';
import { AppConnectionError } from '../../src/components/app/AppConnectionError';

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const render = (el: React.ReactElement) => text(renderToStaticMarkup(el));
const startError = (error: string) => render(React.createElement(AppConnectionError, { error, onRetry: noop, onAccessCode: noop }));

test('every sign-in wording counts as "needs sign-in", including the friendly one', () => {
  assert.equal(isSignInError(SIGN_IN_MESSAGE), true);
  assert.equal(isSignInError('Sign-in is required for this action.'), true);
  assert.equal(isSignInError('Network error. Try again.'), false);
  assert.equal(isSignInError(null), false);
});

test('insurer service, signed out: the start screen is the organisation sign-in, with nothing fictional', () => {
  __setDataModeForTest('insurer');
  const page = startError(SIGN_IN_MESSAGE);
  assert.match(page, /Sign in to your organisation/);
  assert.doesNotMatch(page, /Retry Connection|public sample review|fictional|Fictional|AI Workforce/);
});

test('insurer service: /login shows only the organisation sign-in (no sample roles, visitor or sample note)', () => {
  __setDataModeForTest('insurer');
  const page = render(React.createElement(LoginView, { onSignedIn: noop, onContinueAsVisitor: noop }));
  assert.match(page, /Sign in to your organisation/);
  assert.match(page, /Only your own team can see your organisation's claims/);
  assert.doesNotMatch(page, /Sign in with email|Continue as visitor|Sample workspace|No real accounts|pilot|synthetic/i);
});

test('insurer service: other start-up errors show retry, never the fictional sample page', () => {
  __setDataModeForTest('insurer');
  const page = startError('Unable to load ClaimTrace state');
  assert.match(page, /Retry Connection/);
  assert.doesNotMatch(page, /public sample review/);
});

test('sample site is unchanged: visitor entry and the sample note stay', () => {
  __setDataModeForTest('synthetic');
  const login = render(React.createElement(LoginView, { onSignedIn: noop, onContinueAsVisitor: noop }));
  assert.match(login, /Sign in with email/);
  assert.match(login, /Continue as visitor/);
  assert.match(startError('Unable to load ClaimTrace state'), /public sample review/);
});

// Torture test, 14 Dec 2026: error reports, bug reports and usage steps were sent without the
// person's sign-in. An insurer service refuses unsigned calls, so all three were silently lost.
test('error reports, bug reports and usage analytics carry the sign-in when there is one', async () => {
  const { trackEvent, reportClientError, submitBugReport } = await import('../../src/lib/observability');
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  const g = globalThis as Record<string, unknown>;
  const saved = { localStorage: g.localStorage, sessionStorage: g.sessionStorage, fetch: g.fetch, window: g.window };
  const sent: Array<{ url: string; auth: string | undefined }> = [];
  Object.assign(g, {
    localStorage: storage, sessionStorage: storage, window: { location: { pathname: '/claims' } },
    fetch: async (url: string, init: { headers: Record<string, string> }) => { sent.push({ url, auth: init.headers.authorization }); return new Response('{}', { status: 200 }); },
  });
  try {
    mem.set('nahashield-auth-session', JSON.stringify({ token: 'tok-123', userId: 'u1', expiresAt: Date.now() + 60_000 }));
    trackEvent('screen_view');
    reportClientError('boom', '/claims');
    await submitBugReport({ summary: 'Button does nothing', steps: 'Click it', severity: 'annoying' });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(sent.map((x) => [x.url, x.auth]), [
      ['/api/v1/analytics/events', 'Bearer tok-123'],
      ['/api/v1/errors', 'Bearer tok-123'],
      ['/api/v1/bug-reports', 'Bearer tok-123'],
    ]);
  } finally { Object.assign(g, saved); }
});

// Torture test, 14 Dec 2026: these screens called the server without the person's sign-in, so on an
// insurer service each answered 401 and the screen fell back or showed an error.
test('screens found calling the server without the sign-in now send it', async () => {
  const fs = await import('node:fs');
  const calls: Array<[string, string]> = [
    ['src/components/RelationshipGraph.tsx', '/api/synthetic-graph'],
    ['src/pages/WorkedCaseLanding.tsx', '/api/v1/worked-cases'],
    ['src/pages/WorkedCaseDetailPage.tsx', '/api/v1/worked-cases/'],
    ['src/components/ManagerWorkspace.tsx', '/api/leakage/six-month-demo'],
    ['src/components/RetrospectiveLeakageView.tsx', '/api/leakage/six-month-demo'],
  ];
  for (const [file, url] of calls) {
    const src = fs.readFileSync(file, 'utf8');
    const at = src.indexOf(url);
    assert.ok(at > 0, `${file} still calls ${url}`);
    const call = src.slice(at, src.indexOf('\n', at));
    assert.match(call, /authHeader\(\)/, `${file}: ${url} must send the sign-in`);
  }
});

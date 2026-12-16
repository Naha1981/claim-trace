import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { bodyErrorResponse, apiNotFound, hsts, frameGuard, stopExitCode, UPLOAD_TOO_LARGE_MESSAGE } from './httpHardening';

// Wired in the same order as server.ts: parsers, routes, /api 404, web page, error handler.
async function withApp(fn: (base: string) => Promise<void>) {
  const a = express();
  a.set('trust proxy', 1);
  a.use(hsts({ NODE_ENV: 'production' }));
  a.use(frameGuard());
  a.use(express.json({ limit: '1kb' }));
  a.post('/api/v1/claims', (req, res) => res.status(201).json({ ok: true }));
  a.post('/api/intake/store-file', express.raw({ type: 'text/csv', limit: '1kb' }), (_req, res) => res.json({ ok: true }));
  a.use('/api', apiNotFound);
  a.get('*', (_req, res) => res.type('html').send('<!doctype html><p>app</p>'));
  a.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const b = bodyErrorResponse(err, req.path); if (b) return res.status(b.status).json(b.body);
    res.status(500).json({ error: { code: 'INTERNAL' } });
  });
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  try { await fn(`http://127.0.0.1:${(srv.address() as { port: number }).port}`); } finally { srv.close(); }
}

test('too-large JSON answers 413 with a plain message, not 500', () => withApp(async (b) => {
  const r = await fetch(`${b}/api/v1/claims`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(5000) }) });
  assert.equal(r.status, 413);
  assert.equal((await r.json()).code, 'PAYLOAD_TOO_LARGE');
}));

test('too-large upload answers 413 with the upload limit message', () => withApp(async (b) => {
  const r = await fetch(`${b}/api/intake/store-file`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: 'a,b\n'.repeat(1000) });
  assert.equal(r.status, 413);
  assert.deepEqual(await r.json(), { error: UPLOAD_TOO_LARGE_MESSAGE, code: 'FILE_TOO_LARGE' });
}));

test('malformed JSON answers 400 and leaks no stack trace', () => withApp(async (b) => {
  const r = await fetch(`${b}/api/v1/claims`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  assert.equal(r.status, 400);
  const t = await r.text();
  assert.match(t, /INVALID_JSON/);
  assert.doesNotMatch(t, /at .*\.(ts|js):\d+|SyntaxError/);
}));

test('unknown /api address answers JSON 404; web pages still load', () => withApp(async (b) => {
  const r = await fetch(`${b}/api/v1/claims/clm_1/evidence-pack.pdf`);
  assert.equal(r.status, 404);
  assert.match(r.headers.get('content-type') ?? '', /json/);
  assert.equal((await fetch(`${b}/claims`)).status, 200);
}));

test('HSTS only on HTTPS in production', () => withApp(async (b) => {
  assert.equal((await fetch(`${b}/claims`)).headers.get('strict-transport-security'), null, 'plain http: no HSTS');
  const viaProxy = await fetch(`${b}/claims`, { headers: { 'x-forwarded-proto': 'https' } });
  assert.match(viaProxy.headers.get('strict-transport-security') ?? '', /max-age=31536000/);
}));

test('other errors are not mistaken for body errors', () => {
  assert.equal(bodyErrorResponse(new Error('boom'), '/api/x'), null);
  assert.equal(bodyErrorResponse(null, '/api/x'), null);
});

test('a lost database lock or failed flush exits 1 so the host restarts; a clean stop exits 0', () => {
  assert.equal(stopExitCode({ lockLost: true, flushed: true }), 1);
  assert.equal(stopExitCode({ lockLost: false, flushed: false }), 1);
  assert.equal(stopExitCode({ lockLost: false, flushed: true }), 0);
});

// Torture test, 14 Dec 2026: no response told the browser it must not be shown inside another site's frame.
test('pages and API answers refuse to be framed by other websites', () => withApp(async (b) => {
  for (const path of ['/', '/claims', '/api/v1/nothing-here']) {
    const r = await fetch(b + path);
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN', path);
    assert.match(r.headers.get('content-security-policy') ?? '', /frame-ancestors 'self'/, path);
    assert.doesNotMatch(r.headers.get('content-security-policy') ?? '', /script-src|default-src/, 'scripts the app needs are not blocked');
  }
}));

// Phase 2 F-16: the app shell had only a framing rule, so any injected inline script would run.
import { appContentSecurityPolicy, inlineScriptHashes, FRAME_GUARD_CSP } from './httpHardening';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const directive = (csp: string, name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name + ' ')) ?? '';
const sha = (body: string) => `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;

test('F-16: built-app policy restricts scripts; no unsafe-inline or unsafe-eval for scripts', () => {
  const shell = fs.readFileSync('index.html', 'utf8');
  const csp = appContentSecurityPolicy([shell], { firebaseAuthDomain: 'example-app.firebaseapp.com' });
  const script = directive(csp, 'script-src');
  assert.ok(script, 'script-src is present');
  assert.doesNotMatch(script, /'unsafe-inline'|'unsafe-eval'|\*|\bhttps:(?!\/\/)/, 'no blanket script permission');
  assert.equal(directive(csp, 'default-src'), "default-src 'self'");
  assert.equal(directive(csp, 'object-src'), "object-src 'none'");
  assert.equal(directive(csp, 'frame-ancestors'), "frame-ancestors 'self'");
  assert.equal(directive(csp, 'form-action'), "form-action 'self'");
  assert.match(directive(csp, 'frame-src'), /https:\/\/example-app\.firebaseapp\.com/);
});

test('F-16: every inline block the shell ships is allowed by fingerprint; an injected one is not', () => {
  const shell = fs.readFileSync('index.html', 'utf8');
  const bodies = [...shell.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  assert.ok(bodies.length >= 3, 'the shell has its theme, wake-watchdog and service-worker blocks');
  const csp = appContentSecurityPolicy([shell]);
  for (const b of bodies) assert.ok(directive(csp, 'script-src').includes(sha(b)), 'shipped block allowed');
  assert.ok(!directive(csp, 'script-src').includes(sha('alert(document.cookie)')), 'injected block refused');
  assert.deepEqual(inlineScriptHashes(['<script src="/a.js"></script><script type="module" src="/b.js"></script>']), [], 'external scripts are not hashed');
  assert.ok(!/http/.test(directive(csp, 'frame-src').replace('https://accounts.google.com', '')), 'no auth domain unless configured');
  assert.equal(appContentSecurityPolicy([], { firebaseAuthDomain: "x.com; script-src *" }).includes('script-src *'), false, 'a bad auth domain cannot inject a directive');
});

test('F-16: the production server sends the built-app policy (the framing-only rule is development only)', () => {
  const src = fs.readFileSync('server.ts', 'utf8');
  assert.match(src, /NODE_ENV === 'production'\s*\?\s*appContentSecurityPolicy\(builtPages\(/);
  assert.match(src, /app\.use\(frameGuard\(appCsp\)\)/);
  assert.equal(directive(FRAME_GUARD_CSP, 'script-src'), '', 'the old rule never restricted scripts');
});

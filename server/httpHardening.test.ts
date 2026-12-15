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

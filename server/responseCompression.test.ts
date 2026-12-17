// Replies are compressed, except sign-in replies, live streams and small replies (16 Dec 2026 load
// test: the 5,000-claim queue was 2.8 MB uncompressed on every load).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { responseCompression } from './responseCompression';

const big = { claims_preview: Array.from({ length: 2000 }, (_, i) => ({ claim_id: `CLM-${i}`, status: 'Received', amount: 5000 + i, claimant: `Synthetic Claimant ${i % 300}` })) };

function app() {
  const a = express();
  a.use(responseCompression());
  a.get('/api/state', (_req, res) => res.json(big));
  a.get('/api/small', (_req, res) => res.json({ ok: true }));
  a.post('/api/v1/auth/login', (_req, res) => res.json({ ...big, access_token: 'synthetic-token' }));
  a.get('/api/auth/me', (_req, res) => res.json(big));
  a.get('/api/stream', (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' });
    res.write(`event: start\ndata: ${'x'.repeat(2000)}\n\n`);
    setTimeout(() => { res.write('event: done\ndata: {}\n\n'); res.end(); }, 300);
  });
  return a;
}

// Raw request so nothing is decompressed behind our back; reports the encoding and when the first bytes arrived.
function raw(base: string, method: string, path: string) {
  return new Promise<{ status: number; encoding: string | undefined; bytes: number; firstChunkMs: number; totalMs: number }>((resolve, reject) => {
    const t0 = Date.now(); let first = -1; let bytes = 0;
    const r = http.request(base + path, { method, headers: { 'accept-encoding': 'gzip, br' } }, (res) => {
      res.on('data', (c: Buffer) => { if (first < 0) first = Date.now() - t0; bytes += c.length; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, encoding: res.headers['content-encoding'], bytes, firstChunkMs: first, totalMs: Date.now() - t0 }));
    });
    r.on('error', reject); r.end();
  });
}

test('large replies are compressed; sign-in replies, small replies and live streams are not', async () => {
  const srv = app().listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const plain = Buffer.byteLength(JSON.stringify(big));
    const state = await raw(base, 'GET', '/api/state');
    assert.ok(state.encoding === 'br' || state.encoding === 'gzip', `queue compressed (got ${state.encoding})`);
    assert.ok(state.bytes < plain / 5, `at least 5x smaller (${state.bytes} vs ${plain})`);
    assert.equal((await raw(base, 'POST', '/api/v1/auth/login')).encoding, undefined, 'sign-in reply (holds a token) not compressed');
    assert.equal((await raw(base, 'GET', '/api/auth/me')).encoding, undefined, 'auth routes not compressed');
    assert.equal((await raw(base, 'GET', '/api/small')).encoding, undefined, 'small replies not compressed');
    const s = await raw(base, 'GET', '/api/stream');
    assert.equal(s.encoding, undefined, 'live stream not compressed');
    assert.ok(s.firstChunkMs < s.totalMs - 150, `the first event arrives before the stream ends (first ${s.firstChunkMs} ms, end ${s.totalMs} ms)`);
  } finally { srv.close(); }
});

test('the server uses it before any route', () => {
  const src = fs.readFileSync('server.ts', 'utf8');
  const at = src.indexOf('app.use(responseCompression());');
  assert.ok(at > 0, 'wired in');
  assert.ok(at < src.indexOf("app.use('/api/auth'"), 'before the first route');
});

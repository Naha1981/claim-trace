import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { analyticsApiRoutes, analyticsSummary, _analyticsTestHooks } from './analyticsApi.ts';

function appWith() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1', analyticsApiRoutes());
  return app;
}

test('beacon accepts a labelled page view and aggregates it under the tag', async () => {
  _analyticsTestHooks.clear();
  const server = appWith().listen(0);
  try {
    const base = 'http://127.0.0.1:' + (server.address() as any).port;
    const visitor = 'a1b2c3d4-e5f6-7890-abcd';
    const r = await fetch(base + '/api/v1/analytics/event', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'page_view', page: '/address-verification', visitor, tag: 'lawrence-pilot' }),
    });
    assert.equal(r.status, 201);
    await fetch(base + '/api/v1/analytics/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'heartbeat', page: '/workforce', visitor, tag: 'lawrence-pilot', duration_ms: 120000 }) });
    const s = analyticsSummary();
    const row = s.visits.find((v) => v.tag === 'lawrence-pilot');
    assert.ok(row, 'tagged visit present');
    assert.equal(row!.page_views, 1);
    assert.equal(row!.seconds, 120);
    assert.equal(row!.pages['/address-verification'], 1);
  } finally { server.close(); }
});

test('beacon rejects PII-shaped or invalid payloads; no IP/UA stored', async () => {
  _analyticsTestHooks.clear();
  const server = appWith().listen(0);
  try {
    const base = 'http://127.0.0.1:' + (server.address() as any).port;
    const bad1 = await fetch(base + '/api/v1/analytics/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'page_view', page: '/x', visitor: 'not-a-real-id' }) });
    assert.equal(bad1.status, 400);
    const bad2 = await fetch(base + '/api/v1/analytics/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'page_view', page: '/workforce', visitor: 'a1b2c3d4-e5f6-7890-abcd', tag: 'Lawrence Pride Life <script>' }) });
    assert.equal(bad2.status, 400);
    const s = analyticsSummary();
    assert.equal(s.total_events, 0);
    assert.ok(!JSON.stringify(s).includes('Lawrence Pride'), 'no free text stored');
  } finally { server.close(); }
});

test('summary is admin-only', async () => {
  const server = appWith().listen(0);
  try {
    const base = 'http://127.0.0.1:' + (server.address() as any).port;
    const r = await fetch(base + '/api/v1/analytics/summary');
    assert.equal(r.status, 403);
  } finally { server.close(); }
});

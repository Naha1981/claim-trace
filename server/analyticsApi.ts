// First-party visit analytics. Free, self-hosted, no third-party trackers.
// What it stores: aggregate counts per page/feature/tag and rough session
// durations. What it never stores: IP addresses, user agents, free text,
// claim or customer data. Visitors are a random browser-generated id, not a
// person. A shared link can carry a label (?ref=lawrence-pilot) so the owner
// can see that visit; signed-in events record the tenant only, never the
// person's email or name in the aggregate store.
import express from 'express';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dataPath } from './dataPaths';
import { authUserOf } from './auth';

interface AnalyticsEvent {
  at: string;
  type: 'page_view' | 'feature' | 'heartbeat';
  page: string;
  feature?: string;
  duration_ms?: number;
  tag?: string;          // shared-link label, e.g. lawrence-pilot
  visitor: string;       // random anonymous id, rotates per browser
  tenant: string;        // 'visitor' or the signed-in tenant id
}

interface Summary {
  since: string;
  total_events: number;
  visits: { tag: string; sessions: number; page_views: number; pages: Record<string, number>; features: Record<string, number>; seconds: number; first_seen: string; last_seen: string }[];
}

const FILE = dataPath('visit-analytics.json');
let events: AnalyticsEvent[] = [];
try { events = JSON.parse(fs.readFileSync(FILE, 'utf8')) as AnalyticsEvent[]; } catch { events = []; }

function persist() {
  try {
    fs.mkdirSync(dataPath(), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(events.slice(-20000)));
  } catch { /* analytics must never break the app */ }
}

const TAG_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const PAGE_RE = /^\/[a-z0-9\-/]{0,80}$/;

export function analyticsSummary(sinceMs = 0): Summary {
  const visits = new Map<string, Summary['visits'][number] & { sessionsSet: Set<string> }>();
  for (const e of events) {
    if (Date.parse(e.at) < sinceMs) continue;
    const tag = e.tag ?? '(direct)';
    let v = visits.get(tag);
    if (!v) {
      v = { tag, sessions: 0, page_views: 0, pages: {}, features: {}, seconds: 0, first_seen: e.at, last_seen: e.at, sessionsSet: new Set() };
      visits.set(tag, v);
    }
    v.sessionsSet.add(e.visitor);
    if (e.type === 'page_view') { v.page_views++; v.pages[e.page] = (v.pages[e.page] ?? 0) + 1; }
    if (e.type === 'feature' && e.feature) v.features[e.feature] = (v.features[e.feature] ?? 0) + 1;
    if (e.type === 'heartbeat' && e.duration_ms) v.seconds += Math.round(e.duration_ms / 1000);
    if (e.at < v.first_seen) v.first_seen = e.at;
    if (e.at > v.last_seen) v.last_seen = e.at;
  }
  return {
    since: sinceMs ? new Date(sinceMs).toISOString() : 'all',
    total_events: events.length,
    visits: [...visits.values()].map(({ sessionsSet, ...v }) => ({ ...v, sessions: sessionsSet.size })),
  };
}

export function analyticsApiRoutes(adminRoles: ReadonlySet<string> = new Set(['insurer_admin', 'nahalabs_support'])): express.Router {
  const r = express.Router();

  // Beacon: anyone may send; payload is validated and PII-free by schema.
  r.post('/analytics/event', (req, res) => {
    const b = req.body ?? {};
    const type = String(b.type ?? '');
    const page = String(b.page ?? '');
    if (!['page_view', 'feature', 'heartbeat'].includes(type)) return res.status(400).json({ error: 'type must be page_view, feature or heartbeat.' });
    if (!PAGE_RE.test(page)) return res.status(400).json({ error: 'page must be an app path.' });
    const visitor = String(b.visitor ?? '');
    if (!/^[a-f0-9-]{16,40}$/.test(visitor)) return res.status(400).json({ error: 'visitor must be the anonymous browser id.' });
    const tag = b.tag === null || b.tag === undefined ? undefined : String(b.tag);
    if (tag !== undefined && !TAG_RE.test(tag)) return res.status(400).json({ error: 'invalid tag.' });
    const duration = b.duration_ms === null || b.duration_ms === undefined ? undefined : Number(b.duration_ms);
    if (duration !== undefined && (!Number.isFinite(duration) || duration < 0 || duration > 3600000)) return res.status(400).json({ error: 'invalid duration.' });
    const auth = authUserOf(req);
    events.push({
      at: new Date().toISOString(),
      type: type as AnalyticsEvent['type'],
      page,
      feature: b.feature === null || b.feature === undefined ? undefined : String(b.feature).slice(0, 60),
      duration_ms: duration,
      tag,
      visitor,
      tenant: auth ? auth.user.tenant_id : 'visitor',
    });
    if (events.length % 10 === 0) persist();
    res.status(201).json({ ok: true });
  });

  // Summary: owner roles only. Aggregate counts, no per-person trails.
  r.get('/analytics/summary', (req, res) => {
    const auth = authUserOf(req);
    const role = auth?.user.role ?? '';
    if (!auth || !adminRoles.has(role)) return res.status(403).json({ error: 'Visit analytics are visible to the insurer admin only.' });
    res.json(analyticsSummary());
  });

  return r;
}

export function analyticsPersistenceFlush(): void { persist(); }
export const _analyticsTestHooks = { clear: () => { events = []; }, id: () => randomUUID() };

import { createHash } from 'node:crypto';
import type express from 'express';
import { authUserOf } from './auth';

export interface ReplayRecord { digest: string; status: number; body: unknown; expires: number }

/** Replay only within the same identity, tenant, role and request payload. */
export function safeIdempotency(
  cache: Map<string, ReplayRecord>,
  subject: (req: express.Request) => { tenant_id: string; user_id: string; role: string },
): express.RequestHandler {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const key = String(req.headers['idempotency-key'] ?? '');
    if (!key || key.length > 1024) return res.status(400).json({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'A bounded Idempotency-Key is required.' } });
    const s = subject(req);
    const scope = JSON.stringify([s.tenant_id, s.user_id, s.role, req.method, req.path, key]);
    const digest = createHash('sha256').update(JSON.stringify(req.body ?? null)).digest('hex');
    const seen = cache.get(scope);
    if (seen && seen.expires > Date.now()) {
      if (seen.digest !== digest) return res.status(409).json({ error: { code: 'IDEMPOTENCY_CONFLICT', message: 'This key was already used with a different payload.' } });
      return res.status(seen.status).json(structuredClone(seen.body));
    }
    const json = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        // Bounded process-local replay cache, not a durable job queue.
        if (cache.size >= 10000) cache.delete(cache.keys().next().value!);
        cache.set(scope, { digest, status: res.statusCode, body: structuredClone(body), expires: Date.now() + 86400000 });
      }
      return json(body);
    }) as typeof res.json;
    next();
  };
}

export const isCents = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/** Body-supplied actor labels must never impersonate another authenticated user. */
export const bindActorIdentity: express.RequestHandler = (req, res, next) => {
  const auth = authUserOf(req);
  if (auth && req.body && typeof req.body === 'object') {
    for (const field of ['approver_id', 'reviewer_id', 'proposed_by', 'approved_by', 'matched_by', 'uploaded_by']) {
      if (req.body[field] !== undefined && req.body[field] !== auth.user.user_id) {
        return res.status(403).json({ error: { code: 'ACTOR_IDENTITY_MISMATCH', message: 'The actor must be the signed-in user.' } });
      }
    }
  }
  next();
};

/** Set by the application, never by a caller-supplied tenant header. */
export function sampleTenant(req: express.Request): string | undefined {
  return (req as express.Request & { sampleTenant?: string }).sampleTenant;
}
export const EVIDENCE_CLASSES = new Set(['verified_fact', 'documented_allegation', 'inference', 'hypothesis', 'unknown']);
export const validSha256 = (value: unknown): boolean => typeof value === 'string' && /^(?:sha256:)?[a-f0-9]{64}$/i.test(value);

/**
 * Idempotency for an older router mounted on a shared prefix (maps and telco sit on /api/v1).
 * It only handles the router's own write paths, so it never answers for another router's routes,
 * and it replays only to the same organisation, user and role with the same body (Phase 2 F-05:
 * before this, one insurer's claim-create reply was replayed to another insurer).
 */
export function routerReplay(
  cache: Map<string, { status: number; body: unknown; digest?: string }>,
  ownPath: RegExp,
  subject: (req: express.Request) => { tenant_id: string; user_id: string; role: string },
  stored: (status: number) => void,
): express.RequestHandler {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !ownPath.test(req.path)) return next();
    const key = String(req.headers['idempotency-key'] ?? '');
    if (!key || key.length > 1024) return res.status(400).json({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Mutating calls need an Idempotency-Key header so a retry never repeats an action.', request_id: res.getHeader('x-request-id') } });
    const s = subject(req);
    const scope = JSON.stringify([s.tenant_id, s.user_id, s.role, req.method, req.path, key]);
    const digest = createHash('sha256').update(JSON.stringify(req.body ?? null)).digest('hex');
    const seen = cache.get(scope);
    if (seen) {
      if (seen.digest !== digest) return res.status(409).json({ error: { code: 'IDEMPOTENCY_CONFLICT', message: 'This key was already used with a different request.', request_id: res.getHeader('x-request-id') } });
      return res.status(seen.status).json(structuredClone(seen.body));
    }
    const json = res.json.bind(res);
    res.json = ((body: unknown) => { cache.set(scope, { status: res.statusCode, body: structuredClone(body), digest }); stored(res.statusCode); return json(body); }) as typeof res.json;
    next();
  };
}

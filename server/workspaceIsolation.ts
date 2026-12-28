import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { NahaShieldStore } from './store';
import { authUserOf, verifyToken, authSecret } from './auth';
import { dataPath } from './dataPaths';
import { identityTenantName } from './identity';
import type { WorkspaceRepo } from './workspaceDb';
import { insurerData } from './dataMode';

/** The key in .data/workspace-signing-key, if a valid one exists (used once, to carry it into the database). */
export function localWorkspaceKey(dir = dataPath()): Buffer | null {
  try { const k = fs.readFileSync(path.join(dir, 'workspace-signing-key')); return k.length === 32 ? k : null; }
  catch { return null; }
}

/**
 * `signingKey`: pass the key stored in the database (WorkspaceRepo.signingKey) whenever
 * a database is configured, so a tenant maps to the same workspace after any restart or
 * deploy. Without it the key lives in the data folder, next to the files it protects.
 */
export function workspaceIsolation(original: NahaShieldStore, opts: { workspaceDb?: WorkspaceRepo | null; signingKey?: Buffer; onStoreReady?: (id: string, store: NahaShieldStore, kind: 'tenant' | 'visitor') => void } = {}) {
  const workspaceDb = opts.workspaceDb ?? null;
  const context = new AsyncLocalStorage<{ id: string; store: NahaShieldStore }>();
  const stores = new Map<string, { store: Promise<NahaShieldStore>; active: number; used: number }>();
  const dir = dataPath(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (workspaceDb && !opts.signingKey) throw Error('WORKSPACE_KEY_REQUIRED: with a database the workspace signing key must come from the database');
  const keyFromFile = () => {
    const keyFile = path.join(dir, 'workspace-signing-key');
    try { fs.writeFileSync(keyFile, randomBytes(32), { mode: 0o600, flag: 'wx' }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    return fs.readFileSync(keyFile);
  };
  const key = opts.signingKey ?? keyFromFile();
  if (key.length !== 32) throw Error('Invalid workspace signing key. Restore a verified backup.');
  const sign = (id: string) => id + '.' + createHmac('sha256', key).update(id).digest('hex');
  const decode = (token: string) => {
    const [id, mac, extra] = token.split('.');
    if (extra !== undefined || !/^(original|ws_[a-f0-9]{32})$/.test(id || '') || !/^[a-f0-9]{64}$/.test(mac || '')) return null;
    return timingSafeEqual(Buffer.from(mac, 'hex'), Buffer.from(sign(id).split('.')[1], 'hex')) ? id : null;
  };
  const set = (req: express.Request, res: express.Response, id: string) => res.append('Set-Cookie', `nahashield_workspace=${sign(id)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${req.secure ? '; Secure' : ''}`);
  const proxy = new Proxy(original, {
    get(target, property) {
      const active = context.getStore()?.store || target;
      const value = Reflect.get(active, property);
      return typeof value === 'function' ? value.bind(active) : value;
    },
  });
  const middleware: express.RequestHandler = async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      const requestPath = req.originalUrl.split('?')[0];
      if (requestPath === '/api/health') { original.assertAvailable(); return next(); }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !requestPath.startsWith('/api/intake/webhook/') && req.headers.origin !== `${req.protocol}://${req.get('host')}`) return res.status(403).json({ error: 'Same-origin required' });
      const token = String(req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('nahashield_workspace='))?.slice(21) || '';
      const header = String(req.headers.authorization || '');
      const user = authUserOf(req)?.user || (header.startsWith('Bearer ') ? verifyToken(header.slice(7), authSecret()) : null);
      if (header && !user) return res.status(401).json({ error: 'Invalid or expired session. No visitor fallback.' });
      // Authenticated tenant ALWAYS wins over cookies, including a prior account
      // or private reviewer cookie. Same-tenant users share the tenant workspace.
      let id = user ? 'ws_' + createHmac('sha256', key).update('tenant:' + user.tenant_id).digest('hex').slice(0, 32) : decode(token);
      if (!id) { id = 'ws_' + randomBytes(16).toString('hex'); set(req, res, id); }
      // Never turn an authenticated workspace into a reusable visitor capability.
      // Account selection is derived on every bearer request, not saved in cookie.
      let selected = original;
      if (id !== 'original') {
        if (!stores.has(id) && stores.size >= 200) {
          const idle = [...stores.entries()].filter(([, entry]) => entry.active === 0).sort((a, b) => a[1].used - b[1].used)[0];
          if (!idle) return res.status(503).json({ error: 'Workspace capacity reached. No data was mixed.' });
          stores.delete(idle[0]);
        }
        if (!stores.has(id)) {
          const orgName = user ? identityTenantName(user.tenant_id) : null;
          const kind: 'tenant' | 'visitor' = orgName || user ? 'tenant' : 'visitor';
          const store = new NahaShieldStore(id, orgName ? { empty: true, orgName, kind: 'tenant' } : { kind: user ? 'tenant' : 'visitor' });
          stores.set(id, { store: store.init().then(() => { try { opts.onStoreReady?.(id, store, kind); } catch { /* seeding must never break workspace creation */ } return store; }), active: 0, used: Date.now() });
        }
        const entry = stores.get(id)!; entry.active++; entry.used = Date.now();
        let released = false;
        const release = () => { if (!released) { released = true; entry.active--; entry.used = Date.now(); } };
        res.once('finish', release); res.once('close', release);
        try { selected = await entry.store; } catch (error) { release(); stores.delete(id); throw error; }
      }
      try { selected.assertAvailable(); }
      catch (error) {
        // With a database, a store that failed a write is dropped so the next request reloads the
        // stored state in a new instance. Memory that was never stored is never served again.
        if (workspaceDb && id !== 'original') stores.delete(id);
        throw error;
      }
      context.run({ id, store: selected }, () => {
        if (requestPath === '/api/workspace' && req.method === 'GET') return res.json({ id, mode: user ? 'authenticated_tenant_workspace' : 'isolated_synthetic_session', private_reviewer: id === 'original', real_data_allowed: insurerData(), data_mode: insurerData() ? 'insurer' : 'synthetic', account_identity: Boolean(user) });
        if (requestPath === '/api/workforce/login' && req.method === 'POST') {
          const json = res.json.bind(res);
          res.json = ((body: any) => { if (body?.ok && !user) set(req, res, 'original'); return json(body); }) as typeof res.json;
          return next();
        }
        const visitorSampleRun = req.method === 'POST' && ['/api/workforce/register', '/api/workforce/communications'].includes(requestPath);
        if (requestPath.startsWith('/api/workforce') && id !== 'original' && !visitorSampleRun) return res.status(401).json({ error: 'Sign in as the named reviewer for private tools. Visitor workspaces cannot access private jobs, skills or messages.' });
        next();
      });
    } catch { if (!res.headersSent) res.status(503).json({ error: 'Workspace unavailable. No shared fallback was used.' }); }
  };
  const wsIdFor = (tenantId: string) => 'ws_' + createHmac('sha256', key).update('tenant:' + tenantId).digest('hex').slice(0, 32);
  /**
   * Runs `run` inside one organisation's own workspace store, the same store its signed-in users get.
   * For server-side callers that already verified who is asking (the claims-agents bridge checks a
   * signed assertion first). An organisation that does not exist is refused; nothing is created for it.
   */
  const runAsTenant = async <T>(tenantId: string, run: (ctx: { store: NahaShieldStore; workspaceId: string }) => Promise<T>): Promise<T> => {
    const orgName = typeof tenantId === 'string' && /^[A-Za-z0-9_.:@-]{1,120}$/.test(tenantId) ? identityTenantName(tenantId) : null;
    if (!orgName) throw Error('TENANT_UNKNOWN');
    const id = wsIdFor(tenantId);
    if (!stores.has(id) && stores.size >= 200) {
      const idle = [...stores.entries()].filter(([, entry]) => entry.active === 0).sort((a, b) => a[1].used - b[1].used)[0];
      if (!idle) throw Error('WORKSPACE_CAPACITY');
      stores.delete(idle[0]);
    }
    if (!stores.has(id)) {
      const store = new NahaShieldStore(id, { empty: true, orgName, kind: 'tenant' });
      stores.set(id, { store: store.init().then(() => store), active: 0, used: Date.now() });
    }
    const entry = stores.get(id)!; entry.active++; entry.used = Date.now();
    try {
      let selected: NahaShieldStore;
      try { selected = await entry.store; } catch (error) { stores.delete(id); throw error; }
      selected.assertAvailable();
      return await context.run({ id, store: selected }, () => run({ store: selected, workspaceId: id }));
    } finally { entry.active--; entry.used = Date.now(); }
  };
  // Count only. Reads the claim count of a tenant workspace without returning any claim content.
  const claimsLoaded = async (tenantId: string): Promise<number> => {
    const id = wsIdFor(tenantId);
    const live = stores.get(id);
    if (live) return (await live.store).getSnapshot().claims_preview.length;
    if (workspaceDb) return workspaceDb.claimsCount(id);
    const file = path.join(dir, 'workspaces', id + '.json');
    if (!fs.existsSync(file)) return 0;
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(j.claims_preview) ? j.claims_preview.length : 0;
  };
  return { middleware, store: proxy, current: () => context.getStore()?.id || 'original', claimsLoaded, workspaceIdFor: wsIdFor, runAsTenant };
}

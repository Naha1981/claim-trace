import type express from 'express';

// Express 4 does not pass a rejected async handler to the error middleware.
// On Node 24 an unhandled rejection stops the whole process, so one storage
// fault inside one request would take the server down for every user.

const STORE_FAULT = /^(STORE_UNAVAILABLE|LOCAL_STATE_WRITE_FAILED)\b/;
export const STORE_FAULT_MESSAGE = 'Saving is paused while storage is checked. Nothing was changed. Try again shortly.';

export function isStoreFault(e: unknown): boolean {
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  return STORE_FAULT.test(message);
}

type Handler = (req: express.Request, res: express.Response, next: express.NextFunction) => unknown;

function guard(h: unknown): unknown {
  if (Array.isArray(h)) return h.map(guard);
  // Error handlers (four arguments) and non-functions pass through untouched.
  if (typeof h !== 'function' || h.length >= 4) return h;
  const handler = h as Handler;
  return function guarded(req: express.Request, res: express.Response, next: express.NextFunction) {
    try {
      const out = handler(req, res, next);
      if (out && typeof (out as Promise<unknown>).then === 'function') (out as Promise<unknown>).catch(next);
      return out;
    } catch (e) { next(e); }
  };
}

const ROUTE_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'all'] as const;

/** Route every rejected or throwing handler registered on `app` to the error middleware. */
export function guardAsyncRoutes(app: express.Express): void {
  const target = app as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const method of ROUTE_METHODS) {
    const original = target[method].bind(app);
    target[method] = (...args: unknown[]) => {
      // app.get('name') reads a setting; it is not a route.
      if (method === 'get' && args.length === 1) return original(...args);
      const [path, ...handlers] = args;
      return original(path, ...handlers.map(guard));
    };
  }
}

/** Storage faults are server faults: answer 503 with a plain sentence, never 400/404 or the internal code. */
export function storeFaultResponses(): express.RequestHandler {
  return (_req, res, next) => {
    const json = res.json.bind(res);
    res.json = ((body: unknown) => {
      const b = body as { error?: unknown } | null;
      const message = typeof b?.error === 'string' ? b.error : typeof (b?.error as { message?: unknown })?.message === 'string' ? (b?.error as { message: string }).message : '';
      if (res.statusCode >= 400 && res.statusCode < 500 && STORE_FAULT.test(message)) {
        res.status(503);
        return json({ error: STORE_FAULT_MESSAGE, code: 'STORAGE_PAUSED' });
      }
      return json(body);
    }) as typeof res.json;
    next();
  };
}

/** Last line of defence: log an unhandled rejection and keep serving. */
export function keepServingOnUnhandledRejection(log: (message: string) => void = (m) => console.error(m)): void {
  process.on('unhandledRejection', (reason) => {
    log(`[ClaimTrace] unhandled rejection contained: ${reason instanceof Error ? reason.message : String(reason)}`);
  });
}

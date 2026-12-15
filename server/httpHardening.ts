// HTTP edge fixes from the pre-ship torture test (14 Dec 2026). Each one was reproduced on a real
// insurer-mode server first:
//  - a 30 MB JSON body and a 13.6 MB upload answered 500 "something went wrong" instead of saying
//    the request was too large; malformed JSON also answered 500;
//  - unknown /api addresses answered 200 with the web page, which confuses API clients and scanners;
//  - no HSTS header in production;
//  - losing the database lock stopped the server with exit code 0 ("finished normally"), which some
//    supervisors do not restart.
import type express from 'express';

type BodyParserError = Error & { type?: string; status?: number };

export const UPLOAD_TOO_LARGE_MESSAGE = 'The file is too large. The limit is 10 MB. Split it into smaller files.';

/** Plain answer for request-body errors raised before a route runs, or null for anything else. */
export function bodyErrorResponse(err: unknown, path: string): { status: number; body: { error: string; code: string } } | null {
  const e = err as BodyParserError | null;
  if (!e || typeof e !== 'object') return null;
  if (e.type === 'entity.too.large' || e.status === 413) {
    return /\/store-file$|\/intake\//.test(path)
      ? { status: 413, body: { error: UPLOAD_TOO_LARGE_MESSAGE, code: 'FILE_TOO_LARGE' } }
      : { status: 413, body: { error: 'The request is too large. Send less data at a time.', code: 'PAYLOAD_TOO_LARGE' } };
  }
  if (e.type === 'entity.parse.failed') return { status: 400, body: { error: 'The request body is not valid JSON. Nothing was changed.', code: 'INVALID_JSON' } };
  if (e.type === 'encoding.unsupported' || e.type === 'charset.unsupported') return { status: 415, body: { error: 'That text encoding is not supported. Send UTF-8.', code: 'UNSUPPORTED_ENCODING' } };
  return null;
}

/** JSON 404 for any /api address no route answered (mounted after every API route, before the web page). */
export const apiNotFound: express.RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'There is no such API address.' } });
};

/** HSTS on HTTPS responses in production only (local http and previews are left alone). */
export function hsts(env: NodeJS.ProcessEnv = process.env): express.RequestHandler {
  const on = env.NODE_ENV === 'production';
  return (req, res, next) => {
    if (on && req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

/** Exit code after a stop. A lost database lock or a failed flush is a failure, so supervisors restart. */
/** Stops other websites from showing ClaimTrace inside a hidden frame (click-jacking). Only the
 *  framing, plugin and base-address rules are set, so no script or style the app needs is blocked. */
export const FRAME_GUARD_CSP = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'";
export function frameGuard(): express.RequestHandler {
  return (_req, res, next) => {
    res.setHeader('Content-Security-Policy', FRAME_GUARD_CSP);
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  };
}

export function stopExitCode(p: { lockLost: boolean; flushed: boolean }): 0 | 1 {
  return p.lockLost || !p.flushed ? 1 : 0;
}

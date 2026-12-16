// HTTP edge fixes from the pre-ship torture test (14 Dec 2026). Each one was reproduced on a real
// insurer-mode server first:
//  - a 30 MB JSON body and a 13.6 MB upload answered 500 "something went wrong" instead of saying
//    the request was too large; malformed JSON also answered 500;
//  - unknown /api addresses answered 200 with the web page, which confuses API clients and scanners;
//  - no HSTS header in production;
//  - losing the database lock stopped the server with exit code 0 ("finished normally"), which some
//    supervisors do not restart.
import type express from 'express';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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
/** Stops other websites from showing ClaimTrace inside a hidden frame (click-jacking). This
 *  framing-only rule is what the development server sends (Vite injects its own inline code). */
export const FRAME_GUARD_CSP = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'";

/** sha256 fingerprints of every inline <script> body in the given pages, in CSP form. */
export function inlineScriptHashes(pages: string[]): string[] {
  const out = new Set<string>();
  for (const html of pages) {
    for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
      if (m[1].length === 0) continue;
      out.add(`'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
    }
  }
  return [...out].sort();
}

/** Phase 2 F-16: the full policy for the built app. Scripts run only from this site, from the
 *  exact inline blocks the build shipped (by fingerprint), and from Google sign-in. No
 *  'unsafe-inline' and no 'unsafe-eval' for scripts, so injected markup cannot run code.
 *  'wasm-unsafe-eval' lets the local speech engine compile its WebAssembly; it does not allow eval.
 *  Styles keep 'unsafe-inline' (React style attributes and the map library need it). */
export function appContentSecurityPolicy(pages: string[], opts: { firebaseAuthDomain?: string } = {}): string {
  const auth = opts.firebaseAuthDomain && /^[a-z0-9.-]+$/i.test(opts.firebaseAuthDomain) ? ` https://${opts.firebaseAuthDomain}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${inlineScriptHashes(pages).join(' ')} https://accounts.google.com/gsi/client https://apis.google.com`.replace(/\s+/g, ' '),
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://tiles.openfreemap.org https://accounts.google.com/gsi/ https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://firestore.googleapis.com",
    `frame-src 'self' https://accounts.google.com${auth}`,
    "worker-src 'self' blob:",
    "media-src 'self' blob:",
    "manifest-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');
}

/** Every built page under dir (index.html plus the practice portal pages copied from public/). */
export function builtPages(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'assets' && e.name !== 'voice-models') walk(f); }
      else if (e.name.endsWith('.html')) out.push(fs.readFileSync(f, 'utf8'));
    }
  };
  walk(dir);
  return out;
}

export function frameGuard(policy: string = FRAME_GUARD_CSP): express.RequestHandler {
  return (_req, res, next) => {
    res.setHeader('Content-Security-Policy', policy);
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  };
}

export function stopExitCode(p: { lockLost: boolean; flushed: boolean }): 0 | 1 {
  return p.lockLost || !p.flushed ? 1 : 0;
}

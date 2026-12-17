// Compressed replies (16 Dec 2026 load test: a 5,000-claim queue went out as 2.8 MB of plain JSON on
// every load; compressed it is about a tenth of that). Not compressed:
// - live streams (text/event-stream), which must reach the browser as each part is written;
// - sign-in, sign-up and token replies, which carry secrets next to text the caller chose (the
//   BREACH class of attack works on compressed secrets);
// - small replies (under 1 KB), where compression only adds work.
import type express from 'express';
import zlib from 'node:zlib';
import compression from 'compression';

const SECRET_ROUTES = /^\/api\/(v1\/auth|auth|identity|tenant-auth|sample-tenant)(\/|$)/;

export function shouldCompress(req: express.Request, res: express.Response): boolean {
  if (SECRET_ROUTES.test(req.path)) return false;
  if (/text\/event-stream/i.test(String(res.getHeader('Content-Type') ?? ''))) return false;
  if (req.headers['x-no-compression']) return false;
  return compression.filter(req, res);
}

export function responseCompression(): express.RequestHandler {
  // Fastest settings: on the 2.8 MB queue, brotli quality 1 takes about 1.7 ms for 58 KB, quality 4
  // (the library default) 8.4 ms for 42 KB; at 100 users on 2 cores the default added about 180 ms
  // to p95 (load runs 17 Dec 2026, qa/load/).
  return compression({ filter: shouldCompress, threshold: 1024, level: 1, brotli: { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } } });
}

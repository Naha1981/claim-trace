// ClaimTrace Assistant register lookups: the browser's only way out.
//
// The lookup browser is started with this proxy as its ONLY route to the network (and with
// name lookups switched off for everything else). Chromium does not use Node's sockets, so
// the process-wide egress guard cannot see its traffic; this proxy is the choke point that can.
// It sees every connection the browser tries, including redirects and page sub-requests,
// by host name, before anything leaves the machine:
//   - HTTPS tunnels (CONNECT) to an approved register host on port 443: allowed.
//   - Anything else (other hosts, other ports, plain HTTP): refused with 403 and recorded.
// Records hold host, port and time only, never what was sent or received.
// The onward connection is opened with Node's sockets, so in the Assistant service the
// egress guard checks it a second time.
import http from 'node:http';
import net from 'node:net';
import { isApprovedLookupHost } from './allowlist';

export interface ProxyAttempt { host: string; port: number; allowed: boolean; at: number; kind: 'tunnel' | 'plain' }

export interface LookupProxy {
  port: number;
  attempts: ProxyAttempt[];
  close(): Promise<void>;
}

export interface LookupProxyOptions {
  /** TESTS ONLY: send allowed tunnels to this local port instead of the real site (fixture pages). */
  fixturePort?: number;
}

function hostPort(target: string): { host: string; port: number } {
  const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(String(target || ''));
  if (!m) return { host: String(target || '').toLowerCase(), port: 0 };
  return { host: m[1].toLowerCase().replace(/\.$/, ''), port: Number(m[2]) };
}

export async function startLookupProxy(opts: LookupProxyOptions = {}): Promise<LookupProxy> {
  if (opts.fixturePort !== undefined && process.env.NODE_ENV === 'production') throw new Error('FIXTURE_MODE_NOT_ALLOWED_IN_PRODUCTION');
  const attempts: ProxyAttempt[] = [];
  const sockets = new Set<net.Socket>();
  const server = http.createServer((req, res) => {
    // Plain HTTP through the proxy: never allowed (lookups are HTTPS only).
    let host = '';
    try { host = new URL(String(req.url)).hostname.toLowerCase(); } catch { host = String(req.headers.host ?? '').split(':')[0].toLowerCase(); }
    attempts.push({ host, port: 80, allowed: false, at: Date.now(), kind: 'plain' });
    res.writeHead(403, { 'content-type': 'text/plain', connection: 'close' });
    res.end('Blocked: not on the ClaimTrace approved register list.');
  });
  server.on('connect', (req: http.IncomingMessage, client: net.Socket, head: Buffer) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => client.destroy());
    const { host, port } = hostPort(String(req.url));
    const allowed = isApprovedLookupHost(host, port);
    attempts.push({ host, port, allowed, at: Date.now(), kind: 'tunnel' });
    if (!allowed) {
      client.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
      return;
    }
    const upstream = opts.fixturePort !== undefined ? net.connect(opts.fixturePort, '127.0.0.1') : net.connect(port, host);
    sockets.add(upstream);
    upstream.on('close', () => { sockets.delete(upstream); client.destroy(); });
    upstream.on('error', () => { client.end('HTTP/1.1 502 Bad Gateway\r\nconnection: close\r\ncontent-length: 0\r\n\r\n'); });
    upstream.on('connect', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    attempts,
    close: () => new Promise<void>((resolve) => { for (const s of sockets) s.destroy(); server.close(() => resolve()); }),
  };
}

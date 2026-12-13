// ClaimTrace Assistant: outbound connection guard (owner rule: nothing reaches outside).
//
// Installed process-wide in each insurer's Assistant service. Every TCP/TLS connection in
// Node (http, https, fetch/undici, net, tls) goes through net.Socket.prototype.connect,
// so this one choke point sees the host name BEFORE any DNS lookup. A connection is
// allowed only to:
//   - the six approved lookup sites (exact host, port 443), and
//   - hosts this process was explicitly given (e.g. ClaimTrace's private address), and
//   - loopback, only when the caller allows it (local tests, the service's own port).
// Everything else is destroyed with EGRESS_BLOCKED and recorded (host and port only,
// never any request content).
import net from 'node:net';
import { isApprovedLookupHost } from './allowlist';

export interface EgressPolicy {
  /** Extra exact hosts this process may reach (for example the gateway's private address). */
  allowHosts?: string[];
  /** Allow 127.0.0.1 / ::1 / localhost. Off by default. */
  allowLoopback?: boolean;
  /** Allow loopback on these exact ports only (tests: the local register stand-ins). */
  allowLoopbackPorts?: number[];
}

export interface EgressAttempt { host: string; port: number; allowed: boolean; at: number }

export interface EgressGuard {
  attempts: EgressAttempt[];
  blocked(): EgressAttempt[];
  uninstall(): void;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost', '::ffff:127.0.0.1']);

export function egressAllowed(host: string, port: number, policy: EgressPolicy): boolean {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return false;
  if (LOOPBACK.has(h)) return policy.allowLoopback === true || (policy.allowLoopbackPorts ?? []).includes(port);
  if ((policy.allowHosts ?? []).map((x) => x.toLowerCase()).includes(h)) return true;
  return isApprovedLookupHost(h, port);
}

type ConnectFn = (this: net.Socket, ...args: unknown[]) => net.Socket;
let active: { original: ConnectFn; guards: number } | null = null;
let currentPolicy: EgressPolicy = {};
let currentLog: EgressAttempt[] = [];

function targetOf(args: unknown[]): { host?: string; port?: number; path?: string } {
  // Node passes either (options, cb), (port, host, cb), (path, cb) or an internal normalised array.
  const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
  if (first && typeof first === 'object') {
    const o = first as { host?: string; hostname?: string; port?: number | string; path?: string };
    return { host: o.host ?? o.hostname ?? (o.path ? undefined : 'localhost'), port: Number(o.port ?? 0), path: o.path };
  }
  if (typeof first === 'number' || (typeof first === 'string' && /^\d+$/.test(first))) {
    return { port: Number(first), host: typeof args[1] === 'string' ? args[1] : 'localhost' };
  }
  if (typeof first === 'string') return { path: first };
  return {};
}

/** Installs the guard (idempotent: the latest policy wins). Returns a handle with the attempt log. */
export function installEgressGuard(policy: EgressPolicy = {}): EgressGuard {
  currentPolicy = { ...policy, allowHosts: [...(policy.allowHosts ?? [])], allowLoopbackPorts: [...(policy.allowLoopbackPorts ?? [])] };
  const log: EgressAttempt[] = [];
  currentLog = log;
  if (!active) {
    const original = net.Socket.prototype.connect as unknown as ConnectFn;
    active = { original, guards: 0 };
    (net.Socket.prototype as unknown as { connect: ConnectFn }).connect = function guardedConnect(this: net.Socket, ...args: unknown[]) {
      const t = targetOf(args);
      // Local IPC pipes (Unix sockets) are not network egress.
      if (t.path && !t.host) return original.apply(this, args);
      const host = String(t.host ?? '');
      const port = Number(t.port ?? 0);
      const allowed = egressAllowed(host, port, currentPolicy);
      currentLog.push({ host, port, allowed, at: Date.now() });
      if (allowed) return original.apply(this, args);
      const err = Object.assign(new Error(`EGRESS_BLOCKED: ${host}:${port} is not on the ClaimTrace Assistant allowlist`), { code: 'EGRESS_BLOCKED' });
      process.nextTick(() => this.destroy(err));
      return this;
    };
  }
  active.guards += 1;
  return {
    attempts: log,
    blocked: () => log.filter((a) => !a.allowed),
    uninstall: () => {
      if (!active) return;
      active.guards -= 1;
      if (active.guards <= 0) {
        (net.Socket.prototype as unknown as { connect: ConnectFn }).connect = active.original;
        active = null;
        currentPolicy = {};
      }
    },
  };
}

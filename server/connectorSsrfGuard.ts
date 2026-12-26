// Phase-4 P1 fix CT-LOCAL-04: the connector endpoints used to accept any http(s) URL, so a
// signed-in user could make the server reach loopback, link-local (cloud metadata) or other
// private hosts and read the result through the connection test's ok/message oracle.
//
// The guard resolves the endpoint's host and refuses any address that is not public, before
// the connector fetches anything. The only private host still reachable is the app's own
// /api/mock-insurer/ feed (the documented pre-key onboarding flow), and only when the URL
// is on the same origin as the request that asked for the pull.
//
// Set CLAIMTRACE_CONNECTOR_ALLOW_PRIVATE_HOSTS=1 to lift the guard for a local development
// rig (same escape-hatch pattern as the Slack relay's allowLocalTestHost). It must never be
// set on an insurer deployment.
import dns from 'node:dns';
import net from 'node:net';

/** True when the address is loopback, private, link-local, carrier-grade, reserved or multicast. */
export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;                    // this-network, private, loopback
    if (a === 169 && b === 254) return true;                              // link-local incl. 169.254.169.254 metadata
    if (a === 172 && b >= 16 && b <= 31) return true;                     // private
    if (a === 192 && b === 168) return true;                              // private
    if (a === 100 && b >= 64 && b <= 127) return true;                    // carrier-grade NAT
    if (a === 192 && b === 0) return true;                                // 192.0.0.0/24 + 192.0.2.0/24 (doc)
    if (a === 198 && (b === 18 || b === 19)) return true;                 // benchmarking
    if (a === 198 && b === 51) return true;                               // 198.51.100.0/24 (doc)
    if (a === 203 && b === 0) return true;                                // 203.0.113.0/24 (doc)
    if (a >= 224) return true;                                            // multicast + reserved + broadcast
    return false;
  }
  const low = ip.toLowerCase();
  if (low === '::' || low === '::1') return true;                         // unspecified, loopback
  if (low.startsWith('fc') || low.startsWith('fd')) return true;          // ULA fc00::/7
  if (low.startsWith('fe8') || low.startsWith('fe9') || low.startsWith('fea') || low.startsWith('feb')) return true; // link-local
  if (low.startsWith('ff')) return true;                                  // multicast
  if (low.startsWith('2001:db8')) return true;                            // documentation
  if (low.startsWith('::ffff:')) return isPrivateAddress(low.slice(7));   // IPv4-mapped
  if (low.startsWith('64:ff9b::')) return true;                           // NAT64 well-known prefix
  return false;
}

const overrideAllowed = () => process.env.CLAIMTRACE_CONNECTOR_ALLOW_PRIVATE_HOSTS === '1';

/**
 * Refuses connector base URLs whose host resolves to a non-public address.
 * `ownOrigin` (e.g. "https://claimtrace.example") exempts the app's own mock-insurer feed,
 * which is served on the same origin and is the documented way to test before credentials exist.
 */
export async function assertConnectableHost(raw: string, ownOrigin?: string): Promise<void> {
  if (overrideAllowed()) return;
  let url: URL;
  try { url = new URL(raw); } catch { return; } // safeBaseUrl already reported the malformed address
  if (/\/mock-insurer\//.test(url.pathname) && ownOrigin && url.origin === ownOrigin) return;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const literal = net.isIP(host) ? [{ address: host, family: net.isIPv4(host) ? 4 : 6 }] : null;
  let addrs: Array<{ address: string }>;
  if (literal) addrs = literal;
  else {
    try { addrs = await dns.promises.lookup(host, { all: true, verbatim: true }); }
    catch {
      throw new Error(`Could not resolve the endpoint host (${host}). Check the address and that the network allows it.`);
    }
  }
  if (addrs.length === 0) throw new Error(`Could not resolve the endpoint host (${host}).`);
  const bad = addrs.find((a) => isPrivateAddress(a.address));
  if (bad) throw new Error(`Connector endpoints must be public addresses. ${host} points at ${bad.address}, which is a loopback, private or link-local host — those are not allowed.`);
}

/** True when the request explicitly allowed private hosts (local dev rig) — reported in the result message. */
export const privateHostsOverrideActive = overrideAllowed;

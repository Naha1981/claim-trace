import type { PoolConfig } from 'pg';
import { X509Certificate } from 'node:crypto';
import { checkServerIdentity } from 'node:tls';

/** Legacy evaluation DB transport only, not canonical persistence approval.
 * Do NOT return connectionString: pg reparses it AFTER explicit options and
 * URL ssl/host settings could otherwise replace verification or read files.
 * Never include inputs or driver errors in configuration failure messages.
 */
export function verifiedPostgresConfig(connectionString: string | undefined, caPem?: string): PoolConfig {
  try {
    if (!connectionString || connectionString.trim() !== connectionString) throw Error();
    const url = new URL(connectionString);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.hash) throw Error();
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const user = decodeURIComponent(url.username); const password = decodeURIComponent(url.password);
    const database = decodeURIComponent(url.pathname.slice(1));
    const port = url.port ? Number(url.port) : 5432;
    if (!host || /[%/\\\s\0]/.test(host) || !user || !password || !database || url.pathname.slice(1).includes('/') || [user, password, database].some(v => v.includes('\0')) || !Number.isInteger(port) || port < 1 || port > 65535) throw Error();
    const params = [...url.searchParams];
    // verify-full checks the certificate chain and the host name. verify-ca (only with an explicit
    // CA certificate, never the system store) checks the chain against that CA but not the host name.
    if (params.length > 1 || params.some(([key, value]) => key !== 'sslmode' || (value !== 'verify-full' && value !== 'verify-ca'))) throw Error();
    const verifyCaOnly = params.some(([, value]) => value === 'verify-ca');
    if (verifyCaOnly && caPem === undefined) throw Error();
    // CA material is supplied explicitly per connection role, never as a URL
    // path. Validate every PEM block; the system trust store is used if absent.
    if (caPem !== undefined) {
      const certs = caPem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
      if (!certs?.length || caPem.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, '').trim()) throw Error();
      for (const cert of certs) new X509Certificate(cert);
    }
    return {
      host, port, user, password, database,
      ssl: { rejectUnauthorized: true, checkServerIdentity: verifyCaOnly ? () => undefined : checkServerIdentity, minVersion: 'TLSv1.2', ...(caPem === undefined ? {} : { ca: caPem }) },
      sslnegotiation: 'postgres', connectionTimeoutMillis: 10000, query_timeout: 15000, max: 3,
    };
  } catch {
    throw Error('POSTGRES_CONFIG_INVALID: require a complete PostgreSQL URL, verified TLS and optional explicit CA PEM; URL overrides are not supported');
  }
}

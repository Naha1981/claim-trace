import type { Pool } from 'pg';

/**
 * An idle pooled connection that the database closes (restart, failover,
 * maintenance) makes pg emit 'error' on the pool. Without a listener Node treats
 * that as an uncaught exception and the whole server crashes. The pool already
 * drops the broken connection and opens a new one on the next query, so the
 * right response is a short log line with no connection details.
 */
export function survivePoolErrors<P extends Pool>(pool: P, label: string): P {
  pool.on('error', (e: Error & { code?: string }) => {
    console.warn(`[ClaimTrace] ${label}: an idle database connection closed (${e.code ?? 'no code'}); it will be reopened on the next query.`);
  });
  return pool;
}

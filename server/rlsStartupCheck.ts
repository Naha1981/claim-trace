// Start-up assertion for insurer data (PR #93 review, 15 Dec 2026): before the first request is served,
// confirm that row-level security is switched on AND forced on every table that carries a tenant policy
// or a tenant column, so no table can leak one insurer's rows to another. One catalogue query (about
// 20 ms on 30 tables), read with the app's own database role. Any gap stops the server.

export const RLS_CHECK_SQL = `
  SELECT c.relname AS table_name,
         c.relrowsecurity AS rls_on,
         c.relforcerowsecurity AS rls_forced,
         EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid) AS has_policy,
         EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                 AND a.attname IN ('tenant_id', 'org_id')) AS has_tenant_column
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p')
  ORDER BY 1`;

export type RlsRow = { table_name: string; rls_on: boolean; rls_forced: boolean; has_policy: boolean; has_tenant_column: boolean };

/** Tables that would let one insurer's rows reach another, with the reason in plain words. */
export function rlsGaps(rows: RlsRow[]): string[] {
  const gaps: string[] = [];
  for (const r of rows) {
    if (!r.has_policy && !r.has_tenant_column) continue; // not a tenant table
    const missing = [
      !r.rls_on && 'row-level security is off',
      r.rls_on && !r.rls_forced && 'row-level security is not forced',
      !r.has_policy && 'it has no tenant policy',
    ].filter(Boolean);
    if (missing.length) gaps.push(`${r.table_name} (${missing.join(', ')})`);
  }
  return gaps;
}

/** Throws INSURER_MODE_NOT_SAFE naming every unsafe table; returns how many tenant tables were checked. */
export async function assertRowLevelSecurity(query: (sql: string) => Promise<{ rows: RlsRow[] }>): Promise<number> {
  const { rows } = await query(RLS_CHECK_SQL);
  const tenantTables = rows.filter((r) => r.has_policy || r.has_tenant_column);
  if (!tenantTables.length) throw Error('INSURER_MODE_NOT_SAFE: no tenant tables were found in the database, so per-insurer separation cannot be confirmed. Check that DATABASE_URL points at the ClaimTrace database.');
  const gaps = rlsGaps(rows);
  if (gaps.length) throw Error(`INSURER_MODE_NOT_SAFE: per-insurer separation is not enforced on ${gaps.length} table${gaps.length === 1 ? '' : 's'}: ${gaps.join('; ')}. Re-run the database migrations before starting.`);
  return tenantTables.length;
}

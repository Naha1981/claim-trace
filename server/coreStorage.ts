/**
 * Users, organisations and tenant workspaces live in PostgreSQL. A host with
 * no database may keep them in local files only while it holds fictional
 * sample data (the free demo host, local development, CI). Any other data
 * mode refuses to start without DATABASE_URL.
 */
export function assertCoreStorageAllowed(hasDatabase: boolean, env: NodeJS.ProcessEnv = process.env): void {
  if (hasDatabase) return;
  const mode = env.CLAIMTRACE_DATA_MODE || 'synthetic';
  if (mode !== 'synthetic') throw Error('DATABASE_REQUIRED: users and workspaces need DATABASE_URL on any host that is not fictional-data only');
}

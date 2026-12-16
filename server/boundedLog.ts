// In-memory activity logs keep only their newest entries (memory caps, after Phase 2).
// Each log's save file already kept only the newest N, so after a restart nobody saw more than
// that anyway; capping memory at the same N loses nothing visible and stops slow growth on a
// long-running server. The durable record of who did what is the database audit log.

export const LOG_CAPS = {
  agentAudit: 5_000,
  agentChats: 5_000,
  identityAudit: 5_000,
  incidentAudit: 20_000,
  mapsAudit: 5_000,
  telcoAudit: 5_000,
  analyticsEvents: 50_000,
} as const;

/** Adds entries at the end and drops the oldest beyond `max`. Returns the array. */
export function pushBounded<T>(log: T[], max: number, ...items: T[]): T[] {
  log.push(...items);
  if (log.length > max) log.splice(0, log.length - max);
  return log;
}

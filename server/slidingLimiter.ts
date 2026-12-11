/** Per-key sliding-window limit held in memory. Expired keys are pruned; a
 * full table refuses new keys instead of resetting everyone's counters. */
export function slidingLimiter({ max, windowMs, maxKeys, now = Date.now }: { max: number; windowMs: number; maxKeys: number; now?: () => number }) {
  const hits = new Map<string, number[]>();
  const prune = (t: number) => { for (const [k, v] of hits) if (!v.some((x) => t - x < windowMs)) hits.delete(k); };
  return {
    allow(key: string): boolean {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
      if (recent.length >= max) return false;
      if (!hits.has(key) && hits.size >= maxKeys) { prune(t); if (hits.size >= maxKeys) return false; }
      recent.push(t); hits.set(key, recent);
      return true;
    },
    get size() { return hits.size; },
  };
}

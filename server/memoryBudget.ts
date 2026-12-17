// How much memory this service may use, and a guard that fails clearly instead of being killed silently.
//
// The limit is, in order: CLAIMTRACE_MEMORY_LIMIT_MB, the container's own limit (cgroup, read by Node as
// process.constrainedMemory()), or the machine's memory. On Render the machine's memory is the whole host,
// far more than the plan allows, which is why the container limit comes first.
//
// The Node heap itself is capped by the start command (package.json "start": --max-old-space-size=320 --max-semi-space-size=16, a 368 MB
// heap limit; on Node 24 the first flag alone gave 512 MB because the young generation grew), so
// a runaway inside JavaScript stops with V8's own "JavaScript heap out of memory" message. This guard
// covers the rest of the process (worker threads, buffers, native libraries): it warns at 80% of the limit
// and, when the limit is a real one, stops the service cleanly at 95% with a plain message, so the host
// restarts it rather than killing it without a word in the log. See docs/MEMORY.md.
import os from 'node:os';
import v8 from 'node:v8';

export type LimitSource = 'CLAIMTRACE_MEMORY_LIMIT_MB' | 'container limit' | 'machine memory';
export type MemoryBudget = { limitMb: number; source: LimitSource; heapCapMb: number };

const MB = 1048576;

function containerLimitBytes(): number {
  const fn = (process as unknown as { constrainedMemory?: () => number | undefined }).constrainedMemory;
  return typeof fn === 'function' ? Number(fn.call(process)) || 0 : 0;
}

export function memoryBudget(
  env: NodeJS.ProcessEnv = process.env,
  constrainedBytes: number = containerLimitBytes(),
  totalBytes: number = os.totalmem(),
  heapLimitBytes: number = v8.getHeapStatistics().heap_size_limit,
): MemoryBudget {
  const heapCapMb = Math.round(heapLimitBytes / MB);
  const set = Number(env.CLAIMTRACE_MEMORY_LIMIT_MB);
  if (Number.isFinite(set) && set >= 128) return { limitMb: Math.round(set), source: 'CLAIMTRACE_MEMORY_LIMIT_MB', heapCapMb };
  // No cgroup limit reads as 0, or as a huge number (cgroup "max"); either way the machine's memory applies.
  if (constrainedBytes > 0 && constrainedBytes < totalBytes) return { limitMb: Math.round(constrainedBytes / MB), source: 'container limit', heapCapMb };
  return { limitMb: Math.round(totalBytes / MB), source: 'machine memory', heapCapMb };
}

/**
 * Memory cap for one file-reading worker, in MB. LOOKBACK_WORKER_MB overrides. Otherwise 60% of the limit,
 * leaving at least 200 MB for the server itself, between 128 and 4,096. On a machine of 1 GB or more this
 * is the same figure as before; on a 512 MB plan it is 307 MB instead of a size the host cannot give.
 */
export function workerHeapMb(env: NodeJS.ProcessEnv = process.env, budget: MemoryBudget = memoryBudget(env)): number {
  const set = Number(env.LOOKBACK_WORKER_MB);
  if (Number.isFinite(set) && set >= 128) return Math.round(set);
  const limit = budget.limitMb;
  const fit = Math.min(limit * 0.6, limit - 200);
  // Unchanged rule on larger machines: never below 512 MB where that fits beside the server.
  const floor = limit - 200 >= 512 ? 512 : 128;
  return Math.max(floor, Math.min(4096, Math.round(fit)));
}

export type GuardState = 'ok' | 'warned' | 'stopping';
export type GuardDeps = {
  budget: MemoryBudget;
  rssBytes: () => number;
  heapUsedBytes: () => number;
  log: (line: string) => void;
  stop: (code: number) => void;
};

/** One check. Pure apart from its deps, so the thresholds are tested without filling memory. */
export function checkMemory(state: GuardState, d: GuardDeps): GuardState {
  if (state === 'stopping') return state;
  const rssMb = Math.round(d.rssBytes() / MB);
  const pct = Math.round((rssMb / d.budget.limitMb) * 100);
  const realLimit = d.budget.source !== 'machine memory';
  if (realLimit && pct >= 95) {
    d.log(`[ClaimTrace] MEMORY_LIMIT_REACHED: ${rssMb} MB of the ${d.budget.limitMb} MB limit (${d.budget.source}) is in use. Stopping cleanly now so the host restarts the service, instead of the host killing it without a message. If this repeats, move to a larger plan or lower the load.`);
    d.stop(70);
    return 'stopping';
  }
  if (state === 'ok' && pct >= 80) {
    const heapMb = Math.round(d.heapUsedBytes() / MB);
    d.log(`[ClaimTrace] memory warning: ${rssMb} MB of the ${d.budget.limitMb} MB limit (${pct}%) is in use, ${heapMb} MB of it in the ${d.budget.heapCapMb} MB Node heap. The service keeps running.`);
    return 'warned';
  }
  if (state === 'warned' && pct < 70) return 'ok';
  return state;
}

/** Start-up line, plus a warning when the heap cap is larger than the memory the host allows. */
export function describeBudget(b: MemoryBudget, workerMb: number): string[] {
  const lines = [`[ClaimTrace] memory: limit ${b.limitMb} MB (${b.source}), Node heap cap ${b.heapCapMb} MB, file workers up to ${workerMb} MB each`];
  if (b.source !== 'machine memory' && b.heapCapMb > b.limitMb * 0.8) {
    lines.push(`[ClaimTrace] memory warning: the Node heap cap (${b.heapCapMb} MB) is close to or above the ${b.limitMb} MB limit, so a runaway would be killed by the host without a message. Start with "npm start", which sets the cap, or add --max-old-space-size=320 --max-semi-space-size=16 to the start command.`);
  }
  return lines;
}

/**
 * Runs the guard every 2 seconds (reading the memory figure is cheap) without keeping the process alive. `onLimit` is the server's own clean
 * stop (stop taking requests, save, exit non-zero), so nothing saved is lost. Returns a function that ends the guard.
 */
export function startMemoryGuard(onLimit: (code: number) => void, budget: MemoryBudget = memoryBudget(), intervalMs = 2_000): () => void {
  let state: GuardState = 'ok';
  const deps: GuardDeps = {
    budget,
    rssBytes: () => process.memoryUsage.rss(),
    heapUsedBytes: () => process.memoryUsage().heapUsed,
    log: (line) => console.error(line),
    stop: onLimit,
  };
  const timer = setInterval(() => { state = checkMemory(state, deps); }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

// Memory reduction for a 512 MB host (15 Dec 2026, docs/MEMORY.md): the limit comes from the container, file
// workers are sized to fit it, and running out is a plain message and a clean stop, never a silent kill.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryBudget, workerHeapMb, checkMemory, describeBudget, type GuardDeps, type MemoryBudget } from './memoryBudget';

const MB = 1048576;
const host = 64 * 1024 * MB; // Render's host machine: far more than the plan
const heap320 = 320 * MB;

test('the container limit wins over the machine memory, and the env setting wins over both', () => {
  assert.deepEqual(memoryBudget({}, 512 * MB, host, heap320), { limitMb: 512, source: 'container limit', heapCapMb: 320 });
  assert.deepEqual(memoryBudget({ CLAIMTRACE_MEMORY_LIMIT_MB: '1024' }, 512 * MB, host, heap320).limitMb, 1024);
  // No cgroup limit: Node reports 0, or a number larger than the machine ("max").
  assert.equal(memoryBudget({}, 0, 8192 * MB, heap320).source, 'machine memory');
  assert.equal(memoryBudget({}, Number.MAX_SAFE_INTEGER, 8192 * MB, heap320).limitMb, 8192);
});

test('file workers fit a 512 MB plan, and stay as before on 1 GB and larger machines', () => {
  const at = (limitMb: number) => workerHeapMb({}, { limitMb, source: 'container limit', heapCapMb: 320 });
  assert.equal(at(512), 307, '60% of 512, leaving the server at least 200 MB');
  assert.ok(at(512) + 200 <= 512);
  // Before this change: max(512, min(4096, 60% of machine memory)).
  assert.equal(at(1024), 614);
  assert.equal(at(2048), 1229);
  assert.equal(at(64 * 1024), 4096);
  assert.equal(workerHeapMb({ LOOKBACK_WORKER_MB: '900' }, { limitMb: 512, source: 'container limit', heapCapMb: 320 }), 900, 'the override still applies');
});

function run(rssMb: number[], budget: MemoryBudget) {
  const logs: string[] = []; const stops: number[] = []; let i = 0;
  const deps: GuardDeps = { budget, rssBytes: () => rssMb[i] * MB, heapUsedBytes: () => 60 * MB, log: (l) => logs.push(l), stop: (c) => stops.push(c) };
  let state: ReturnType<typeof checkMemory> = 'ok'; const states: string[] = [];
  for (i = 0; i < rssMb.length; i++) { state = checkMemory(state, deps); states.push(state); }
  return { logs, stops, states };
}

test('the guard warns once at 80%, re-arms below 70%, and stops cleanly at 95% with a plain message', () => {
  const budget: MemoryBudget = { limitMb: 512, source: 'container limit', heapCapMb: 320 };
  const r = run([150, 420, 430, 340, 420, 490], budget);
  assert.deepEqual(r.states, ['ok', 'warned', 'warned', 'ok', 'warned', 'stopping']);
  assert.equal(r.logs.filter((l) => l.includes('memory warning')).length, 2);
  assert.match(r.logs.at(-1)!, /^\[ClaimTrace\] MEMORY_LIMIT_REACHED: 490 MB of the 512 MB limit \(container limit\) is in use\. Stopping cleanly now/);
  assert.deepEqual(r.stops, [70], 'exits non-zero through the clean stop, so the host restarts it');
});

test('without a real limit (machine memory only) the guard never stops the service', () => {
  const r = run([7900, 8100], { limitMb: 8192, source: 'machine memory', heapCapMb: 2048 });
  assert.deepEqual(r.stops, []);
});

test('start-up says the limit, and warns when the heap cap could outgrow it', () => {
  const ok = describeBudget({ limitMb: 512, source: 'container limit', heapCapMb: 320 }, 307);
  assert.deepEqual(ok, ['[ClaimTrace] memory: limit 512 MB (container limit), Node heap cap 320 MB, file workers up to 307 MB each']);
  const risky = describeBudget({ limitMb: 512, source: 'container limit', heapCapMb: 2096 }, 307);
  assert.equal(risky.length, 2);
  assert.match(risky[1], /killed by the host without a message/);
});

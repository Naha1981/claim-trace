// Worker-thread entry for the six-month look-back screen. See lookbackLab.ts.
import { parentPort, workerData } from 'node:worker_threads';
import { runLabJob, type LabJob } from './lookbackLabJob';

let last = 0;
runLabJob(workerData as LabJob, (phase, pct) => {
  // At most a few progress messages a second.
  const now = Date.now();
  if (now - last < 150 && pct < 100) return;
  last = now;
  parentPort!.postMessage({ progress: { phase, pct } });
}).then(
  (out) => parentPort!.postMessage({ ok: true, ...out }, out.bytes ? [out.bytes.buffer as ArrayBuffer] : []),
  (e: unknown) => parentPort!.postMessage({ ok: false, message: e instanceof Error ? e.message : String(e) }),
);

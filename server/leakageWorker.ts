// Worker-thread entry for one claims file. See leakageJob.ts.
import { parentPort, workerData } from 'node:worker_threads';
import { runLeakageJob, type LeakageJob } from './leakageJob';

runLeakageJob(workerData as LeakageJob).then(
  (result) => parentPort!.postMessage({ ok: true, result }),
  (e: unknown) => parentPort!.postMessage({ ok: false, message: e instanceof Error ? e.message : String(e) }),
);

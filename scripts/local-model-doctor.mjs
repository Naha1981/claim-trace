#!/usr/bin/env node
// Hardware observation only. Does not read secrets, install/start a runtime,
// download weights, call a hosted model or turn fixtures into inference proof.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
const read = p => { try { return fs.readFileSync(p, 'utf8').trim(); } catch { return null; } };
const paths = (process.env.PATH || '').split(path.delimiter);
const runtimes = ['llama-server', 'ollama'].map(name => ({ name, on_path: paths.some(p => { try { fs.accessSync(path.join(p, name), fs.constants.X_OK); return true; } catch { return false; } }) }));
const report = { schema_version: 1, kind: 'actual_host_observation_not_inference_benchmark', architecture: os.arch(), logical_cpus: os.cpus().length, available_parallelism: os.availableParallelism(), ram_bytes: os.totalmem(), free_ram_bytes_at_observation: os.freemem(), cgroup_memory_max: read('/sys/fs/cgroup/memory.max'), cgroup_cpu_max: read('/sys/fs/cgroup/cpu.max'), runtimes, real_local_model_executed: false, model_hash: null, tokens_per_second: null, cold_start_ms: null, offline_egress_test: 'NOT_EXECUTED', status: 'BLOCKED_REQUIRES_REVIEWED_RUNTIME_WEIGHTS_AND_REAL_BENCHMARK', next_steps: ['Provision a FOSS CPU runtime/model inside the approved boundary; record licence, exact model/runtime hashes and storage/RAM limits.', 'Deny runtime external egress and prompt telemetry; perform real cold-start, completion, cancellation, unavailable and network-isolation tests on intended field/server hardware.', 'Run through the authenticated ClaimTrace local SDK adapter and actual audit sink; do not treat an HTTP fixture or this doctor report as acceptance.'] };
console.log(JSON.stringify(report, null, 2)); process.exitCode = 2;

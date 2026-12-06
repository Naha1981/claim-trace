import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';

// True server subprocesses with isolated synthetic state. Invalid transport
// config fails before opening a connection or running legacy migration SQL.
for (const target of ['DATABASE_URL', 'CLAIMTRACE_DURABLE_DB_URL']) {
  test(`configured ${target} failure aborts real server startup without seed fallback or secret logs`, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-pg-startup-'));
    const data = path.join(root, 'data'); fs.mkdirSync(data);
    const marker = path.join(data, 'nahashield-state.json'); fs.writeFileSync(marker, 'KEEP_EXISTING_SYNTHETIC_STATE');
    try {
      const env = { ...baselineEnvironment(root), NODE_ENV: 'production', PORT: '0', [target]: 'postgresql://synthetic:PRIVATE_SYNTHETIC_PASSWORD@localhost:5432/synthetic?sslmode=disable' };
      const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = ''; child.stdout.on('data', b => { output += b; }); child.stderr.on('data', b => { output += b; });
      let timedOut = false; const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 20000);
      const code = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }).finally(() => clearTimeout(timer));
      assert.equal(timedOut, false, 'startup must terminate rather than serve locally');
      assert.equal(code, 1);
      assert.match(output, /POSTGRES_STARTUP_FAILED/);
      if (target === 'CLAIMTRACE_DURABLE_DB_URL') assert.match(output, /configured mirror step=config; local fallback refused/);
      assert.equal(output.includes('PRIVATE_SYNTHETIC_PASSWORD'), false);
      assert.equal(output.includes('postgresql://'), false);
      assert.equal(output.includes('Running on http'), false);
      assert.equal(output.includes('falling back'), false);
      assert.equal(fs.readFileSync(marker, 'utf8'), 'KEEP_EXISTING_SYNTHETIC_STATE');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
}

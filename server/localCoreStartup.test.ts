import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';

test('actual server stops before serving when original local core JSON is corrupt', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-core-startup-'));
  const data = path.join(root, 'data'); fs.mkdirSync(data);
  const file = path.join(data, 'nahashield-state.json'); const bytes = '{"PRIVATE_SYNTHETIC_CORRUPTION":'; fs.writeFileSync(file, bytes);
  try {
    const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], { env: { ...baselineEnvironment(root), PORT: '0', NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; child.stdout.on('data', b => { output += b; }); child.stderr.on('data', b => { output += b; });
    let timedOut = false; const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 20000);
    const code = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); }).finally(() => clearTimeout(timer));
    assert.equal(timedOut, false); assert.equal(code, 1); assert.match(output, /LOCAL_STATE_UNAVAILABLE/);
    assert.equal(output.includes('Running on http'), false); assert.equal(output.includes('PRIVATE_SYNTHETIC_CORRUPTION'), false);
    assert.equal(fs.readFileSync(file, 'utf8'), bytes);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

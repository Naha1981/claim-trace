#!/usr/bin/env node
// Explicit local synthetic production-shell fixture. No existing host/session,
// deployment environment, customer data, model, keys or remote URL is reused.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { baselineEnvironment } from './run-test-baseline.mjs';
if (Number(process.versions.node.split('.')[0]) !== 24) throw Error('Use project Node 24.');
if (!fs.existsSync('dist/field-sw.js') || fs.readFileSync('dist/field-sw.js', 'utf8').includes('__FIELD_BUILD_ID__')) throw Error('Run npm run build first: production shell required.');
fs.mkdirSync('.cache', { recursive: true });
const scratch = fs.mkdtempSync(path.resolve('.cache/forensic-browser-fixture-'));
const env = baselineEnvironment(scratch);
env.PATH = path.dirname(process.execPath) + path.delimiter + env.PATH;
Object.assign(env, { PORT: '3791', NODE_ENV: 'production', NAHASHIELD_AUTH_SECRET: randomBytes(32).toString('hex'), NAHASHIELD_USERS_JSON: JSON.stringify([
  { user_id: 'SYN-DESK-MAKER', email: 'maker@synthetic.invalid', password: 'local-fixture-password-only', role: 'investigator', tenant_id: 'SYN-DESK' },
  { user_id: 'SYN-DESK-CHECKER', email: 'checker@synthetic.invalid', password: 'local-fixture-password-only', role: 'compliance', tenant_id: 'SYN-DESK' },
]) });
const server = spawn(process.execPath, ['--use-system-ca', '--import', 'tsx', 'server.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
server.stderr.pipe(process.stderr);
let browser;
const stop = () => { browser?.kill('SIGTERM'); server.kill('SIGTERM'); };
process.once('SIGINT', stop); process.once('SIGTERM', stop);
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Synthetic server startup timed out.')), 20000);
    const exit = () => { clearTimeout(timer); reject(Error('Synthetic server exited before ready. Port3791 must be free.')); };
    server.once('error', reject); server.once('exit', exit);
    server.stdout.on('data', chunk => { process.stdout.write(chunk); if (String(chunk).includes('Running on http://0.0.0.0:3791')) { clearTimeout(timer); server.off('exit', exit); resolve(); } });
  });
  const testEnv = { ...env, CT_URL: 'http://127.0.0.1:3791', CT_FIELD_SHELL: 'synthetic-local-production-fixture' };
  // Optional existing browser/native library locations; never install a browser.
  for (const key of ['CT_CHROME', 'LD_LIBRARY_PATH']) if (process.env[key]) testEnv[key] = process.env[key];
  browser = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', 'tests/e2e/forensic-desk.spec.ts', '--workers=1', '--reporter=list'], { env: testEnv, stdio: 'inherit' });
  process.exitCode = await new Promise((resolve, reject) => { browser.once('error', reject); browser.once('exit', code => resolve(code ?? 1)); });
} finally { stop(); }

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { verifyRelease } from './verify-release.mjs';

// Whitelisted source/build only: no .env, .data, node_modules, test artifacts,
// cloud credentials, raw customer data, Git history or local tool caches.
const root = process.cwd();
const output = process.argv[2] && path.resolve(process.argv[2]);
if (!output || output === root || root.startsWith(output + path.sep) || fs.existsSync(output)) throw Error('Choose a NEW release directory, never the checkout root or an existing directory.');
if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) throw Error('Commit the reviewed changes before packaging a release.');
// Build from this clean revision, never reuse an old dist. Prevent local
// Vite dotenv files or inherited public settings from altering the handoff.
for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
  if (fs.existsSync(path.join(root, name))) throw Error('Build releases in a clean checkout without local dotenv files.');
}
if (Object.keys(process.env).some(key => key.startsWith('VITE_') && process.env[key])) throw Error('Remove inherited VITE_ settings before building the generic release. Configure a reviewed provider-specific build separately.');
execFileSync('npm', ['run', 'build'], { stdio: 'inherit', env: { ...process.env, VITE_STATIC_PREVIEW: '' } });
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const manifest = { format: 1, revision, created_at: new Date().toISOString(), node: '24.13.0', live_claims_approved: false, files: [] };
const inputs = ['dist', 'server', 'src', 'db', 'deploy', 'server.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'firebase-applet-config.json', 'README.md', 'docs/deployment-runbook.md', 'docs/reports/2026-11-29-release-candidate.md', 'docs/reports/2026-11-29-enterprise-ui-phase-one.md', 'docs/reports/2026-11-29-enterprise-new-workspaces.md', 'docs/ci', 'NOTICE', '.node-version', '.env.example', 'scripts/backup-data.mjs', 'scripts/restore-data.mjs', 'scripts/deployment-preflight.ts', 'scripts/verify-release.mjs'];
if (inputs.some(input => output === path.join(root, input) || output.startsWith(path.join(root, input) + path.sep))) throw Error('Release output cannot be inside a packaged input.');
const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0'));
fs.mkdirSync(output, { recursive: true, mode: 0o700 });
function copy(relative) {
  const source = path.join(root, relative), target = path.join(output, relative);
  const stat = fs.lstatSync(source);
  if (stat.isSymbolicLink()) throw Error('Release packaging refuses symbolic links');
  if (stat.isDirectory()) {
    fs.mkdirSync(target, { recursive: true, mode: 0o700 });
    for (const entry of fs.readdirSync(source).sort()) copy(path.join(relative, entry));
  } else if (stat.isFile()) {
    if (!relative.startsWith('dist' + path.sep) && !tracked.has(relative.split(path.sep).join('/'))) throw Error('Release inputs must be tracked source files.');
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); fs.chmodSync(target, 0o600);
    const bytes = fs.readFileSync(target);
    manifest.files.push({ path: relative.split(path.sep).join('/'), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  } else throw Error('Release packaging only accepts regular files');
}
for (const input of inputs) copy(input);
fs.writeFileSync(path.join(output, 'release-manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
verifyRelease(output);
console.log(`Release ${revision} packaged and checksummed (${manifest.files.length} files). Install with npm ci --omit=dev on the target host. No deployment or live-data approval is implied.`);

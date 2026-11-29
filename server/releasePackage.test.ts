import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

function fixture(run: (root: string, manifest: any, verify: () => number | null) => void) {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'claimtrace-release-test-'));
  const content = 'SYNTHETIC RELEASE TEST';
  fs.writeFileSync(path.join(root, 'server.ts'), content);
  const manifest = { format: 1, revision: 'a'.repeat(40), files: [{ path: 'server.ts', bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex') }] };
  const verify = () => {
    fs.writeFileSync(path.join(root, 'release-manifest.json'), JSON.stringify(manifest));
    return spawnSync(process.execPath, ['scripts/verify-release.mjs', root], { encoding: 'utf8' }).status;
  };
  try { run(root, manifest, verify); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

test('release verifier accepts exact bytes and installed dependencies, not extra secrets or tampered files', () => {
  fixture((root, _manifest, verify) => {
    assert.equal(verify(), 0);
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.writeFileSync(path.join(root, 'node_modules', 'synthetic.js'), '// npm-managed');
    assert.equal(verify(), 0);
    fs.writeFileSync(path.join(root, '.env'), 'SYNTHETIC_SECRET=NOT_REAL');
    assert.notEqual(verify(), 0);
    fs.rmSync(path.join(root, '.env'));
    fs.writeFileSync(path.join(root, 'server.ts'), 'TAMPERED');
    assert.notEqual(verify(), 0);
  });
});

test('release verifier rejects traversal, duplicates, symlinks, malformed revisions and file sizes', () => {
  for (const badPath of ['../server.ts', '/server.ts', './server.ts', 'a\\server.ts', 'node_modules/synthetic.js', 'release-manifest.json']) {
    fixture((_root, manifest, verify) => { manifest.files[0].path = badPath; assert.notEqual(verify(), 0); });
  }
  fixture((_root, manifest, verify) => { manifest.files.push(manifest.files[0]); assert.notEqual(verify(), 0); });
  fixture((_root, manifest, verify) => { manifest.revision = 'not-a-revision'; assert.notEqual(verify(), 0); });
  fixture((_root, manifest, verify) => { manifest.files[0].bytes = -1; assert.notEqual(verify(), 0); });
  fixture((root, _manifest, verify) => {
    fs.renameSync(path.join(root, 'server.ts'), path.join(root, 'target.ts'));
    fs.symlinkSync('target.ts', path.join(root, 'server.ts'));
    assert.notEqual(verify(), 0);
  });
});

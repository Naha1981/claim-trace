import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function verifyRelease(root) {
  root = path.resolve(root);
  if (fs.lstatSync(root).isSymbolicLink()) throw Error('Verify the resolved release directory, not a symbolic link');
  const manifestPath = path.join(root, 'release-manifest.json');
  if (!fs.lstatSync(manifestPath).isFile() || fs.lstatSync(manifestPath).isSymbolicLink()) throw Error('Invalid manifest file');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.format !== 1 || !/^[a-f0-9]{40}$/.test(manifest.revision) || !Array.isArray(manifest.files) || !manifest.files.length) throw Error('Invalid release manifest');
  const seen = new Set();
  for (const file of manifest.files) {
    if (typeof file.path !== 'string' || !file.path || file.path === 'release-manifest.json' || file.path.split('/')[0] === 'node_modules' || file.path.includes('\\') || path.isAbsolute(file.path) || file.path.split('/').some(p => !p || p === '..' || p === '.') || seen.has(file.path)) throw Error('Unsafe or duplicate release path');
    if (!Number.isSafeInteger(file.bytes) || file.bytes < 0 || !/^[a-f0-9]{64}$/.test(file.sha256)) throw Error('Invalid file metadata');
    seen.add(file.path);
    let source = root;
    for (const part of file.path.split('/')) { source = path.join(source, part); if (fs.lstatSync(source).isSymbolicLink()) throw Error('Release refuses symbolic links'); }
    if (!fs.lstatSync(source).isFile()) throw Error('Release only accepts regular files');
    const bytes = fs.readFileSync(source);
    if (bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw Error('Release integrity check failed');
  }
  function checkExtras(directory, relative = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const name = relative ? relative + '/' + entry.name : entry.name;
      // npm ci creates this directory. It is validated by the lockfile/npm,
      // not by a source manifest. Never put secrets or data here.
      if (!relative && entry.name === 'node_modules' && entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (entry.isSymbolicLink()) throw Error('Release refuses symbolic links');
      if (entry.isDirectory()) checkExtras(path.join(directory, entry.name), name);
      else if (!entry.isFile() || (name !== 'release-manifest.json' && !seen.has(name))) throw Error('Unlisted release file');
    }
  }
  checkExtras(root);
  return { revision: manifest.revision, files: seen.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const verified = verifyRelease(process.argv[2] || '.');
    console.log(`Release integrity verified: ${verified.revision}, ${verified.files} files. A manifest is not a code signature or client acceptance.`);
  } catch { console.error('Release integrity verification failed. No deployment is approved.'); process.exitCode = 1; }
}

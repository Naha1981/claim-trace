import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Offline operation, and only to a NEW root. Never overwrites running data.
const source = process.argv[2] && path.resolve(process.argv[2]);
const destination = process.argv[3] && path.resolve(process.argv[3]);
if (!source || !destination || fs.existsSync(destination) || destination.startsWith(source + path.sep)) {
  throw Error('Usage: node scripts/restore-data.mjs BACKUP_DIRECTORY NEW_DATA_DIRECTORY (stop application first)');
}
const manifest = JSON.parse(fs.readFileSync(path.join(source, 'backup-manifest.json'), 'utf8'));
if (manifest.format !== 1 || !Array.isArray(manifest.files)) throw Error('Unsupported backup manifest');
// Validate every source byte before creating any output.
for (const file of manifest.files) {
  if (typeof file.path !== 'string' || !file.path || file.path.includes('\\') || file.path.split('/').some(p => !p || p === '..' || p === '.') || path.isAbsolute(file.path)) throw Error('Unsafe manifest path');
  let current = source;
  for (const part of file.path.split('/')) { current = path.join(current, part); if (fs.lstatSync(current).isSymbolicLink()) throw Error('Restore refuses symbolic links'); }
  const bytes = fs.readFileSync(current);
  if (bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw Error('Backup integrity verification failed');
}
fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
for (const file of manifest.files) {
  const target = path.join(destination, file.path);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  fs.copyFileSync(path.join(source, file.path), target, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(target, 0o600);
}
console.log(`Restore verified: ${manifest.files.length} private files copied. Point NAHASHIELD_DATA_DIR at the new root, then start and validate the application.`);

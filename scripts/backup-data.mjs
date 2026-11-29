import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { createHash } from 'node:crypto';

// Operator-invoked only. Never uploads data or prints secrets/customer content.
const source = path.resolve(process.env.NAHASHIELD_DATA_DIR || '.data');
const destination = process.argv[2] && path.resolve(process.argv[2]);
if (!destination || destination === source || destination.startsWith(source + path.sep) || fs.existsSync(destination)) {
  throw Error('Usage: node scripts/backup-data.mjs NEW_DIRECTORY_OUTSIDE_DATA_ROOT');
}
fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
const manifest = { format: 1, created_at: new Date().toISOString(), files: [] };
async function copy(directory, relative = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const name = path.join(relative, entry.name), from = path.join(source, name), to = path.join(destination, name);
    if (entry.isSymbolicLink()) throw Error('Backup refuses symbolic links');
    if (entry.isDirectory()) { fs.mkdirSync(to, { mode: 0o700 }); await copy(from, name); continue; }
    if (!entry.isFile() || /(-wal|-shm|\.tmp)$/.test(name)) continue;
    if (name.endsWith('.sqlite')) {
      const db = new DatabaseSync(from, { readOnly: true });
      try { await backup(db, to); } finally { db.close(); }
    } else fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(to, 0o600);
    const bytes = fs.readFileSync(to);
    manifest.files.push({ path: name.split(path.sep).join('/'), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
}
try {
  await copy(source);
  fs.writeFileSync(path.join(destination, 'backup-manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
  console.log(`Backup complete: ${manifest.files.length} private files. Protect this backup like the source data; no external upload performed.`);
} catch (error) {
  // Keep partial files for operator diagnosis, but never produce a valid manifest.
  console.error('Backup incomplete; do not restore this directory.'); throw error;
}

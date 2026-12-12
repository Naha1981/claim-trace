#!/usr/bin/env node
// OFFLINE synthetic-evaluation backup only. Not encrypted or remote DR.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const LEASE_FILE = '.claimtrace-writer.lock';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function files(root, relative = '') {
  if (!relative && fs.lstatSync(root).isSymbolicLink()) throw Error('Source root cannot be a link.');
  return fs.readdirSync(path.join(root, relative), { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name)).flatMap(entry => {
    const name = path.join(relative, entry.name);
    // The single-server lease (server/singleInstance.ts) belongs to one running process; never back it up.
    if (entry.name === LEASE_FILE || entry.name.startsWith(`${LEASE_FILE}.`)) return [];
    if (entry.isSymbolicLink() || (!entry.isDirectory() && !entry.isFile())) throw Error('Links and special files are not supported.');
    return entry.isDirectory() ? files(root, name) : [name];
  });
}
export function snapshot(source, destination) {
  source = path.resolve(source); destination = path.resolve(destination);
  if (destination === source || destination.startsWith(source + path.sep) || source.startsWith(destination + path.sep)) throw Error('Backup must be outside the source directory.');
  if (fs.existsSync(destination)) throw Error('Backup destination must not exist.');
  fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(destination, 'data'), { mode: 0o700 });
  const records = [];
  for (const relative of files(source)) {
    const bytes = fs.readFileSync(path.join(source, relative));
    const target = path.join(destination, 'data', relative);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, bytes, { flag: 'wx', mode: 0o600 });
    records.push({ path: relative.split(path.sep).join('/'), bytes: bytes.length, sha256: sha(bytes) });
  }
  const manifest = { version: 1, synthetic_only: true, requires_offline_source: true, created_at: new Date().toISOString(), files: records };
  fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600, flag: 'wx' });
  verify(destination);
  return manifest;
}
export function verify(directory) {
  directory = path.resolve(directory);
  if (fs.lstatSync(directory).isSymbolicLink()) throw Error('Backup root cannot be a link.');
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  if (manifest.version !== 1 || manifest.synthetic_only !== true || !Array.isArray(manifest.files)) throw Error('Unsupported backup manifest.');
  const expected = new Set();
  for (const record of manifest.files) {
    if (typeof record.path !== 'string' || !record.path || record.path.includes('\\') || record.path.split('/').some(p => !p || p === '.' || p === '..') || path.isAbsolute(record.path) || expected.has(record.path)) throw Error('Invalid or repeated backup path.');
    expected.add(record.path);
  }
  const actual = files(path.join(directory, 'data')).map(file => file.split(path.sep).join('/'));
  if (actual.length !== expected.size || actual.some(file => !expected.has(file))) throw Error('Unexpected or missing backup files.');
  for (const record of manifest.files) {
    const bytes = fs.readFileSync(path.join(directory, 'data', record.path));
    if (bytes.length !== record.bytes || sha(bytes) !== record.sha256) throw Error('Backup integrity mismatch.');
  }
  return manifest;
}
export function restore(directory, destination) {
  const manifest = verify(directory); destination = path.resolve(destination);
  if (fs.existsSync(destination)) throw Error('Restore destination must not exist. Never overwrite a running store.');
  fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
  for (const record of manifest.files) {
    const target = path.join(destination, record.path);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, fs.readFileSync(path.join(directory, 'data', record.path)), { flag: 'wx', mode: 0o600 });
  }
  return manifest;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const [command, source, destination, acknowledgement] = process.argv.slice(2);
    if (!source || !['snapshot','verify','restore'].includes(command) || (command !== 'verify' && (!destination || acknowledgement !== '--offline-synthetic-only'))) throw Error('Usage: evaluation-backup.mjs verify BACKUP | snapshot SOURCE BACKUP --offline-synthetic-only | restore BACKUP NEW_ROOT --offline-synthetic-only');
    const result = command === 'verify' ? verify(source) : command === 'snapshot' ? snapshot(source, destination) : restore(source, destination);
    console.log(JSON.stringify({ operation: command, files_verified: result.files.length, synthetic_only: true, encrypted: false, production_dr_approved: false }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

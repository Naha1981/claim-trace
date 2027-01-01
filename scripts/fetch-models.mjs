#!/usr/bin/env node
// Installs the pinned local model weights listed in server/modelManifest.json.
//
// Every file comes from an immutable Hugging Face revision (a 40-character commit, never `main`)
// and is checked against its pinned digest before it is put in place. The download goes to a
// temporary file in the same folder and is renamed only after the size and digest match, so a
// cut-off or tampered download can never be left where the server would load it. A file already
// in place is re-checked, not trusted because it exists.
//
//   node scripts/fetch-models.mjs --only deepfakedet-vit-fp32      install one model
//   node scripts/fetch-models.mjs --only minilm-l6-v2 --from DIR   copy from DIR/<id>/<path>, same checks
//   node scripts/fetch-models.mjs --check                          verify what is installed, no network
//   node scripts/fetch-models.mjs --build                          end of `npm run build` (see below)
//
// --build installs only the models whose `install_env` setting is exactly "true" (for example
// CLAIMTRACE_MEDIA_MODEL_INSTALL=true on the Render service). Nothing is downloaded by default.
// Like the browser install, it never fails the build: a model that could not be installed reports
// itself as not installed and its feature answers "unavailable". Set CLAIMTRACE_MODELS_REQUIRED=true
// to make a failed install fail the build instead.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MANIFEST_PATH = path.join(ROOT, 'server', 'modelManifest.json');
// Same banned-licence rule as scripts/check-provenance.mjs.
const BANNED_LICENCE = /agpl|busl|business source|sspl|commons[\s-]?clause|cc-by-nc|noncommercial|non-commercial/i;
const REVISION = /^[0-9a-f]{40}$/;
const SAFE_REL = (p) => typeof p === 'string' && p.length > 0 && !path.isAbsolute(p) && !p.includes('\\') && !p.split('/').some((s) => s === '..' || s === '.' || s === '');

export function readManifest(file = MANIFEST_PATH) {
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (manifest.schema_version !== 1 || !Array.isArray(manifest.models)) throw Error('unsupported model manifest');
  const excluded = new Set((manifest.excluded || []).map((e) => e.repo));
  for (const m of manifest.models) {
    if (!/^[a-z0-9-]+$/.test(m.id || '')) throw Error(`bad model id: ${m.id}`);
    if (!REVISION.test(m.revision || '')) throw Error(`${m.id}: revision must be a pinned 40-character commit`);
    if (!m.licence || BANNED_LICENCE.test(m.licence)) throw Error(`${m.id}: licence ${m.licence || 'missing'} is not allowed`);
    if (excluded.has(m.repo)) throw Error(`${m.id}: ${m.repo} is excluded`);
    if (!Array.isArray(m.files) || !m.files.length) throw Error(`${m.id}: no files`);
    for (const f of m.files) {
      if (!SAFE_REL(f.path) || !SAFE_REL(f.dest) || !f.dest.startsWith('models/')) throw Error(`${m.id}: unsafe path`);
      if (!Number.isInteger(f.bytes) || f.bytes <= 0) throw Error(`${m.id}: ${f.path} needs its exact size`);
      if (!/^[0-9a-f]{64}$/.test(f.sha256 || '') && !/^[0-9a-f]{40}$/.test(f.git_blob_sha1 || '')) throw Error(`${m.id}: ${f.path} needs a pinned digest`);
    }
  }
  return manifest;
}

/** Hashes a file without loading it into memory. */
export async function digestFile(full) {
  const size = fs.statSync(full).size;
  const sha256 = createHash('sha256');
  const sha1 = createHash('sha1').update(`blob ${size}\0`);
  await pipeline(fs.createReadStream(full), async function* (source) {
    for await (const chunk of source) { sha256.update(chunk); sha1.update(chunk); }
  });
  return { bytes: size, sha256: sha256.digest('hex'), git_blob_sha1: sha1.digest('hex') };
}

/** Checks a file on disk against its pinned entry. Returns null when it matches, otherwise the reason. */
export async function checkFile(full, file) {
  if (!fs.existsSync(full)) return 'missing';
  const d = await digestFile(full);
  if (d.bytes !== file.bytes) return `size ${d.bytes}, expected ${file.bytes}`;
  if (file.sha256 && d.sha256 !== file.sha256) return 'sha256 mismatch';
  if (file.git_blob_sha1 && d.git_blob_sha1 !== file.git_blob_sha1) return 'git blob digest mismatch';
  return null;
}

export function sourceUrl(model, file, base = process.env.CLAIMTRACE_MODEL_BASE_URL || 'https://huggingface.co') {
  const u = new URL(base);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname))) throw Error('model base URL must be https');
  return `${u.origin}${u.pathname.replace(/\/$/, '')}/${model.repo}/resolve/${model.revision}/${file.path}`;
}

/**
 * Puts one pinned file in place. Writes to a temporary file in the destination folder, checks size
 * and digest, then renames. Any failure removes the temporary file and leaves no file at `dest`
 * that does not match its digest.
 */
/**
 * @param {{ id: string, repo: string, revision: string }} model
 * @param {{ path: string, dest: string, bytes: number, sha256?: string, git_blob_sha1?: string }} file
 * @param {{ root?: string, from?: string | null, base?: string, timeoutMs?: number, log?: (msg: string) => void }} [options]
 */
export async function installFile(model, file, { root = ROOT, from = null, base = undefined, timeoutMs = 15 * 60_000, log = console.log } = {}) {
  const dest = path.join(root, file.dest);
  const existing = await checkFile(dest, file);
  if (existing === null) { log(`[models] ${model.id}: ${file.dest} already verified`); return 'present'; }
  if (existing !== 'missing') { log(`[models] ${model.id}: ${file.dest} does not match its pin (${existing}); replacing it`); fs.rmSync(dest, { force: true }); }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.partial-${process.pid}-${Date.now()}`;
  try {
    if (from) {
      const src = path.join(from, model.id, file.path);
      if (!fs.existsSync(src)) throw Error(`not found in --from folder: ${model.id}/${file.path}`);
      fs.copyFileSync(src, tmp);
    } else {
      const res = await fetch(sourceUrl(model, file, base), { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok || !res.body) throw Error(`download failed: HTTP ${res.status}`);
      let seen = 0;
      const out = fs.createWriteStream(tmp);
      try {
        await pipeline(Readable.fromWeb(res.body), async function* (source) {
          for await (const chunk of source) {
            seen += chunk.length;
            if (seen > file.bytes) throw Error('download is larger than the pinned size');
            yield chunk;
          }
        }, out);
      } finally {
        // A failed pipeline can reject while the file is still being opened. Wait until it is
        // closed, or the clean-up below runs first and the temporary file appears afterwards.
        if (!out.closed) await new Promise((resolve) => out.once('close', resolve));
      }
    }
    const problem = await checkFile(tmp, file);
    if (problem) throw Error(`verification failed: ${problem}`);
    const fd = fs.openSync(tmp, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, dest);
    log(`[models] ${model.id}: ${file.dest} installed and verified (${file.bytes} bytes)`);
    return 'installed';
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** @param {{ id: string, repo: string, revision: string, files: Array<{ path: string, dest: string, bytes: number, sha256?: string, git_blob_sha1?: string }> }} model @param {{ root?: string, from?: string | null, base?: string, timeoutMs?: number, log?: (msg: string) => void }} [opts] */
export async function installModel(model, opts = {}) {
  for (const file of model.files) await installFile(model, file, opts);
}

function args(argv) {
  const out = { only: null, from: null, check: false, build: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--only') out.only = String(argv[++i] || '').split(',').filter(Boolean);
    else if (a === '--from') out.from = path.resolve(String(argv[++i] || ''));
    else if (a === '--check') out.check = true;
    else if (a === '--build') out.build = true;
    else throw Error(`unknown option ${a}`);
  }
  return out;
}

async function main() {
  const opts = args(process.argv.slice(2));
  const manifest = readManifest();
  const byId = new Map(manifest.models.map((m) => [m.id, m]));
  for (const id of opts.only || []) if (!byId.has(id)) throw Error(`unknown model ${id}; known: ${[...byId.keys()].join(', ')}`);
  if (opts.check) {
    let bad = 0;
    for (const m of manifest.models) for (const f of m.files) {
      const problem = await checkFile(path.join(ROOT, f.dest), f);
      if (problem && problem !== 'missing') bad++;
      console.log(`${m.id}\t${f.dest}\t${problem === null ? 'verified' : problem === 'missing' ? 'not installed' : 'MISMATCH: ' + problem}`);
    }
    process.exitCode = bad ? 1 : 0;
    return;
  }
  const wanted = opts.only
    ? opts.only.map((id) => byId.get(id))
    : manifest.models.filter((m) => process.env[m.install_env] === 'true');
  if (!wanted.length) {
    console.log(`[models] nothing to install${opts.build ? ' (no model install setting is "true")' : '; use --only <id>'}.`);
    return;
  }
  const required = process.env.CLAIMTRACE_MODELS_REQUIRED === 'true';
  let failed = 0;
  for (const m of wanted) {
    try { await installModel(m, { from: opts.from }); }
    catch (e) {
      failed++;
      console.warn(`[models] ${m.id} was not installed: ${e.message}. Its feature will answer "unavailable".`);
    }
  }
  if (failed && (!opts.build || required)) process.exitCode = 1;
  else if (failed) console.warn('[models] the build continues without the models listed above.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`[models] ${e.message}`); process.exitCode = 1; });
}

#!/usr/bin/env node
// Completeness/integrity only. This script never grants legal or release approval.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const banned = /agpl|busl|business source|sspl|commons[\s-]?clause|cc-by-nc|noncommercial|non-commercial/i;
const reviewLicense = license => !license || /(?:^|[^A-Z])GPL|SEE LICENSE|UNKNOWN/i.test(license);
const tracked = root => execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const safe = p => typeof p === 'string' && p.length > 0 && !path.isAbsolute(p) && !p.includes('\\') && !p.split('/').some(s => s === '..' || s === '.' || s === '');
const json = (root, file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

export function workspaceSnapshot(root, manifestPath) {
  if (!safe(manifestPath)) throw Error('unsafe path');
  const prefix = path.posix.dirname(manifestPath);
  const lockPath = prefix === '.' ? 'package-lock.json' : prefix + '/package-lock.json';
  const manifest = json(root, manifestPath);
  const lock = json(root, lockPath);
  const dependencies = [];
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const [name, requested] of Object.entries(manifest[section] || {})) {
      const entry = lock.packages?.['node_modules/' + name];
      dependencies.push({ name, section, requested, version: entry?.version || null, license: entry?.license || 'UNKNOWN', resolved: entry?.resolved || null, integrity: entry?.integrity || null });
    }
  }
  dependencies.sort((a, b) => (a.name + a.section).localeCompare(b.name + b.section));
  const packages = Object.entries(lock.packages || {}).filter(([p]) => p);
  return {
    manifest: manifestPath, lockfile: lockPath,
    manifest_sha256: hash(fs.readFileSync(path.join(root, manifestPath))),
    lockfile_sha256: hash(fs.readFileSync(path.join(root, lockPath))),
    package_records: packages.length, dependencies,
    license_reviews: packages.filter(([, p]) => reviewLicense(p.license)).map(([location, p]) => ({ location, version: p.version || null, license: p.license || 'UNKNOWN' })),
  };
}

export function requiredArtifacts(root) {
  return tracked(root).filter(p => p.startsWith('external-research/notices/') || p.startsWith('osint-worker/notices/') || p === 'external-research/UPSTREAM.json' || p.startsWith('vendor/nahalabs-intelligence/') || p.startsWith('vendor/findme/') || p.startsWith('vendor/last30days/') || p.startsWith('vendor/claims-agents/') || p.startsWith('public/vendor/') || p.startsWith('public/voice-models/') || p === 'eng.traineddata' || /^public\/[^/]*worker\.mjs$/.test(p) || /\.(?:onnx|wasm|ttf|woff2?|traineddata|tar\.gz)$/.test(p)).sort();
}

export function inspectProvenance(register, root = process.cwd()) {
  const errors = [];
  const openReviews = [];
  const readPath = file => {
    if (!safe(file)) { errors.push(`unsafe path: ${String(file)}`); return null; }
    const full = path.join(root, file);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) { errors.push(`missing file: ${file}`); return null; }
    if (!fs.realpathSync(full).startsWith(fs.realpathSync(root) + path.sep)) { errors.push(`unsafe path: ${file}`); return null; }
    return fs.readFileSync(full);
  };
  if (!register || register.schema_version !== 1) return { errors: ['unsupported provenance schema'], openReviews, releaseCleared: false };
  if (register.legal_clearance !== false) errors.push('a completeness register cannot grant legal clearance');
  const workspaces = Array.isArray(register.workspaces) ? register.workspaces : [];
  // This unmodified upstream manifest is evidence, not an installed workspace.
  // Its full source tree and MIT notice are covered by artifacts + vendor CI gate.
  const expected = tracked(root).filter(p => /(^|\/)package\.json$/.test(p) && p !== 'vendor/nahalabs-intelligence/package.json').sort();
  const actual = workspaces.map(w => w.manifest).sort();
  if (JSON.stringify(expected) !== JSON.stringify(actual)) errors.push('workspace manifest coverage differs from tracked package.json files');
  for (const w of workspaces) {
    if (!readPath(w.manifest)) continue;
    try {
      const snapshot = workspaceSnapshot(root, w.manifest);
      if (JSON.stringify(snapshot) !== JSON.stringify(w)) errors.push(`dependency/lock snapshot drift: ${w.manifest}`);
      for (const p of snapshot.dependencies) if (!p.version || !p.integrity) errors.push(`unresolved locked package: ${w.manifest}:${p.name}`);
      for (const [location, p] of Object.entries(json(root, snapshot.lockfile).packages || {})) {
        if (banned.test(String(p.license || ''))) errors.push(`banned licence metadata: ${snapshot.lockfile}:${location}`);
      }
      openReviews.push(...snapshot.license_reviews.map(p => `${w.manifest}:${p.location}:${p.license}`));
    } catch (e) { errors.push(`workspace unreadable: ${w.manifest}: ${e.message}`); }
  }
  const components = Array.isArray(register.components) ? register.components : [];
  const requiredComponents = ['application-ownership', 'openmanus-lineage', 'computer-runner', 'portal-adapter', 'agent-services', 'openhands-qa', 'docling-lab', 'vosk-engine', 'vosk-model', 'tesseract-data', 'media-model', 'ffmpeg', 'canvas', 'fonts', 'pdf-worker', 'map-worker', 'graph-evidence-ui', 'design-guidance', 'public-art-assets', 'map-reference-captures', 'nested-package-tools', 'nahalabs-intelligence-sdk'];
  for (const id of requiredComponents) if (!components.some(c => c.id === id)) errors.push(`missing audited component: ${id}`);
  if (new Set(components.map(c => c.id)).size !== components.length) errors.push('duplicate component IDs');
  for (const c of components) {
    for (const key of ['id', 'purpose', 'license', 'required_notices', 'modifications', 'current_use', 'data_access', 'security_risk', 'remediation']) {
      if (typeof c[key] !== 'string' || !c[key].trim()) errors.push(`component ${c.id || '?'} missing ${key}`);
    }
    if (!['verified', 'declared', 'unknown'].includes(c.provenance_status)) errors.push(`invalid provenance status: ${c.id}`);
    if (!['documented', 'manual_review', 'blocked'].includes(c.review_status)) errors.push(`invalid review status: ${c.id}`);
    if (!Object.hasOwn(c, 'revision') || !(c.revision === null || typeof c.revision === 'string')) errors.push(`missing revision/explicit unknown: ${c.id}`);
    for (const key of ['paths', 'notice_paths', 'source_urls', 'evidence']) {
      if (!Array.isArray(c[key]) || (key !== 'notice_paths' && !c[key].length)) errors.push(`component ${c.id} missing ${key}`);
    }
    for (const p of [...(c.paths || []), ...(c.notice_paths || [])]) readPath(p);
    for (const url of c.source_urls || []) {
      try { if (new URL(url).protocol !== 'https:') throw Error(); } catch { errors.push(`invalid source URL: ${c.id}`); }
    }
    if (c.review_status !== 'documented') openReviews.push(c.id);
  }
  const artifacts = Array.isArray(register.artifacts) ? register.artifacts : [];
  if (JSON.stringify(artifacts.map(a => a.path).sort()) !== JSON.stringify(requiredArtifacts(root))) errors.push('bundled artifact coverage differs from tracked files');
  const ids = new Set(components.map(c => c.id));
  for (const a of artifacts) {
    const bytes = readPath(a.path);
    if (!ids.has(a.component)) errors.push(`artifact missing component: ${a.path}`);
    if (bytes && hash(bytes) !== a.sha256) errors.push(`artifact hash drift: ${a.path}`);
  }
  return { errors, openReviews, releaseCleared: false };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = inspectProvenance(json(process.cwd(), 'docs/delivery/provenance.json'));
    for (const error of report.errors) console.error(error);
    console.log(`Provenance completeness: ${report.errors.length ? 'FAIL' : 'PASS'}; ${report.openReviews.length} open review items. NOT legal clearance or release approval.`);
    if (report.errors.length) process.exitCode = 1;
    else if (process.argv.includes('--strict') && report.openReviews.length) process.exitCode = 2;
  } catch (e) { console.error(`Provenance check failed: ${e.message}`); process.exitCode = 1; }
}

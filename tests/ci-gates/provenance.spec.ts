import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { inspectProvenance } from '../../scripts/check-provenance.mjs';

const root = process.cwd();
const load = () => JSON.parse(fs.readFileSync('docs/delivery/provenance.json', 'utf8'));

test('provenance register covers all locked workspaces, direct packages and bundled assets', () => {
  const report = inspectProvenance(load(), root);
  assert.deepEqual(report.errors, []);
  assert.equal(report.releaseCleared, false);
  assert(report.openReviews.length > 0);
});

test('missing packages, changed asset hashes and missing notices cannot silently pass', () => {
  for (const mutate of [
    (r: any) => r.workspaces[0].dependencies.pop(),
    (r: any) => r.workspaces.pop(),
    (r: any) => r.components.shift(),
    (r: any) => { r.legal_clearance = true; },
    (r: any) => { r.artifacts[0].sha256 = '0'.repeat(64); },
    (r: any) => r.artifacts.pop(),
    (r: any) => { r.components[0].notice_paths = ['missing-NOTICE']; },
  ]) {
    const r = load(); mutate(r);
    assert(inspectProvenance(r, root).errors.length > 0);
  }
});

test('every agent/model boundary records source uncertainty and a review action', () => {
  const r = load();
  for (const id of ['computer-runner', 'openmanus-lineage', 'openhands-qa', 'docling-lab', 'media-model', 'ffmpeg', 'vosk-engine', 'vosk-model', 'tesseract-data']) {
    const c = r.components.find((row: any) => row.id === id);
    assert(c, id);
    assert(c.remediation.length > 10, id);
    assert(c.data_access.length > 5, id);
  }
  assert.equal(r.components.find((c: any) => c.id === 'openmanus-lineage').provenance_status, 'unknown');
  // PROV-05: weights pinned to an immutable commit (18 Dec 2026); rights review still blocks clearance.
  assert.equal(r.components.find((c: any) => c.id === 'media-model').revision, 'ac6ee457bea904a373065754107451793b56db00');
  assert.equal(r.components.find((c: any) => c.id === 'media-model').review_status, 'blocked');
  assert.equal(r.components.find((c: any) => c.id === 'ffmpeg').review_status, 'blocked');
});

test('schema requires review details and refuses path traversal', () => {
  const a = load(); delete a.components[0].remediation;
  assert(inspectProvenance(a, root).errors.length > 0);
  const b = load(); b.artifacts[0].path = '../outside-workspace';
  assert(inspectProvenance(b, root).errors.some((s: string) => s.includes('unsafe path')));
});

test('strict review command stays blocked instead of converting a complete register into clearance', () => {
  const result = spawnSync(process.execPath, ['scripts/check-provenance.mjs', '--strict'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stdout, /completeness: PASS/);
  assert.match(result.stdout, /NOT legal clearance or release approval/);
});

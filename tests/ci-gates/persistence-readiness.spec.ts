import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const read = (name: string) => JSON.parse(fs.readFileSync(`docs/delivery/${name}`, 'utf8'));
const inventory = () => read('persistence-readiness.json');

// These validate a source-review inventory, NOT database/runtime durability.
test('P10 readiness cannot be mistaken for implementation or design approval', () => {
  const p = inventory();
  assert.equal(p.prompt, 10); assert.equal(p.phase, 'PRE_IMPLEMENTATION_READINESS_ONLY');
  assert.equal(p.status, 'BLOCKED_AWAITING_DESIGN_REVIEW');
  for (const k of ['architecture_approved', 'data_design_approved', 'production_implementation_started', 'postgresql_authoritative', 'migration_executed', 'live_data_authorised']) assert.equal(p[k], false, k);
  assert.equal(p.full_product_required, true); assert.equal(p.court_submission_required, true);
  assert.equal(read('canonical/schema.json').design_approved_by, null);
});

test('P10 inventory accounts for every earlier store boundary plus newly detailed surfaces', () => {
  const p = inventory(); const legacy = read('target-architecture.json').legacy_store_migration;
  assert.equal(new Set(p.surfaces.map((s: any) => s.id)).size, p.surfaces.length);
  const mapped = new Set(p.surfaces.flatMap((s: any) => s.legacy_boundary_ids));
  assert.deepEqual([...mapped].sort(), legacy.map((s: any) => s.id).sort());
  const tables = new Set(read('canonical/schema.json').tables.map((t: any) => t.name));
  for (const s of p.surfaces) {
    assert.equal(s.production_canonical, false); assert.equal(s.migrated, false);
    for (const field of ['medium', 'location_expression', 'read_path', 'write_path', 'restart_behavior', 'cross_process_behavior']) assert(s[field]?.length > 8, `${s.id}:${field}`);
    for (const file of s.source_paths) assert(p.source_sha256[file] && fs.existsSync(file), file);
    for (const name of s.proposed_tables) assert(tables.has(name), name);
  }
  for (const id of ['savings', 'graph', 'workforce', 'legacy-auth']) assert(p.surfaces.some((s: any) => s.id === id), id);
});

test('P10 source-review hashes and exact risk anchors remain reproducible', () => {
  const p = inventory();
  for (const [file, hash] of Object.entries(p.source_sha256)) assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), hash, `Re-review changed source ${file}; hashes are not runtime acceptance`);
  for (const risk of p.risks) {
    assert.equal(risk.resolved, false);
    assert.equal(fs.readFileSync(risk.source_path, 'utf8').split('\n')[risk.line_at_review - 1].includes(risk.source_anchor), true, risk.id);
  }
});

test('P10 browser storage signal list matches the declared lexical scan, not trusted server state', () => {
  const files: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.tsx?$/.test(file) && !file.includes('.test.') && /localStorage|sessionStorage|indexedDB/.test(fs.readFileSync(file, 'utf8'))) files.push(file);
    }
  }
  walk('src');
  const p = inventory(); assert.deepEqual(p.browser_storage_signals.map((s: any) => s.path).sort(), files.sort());
  for (const signal of p.browser_storage_signals) assert(p.source_sha256[signal.path], signal.path);
});

test('P10 distinguishes optional savings persistence from actual server startup wiring', () => {
  assert.match(fs.readFileSync('server/savingsLedger.ts', 'utf8'), /export function initSavingsPersistence/);
  assert.doesNotMatch(fs.readFileSync('server.ts', 'utf8'), /initSavingsPersistence\s*\(/);
  assert.match(inventory().surfaces.find((s: any) => s.id === 'savings').restart_behavior, /does not initialise/);
});

test('P10 database acceptance requires unexecuted independent evidence, never file mirror or fixture passes', () => {
  const p = inventory(); assert.equal(p.acceptance_requirements.length, 12);
  assert.equal(new Set(p.acceptance_requirements.map((r: any) => r.id)).size, 12);
  for (const req of p.acceptance_requirements) {
    assert.equal(req.status, 'NOT_ACCEPTED'); assert.equal(req.executed_as_postgresql_integration, false); assert.equal(req.approved_by, null);
    assert(req.required_evidence.length > 75);
  }
  const evidence = p.acceptance_requirements.map((r: any) => r.required_evidence).join('\n');
  for (const word of ['concurrent', 'rollback', 'RLS', 'synthetic', 'court', 'restore']) assert(evidence.includes(word), word);
});

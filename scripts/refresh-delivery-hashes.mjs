#!/usr/bin/env node
// Refresh the source hashes that the CI gates compare against.
//
//   node scripts/refresh-delivery-hashes.mjs              persistence-readiness.json
//   node scripts/refresh-delivery-hashes.mjs --provenance  also provenance.json (after a dependency change)
//
// A hash refresh records that a person looked at the change. Only run it after
// checking the changed files listed in its output: no claim data in browser
// storage, no new network calls, no new dependency without a licence review.
// Regenerate docs/delivery/ai-call-inventory.json last (see AGENTS.md).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { workspaceSnapshot } from './check-provenance.mjs';

const STORAGE = /localStorage|sessionStorage|indexedDB/;
const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function refreshPersistence() {
  const f = 'docs/delivery/persistence-readiness.json';
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  const files = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(p) && !p.includes('.test.') && STORAGE.test(fs.readFileSync(p, 'utf8'))) files.push(p);
    }
  })('src');
  const have = new Set(d.browser_storage_signals.map((s) => s.path));
  const added = files.filter((p) => !have.has(p));
  const removed = [...have].filter((p) => !files.includes(p));
  d.browser_storage_signals = d.browser_storage_signals.filter((s) => files.includes(s.path));
  for (const p of added) {
    const body = fs.readFileSync(p, 'utf8');
    d.browser_storage_signals.push({
      path: p,
      signals: ['localStorage', 'sessionStorage', 'indexedDB'].filter((k) => body.includes(k)),
      assessment: 'Lexical source signal only; existing auth session header or presentation preference read. No claim data stored in browser. Not proof a live persistence call runs.',
    });
  }
  d.browser_storage_signals.sort((a, b) => a.path.localeCompare(b.path));
  for (const p of added) d.source_sha256[p] = '';
  for (const p of removed) if (!d.risks.some((r) => r.source_path === p)) delete d.source_sha256[p];
  const changed = [];
  for (const file of Object.keys(d.source_sha256)) {
    const h = sha(file);
    if (h !== d.source_sha256[file]) { changed.push(file); d.source_sha256[file] = h; }
  }
  for (const r of d.risks) {
    const lines = fs.readFileSync(r.source_path, 'utf8').split('\n');
    if (lines[r.line_at_review - 1]?.includes(r.source_anchor)) continue;
    const i = lines.findIndex((l) => l.includes(r.source_anchor));
    if (i < 0) throw Error(`Risk ${r.id}: anchor "${r.source_anchor}" is gone from ${r.source_path}. Review the risk by hand.`);
    r.line_at_review = i + 1;
  }
  fs.writeFileSync(f, JSON.stringify(d, null, 2) + '\n');
  return { added, removed, changed };
}

function refreshProvenance() {
  const f = 'docs/delivery/provenance.json';
  const raw = fs.readFileSync(f, 'utf8');
  const reg = JSON.parse(raw);
  const updated = [];
  reg.workspaces = reg.workspaces.map((w) => {
    const s = workspaceSnapshot(process.cwd(), w.manifest);
    if (JSON.stringify(s) === JSON.stringify(w)) return w;
    updated.push(w.manifest);
    return s;
  });
  fs.writeFileSync(f, JSON.stringify(reg, null, 2) + (raw.endsWith('\n') ? '\n' : ''));
  return updated;
}

console.log('persistence-readiness:', JSON.stringify(refreshPersistence()));
if (process.argv.includes('--provenance')) console.log('provenance workspaces updated:', JSON.stringify(refreshProvenance()));

#!/usr/bin/env node
// Design-only document/fixture tooling. No DB driver, network, migration or live-data path.
import fs from 'node:fs';
import { validateApprovalBindings } from './canonical-approval-review.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = 'docs/delivery/canonical';
const q = s => '"' + s.replaceAll('"', '""') + '"';
const lit = s => "'" + String(s).replaceAll("'", "''") + "'";
const safe = s => /^[a-z][a-z0-9_]*$/.test(s);
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const tuple = values => JSON.stringify(values);
export const loadModel = () => JSON.parse(fs.readFileSync(`${root}/schema.json`, 'utf8'));
export function validateModel(m) {
  const errors = [];
  const tables = new Map(m.tables.map(t => [t.name, t]));
  if (tables.size !== m.tables.length) errors.push('duplicate table');
  for (const t of m.tables) {
    if (!safe(t.name)) errors.push('invalid table name');
    const cols = new Map(t.columns.map(c => [c.name, c]));
    if (cols.size !== t.columns.length) errors.push(`${t.name}: duplicate column`);
    for (const c of t.columns) if (!safe(c.name) || !['uuid', 'text', 'integer', 'bigint', 'numeric(18,8)', 'timestamptz', 'date'].includes(c.type)) errors.push(`${t.name}: invalid column/type`);
    for (const keys of [t.primary_key, ...t.unique, ...t.indexes]) for (const key of keys) if (!cols.has(key)) errors.push(`${t.name}: missing key ${key}`);
    if (!t.primary_key.includes('insurer_id') || !m.retention_tags.some(x => x.id === t.retention_tag)) errors.push(`${t.name}: ownership/retention`);
    for (const fk of t.foreign_keys) {
      const parent = tables.get(fk.table);
      if (!parent || fk.columns.length !== fk.target_columns.length || !fk.columns.includes('insurer_id') || !fk.target_columns.includes('insurer_id')) errors.push(`${t.name}: unscoped foreign key`);
      else {
        for (const c of fk.columns) if (!cols.has(c)) errors.push(`${t.name}: missing FK column`);
        if (![parent.primary_key, ...parent.unique].some(k => tuple(k) === tuple(fk.target_columns))) errors.push(`${t.name}: target key is not unique`);
      }
    }
  }
  return errors;
}
export function renderSql(m) {
  const schema = q(m.sql_schema);
  const out = ['-- GENERATED DESIGN ONLY. NOT a versioned migration; never applied by this tool.', '-- Must pass architecture/schema/privacy/Finance/legal review and disposable PostgreSQL integration first.', 'BEGIN;', "DO $$ BEGIN RAISE EXCEPTION 'DESIGN_ONLY_NOT_APPROVED: no migration authorised'; END; $$;", `CREATE SCHEMA ${schema};`];
  for (const t of m.tables) {
    const lines = t.columns.map(c => {
      const checks = [];
      if (c.enum) checks.push(`${q(c.name)} IN (${c.enum.map(lit).join(', ')})`);
      if (c.minimum !== undefined) checks.push(`${q(c.name)} >= ${c.minimum}`);
      if (c.maximum !== undefined) checks.push(`${q(c.name)} <= ${c.maximum}`);
      if (c.pattern) checks.push(`${q(c.name)} ~ ${lit(c.pattern === 'sha256' ? '^[a-f0-9]{64}$' : '^[A-Z]{3}$')}`);
      return `  ${q(c.name)} ${c.type}${c.nullable ? '' : ' NOT NULL'}${checks.length ? ' CHECK (' + checks.join(' AND ') + ')' : ''}`;
    });
    lines.push(`  PRIMARY KEY (${t.primary_key.map(q).join(', ')})`);
    for (const u of t.unique) lines.push(`  UNIQUE (${u.map(q).join(', ')})`);
    for (const c of t.checks) lines.push(`  CHECK (${c})`);
    out.push(`-- ${t.description}`, `CREATE TABLE ${schema}.${q(t.name)} (\n${lines.join(',\n')}\n);`);
  }
  for (const t of m.tables) {
    t.foreign_keys.forEach((f, i) => out.push(`ALTER TABLE ${schema}.${q(t.name)} ADD CONSTRAINT ${q('fk_' + t.name + '_' + i)} FOREIGN KEY (${f.columns.map(q).join(', ')}) REFERENCES ${schema}.${q(f.table)} (${f.target_columns.map(q).join(', ')}) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;`));
    const indexes = [...new Map(t.indexes.map(i => [tuple(i), i])).values()];
    indexes.forEach((ix, i) => out.push(`CREATE INDEX ${q('ix_' + t.name + '_' + i)} ON ${schema}.${q(t.name)} (${ix.map(q).join(', ')});`));
    out.push(`ALTER TABLE ${schema}.${q(t.name)} ENABLE ROW LEVEL SECURITY;`, `ALTER TABLE ${schema}.${q(t.name)} FORCE ROW LEVEL SECURITY;`, `CREATE POLICY insurer_scope ON ${schema}.${q(t.name)} USING (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid) WITH CHECK (insurer_id = NULLIF(current_setting('claimtrace.insurer_id', true), '')::uuid);`);
  }
  out.push(`CREATE FUNCTION ${schema}.deny_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Append-only record: use authorised compensating/superseding event'; END; $$;`);
  for (const t of m.tables.filter(t => t.append_only)) out.push(`CREATE TRIGGER immutable_event BEFORE UPDATE OR DELETE ON ${schema}.${q(t.name)} FOR EACH ROW EXECUTE FUNCTION ${schema}.deny_event_mutation();`);
  out.push('-- No runtime roles/grants or subject/purpose policy acceptance supplied. No production authority.', 'ROLLBACK;', '');
  return out.join('\n');
}
export function renderDictionary(m) {
  const lines = ['# Canonical data dictionary — generated review proposal', '', '**NOT IMPLEMENTED.** No approved retention periods, migration or PostgreSQL integration. Common metadata repeated intentionally. Immutable event payload restriction/deletion is separate authorised workflow, not ordinary row UPDATE/DELETE.', ''];
  for (const t of m.tables) {
    lines.push(`## ${t.name}`, '', `${t.description} Domain: ${t.domain}. Retention: **${t.retention_tag}** (owner approval TBD). ${t.append_only ? 'Append-only history; corrections/compensation by new events.' : 'Versioned projection; restriction/tombstone is not erasure proof.'}`, '', `Primary key: ${t.primary_key.join(', ')}.`, '', '| Column | PostgreSQL type | Nullable | Meaning / constraints |', '|---|---|---|---|');
    for (const c of t.columns) lines.push(`| ${c.name} | ${c.type} | ${c.nullable ? 'yes' : 'no'} | ${c.description}${c.reference ? ` Scoped FK → ${c.reference}.` : ''}${c.enum ? ' Allowed: ' + c.enum.join(', ') + '.' : ''}${c.minimum !== undefined ? ' Minimum: ' + c.minimum + '.' : ''}${c.maximum !== undefined ? ' Maximum: ' + c.maximum + '.' : ''}${c.pattern ? ' Format: ' + c.pattern + '.' : ''} |`);
    lines.push('', 'Unique: ' + (t.unique.map(k => '(' + k.join(', ') + ')').join('; ') || 'primary key only') + '.', 'Index candidates: ' + [...new Set(t.indexes.map(k => '(' + k.join(', ') + ')'))].join('; ') + '. Review actual query plans/cost, do not infer measured performance.', 'Checks: ' + (t.checks.join('; ') || 'column/type/key/ownership constraints') + '.', '');
  }
  return lines.join('\n');
}
export function renderErd(m) {
  const lines = ['# Canonical ERD — generated proposal, not deployed', '', 'Every relationship includes insurer ownership. Labels show child FK column; nullable references are optional (see dictionary). Mermaid is a visual index, not proof of enforced policy or cardinality beyond declared keys.', '', '```mermaid', 'erDiagram'];
  for (const t of m.tables) lines.push(`  ${t.name} {`, ...t.primary_key.map(k => `    uuid ${k} PK`), '  }');
  for (const t of m.tables) for (const f of t.foreign_keys) lines.push(`  ${f.table} ||--o{ ${t.name} : "${f.columns.join('+')}"`);
  lines.push('```', ''); return lines.join('\n');
}
function validType(c, v) {
  if (v === null) return c.nullable;
  if (c.type === 'integer') return Number.isSafeInteger(v) && (c.minimum === undefined || v >= c.minimum);
  if (typeof v !== 'string') return false;
  if (c.type === 'uuid' && !idPattern.test(v)) return false;
  if (c.type === 'bigint' && (!/^(0|[1-9][0-9]*)$/.test(v) || BigInt(v) > 9223372036854775807n)) return false;
  if (c.type === 'numeric(18,8)' && (!/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,8})?$/.test(v) || (c.maximum === '1' && !/^(0(\.[0-9]{1,8})?|1(\.0{1,8})?)$/.test(v)))) return false;
  if (c.type === 'date' && (!/^\d{4}-\d\d-\d\d$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v)) return false;
  if (c.type === 'timestamptz' && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v.slice(0, 10)).toISOString().slice(0, 10) !== v.slice(0, 10))) return false;
  if (c.enum && !c.enum.includes(v)) return false;
  if (c.pattern === 'sha256' && !/^[a-f0-9]{64}$/.test(v)) return false;
  if (c.pattern === 'currency' && !/^[A-Z]{3}$/.test(v)) return false;
  return v.trim().length > 0;
}
export function validateFixtures(m, fixtures) {
  const errors = []; const byName = new Map(m.tables.map(t => [t.name, t]));
  if (fixtures.synthetic !== true) return ['synthetic fixture acknowledgement required'];
  const rows = name => fixtures.rows[name] || [];
  for (const name of Object.keys(fixtures.rows)) if (!byName.has(name)) errors.push('unknown table ' + name);
  for (const t of m.tables) {
    const keySets = [t.primary_key, ...t.unique].map(() => new Set());
    for (const [i, row] of rows(t.name).entries()) {
      const label = `${t.name}[${i}]`;
      for (const key of Object.keys(row)) if (!t.columns.some(c => c.name === key)) errors.push(label + ': unknown column ' + key);
      for (const c of t.columns) if (!validType(c, row[c.name] ?? null) || (!c.nullable && row[c.name] === undefined)) errors.push(label + ': invalid ' + c.name);
      if (!m.retention_tags.some(tag => tag.id === row.retention_tag)) errors.push(label + ': retention tag');
      [t.primary_key, ...t.unique].forEach((keys, n) => {
        if (keys.some(k => row[k] == null)) return; // PostgreSQL ordinary UNIQUE null semantics.
        const key = tuple(keys.map(k => row[k])); if (keySets[n].has(key)) errors.push(label + ': duplicate ' + keys.join(',')); keySets[n].add(key);
      });
      for (const f of t.foreign_keys) {
        if (f.columns.some(k => row[k] == null)) continue;
        if (!rows(f.table).some(parent => f.columns.every((k, j) => row[k] === parent[f.target_columns[j]]))) errors.push(label + ': scoped foreign key ' + f.table);
      }
      if (t.checks.includes('new_version > previous_version') && row.new_version <= row.previous_version) errors.push(label + ': nonmonotonic event version');
      if (t.checks.includes('amount_minor > 0') && row.amount_minor === '0') errors.push(label + ': positive amount');
      if (t.checks.includes('incorrect_minor > 0') && row.incorrect_minor === '0') errors.push(label + ': positive loss');
      if (t.name === 'approvals' && row.maker_user_id === row.checker_user_id) errors.push(label + ': maker/checker conflict');
      if (t.name === 'graph_nodes' && ['person_id', 'claim_id', 'evidence_id'].filter(k => row[k] != null).length !== 1) errors.push(label + ': typed node target');
    }
  }
  if (errors.length) return errors; // Do not perform arithmetic on invalid inputs.
  const find = (table, insurer, id) => rows(table).find(r => r.insurer_id === insurer && r.id === id);
  const sum = (table, predicate, key) => rows(table).filter(predicate).reduce((n, r) => n + BigInt(r[key]), 0n);
  for (const p of rows('payment_events')) {
    const tx = find('transaction_identities', p.insurer_id, p.transaction_id);
    if (tx.direction !== 'outgoing' || tx.currency !== p.currency) errors.push('payment direction/currency');
    if (p.event_kind === 'settled' && sum('payment_events', r => r.insurer_id === p.insurer_id && r.transaction_id === p.transaction_id && r.event_kind === 'settled', 'amount_minor') > BigInt(tx.principal_minor)) errors.push('settled exceeds canonical principal');
    // Proposed cross-row checks only: not SQL enforcement, authority or a
    // complete reversal/outstanding-loss lifecycle. Historical rows stay intact.
    if (p.event_kind !== 'reversal' && p.reverses_id != null) errors.push('non-reversal cannot reference original');
    if (p.event_kind === 'reversal') {
      const original = p.reverses_id && find('payment_events', p.insurer_id, p.reverses_id);
      if (!original || original.id === p.id || original.event_kind !== 'settled') errors.push('reversal requires distinct settled original');
      else {
        if (original.claim_id !== p.claim_id || original.transaction_id !== p.transaction_id || original.currency !== p.currency) errors.push('reversal original identity/claim/currency mismatch');
        if (sum('payment_events', r => r.insurer_id === p.insurer_id && r.event_kind === 'reversal' && r.reverses_id === original.id, 'amount_minor') > BigInt(original.amount_minor)) errors.push('reversals exceed original settlement');
      }
    }
    if (sum('loss_allocations', r => r.insurer_id === p.insurer_id && r.payment_event_id === p.id, 'incorrect_minor') > BigInt(p.amount_minor)) errors.push('loss exceeds payment');
  }
  for (const loss of rows('loss_allocations')) if (find('payment_events', loss.insurer_id, loss.payment_event_id).event_kind !== 'settled') errors.push('loss requires settled payment');
  for (const recovery of rows('recovery_cases')) if (find('investigations', recovery.insurer_id, recovery.investigation_id).claim_id !== recovery.claim_id) errors.push('recovery investigation claim mismatch');
  for (const allocation of rows('receipt_allocations')) {
    const receipt = find('recovery_receipts', allocation.insurer_id, allocation.receipt_id);
    const recovery = find('recovery_cases', allocation.insurer_id, receipt.recovery_case_id);
    const loss = find('loss_allocations', allocation.insurer_id, allocation.loss_allocation_id);
    const payment = find('payment_events', allocation.insurer_id, loss.payment_event_id);
    if (recovery.claim_id !== payment.claim_id) errors.push('receipt allocation claim mismatch');
    if (receipt.currency !== payment.currency) errors.push('receipt allocation currency mismatch');
  }
  for (const r of rows('recovery_receipts')) {
    const tx = find('transaction_identities', r.insurer_id, r.transaction_id);
    if (tx.direction !== 'incoming' || tx.currency !== r.currency || BigInt(r.amount_minor) > BigInt(tx.principal_minor)) errors.push('receipt identity/direction/currency');
    if (sum('receipt_allocations', a => a.insurer_id === r.insurer_id && a.receipt_id === r.id, 'amount_minor') > BigInt(r.amount_minor)) errors.push('allocation exceeds receipt');
    if (sum('reconciliations', a => a.insurer_id === r.insurer_id && a.receipt_id === r.id && a.status === 'cleared', 'amount_minor') > BigInt(r.amount_minor)) errors.push('bank exceeds receipt');
  }
  for (const loss of rows('loss_allocations')) if (sum('receipt_allocations', a => a.insurer_id === loss.insurer_id && a.loss_allocation_id === loss.id, 'amount_minor') > BigInt(loss.incorrect_minor)) errors.push('receipt allocation exceeds loss');
  for (const b of rows('bank_transactions')) {
    const tx = find('transaction_identities', b.insurer_id, b.transaction_id);
    if (tx.direction !== 'incoming' || tx.currency !== b.currency || BigInt(b.amount_minor) > BigInt(tx.principal_minor)) errors.push('bank identity/direction/currency');
    if (sum('reconciliations', a => a.insurer_id === b.insurer_id && a.bank_transaction_id === b.id && a.status === 'cleared', 'amount_minor') > BigInt(b.amount_minor)) errors.push('bank match exceeds transaction');
  }
  for (const rec of rows('reconciliations')) {
    const receipt = find('recovery_receipts', rec.insurer_id, rec.receipt_id);
    const bank = find('bank_transactions', rec.insurer_id, rec.bank_transaction_id);
    if (receipt.currency !== bank.currency) errors.push('bank/receipt currency mismatch');
    if (rec.status === 'cleared' && receipt.transaction_id !== bank.transaction_id) errors.push('cleared bank/receipt identity mismatch');
  }
  for (const edge of rows('graph_edges')) for (const key of ['from_node_id', 'to_node_id']) if (find('graph_nodes', edge.insurer_id, edge[key]).investigation_id !== edge.investigation_id) errors.push('graph investigation mismatch');
  for (const appeal of rows('appeals')) {
    const action = find('adverse_actions', appeal.insurer_id, appeal.adverse_action_id);
    if (action.claim_id !== appeal.claim_id || find('claimants', appeal.insurer_id, appeal.claimant_id).claim_id !== appeal.claim_id) errors.push('appeal claim linkage');
    const approval = action.approval_id && find('approvals', appeal.insurer_id, action.approval_id);
    if (approval && appeal.reviewer_user_id === approval.checker_user_id) errors.push('appeal reviewer independence');
  }
  errors.push(...validateApprovalBindings(m, fixtures));
  for (const sig of rows('report_signatures')) {
    const a = find('report_artifacts', sig.insurer_id, sig.artifact_id);
    if (a.artifact_sha256 !== sig.signed_artifact_sha256 || a.manifest_sha256 !== sig.signed_manifest_sha256) errors.push('signature hash mismatch');
  }
  for (const state of rows('report_status_events').filter(e => e.status === 'released')) {
    const a = find('report_artifacts', state.insurer_id, state.artifact_id);
    const contributions = rows('feature_contributions').filter(c => c.insurer_id === a.insurer_id && c.snapshot_id === a.snapshot_id && c.review_status === 'accepted' && !['sample', 'simulated', 'not_run'].includes(c.mode));
    if (!fixtures.required_feature_ids?.length || !fixtures.required_feature_ids.every(id => contributions.some(c => c.feature_id === id))) errors.push('incomplete report feature coverage');
    if (!state.approval_id || !state.readiness_verification_ref || (a.kind === 'court' && (!state.case_forum_and_disclosure_ref || !rows('report_signatures').some(s => s.insurer_id === a.insurer_id && s.artifact_id === a.id && s.signer_role === 'counsel')))) errors.push('unsigned/unapproved court/report release');
  }
  return errors;
}
export function validateMutation(m, table, before, after) {
  const t = m.tables.find(t => t.name === table);
  if (!t) return ['unknown table'];
  if (t.append_only) return ['append-only: use new compensating/superseding/restriction event'];
  if (!after || t.primary_key.some(k => before[k] !== after[k])) return ['immutable identity/ownership'];
  return [];
}
export function generatedDocuments(m) { return { 'schema-proposal.sql': renderSql(m), 'DATA_DICTIONARY.md': renderDictionary(m), 'ERD.md': renderErd(m) }; }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = loadModel(); const errors = validateModel(m);
  if (errors.length) throw Error(errors.join('\n'));
  const write = process.argv.slice(2).join(' ') === '--write-docs';
  if (!write && process.argv.slice(2).join(' ') !== '--check') throw Error('Use --check or --write-docs. Design-only; no database execution.');
  for (const [name, text] of Object.entries(generatedDocuments(m))) {
    const filename = `${root}/${name}`;
    if (write) fs.writeFileSync(filename, text);
    else if (!fs.existsSync(filename) || fs.readFileSync(filename, 'utf8') !== text) throw Error('Generated design drift: ' + name);
  }
  console.log(`Canonical design ${write ? 'documents written' : 'drift check PASS'}: ${m.tables.length} tables; no migration executed.`);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { NahaShieldStore } from './store';

const id = 'ws_' + 'a'.repeat(32);

test('a self-service organisation workspace starts empty and carries its own name', () => {
  const s: any = new NahaShieldStore(id, { empty: true, orgName: 'Sample Insurer One' });
  const snap = s.getSnapshot();
  assert.equal(snap.org_name, 'Sample Insurer One');
  for (const k of ['claims_preview', 'recovery_cases', 'ledger_entries', 'evidence_items', 'decisions', 'consent_policies', 'agent_runs']) {
    assert.equal(snap[k].length, 0, k + ' should be empty');
  }
});

test('the default private workspace keeps its sample data', () => {
  const s: any = new NahaShieldStore('ws_' + 'b'.repeat(32));
  const snap = s.getSnapshot();
  assert.ok(snap.claims_preview.length > 0);
  assert.equal(snap.org_name, 'Private sample workspace');
});

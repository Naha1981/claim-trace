// Portal fetch agent tests.
// Proves: the registry carries one ready practice connector and one
// not-yet-wired real-portal slot, scope validation is strict, table extraction
// is faithful, and the run digest is stable over its inputs.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  PORTAL_CONNECTORS,
  extractTable,
  getPortal,
  runDigestInput,
  runnableScopes,
} from '../../src/lib/agent/portalAgent';

describe('portal connector registry', () => {
  it('has exactly one ready embedded practice connector', () => {
    const ready = PORTAL_CONNECTORS.filter((p) => p.status === 'ready');
    assert.equal(ready.length, 1);
    assert.equal(ready[0].kind, 'embedded');
    assert.equal(ready[0].id, 'practice-valley-mutual');
    assert.ok(ready[0].scopes.length >= 2);
  });

  it('carries a real-portal slot that is explicitly not wired yet', () => {
    const slot = PORTAL_CONNECTORS.find((p) => p.id === 'real-insurer-slot');
    assert.ok(slot);
    assert.equal(slot.status, 'awaiting_portal_name');
    assert.equal(slot.kind, 'hosted');
    assert.equal(slot.scopes.length, 0);
  });

  it('rejects unknown portals and unknown data sets', () => {
    assert.throws(() => getPortal('nope'), /PORTAL_NOT_FOUND/);
    const p = getPortal('practice-valley-mutual');
    assert.throws(() => runnableScopes(p, []), /PICK_AT_LEAST_ONE_DATA_SET/);
    assert.throws(() => runnableScopes(p, ['claims', 'secrets']), /UNKNOWN_DATA_SET/);
    assert.throws(() => runnableScopes(getPortal('real-insurer-slot'), ['claims']), /PORTAL_NOT_READY/);
  });

  it('returns only the approved scopes in order', () => {
    const p = getPortal('practice-valley-mutual');
    const scopes = runnableScopes(p, ['claims', 'payments']);
    assert.deepEqual(scopes.map((s) => s.id), ['claims', 'payments']);
  });
});

describe('table extraction', () => {
  const cell = (t: string) => ({ textContent: t });
  const row = (cells: string[]) => ({ querySelectorAll: (s: string) => (s === 'td' ? cells.map(cell) : []) });
  const table = {
    querySelectorAll: (s: string) =>
      s === 'thead th'
        ? ['Claim no', 'Amount'].map(cell)
        : s === 'tbody tr'
          ? [row(['SYN-CLM-1001', 'R 85 000']), row(['SYN-CLM-1002', 'R 12 400'])]
          : [],
  };

  it('extracts headers and rows verbatim', () => {
    const t = extractTable(table as never, 'claims', 'Claims register');
    assert.deepEqual(t.columns, ['Claim no', 'Amount']);
    assert.equal(t.rows.length, 2);
    assert.deepEqual(t.rows[0], ['SYN-CLM-1001', 'R 85 000']);
  });

  it('refuses an empty table', () => {
    const empty = { querySelectorAll: () => [] };
    assert.throws(() => extractTable(empty as never, 'claims', 'Claims register'), /DATA_TABLE_EMPTY/);
  });
});

describe('run digest', () => {
  it('is stable over identical run content', () => {
    const base = {
      runId: 'run-x',
      portalId: 'practice-valley-mutual',
      portalName: 'Valley Mutual practice portal',
      startedAt: '2026-11-28T15:00:00.000Z',
      finishedAt: '2026-11-28T15:00:10.000Z',
      steps: ['a', 'b'],
      tables: [{ scope: 'claims', label: 'Claims register', columns: ['A'], rows: [['1']] }],
      captures: [{ scope: 'claims', filename: 'f.png', pngDataUrl: 'data:image/png;base64,XX', sha256: 'ab'.repeat(32), byteSize: 10 }],
      syntheticOnly: true as const,
      sealedToVault: false as const,
    };
    assert.equal(runDigestInput(base), runDigestInput({ ...base }));
    assert.notEqual(runDigestInput(base), runDigestInput({ ...base, runId: 'run-y' }));
  });
});

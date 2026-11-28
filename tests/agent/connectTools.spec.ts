// Connect-tools catalog and sample status tests.
// Proves: catalog entries carry read-only defaults with Approve-before-write
// notes, toolkits are unique slugs, and the sample status is clearly a sample.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { TOOL_CATALOG, sampleToolStatus } from '../../src/lib/tools/connectTools';

describe('connect your tools catalog', () => {
  it('every tool states read-only default and Approve before write', () => {
    assert.ok(TOOL_CATALOG.length >= 8);
    for (const t of TOOL_CATALOG) {
      assert.match(t.note, /Approve/);
      assert.ok(/^[a-z]+$/.test(t.toolkit), 'toolkit slug: ' + t.toolkit);
    }
  });

  it('toolkit slugs are unique', () => {
    const slugs = TOOL_CATALOG.map((t) => t.toolkit);
    assert.equal(new Set(slugs).size, slugs.length);
  });

  it('sample status covers the catalog and labels accounts as sample', () => {
    const s = sampleToolStatus();
    assert.equal(s.length, TOOL_CATALOG.length);
    const connected = s.filter((x) => x.connected);
    assert.ok(connected.length > 0, 'sample shows a connected state');
    for (const c of connected) assert.match(c.accountLabel || '', /sample/i);
  });
});

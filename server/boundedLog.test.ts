// Memory caps on the in-memory activity logs (after Phase 2): a long-running server keeps only the
// newest entries, like the save files always did, and the incident chain still checks as valid.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';
import { LOG_CAPS, pushBounded } from './boundedLog';
import { incidentControlRoutes, resetIncidentStore, incidentChainValid, incidentAuditForTest, setIncidentAuditCapForTest } from './incidentControl';

test('pushBounded keeps the newest entries only', () => {
  const log: number[] = [];
  for (let i = 1; i <= 12; i++) pushBounded(log, 5, i);
  assert.deepEqual(log, [8, 9, 10, 11, 12]);
  pushBounded(log, 5, 13, 14, 15, 16, 17, 18, 19);
  assert.deepEqual(log, [15, 16, 17, 18, 19], 'a bulk load (restart) is capped too');
});

test('every in-memory activity log goes through the cap; none grows with a bare push', () => {
  const logs: [string, RegExp][] = [
    ['server/agentsApi.ts', /\b(agentAudit|chats)\.push\(/],
    ['server/identity.ts', /\bidentityAudit\.push\(/],
    ['server/incidentControl.ts', /\bauditLog\.push\(/],
    ['server/mapsApi.ts', /\bauditLog\.push\(/],
    ['server/telcoApi.ts', /\bauditLog\.push\(/],
    ['server/observabilityApi.ts', /\banalyticsEvents\.push\(/],
  ];
  for (const [file, bare] of logs) {
    const src = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(src, bare, `${file} has an uncapped push`);
    assert.match(src, /pushBounded\(/, `${file} uses the cap`);
  }
  for (const n of Object.values(LOG_CAPS)) assert.ok(n >= 5_000, 'caps are at least what the save files kept');
});

test('incident audit: past the cap the oldest entries go, numbering carries on and the chain still checks', async () => {
  resetIncidentStore();
  const CAP = 60; setIncidentAuditCapForTest(CAP);
  const a = express(); a.use(express.json()); a.use('/ops', incidentControlRoutes({ allowDemoHeaders: true }));
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const h = { 'content-type': 'application/json', 'x-nahashield-demo-role': 'insurer_admin' };
  try {
    let total = 0;
    for (let i = 0; i < 200; i++) {
      const r = await fetch(`${base}/ops/kill-switch/rule/R-${i % 7}/${i % 2 ? 'enable' : 'disable'}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'cap test' }) });
      await r.arrayBuffer(); if (r.status === 200) total++;
    }
    assert.ok(total > CAP * 2, `enough entries made (${total})`);
    const log = incidentAuditForTest();
    assert.equal(log.length, CAP, 'memory holds only the newest entries');
    assert.equal(log[log.length - 1].seq, total, 'numbering counts every entry ever made');
    assert.equal(log[0].seq, total - CAP + 1);
    const read = await (await fetch(`${base}/ops/incident-audit`, { headers: h })).json() as { chain_valid: boolean };
    assert.equal(read.chain_valid, true, 'a trimmed chain is still valid');

    assert.equal(incidentChainValid(log), true);
    const tampered = log.map((e) => ({ ...e })); tampered[10].details = { reason: 'changed later' };
    assert.equal(incidentChainValid(tampered), false, 'a changed entry is caught');
    assert.equal(incidentChainValid([...log.slice(0, 10), ...log.slice(11)]), false, 'a removed middle entry is caught');
    const fakeStart = log.map((e) => ({ ...e })); fakeStart[0].seq = 1;
    assert.equal(incidentChainValid(fakeStart), false, 'a trimmed chain cannot pretend to be the start');
  } finally { srv.close(); setIncidentAuditCapForTest(); resetIncidentStore(); }
});

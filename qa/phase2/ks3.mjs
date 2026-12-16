// SEC-KS-03b: can the kill switch be reached with no sign-in, or with only the old demo headers?
import fs from 'node:fs'; import path from 'node:path';
import { call, HERE } from './lib.mjs';
const H = { 'x-nahashield-demo-role': 'compliance', 'x-tenant-id': 'ten_00000015' };
const r = {
  get_none: (await call('GET', '/api/ops/kill-switch', { retries: 0 })).status,
  get_demo: (await call('GET', '/api/ops/kill-switch', { headers: H, retries: 0 })).status,
  disable_none: (await call('POST', '/api/ops/kill-switch/rule:P2-NOAUTH-PROBE/disable', { body: { reason: 'p2 no-auth probe' }, retries: 0 })).status,
  disable_demo: (await call('POST', '/api/ops/kill-switch/rule:P2-NOAUTH-PROBE/disable', { headers: H, body: { reason: 'p2 demo-header probe' }, retries: 0 })).status,
  audit_demo: (await call('GET', '/api/ops/incident-audit', { headers: H, retries: 0 })).status,
};
const verdict = Object.values(r).every((s) => s === 401) ? 'PASS' : 'FAIL';
console.log(verdict, JSON.stringify(r));
fs.writeFileSync(path.join(HERE, 'evidence', 'ks3.json'), JSON.stringify({ id: 'SEC-KS-03b', title: 'Kill switch with no sign-in or with demo headers only', expected: '401 everywhere', observed: r, verdict }, null, 1));

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { sampleTenantRoutes } from './sampleTenant';
import { authSecret, signToken } from './auth';
import { can, type SpecRole } from './rbacMatrix';

// The sign-off desk must follow the main permission table: only roles with
// view_savings_ledger may open the ledger.
test('ledger desk follows view_savings_ledger for every signed-in role', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/sample', sampleTenantRoutes());
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    const roles: SpecRole[] = ['assessor', 'claims_manager', 'investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive'];
    for (const role of roles) {
      const tok = signToken({ user_id: `u-${role}`, email: `${role}@sample.test`, role, tenant_id: 'ten_x' } as Parameters<typeof signToken>[0], authSecret());
      const r = await fetch(`${base}/api/sample/ledger`, { headers: { authorization: `Bearer ${tok}` } });
      assert.equal(r.status, can(role, 'view_savings_ledger') ? 200 : 403, `${role}: got ${r.status}`);
    }
    assert.equal((await fetch(`${base}/api/sample/ledger`)).status, 401, 'no sign-in, no ledger');
  } finally { srv.closeAllConnections?.(); srv.close(); }
});

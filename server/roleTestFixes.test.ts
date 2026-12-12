import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { sampleTenantRoutes, SAMPLE_ROLE_TENANT } from './sampleTenant';
import { signToken, authSecret } from './auth';
import { RBAC_MATRIX } from './rbacMatrix';
import { DECIDES, ADDRESS_CHECK, NO_CLAIM_BOOK, SIGNS_OFF } from '../src/lib/auth/roleAccess';

// Fixes from the 9 Dec role test (docs/reports/role-test). Each test names the issue it guards.

async function withDesk<T>(run: (base: string) => Promise<T>): Promise<T> {
  const app = express();
  app.use(express.json());
  app.use('/api/sample-tenant', sampleTenantRoutes());
  const srv = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => srv.once('listening', () => r()));
  try { return await run(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/sample-tenant`); }
  finally { await new Promise<void>((r) => srv.close(() => r())); }
}
const tokenFor = (role: string, tenant_id = SAMPLE_ROLE_TENANT) =>
  signToken({ user_id: `usr_${role}`, email: `${role}@sample.claimtrace.test`, role: role as never, tenant_id }, authSecret());
const bearer = (t: string) => ({ Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' });

test('#2 Finance and the claims manager sign off with the main role login', async () => {
  await withDesk(async (base) => {
    for (const role of ['finance', 'claims_manager']) {
      const r = await fetch(`${base}/ledger`, { headers: bearer(tokenFor(role)) });
      assert.equal(r.status, 200, `${role} opens the ledger`);
      const j = await r.json() as { entries: { id: string; humanApproved: boolean; financeSigned: boolean }[] };
      assert.ok(j.entries.length > 0, 'sample role book shares the sample ledger');
    }
    const r = await fetch(`${base}/ledger`, { headers: bearer(tokenFor('finance')) });
    const entry = ((await r.json()) as { entries: { id: string; humanApproved: boolean; financeSigned: boolean }[] }).entries.find((e) => e.humanApproved && !e.financeSigned);
    assert.ok(entry, 'an entry waits for Finance sign-off');
    const s = await fetch(`${base}/ledger/sign`, { method: 'POST', headers: bearer(tokenFor('finance')), body: JSON.stringify({ id: entry!.id, kind: 'finance' }) });
    assert.equal(s.status, 200);
    const pdf = await fetch(`${base}/board.pdf`, { headers: bearer(tokenFor('claims_manager')) });
    assert.equal(pdf.status, 200, 'board PDF for the claims manager');
    assert.match(pdf.headers.get('content-type') || '', /pdf/);
  });
});

test('#2 audit roles read the desk but cannot sign; claim-side roles get nothing', async () => {
  await withDesk(async (base) => {
    const c = await fetch(`${base}/ledger`, { headers: bearer(tokenFor('compliance')) });
    assert.equal(c.status, 200);
    const s = await fetch(`${base}/ledger/sign`, { method: 'POST', headers: bearer(tokenFor('compliance')), body: JSON.stringify({ id: 'x', kind: 'finance' }) });
    assert.equal(s.status, 403);
    // Signed in without view_savings_ledger (Legal included): a plain 403, not "sign in".
    for (const role of ['policyholder', 'beneficiary', 'agent', 'nahalabs_support', 'investigator', 'legal']) {
      const r = await fetch(`${base}/ledger`, { headers: bearer(tokenFor(role)) });
      assert.equal(r.status, 403, `${role} has no desk`);
    }
    const forged = await fetch(`${base}/ledger`, { headers: bearer(`${tokenFor('finance')}x`) });
    assert.equal(forged.status, 401, 'a tampered token is refused');
  });
});

test('#2 a real organisation gets its own empty ledger, never the sample one', async () => {
  await withDesk(async (base) => {
    const r = await fetch(`${base}/ledger`, { headers: bearer(tokenFor('finance', 'ten_ubuntu_pilot')) });
    assert.equal(r.status, 200);
    const j = await r.json() as { entries: unknown[]; tenant: string };
    assert.deepEqual(j.entries, []);
    assert.notEqual(j.tenant, 'A');
  });
});

test('screen role lists match the server role matrix', () => {
  const yes = (cap: keyof typeof RBAC_MATRIX) => Object.entries(RBAC_MATRIX[cap] ?? {}).filter(([, v]) => v === 'yes').map(([k]) => k);
  assert.deepEqual([...ADDRESS_CHECK].sort(), [...new Set([...yes('upload_claim_document'), ...yes('raise_indicator')])].sort(), '#6 address check roles');
  assert.deepEqual([...SIGNS_OFF].sort(), ['claims_manager', 'finance']);
  for (const r of NO_CLAIM_BOOK) assert.ok(!(DECIDES as readonly string[]).includes(r));
});

test('#1 #4 server decision and scoping rules use the account role', () => {
  const src = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const set = (name: string) => {
    const m = new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]\\)`).exec(src);
    assert.ok(m, `${name} present`);
    return [...m![1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
  };
  assert.deepEqual(set('NO_CLAIM_BOOK'), [...NO_CLAIM_BOOK].sort(), 'server and screen agree on who sees no claim book');
  assert.deepEqual(set('DECIDES'), [...DECIDES].sort(), 'server and screen agree on who decides');
  assert.ok(!src.includes("'RBAC Denied: Current role is not authorised"), 'no raw RBAC wording');
  assert.match(src, /app\.use\(\['\/api\/claims\/:claimId\/agent-context', '\/api\/claims\/:claimId\/agent-analyze'/, 'agent routes are scoped');
  assert.match(src, /NO_CLAIM_BOOK\.has\(String\(au\.user\.role\)\)\) \{\s*snap\.claims_preview = \[\];/, '/api/state hides the claim book');
});

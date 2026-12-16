import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Guards the signed-out visitor allowlist in server.ts: exact paths only.
test('visitor allowlist stays narrow when sign-in is on', () => {
  const src = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const m = /const visitorOpen=([\s\S]*?)if\(visitorOpen\)/.exec(src);
  assert.ok(m, 'allowlist present');
  const body = m![1];
  assert.ok(body.includes("!req.headers.authorization"), 'credentialed requests are not treated as visitors');
  const paths = [...body.matchAll(/'(\/[a-z/-]+)'/g)].map((x) => x[1]).sort();
  assert.deepEqual(paths, ['/audit/view', '/intake/profiles', '/leakage/six-month-demo', '/state', '/tools/status', '/workforce/communications', '/workforce/register', '/workspace']);
});

// Route lights for the signed-out sample queue: exactly the three routing reads, GET only, sample hosts only.
test('signed-out visitors reach only the three read-only routing calls', () => {
  const src = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const m = /const visitorSample=([\s\S]*?)if\(visitorSample\)/.exec(src);
  assert.ok(m, 'sample allowlist present');
  const body = m![1];
  assert.match(body, /^syntheticHost&&!req\.headers\.authorization/, 'sample hosts only, never with credentials');
  const routing = body.split('\n').filter((l) => l.includes('claim-routing'));
  assert.equal(routing.length, 1, 'one routing line');
  assert.match(routing[0], /req\.method==='GET'/);
  assert.deepEqual([...routing[0].matchAll(/'(\/v1\/claim-routing\/[a-z]+)'/g)].map((x) => x[1]).sort(), ['/v1/claim-routing/catalogue', '/v1/claim-routing/overview']);
  assert.ok(routing[0].includes('claim-routing\\/claims\\/[A-Za-z0-9_-]{1,64}$/'), 'one claim, exact shape');
  assert.ok(!/audit|reviews|assess|payment|rules/.test(routing[0]), 'no audit, review, assess, payment or rule route');
});

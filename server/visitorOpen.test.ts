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

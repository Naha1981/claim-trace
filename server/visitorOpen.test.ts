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

// The intake log needs sign-in: no signed-out list may contain it. Claim routing needs sign-in too,
// with one exception the owner asked for on 20 Dec 2026: GET /v1/claim-routing/overview on the
// sample-host-only list, which server/claimRouting.ts answers with the four totals and nothing else.
test('signed-out visitors reach only the routing totals and not the intake log', () => {
  const src = fs.readFileSync(path.resolve('server.ts'), 'utf8');
  const open = /const visitorOpen=([\s\S]*?)if\(visitorOpen\)/.exec(src)![1];
  const sample = /const visitorSample=([\s\S]*?)if\(visitorSample\)/.exec(src)![1];
  const reads = /const VISITOR_SAMPLE_READS=\[([^\]]*)\]/.exec(src)![1];
  for (const [name, body] of [['visitorOpen', open], ['visitorSample', sample], ['VISITOR_SAMPLE_READS', reads]]) {
    assert.ok(!/intake\/log/.test(body), `${name} must not open the intake log`);
  }
  assert.ok(!/claim-routing/.test(open), 'visitorOpen must not open claim routing');
  assert.ok(!/claim-routing/.test(sample), 'visitorSample must not open claim routing beyond VISITOR_SAMPLE_READS');
  const routing = [...reads.matchAll(/'([^']*claim-routing[^']*)'/g)].map((x) => x[1]);
  assert.deepEqual(routing, ['/v1/claim-routing/overview'], 'only the totals, as an exact path');
  // The sample list is opened on a synthetic-data host only, only for GET, never with a credential.
  assert.ok(/syntheticHost&&!req\.headers\.authorization/.test(sample), 'sample host only, no credential');
  assert.ok(/req\.method==='GET'&&VISITOR_SAMPLE_READS\.includes\(req\.path\)/.test(sample), 'GET only, exact path');
  assert.ok(/const syntheticHost=syntheticData\(\)/.test(src), 'synthetic-host check present');
});

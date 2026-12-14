// Every screen shows the server's route light, never one computed in the browser.
// SYNTHETIC DATA, no real people.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SCREENS = ['ClaimsPreviewView', 'HomeView', 'NeedsOkView', 'CaseWorkspaceView', 'TodayHero'];

test('no screen colours a claim with claimLight(...).light; they read the server route instead', () => {
  for (const name of SCREENS) {
    const src = fs.readFileSync(`src/components/${name}.tsx`, 'utf8');
    assert.doesNotMatch(src, /claimLight\([^)]*\)\.light/, `${name} must not compute its own light`);
    assert.match(src, /useClaimRouting|ClaimRouteVerdict|ClaimRouteLight/, `${name} reads the server route`);
  }
});

test('the queue row and banner take their light from the routing overview', () => {
  const src = fs.readFileSync('src/components/ClaimsPreviewView.tsx', 'utf8');
  const row = src.slice(src.indexOf('claimQueue.rows.map'), src.indexOf('</tbody>'));
  assert.match(row, /routing\.byClaim\.get\(clm\.claim_id\)/);
  assert.match(row, /<RiskLight light=\{route\.light\}/);
});

test('the client only reads /api/v1/claim-routing and posts to the allow-listed review, payment-record and rule routes', () => {
  const hook = fs.readFileSync('src/lib/routing/useClaimRouting.ts', 'utf8');
  const ui = fs.readFileSync('src/components/routing/ClaimRouting.tsx', 'utf8');
  assert.match(hook, /'\/api\/v1\/claim-routing\/overview'/);
  const posts = [...ui.matchAll(/postRouting\(`([^`]+)`/g)].map((m) => m[1]);
  assert.ok(posts.length >= 2);
  for (const p of posts) assert.match(p, /^\/(reviews\/\$\{review\.review_id\}\/\$\{red \? 'disposition' : 'action'\}|claims\/\$\{encodeURIComponent\(claim\.claim_ref\)\}\/payment-recorded|catalogue\/rules\/\$\{encodeURIComponent\(edit\.rule_id\)\})$/, p);
  assert.doesNotMatch(ui + hook, /localhost|127\.0\.0\.1/);
});

test('screen wording never says fraud-free, safe, declined or proof', () => {
  const ui = fs.readFileSync('src/components/routing/ClaimRouting.tsx', 'utf8');
  const text = [...ui.matchAll(/>([^<>{}]{3,})</g)].map((m) => m[1]).join(' ') + [...ui.matchAll(/'([^'\n]{12,})'/g)].map((m) => m[1]).join(' ');
  assert.doesNotMatch(text, /fraud-free|fraud free|\bsafe\b|fraudster|fraud proven|\bproof\b|declined by claimtrace/i);
});

test('a signed-in user is recognised: the client checks the same lowercase header key authHeader() returns', async () => {
  const { authHeader } = await import('../auth/clientAuth');
  const mem = new Map<string, string>([['nahashield-auth-session', JSON.stringify({ token: 't', userId: 'u', email: 'e', name: 'n', role: 'claims_manager', expiresAt: Date.now() + 60_000 })]]);
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: () => {}, removeItem: () => {} };
  const keys = Object.keys(authHeader(store));
  assert.deepEqual(keys, ['authorization']);
  const hook = fs.readFileSync('src/lib/routing/useClaimRouting.ts', 'utf8');
  assert.doesNotMatch(hook, /\.Authorization\b/, 'a capitalised key would treat every signed-in user as a signed-out visitor');
  assert.match(hook, /authHeader\(\)\.authorization/);
});

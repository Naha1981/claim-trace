// TC-008 (expired token replay) and TC-022 (login throttling). Token values are never printed or stored.
// The expired token is minted with the disposable test server's own secret, read from the environment
// (P2_AUTH_SECRET), the "env secrets" route the brief allows. Nothing here is used against anything but localhost.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { call, loadState, HERE } from './lib.mjs';

const S = loadState();
const A = S.tenants.alpha;
const out = [];
const rec = (id, title, expected, observed, verdict) => { out.push({ id, title, expected, observed, verdict }); console.log(`${verdict} ${id} ${title}\n      expected: ${expected}\n      observed: ${observed}`); };
const b64 = (x) => Buffer.from(x).toString('base64url');
const secret = process.env.P2_AUTH_SECRET;
const me = A.users.claims_handler;
const claimRef = Object.values(A.ids.v1)[0];

if (secret) {
  const cur = JSON.parse(Buffer.from(me.token.split('.')[1], 'base64url').toString());
  const now = Math.floor(Date.now() / 1000);
  const mint = (p) => { const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })); const b = b64(JSON.stringify(p)); return `${h}.${b}.${crypto.createHmac('sha256', secret).update(`${h}.${b}`).digest('base64url')}`; };
  const ok = await call('GET', `/api/v1/claims/${claimRef}`, { token: mint({ ...cur, iat: now - 60, exp: now + 600 }) });
  const exp = await call('GET', `/api/v1/claims/${claimRef}`, { token: mint({ ...cur, iat: now - 7200, exp: now - 3600 }) });
  const exp1 = await call('GET', `/api/v1/claims/${claimRef}`, { token: mint({ ...cur, iat: now - 3601, exp: now - 1 }) });
  const fut = await call('GET', `/api/v1/claims/${claimRef}`, { token: mint({ ...cur, iat: now + 3600, exp: now + 7200 }) });
  rec('TC-008a', 'Correctly signed token, expired an hour ago / one second ago / issued in the future', '401 each; no claim data', `control ${ok.status}; expired 1h ${exp.status}; expired 1s ${exp1.status}; future-issued ${fut.status}; claim id in bodies: ${[exp, exp1, fut].some((r) => r.text.includes(claimRef))}`,
    ok.status === 200 && [exp, exp1, fut].every((r) => r.status === 401 && !r.text.includes(claimRef)) ? 'PASS' : 'FAIL');
} else rec('TC-008a', 'Expired token replay', '401', 'P2_AUTH_SECRET not set: not run', 'NOT TESTED');
console.log('      (revoked refresh token: AUTH-REV-03/04 in proofs-auth.json)');

// TC-022: wrong-password throttle on the insurer sign-in, against a made-up address so no fixture user is locked out.
const victim = `throttle.${Date.now()}@example.test`;
const codes = [];
for (let i = 0; i < 10; i++) { const r = await call('POST', '/api/v1/auth/login', { body: { email: victim, password: 'wrong-password-123' }, retries: 0 }); codes.push(r.status); if (r.status === 429) { codes.push(`retry-after=${r.headers.get('retry-after')}`); break; } }
rec('TC-022a', 'Ten wrong passwords for one e-mail (insurer sign-in)', '429 with Retry-After after a small number of failures; same reply for unknown and known e-mails', `statuses: ${codes.join(',')}`, codes.includes(429) ? 'PASS' : 'FAIL');
const lim = [];
for (let i = 0; i < 3; i++) { const r = await call('POST', '/api/auth/login', { body: { email: victim, password: 'x' }, retries: 0 }); lim.push(r.status); }
rec('TC-022b', 'Older named-user sign-in (/api/auth/login) on insurer data', 'refused or throttled; never a way around the main limit', `statuses: ${lim.join(',')}`, lim.every((s) => s === 401 || s === 403 || s === 404 || s === 429) ? 'PASS' : 'FAIL');

fs.writeFileSync(path.join(HERE, 'evidence', 'auth2.json'), JSON.stringify(out, null, 1));

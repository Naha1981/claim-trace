#!/usr/bin/env node
// After every deploy of an insurer server: one command that says whether the deployment is safe to
// use. Needs no secrets. With CHECK_EMAIL and CHECK_PASSWORD (a real user of that server) it also
// checks sign-in, a signed-in read and a token refresh.
//
//   node scripts/post-deploy-check.mjs https://claimtrace-insurer.onrender.com
//   CHECK_EMAIL=admin@insurer.example CHECK_PASSWORD='...' node scripts/post-deploy-check.mjs https://...
//
// Exit code 0 = every check passed. Anything else: do not hand the server to users. Each FAIL line
// says what is wrong; when a new release caused it, roll back (docs/ops/DEPLOY_ROLLBACK.md).
// CHECK_SIGNUP_OPEN=1 while an insurer's first admin is being set up (docs/ops/FIRST_ADMIN_SETUP.md).

const base = String(process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\/[^/]+$/.test(base)) { console.error('Usage: node scripts/post-deploy-check.mjs https://your-server'); process.exit(2); }
const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base);
const results = [];
const check = (name, pass, detail = '') => { results.push({ name, pass: Boolean(pass), detail }); };
const get = async (p, init = {}) => {
  const t0 = Date.now();
  const r = await fetch(base + p, { redirect: 'manual', ...init, headers: { origin: base, ...(init.headers ?? {}) } });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, headers: r.headers, text, json, ms: Date.now() - t0 };
};
const post = (p, body, headers = {}) => get(p, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...headers }, body: JSON.stringify(body) });

try {
  // 1. Up, on the database, in insurer mode.
  const health = await get('/api/health');
  check('health answers 200 within 3 s', health.status === 200 && health.ms < 3000, `${health.status} in ${health.ms} ms`);
  check('runs on PostgreSQL (not a local file database)', health.json?.db_mode === 'postgres', `db_mode=${health.json?.db_mode}`);
  check('sign-in is on', health.json?.login_on === true);
  // Evidence originals and investigations live on the data disk. Without a persistent disk they are
  // erased by the next deploy (found in the 16 Dec 2026 staging rehearsal). CHECK_ALLOW_SAME_MOUNT=1
  // is for a local rehearsal machine only, never for a real server.
  const ds = health.json?.data_storage;
  check('data folder is on a persistent disk (evidence originals survive deploys)', ds?.dir_set === true && (ds?.separate_mount === true || process.env.CHECK_ALLOW_SAME_MOUNT === '1'),
    ds ? `dir_set=${ds.dir_set} separate_mount=${ds.separate_mount}${!ds.separate_mount && process.env.CHECK_ALLOW_SAME_MOUNT === '1' ? ' (allowed: local rehearsal)' : ''}` : 'not reported (older build)');
  check('hosting region is stated (NAHASHIELD_REGION)', health.json?.residency_region && health.json.residency_region !== 'not-stated', `region=${health.json?.residency_region}`);

  // 2. Security headers on the app shell.
  const shell = await get('/');
  const csp = shell.headers.get('content-security-policy') ?? '';
  check('app shell loads', shell.status === 200 && /<div id="root"/.test(shell.text), String(shell.status));
  check("content security policy limits scripts to the app's own", /script-src 'self'/.test(csp) && /object-src 'none'/.test(csp) && /frame-ancestors/.test(csp));
  check('HSTS (browsers must always use HTTPS)', local || /max-age=\d{7,}/.test(shell.headers.get('strict-transport-security') ?? ''), local ? 'skipped on a local http address' : shell.headers.get('strict-transport-security') ?? 'missing');
  check('no x-powered-by header', !shell.headers.get('x-powered-by'));
  check('app shell is never cached', /no-store/.test(shell.headers.get('cache-control') ?? ''));
  const asset = /src="(\/assets\/[^"]+\.js)"/.exec(shell.text)?.[1];
  if (asset) {
    const a = await get(asset);
    check('compiled script loads, cached long-term', a.status === 200 && /immutable|max-age=\d{6,}/.test(a.headers.get('cache-control') ?? ''), `${asset} ${a.status} ${a.headers.get('cache-control')}`);
  } else check('compiled script is linked from the app shell', false);
  if (!local) {
    const plain = await fetch(base.replace(/^https:/, 'http:') + '/api/health', { redirect: 'manual' }).catch(() => null);
    check('plain http is redirected to https', !plain || [301, 302, 307, 308].includes(plain.status), plain ? String(plain.status) : 'http port closed');
  }

  // 3. Nothing readable without signing in; sign-up closed without the setup code.
  for (const p of ['/api/state', '/api/v1/claims', '/api/network/leads', '/api/intake/log']) {
    const r = await get(p);
    check(`${p} refuses without sign-in`, r.status === 401 || r.status === 403, String(r.status));
  }
  const su = await post('/api/v1/auth/signup', { email: `post-deploy-${Date.now()}@example.invalid`, password: 'not-a-real-account-1', tenant_name: 'Post-deploy check' });
  check('sign-up refused without the setup code', su.status === 403 && /SIGNUP_CLOSED|SETUP_CODE_WRONG/.test(su.text), `${su.status} ${su.json?.error?.code ?? ''}`);
  // Is a setup code set at all? A wrong code answers SIGNUP_CLOSED when none is set, SETUP_CODE_WRONG
  // when one is. Sign-up should be closed except while an insurer's first admin is being set up, and a
  // Render rollback restores the target deploy's environment, which can bring an old code back
  // (render.com/docs/rollbacks). CHECK_SIGNUP_OPEN=1 while deliberately onboarding.
  const wrong = await post('/api/v1/auth/signup', { email: `post-deploy-${Date.now()}-w@example.invalid`, password: 'not-a-real-account-1', tenant_name: 'Post-deploy check', setup_code: `wrong-${crypto.randomUUID()}` });
  const open = /SETUP_CODE_WRONG/.test(wrong.text);
  check('sign-up is closed (no setup code set), unless onboarding (CHECK_SIGNUP_OPEN=1)', wrong.status === 403 && (!open || process.env.CHECK_SIGNUP_OPEN === '1'),
    `${wrong.status} ${open ? 'a setup code is set: delete CLAIMTRACE_SIGNUP_CODE once the first admin is in' : 'closed'}`);
  const bad = await post('/api/v1/auth/login', { email: 'nobody@example.invalid', password: 'wrong password 1' });
  check('wrong password refused', bad.status === 401, String(bad.status));
  const nf = await get('/api/no-such-route');
  check('unknown API address answers JSON (401 signed out, so routes are not revealed; or 404)', [401, 404].includes(nf.status) && nf.json !== null, String(nf.status));

  // 4. Optional: a real user.
  if (process.env.CHECK_EMAIL && process.env.CHECK_PASSWORD) {
    const li = await post('/api/v1/auth/login', { email: process.env.CHECK_EMAIL, password: process.env.CHECK_PASSWORD });
    const tok = li.json?.access_token;
    check('sign-in works', li.status === 200 && Boolean(tok), String(li.status));
    if (tok) {
      const st = await get('/api/state', { headers: { authorization: `Bearer ${tok}` } });
      check('signed-in claim queue loads within 3 s', st.status === 200 && st.ms < 3000, `${st.status} in ${st.ms} ms, ${(st.json?.claims_preview ?? []).length} claims`);
      const rf = await post('/api/v1/auth/refresh', { refresh_token: li.json.refresh_token });
      check('session renewal works', rf.status === 200 && Boolean(rf.json?.access_token), String(rf.status));
    }
  } else check('signed-in checks (set CHECK_EMAIL and CHECK_PASSWORD to run them)', true, 'skipped');
} catch (e) {
  check('server reachable', false, String(e?.message ?? e));
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} passed. ${failed.length ? 'DO NOT hand this deployment to users. Fix each FAIL line; if the new release caused it, roll back (docs/ops/DEPLOY_ROLLBACK.md).' : 'Deployment checks passed.'}`);
if (process.env.CHECK_JSON) console.log(JSON.stringify({ base, results }, null, 1));
process.exit(failed.length ? 1 : 0);

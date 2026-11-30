import React from 'react';
import '../manager.css';
import { pushLedgerAlert } from '../lib/engine/ledgerAlerts';
import * as T from '../lib/engine/tenantAccess';

export function TenantLab() {
  const [email, setEmail] = React.useState('sipho@sample-insurer-a.test');
  const [pw, setPw] = React.useState('');
  const [fails, setFails] = React.useState(0);
  const [pending, setPending] = React.useState<T.SampleUser | null>(null);
  const [user, setUser] = React.useState<T.SampleUser | null>(null);
  const [code, setCode] = React.useState('');
  const [msg, setMsg] = React.useState('');
  const [audit, setAudit] = React.useState<T.Audit[]>([]);
  const [now, setNow] = React.useState(Date.now());
  const [sample, setSample] = React.useState('......');
  const [claimId, setClaimId] = React.useState('B-CLM-101');
  const log = (who: string, action: string, result: T.Audit['result']) => setAudit(a => [{ at: new Date().toISOString().slice(11, 19), who, action, result }, ...a].slice(0, 30));
  React.useEffect(() => { const u = T.getSession(); if (u) setUser(u); }, []);
  React.useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  React.useEffect(() => { T.totp(T.MFA_SECRET, now).then(setSample); }, [Math.floor(now / 30000)]);
  async function submitPw(e: React.FormEvent) {
    e.preventDefault(); const r = T.login(email, pw, fails); setMsg(r.reason);
    if (fails >= 3) return;
    if (!r.ok) { setFails(f => f + 1); log(email, 'password sign-in', 'failed'); return; }
    setPending(r.user!); log(email, 'password accepted', 'ok');
  }
  async function submitCode(e: React.FormEvent) {
    e.preventDefault(); if (!pending) return;
    const res = await fetch('/api/sample-tenant/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: pending.email, password: pw, code: code.trim() }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.token) { setUser(pending); T.setSession(pending); T.setToken(j.token); setPending(null); setMsg(''); log(pending.email, 'MFA code accepted, signed in (server session)', 'ok'); }
    else { setMsg(j.error || 'Wrong or expired code'); log(pending.email, 'MFA code', 'failed'); }
  }
  function act(p: T.Perm, label: string) {
    if (!user) return; const ok = T.can(user, p);
    log(user.email, label, ok ? 'allowed' : 'denied'); if (ok && p === 'freeze_month') pushLedgerAlert(`${label} by ${user.email}`); setMsg(ok ? `${label}: allowed for ${user.role}` : `${label}: denied, role ${user.role} does not have ${p}`);
  }
  async function expireDemo() { const r = await fetch('/api/sample-tenant/session/expire-demo', { method: 'POST', headers: { Authorization: `Bearer ${T.getToken()}` } }); if (r.ok) { T.setToken((await r.json()).token); setMsg('Session expired on the server (demo). Check it to see what the server says.'); } }
  async function checkSession() { const r = await fetch('/api/sample-tenant/ledger', { headers: { Authorization: `Bearer ${T.getToken()}` } }); if (r.status === 401) { setUser(null); T.setSession(null); T.setToken(null); setMsg('Session expired. Sign in again with your password and code.'); } else setMsg('Session is valid.'); }
  function tryOpen() { if (!user) return; const r = T.openClaim(user, claimId.trim()); log(user.email, `open ${claimId}`, r.ok ? 'allowed' : 'denied'); setMsg(r.reason); }
  const secs = 30 - Math.floor((now / 1000) % 30);
  return <div className="mw-page" data-testid="tenant-lab">
    <h1>Sample tenant sign-in</h1>
    <p className="mw-grey">Fictional accounts on a sample tenant. Password sign-in, a 6-digit authenticator code (real time-based code, RFC 6238), roles that block actions, and tenant separation. No real people or data.</p>
    {!user && <section className="mw-panel">
      <h2>Sample accounts</h2>
      <table className="mw-table"><thead><tr><th>Email</th><th>Role</th><th>Tenant</th></tr></thead><tbody>{T.USERS.map(u => <tr key={u.email}><td><button type="button" className="mw-btn" onClick={() => setEmail(u.email)}>{u.email}</button></td><td>{u.role}</td><td>{u.tenant}</td></tr>)}</tbody></table>
      <p>Sample password for all: <code data-testid="sample-password">{T.SAMPLE_PASSWORD}</code>. Sample authenticator secret: <code>{T.MFA_SECRET}</code>. Current code <b data-testid="sample-code">{sample}</b> (changes in {secs}s). In a real tenant the code comes from the user's own authenticator app.</p>
      {!pending && <form onSubmit={submitPw}><label>Email <input aria-label="Email" value={email} onChange={e => setEmail(e.target.value)} /></label> <label>Password <input aria-label="Password" type="password" value={pw} onChange={e => setPw(e.target.value)} /></label> <button className="mw-btn" type="submit">Sign in</button></form>}
      {pending && <form id="mfa-form" onSubmit={submitCode}><label>6-digit code <input aria-label="Authenticator code" inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} /></label> <button className="mw-btn" type="submit">Verify code</button> <button className="mw-btn ghost" type="button" onClick={() => { setCode('000000'); setTimeout(() => (document.getElementById('mfa-form') as HTMLFormElement | null)?.requestSubmit(), 0); }}>Try a wrong code (sample)</button></form>}
    </section>}
    {user && <section className="mw-panel" data-testid="signed-in">
      <h2>Signed in: {user.name}</h2>
      <p>Tenant <b>{user.tenant}</b> · role <b>{user.role}</b> · allowed: {T.ROLE_PERMS[user.role].join(', ')}</p>
      <p><button className="mw-btn" onClick={() => act('add_note', 'Add claim note')}>Add claim note</button> <button className="mw-btn" onClick={() => act('approve_savings', 'Approve savings')}>Approve savings</button> <button className="mw-btn" onClick={() => act('freeze_month', 'Freeze month')}>Freeze month</button> <button className="mw-btn" onClick={() => act('manage_users', 'Manage users')}>Manage users</button></p>
      <h3>Claims in tenant {user.tenant}</h3>
      <ul>{T.TENANT_CLAIMS[user.tenant].map(c => <li key={c.id}>{c.id}: {c.note}</li>)}</ul>
      <p><label>Try to open claim <input aria-label="Claim id" value={claimId} onChange={e => setClaimId(e.target.value)} /></label> <button className="mw-btn" onClick={tryOpen}>Open claim</button> <span className="mw-grey">(B-CLM-101 belongs to tenant B)</span></p>
      <p><button className="mw-btn" onClick={() => void expireDemo()}>Expire my session now (demo)</button> <button className="mw-btn" onClick={() => void checkSession()}>Check my session</button></p>
      <button className="mw-btn" onClick={() => { log(user.email, 'sign out (this sample page only)', 'ok'); setUser(null); T.setSession(null); T.setToken(null); setPw(''); setCode(''); }}>Switch sample account</button>
    </section>}
    <p role="status" data-testid="tenant-msg">{msg}</p>
    <section className="mw-panel" data-testid="journey"><h2>End-to-end journey (sample data)</h2>
      <p className="mw-grey">Each step is a real page on this site. Sign-in is a sample sign-in. Real insurer data needs owner agreement first. Every step that changes state writes a line in the audit trail below.</p>
      <ol>
        <li>Sign up and sign in: {user ? <b>done as {user.email}</b> : 'use a sample account above (with MFA)'}.</li>
        <li><a href="/intake">Upload a claims file</a> (CSV, Excel, PDF or scan), or use the sample file button.</li>
        <li><a href="/leakage">Run the leakage and duplicate scan</a>, then <a href="/case-desk">open the case desk</a> to assign, note, hold or escalate.</li>
        <li><a href="/value-board">Approve and sign off savings</a> (two different people), then match recovered cash to a bank reference.</li>
        <li><a href="/value-board">Generate the board PDF and Finance statement</a>.</li>
        <li>Come back here to read the audit trail: each step above is listed with who did it.</li>
      </ol>
    </section>
    <section className="mw-panel"><h2>Audit trail</h2>
      {(!user || T.can(user, 'view_audit')) ? <table className="mw-table" data-testid="audit"><thead><tr><th>Time</th><th>Who</th><th>Action</th><th>Result</th></tr></thead><tbody>{audit.map((a, i) => <tr key={i}><td>{a.at}</td><td>{a.who}</td><td>{a.action}</td><td>{a.result}</td></tr>)}</tbody></table> : <p>Denied: role {user.role} cannot view the audit trail.</p>}
    </section>
  </div>;
}

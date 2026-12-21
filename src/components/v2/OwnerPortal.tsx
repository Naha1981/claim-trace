// UX v2 owner portal (dark). The platform owner's view of every organisation on ClaimTrace: counts,
// dates and account health only, never claim contents (POPIA). The server decides who is the owner on
// every request (GET /api/admin/owner/me and /overview); this screen only shows its answer.
import React from 'react';
import { Building2, RefreshCw, Search, ShieldAlert, ShieldCheck, Users, FileStack } from 'lucide-react';
import { authHeader, storedAuth } from '../../lib/auth/clientAuth';
import { ownerRows, type OwnerOverview } from './ownerModel';
import { whenZa } from './sectionModel';

type State = 'loading' | 'signin' | 'denied' | 'error' | 'ok';

export function OwnerPortal() {
  const [data, setData] = React.useState<OwnerOverview | null>(null);
  const [state, setState] = React.useState<State>('loading');
  const [q, setQ] = React.useState('');
  const [sort, setSort] = React.useState<'active' | 'name' | 'claims'>('active');
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    if (!storedAuth()) { setState('signin'); return; }
    setState((s) => (s === 'ok' ? 'ok' : 'loading'));
    (async () => {
      try {
        const me = await fetch('/api/admin/owner/me', { headers: authHeader(), cache: 'no-store' });
        if (!live) return;
        if (me.status === 401) return setState('signin');
        if (!me.ok) return setState('error');
        if ((await me.json() as { owner?: boolean }).owner !== true) return setState('denied');
        const r = await fetch('/api/admin/owner/overview', { headers: authHeader(), cache: 'no-store' });
        if (!live) return;
        if (r.status === 401) return setState('signin');
        if (r.status === 403) return setState('denied');
        if (!r.ok) return setState('error');
        setData(await r.json() as OwnerOverview); setState('ok');
      } catch { if (live) setState('error'); }
    })();
    return () => { live = false; };
  }, [tick]);

  const rows = React.useMemo(() => (data ? ownerRows(data, q, sort) : []), [data, q, sort]);
  const health = React.useMemo(() => {
    const users = data?.organisations.flatMap((o) => o.users) ?? [];
    return {
      disabled: users.filter((u) => u.status !== 'active').length,
      awaiting: users.filter((u) => u.awaiting_second_admin).length,
      noMfa: users.filter((u) => u.status === 'active' && u.mfa_enabled === false).length,
    };
  }, [data]);

  return (
    <div className="v2-owner" data-testid="v2-owner">
      <div className="v2-owner-head">
        <div>
          <p className="v2-owner-eyebrow">Platform owner</p>
          <h1>Owner portal</h1>
          <p className="v2-owner-sub">Every organisation on ClaimTrace, with its people and how many claims it has loaded. Counts and dates only; insurer claim contents never appear here.</p>
        </div>
        {state === 'ok' && <button type="button" className="v2-owner-btn" onClick={() => setTick((t) => t + 1)} data-testid="v2-owner-refresh"><RefreshCw size={16} aria-hidden="true" /> Refresh</button>}
      </div>

      {state === 'loading' && <p className="v2-owner-msg" role="status">Loading the platform overview…</p>}
      {state === 'signin' && (
        <section className="v2-owner-panel v2-owner-msg" data-testid="v2-owner-signin">
          <h2>Owner sign-in required</h2>
          <p>Only the platform owner can open this page. Sign in with the owner account.</p>
          <a className="v2-owner-btn is-primary" href="/login">Sign in</a>
        </section>
      )}
      {state === 'denied' && <section className="v2-owner-panel v2-owner-msg" role="alert" data-testid="v2-owner-denied"><h2>Not available for this account</h2><p>This page is only for the platform owner. Nothing about other organisations has been shown.</p></section>}
      {state === 'error' && <section className="v2-owner-panel v2-owner-msg" role="alert"><h2>Could not load the overview</h2><p>The server did not answer. Nothing was changed.</p><button type="button" className="v2-owner-btn" onClick={() => setTick((t) => t + 1)}>Try again</button></section>}

      {state === 'ok' && data && (
        <>
          <div className="v2-owner-kpis">
            <OwnerKpi icon={<Building2 size={20} aria-hidden="true" />} label="Organisations" value={data.totals.organisations} testid="v2-owner-orgs" />
            <OwnerKpi icon={<Users size={20} aria-hidden="true" />} label="People" value={data.totals.users} testid="v2-owner-users" />
            <OwnerKpi icon={<FileStack size={20} aria-hidden="true" />} label="Claims loaded" value={data.totals.claims_loaded} testid="v2-owner-claims" />
            <OwnerKpi icon={health.awaiting || health.disabled ? <ShieldAlert size={20} aria-hidden="true" /> : <ShieldCheck size={20} aria-hidden="true" />} label="Waiting for a second admin" value={health.awaiting} note={`${health.disabled} switched off · ${health.noMfa} without two-step sign-in`} testid="v2-owner-health" />
          </div>

          <section className="v2-owner-panel" aria-labelledby="v2-owner-orgs-h">
            <div className="v2-owner-tools">
              <h2 id="v2-owner-orgs-h">Organisations</h2>
              <label className="v2-owner-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Find an organisation or person</span>
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an organisation or person" data-testid="v2-owner-search" />
              </label>
              <label className="v2-owner-sort">Sort by
                <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} data-testid="v2-owner-sort">
                  <option value="active">Last active</option>
                  <option value="name">Name</option>
                  <option value="claims">Claims loaded</option>
                </select>
              </label>
            </div>
            {rows.length === 0 ? <p className="v2-owner-msg">{q ? 'No organisation or person matches that search.' : 'No organisations have signed up yet.'}</p> : (
              <div className="v2-owner-table-wrap">
                <table className="v2-owner-table">
                  <thead><tr><th scope="col">Organisation</th><th scope="col">People</th><th scope="col">Signed up</th><th scope="col">Last active</th><th scope="col" className="is-num">Claims loaded</th></tr></thead>
                  <tbody>
                    {rows.map((o) => (
                      <tr key={o.tenant_id} data-testid={`v2-owner-org-${o.tenant_id}`}>
                        <td><strong>{o.name}</strong><small>{o.tenant_id}</small></td>
                        <td>
                          <ul className="v2-owner-people">
                            {o.users.map((u) => (
                              <li key={u.email}>
                                <span className="v2-owner-email">{u.email}</span>
                                <span className="v2-owner-role">{u.role.replace(/_/g, ' ')}</span>
                                {u.status !== 'active' && <span className="v2-owner-chip is-off">Switched off</span>}
                                {u.awaiting_second_admin && <span className="v2-owner-chip is-wait">Waiting for second admin</span>}
                              </li>
                            ))}
                          </ul>
                        </td>
                        <td>{whenZa(o.signed_up_at)}</td>
                        <td>{whenZa(o.last_active_at)}</td>
                        <td className="is-num">{o.claims_loaded}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p className="v2-owner-foot">{data.note} Updated {whenZa(data.generated_at)}.</p>
        </>
      )}
    </div>
  );
}

function OwnerKpi({ icon, label, value, note, testid }: { icon: React.ReactNode; label: string; value: number; note?: string; testid: string }) {
  return (
    <div className="v2-owner-kpi" data-testid={testid}>
      <span className="v2-owner-kpi-label">{icon}{label}</span>
      <strong>{value}</strong>
      {note ? <small>{note}</small> : null}
    </div>
  );
}

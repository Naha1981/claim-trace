// Platform owner page. Counts and dates only, never claim contents (POPIA).
// The server decides who may see it: only the account whose email is set as
// the platform owner gets data; everyone else gets a plain "not for you".

import React from 'react';
import { authHeader, storedAuth } from '../lib/auth/clientAuth';
import { Building2 } from 'lucide-react';
import { EmptyState } from './EmptyState';
import { useUiVersion } from './v2/flag';
import { OwnerPortal } from './v2/OwnerPortal';

interface OrgRow {
  tenant_id: string; name: string; signed_up_at: string; last_active_at: string | null; claims_loaded: number;
  users: Array<{ email: string; role: string; status: string; created_at: string; last_active_at: string | null }>;
}
interface Overview { generated_at: string; totals: { organisations: number; users: number; claims_loaded: number }; organisations: OrgRow[]; note: string }

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never');

export function OwnerPage() {
  // UX v2 (switch UI_V2): the dark owner portal. The old page stays as it was when the switch is off.
  return useUiVersion() === 'v2' ? <OwnerPortal /> : <OwnerPageV1 />;
}

function OwnerPageV1() {
  const [data, setData] = React.useState<Overview | null>(null);
  const [state, setState] = React.useState<'loading' | 'signin' | 'denied' | 'error' | 'ok'>('loading');
  React.useEffect(() => {
    if (!storedAuth()) { setState('signin'); return; }
    fetch('/api/admin/owner/me', { headers: authHeader(), cache: 'no-store' }).then(async (me) => {
      if (me.status === 401) return setState('signin');
      if (!me.ok) return setState('error');
      if ((await me.json() as { owner?: boolean }).owner !== true) return setState('denied');
      const r = await fetch('/api/admin/owner/overview', { headers: authHeader(), cache: 'no-store' });
      if (r.status === 401) return setState('signin');
      if (r.status === 403) return setState('denied');
      if (!r.ok) return setState('error');
      setData(await r.json()); setState('ok');
    }).catch(() => setState('error'));
  }, []);

  return (
    <div className="max-w-4xl mx-auto space-y-4 p-4" style={{ color: '#1e293b' }}>
      <h1 className="text-2xl font-bold">Platform owner</h1>
      {state === 'loading' && <p>Loading.</p>}
      {state === 'signin' && <EmptyState icon={Building2} title="Owner sign-in required" body="Organisations, users and loaded claims across the platform. Only the platform owner can open this page." action={<a className="ct-btn-primary" href="/login">Sign in</a>} />}
      {state === 'denied' && <p role="alert">This page is only for the platform owner.</p>}
      {state === 'error' && <p role="alert">Could not load. Try again.</p>}
      {state === 'ok' && data && (
        <>
          <div className="grid grid-cols-3 gap-3">
            {([['Organisations', data.totals.organisations], ['Users', data.totals.users], ['Claims loaded', data.totals.claims_loaded]] as const).map(([l, v]) => (
              <div key={l} className="rounded-xl border border-slate-200 bg-white ns-light-surface p-4">
                <div className="text-xs text-slate-600">{l}</div><div className="text-3xl font-bold">{v}</div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white ns-light-surface">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-600"><th className="p-3">Organisation</th><th className="p-3">Users</th><th className="p-3">Signed up</th><th className="p-3">Last active</th><th className="p-3 text-right">Claims loaded</th></tr></thead>
              <tbody>
                {data.organisations.map((o) => (
                  <tr key={o.tenant_id} className="border-t border-slate-100 align-top">
                    <td className="p-3 font-semibold">{o.name}</td>
                    <td className="p-3">{o.users.map((u) => <div key={u.email}>{u.email} <span className="text-xs text-slate-500">({u.role})</span></div>)}</td>
                    <td className="p-3">{when(o.signed_up_at)}</td>
                    <td className="p-3">{when(o.last_active_at)}</td>
                    <td className="p-3 text-right">{o.claims_loaded}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-600">{data.note}</p>
        </>
      )}
    </div>
  );
}

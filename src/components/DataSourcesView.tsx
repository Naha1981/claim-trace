import React from 'react';
import type { RoleId } from '../lib/engine/types';
import { apiFetch } from '../utils/format';
import { useDataMode } from '../lib/uiSettings';
import { storedAuth } from '../lib/auth/clientAuth';
import { ADAPTERS, adapterStatus, type Connection } from '../lib/integrations/catalogue';

/** Read-only inventory. Checks and mode switches do not belong in Settings. */
export function DataSourcesView({ activeRole }: { activeRole: RoleId }) {
  const mode = useDataMode();
  const session = storedAuth();
  const token = session?.token;
  const demo = mode === 'synthetic' && (!session || session.userId.startsWith('usr_sample_'));
  const [sources, setSources] = React.useState<Connection[]>([]);
  const [unavailable, setUnavailable] = React.useState(false);
  React.useEffect(() => {
    let current = true;
    setSources([]); setUnavailable(false);
    // A visitor has no provider session. The static inventory still shows all adapters.
    if (token) void apiFetch<{ sources: Connection[] }>('/api/providers/status', activeRole)
      .then((hub) => { if (current) setSources(hub.sources); })
      .catch(() => { if (current) setUnavailable(true); });
    return () => { current = false; };
  }, [activeRole, token]);
  return <div className="v2-page">
    {session?.role === 'head_of_forensics' ? <p>Settings · Read-only Integrations status</p> : <a href="/settings" className="ct-link">Settings</a>}
    <h1>Integrations</h1>
    <p role="note">{demo ? 'Demo Preview — sample entries are not live connections.' : 'Only connected providers can return answers. Verify unconnected sources manually.'}</p>
    {unavailable && <p role="status">Connection status could not be confirmed. Verify sources manually and try again later.</p>}
    <table className="v2-table" aria-label="Integration adapters">
      <thead><tr>{['Source', 'What it answers', 'State', 'Provider'].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
      {[false, true].map((additional) => <tbody key={String(additional)}>
        {additional && <tr><th colSpan={4} scope="rowgroup">Additional adapters</th></tr>}
        {ADAPTERS.filter((a) => Boolean(a.additional) === additional).map((a) => {
          const status = adapterStatus(a, demo, sources);
          return <tr key={a.name}><th scope="row">{a.name}</th><td>{a.answers}</td><td>{status.state}</td><td>{status.provider}</td></tr>;
        })}
      </tbody>)}
    </table>
  </div>;
}

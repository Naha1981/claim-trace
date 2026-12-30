import React from 'react';
import './intake.css';
import { authHeader, storedAuth } from '../../lib/auth/clientAuth';
import { decodeCsvBytes, isCsvName } from '../../lib/intake/readUpload';
import { friendlyMessage } from '../../lib/friendlyError';
import { intakeSaveMessage, type StoreFileResult } from '../../lib/intake/intakeSaveMessage';

// Adding claims to the signed-in insurer's own queue: one button after a file is analysed,
// one line per row with a plain reason, the column mapping, and a form to type in one claim.
// The server takes the organisation and role from the sign-in; nothing here chooses them.

export const QUEUE_ROLES = ['investigator', 'senior_investigator', 'claims_manager', 'head_of_recoveries', 'insurer_admin'];
export const MAX_ROWS_TEXT = '2,000';

export type RowLine = { row: number | null; claim_ref: string; status: 'saved' | 'skipped'; reason: string };
export type QueueResult = StoreFileResult & {
  rows?: RowLine[];
  columns_mapped?: Array<{ from: string; to: string }>;
  columns_ignored?: string[];
  file_name?: string;
  /** SA-ID capture leads from the file's own columns (check digit, birth date, gender). Never a live DHA lookup. */
  data_leads?: Array<{ id: string; rule: string; status: string; detail: string; innocent: string; next_step: string }>;
  /** Maker-checker aggregation over approved_by/assessor_id (AB1). Segregated for Internal Audit review. */
  assessor_leads?: Array<{ id: string; rule: string; status: string; detail: string; innocent: string; next_step: string }>;
  consent_policies_stored?: number;
  /** Policies whose rows disagreed on consent facts: no policy created, sent for human review. */
  consent_conflicts?: Array<{ policy_id: string; claim_refs: string[]; fields: string[]; existing?: Record<string, unknown>; incoming?: Record<string, unknown> }>;
  consent_policies_updated?: number;
  consent_fields_filled?: Array<{ policy_id: string; fields: string[] }>;
};

/** Plain message from a failed response: the server's own sentence when it has one. */
async function failure(res: Response): Promise<Error> {
  const body = await res.json().catch(() => ({})) as { error?: unknown };
  const own = typeof body.error === 'string' && body.error.length <= 400 ? body.error : '';
  return new Error(res.status === 401 ? 'Sign in to add claims to your queue.' : own || friendlyMessage(res.status, body));
}

export async function sendFileToQueue(name: string, bytes: Uint8Array): Promise<QueueResult> {
  const csv = isCsvName(name);
  const res = await fetch('/api/intake/store-file', {
    method: 'POST',
    headers: { 'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/octet-stream', 'X-File-Name': encodeURIComponent(name), ...authHeader() },
    body: (csv ? decodeCsvBytes(bytes) : bytes) as BodyInit,
  });
  if (!res.ok) throw await failure(res);
  return res.json();
}

export function signedInRole(): string | null {
  return storedAuth()?.role ?? null;
}

export function RowResults({ result }: { result: QueueResult }) {
  const rows = result.rows ?? [];
  const skipped = rows.filter((r) => r.status === 'skipped').length;
  return (
    <div data-testid="queue-results">
      <p role="status" className={skipped ? 'iq-note is-warn' : 'iq-note is-good'} data-testid="queue-summary">
        <b>{result.stored}</b> claim{result.stored === 1 ? '' : 's'} added to your queue{skipped ? <>, <b>{skipped}</b> row{skipped === 1 ? '' : 's'} not added (reasons below)</> : ''}.
      </p>
      {(result.data_leads?.length ?? 0) > 0 && (
        <ul className="network-links" data-testid="import-data-leads">
          {result.data_leads!.map((l) => (
            <li key={`${l.id}-${l.detail}`}>
              <b>{l.status === 'lead' ? 'Check the capture' : 'Checked'}:</b> {l.detail} <span className="network-muted">{l.innocent} {l.next_step}</span>
            </li>
          ))}
        </ul>
      )}
      {(result.assessor_leads?.length ?? 0) > 0 && (
        <ul className="network-links" data-testid="import-assessor-leads">
          {result.assessor_leads!.map((l) => (
            <li key={`${l.id}-${l.detail}`}>
              <b>{l.status === 'lead' ? 'Maker-checker lead' : 'Maker-checker'}:</b> {l.detail} <span className="network-muted">{l.innocent} {l.next_step}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="iq-table" data-testid="queue-rows">
            <caption>Every row of {result.file_name ?? 'the file'}</caption>
            <thead><tr><th>Row</th><th>Claim ref</th><th>Result</th><th>Reason</th></tr></thead>
            <tbody>
              {rows.slice(0, 500).map((r, i) => (
                <tr key={i} data-testid={`queue-row-${r.status}`}>
                  <td>{r.row ?? '-'}</td><td>{r.claim_ref || '(none)'}</td>
                  <td><span className={r.status === 'saved' ? 'iq-pill is-good' : 'iq-pill is-bad'}>{r.status === 'saved' ? 'Added' : 'Not added'}</span></td>
                  <td>{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 500 && <p className="network-muted">Showing the first 500 of {rows.length} rows. {skipped} rows were not added in total.</p>}
        </div>
      )}
      {result.columns_mapped && <ColumnMapping mapped={result.columns_mapped} ignored={result.columns_ignored ?? []} />}
    </div>
  );
}

export function ColumnMapping({ mapped, ignored }: { mapped: Array<{ from: string; to: string }>; ignored: string[] }) {
  return (
    <details className="network-info" data-testid="queue-mapping" open>
      <summary>How your columns were read</summary>
      <ul className="network-links">
        {mapped.map((m) => <li key={m.from}><code>{m.from}</code> → {m.to.replace(/_/g, ' ')}</li>)}
      </ul>
      {ignored.length > 0 && <p className="network-muted">Not used: {ignored.map((c) => `"${c}"`).join(', ')}. Rename a column if it should have been read.</p>}
    </details>
  );
}

export async function sendPullToQueue(profileId: string, baseUrl: string): Promise<QueueResult> {
  // Only which connector and its address go to the server; it reads the connector again and saves what it returns.
  const res = await fetch('/api/intake/store-pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify({ profile_id: profileId, base_url: baseUrl }),
  });
  if (!res.ok) throw await failure(res);
  return res.json();
}

/** The button under an analysed file. Shown for every visitor, with the reason when they cannot use it. */
export function AddFileToQueue({ fileName, bytes, claims, loginOn, onAdded, onNavigate }: { fileName: string; bytes: Uint8Array; claims: number; loginOn: boolean | null; onAdded?: () => void; onNavigate?: (route: string) => void }) {
  return <QueueSection testId="add-to-queue" sourceName={fileName} claims={claims} loginOn={loginOn} noun="upload" send={() => sendFileToQueue(fileName, bytes)} onAdded={onAdded} onNavigate={onNavigate} />;
}

/**
 * The same button under a connector pull. On an organisation working on its own data, claims from a
 * built-in test feed are made up, so they are never offered for the queue (the server refuses them too).
 */
export function AddPullToQueue({ profileId, baseUrl, sourceName, claims, sample, insurerData, loginOn, onAdded, onNavigate }: { profileId: string; baseUrl: string; sourceName: string; claims: number; sample: boolean; insurerData: boolean; loginOn: boolean | null; onAdded?: () => void; onNavigate?: (route: string) => void }) {
  if (sample && insurerData) {
    return (
      <section className="network-box" data-testid="add-pull-to-queue">
        <h3>Add to my claims queue</h3>
        <p role="status" className="iq-note is-warn" data-testid="pull-test-feed-note">These are made-up claims from the built-in test feed, so they are not added to your organisation's queue. Point the connector at your own system to add real claims.</p>
      </section>
    );
  }
  return <QueueSection testId="add-pull-to-queue" sourceName={sourceName} claims={claims} loginOn={loginOn} noun="pull" send={() => sendPullToQueue(profileId, baseUrl)} onAdded={onAdded} onNavigate={onNavigate} />;
}

function QueueSection({ testId, sourceName, claims, loginOn, noun, send, onAdded, onNavigate }: { testId: string; sourceName: string; claims: number; loginOn: boolean | null; noun: 'upload' | 'pull'; send: () => Promise<QueueResult>; onAdded?: () => void; onNavigate?: (route: string) => void }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [result, setResult] = React.useState<QueueResult | null>(null);
  const role = signedInRole();
  const add = async () => {
    setBusy(true); setError('');
    try { const r = await send(); setResult({ ...r, file_name: r.file_name ?? sourceName }); if (r.stored > 0) window.dispatchEvent(new Event('claims-added')); onAdded?.(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const msg = result ? intakeSaveMessage(result) : null;
  return (
    <section className="network-box" data-testid={testId}>
      <h3>Add to my claims queue</h3>
      {!role
        ? <p role="alert" className="iq-note is-warn">Sign in to add these claims to your queue. {onNavigate && <button type="button" className="ct-link-btn" onClick={() => onNavigate('/login')}>Sign in</button>}</p>
        : !QUEUE_ROLES.includes(role)
          ? <p role="alert" className="iq-note is-warn">Your role ({role.replace(/_/g, ' ')}) cannot add claims. An administrator, claims manager or investigator can.</p>
          : loginOn === false
            ? <p role="alert" className="iq-note is-warn">Sign-in is switched off on this server, so claims cannot be stored here.</p>
            : !result && <p><button type="button" className="network-cta" disabled={busy} onClick={() => void add()} data-testid="add-to-queue-btn">{busy ? 'Adding...' : `Add these ${claims} claim${claims === 1 ? '' : 's'} to my queue`}</button></p>}
      <p className="network-muted">One {noun} can add up to {MAX_ROWS_TEXT} claims. A claim already in your queue is not added twice. {noun === 'pull' ? 'ClaimTrace reads the connector again when you press the button, so it adds what the connector holds at that moment. ' : ''}{noun === 'pull' ? 'Pulled' : 'Uploaded'} claims never count in savings figures until a person records an outcome.</p>
      {error && <p role="alert" className="iq-note is-bad" data-testid="add-to-queue-error">{error}</p>}
      {result && <RowResults result={result} />}
      {msg?.warning && <p role="alert" className={`iq-note ${result?.intake_failed ? 'is-bad' : 'is-warn'}`} data-testid="queue-warning">{msg.warning}</p>}
      {result && result.stored > 0 && onNavigate && <p><button type="button" className="network-cta" onClick={() => onNavigate('/claims')} data-testid="open-queue">Open my claims queue</button>{msg?.snapshotLink && <> <button type="button" className="ct-link-btn" onClick={() => onNavigate('/intake-snapshot')}>See the intake snapshot</button></>}</p>}
    </section>
  );
}

/** Type in one claim. Same checks and the same storage as a file row. */
export function AddClaimForm({ onNavigate }: { onNavigate?: (route: string) => void }) {
  const [f, setF] = React.useState({ claim_ref: '', policy_ref: '', amount_zar: '', claim_date: '', funeral_parlour: '' });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [done, setDone] = React.useState('');
  const role = signedInRole();
  if (!role || !QUEUE_ROLES.includes(role)) return null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(''); setDone('');
    try {
      const res = await fetch('/api/intake/add-claim', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify(f) });
      if (!res.ok) throw await failure(res);
      const j = await res.json() as { claim_ref: string };
      setDone(`${j.claim_ref} is in your queue.`);
      window.dispatchEvent(new Event('claims-added'));
      setF({ claim_ref: '', policy_ref: '', amount_zar: '', claim_date: '', funeral_parlour: '' });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const input = (k: keyof typeof f, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label>{label}<input aria-label={label} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} /></label>
  );
  return (
    <section className="network-box" data-testid="add-claim">
      <h3>Add a claim</h3>
      <p className="network-muted">Type in one claim. It goes through the same checks as a file row and lands in your claims queue.</p>
      <form onSubmit={(e) => void submit(e)}>
        <div className="network-controls">
          {input('claim_ref', 'Claim number', { required: true, maxLength: 64, placeholder: 'QA-CLM-001' })}
          {input('amount_zar', 'Amount (rand)', { required: true, maxLength: 30, placeholder: '45000' })}
          {input('policy_ref', 'Policy number', { maxLength: 80 })}
          {input('claim_date', 'Claim date', { type: 'date' })}
          {input('funeral_parlour', 'Funeral parlour', { maxLength: 120 })}
        </div>
        <p><button type="submit" className="network-cta" disabled={busy} data-testid="add-claim-btn">{busy ? 'Adding...' : 'Add claim'}</button></p>
      </form>
      {error && <p role="alert" className="iq-note is-bad" data-testid="add-claim-error">{error}</p>}
      {done && <p role="status" className="iq-note is-good" data-testid="add-claim-done">{done} {onNavigate && <button type="button" className="ct-link-btn" onClick={() => onNavigate('/claims')}>Open my claims queue</button>}</p>}
    </section>
  );
}

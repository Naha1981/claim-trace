import React from 'react';
import type { RoleId } from '../lib/engine/types';
import { authHeader } from '../lib/auth/clientAuth';
import { safeErrorText } from '../lib/friendlyError';
const AMOUNTS = ['paid_principal_cents', 'pending_receipts_cents', 'recorded_cleared_receipts_cents', 'written_off_cents', 'unallocated_principal_cents'] as const;
const STATUSES = ['open', 'investigating', 'pending_approval', 'pursuing', 'closed_recovered', 'closed_written_off'];
export type RecoveryPosition = { schema_version: 1; mode: 'recorded_recovery_position'; recovery_case_id: string; status: string; generated_at: string; currency: 'unspecified';
  amounts: Record<typeof AMOUNTS[number], number>; bank_cash_verified: false; production_ready: false; limitations: string[] };
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// Shape, same-record scope and arithmetic check; not a bank/receipt authenticator.
export function parseRecoveryPosition(value: unknown, id: string): RecoveryPosition {
  const invalid = () => { throw Error('A complete, balanced recorded position for this recovery case was not returned.'); };
  if (!record(value) || value.schema_version !== 1 || value.mode !== 'recorded_recovery_position' || value.recovery_case_id !== id
    || value.currency !== 'unspecified' || value.bank_cash_verified !== false || value.production_ready !== false
    || !STATUSES.includes(String(value.status)) || typeof value.generated_at !== 'string' || !Number.isFinite(Date.parse(value.generated_at))
    || !Array.isArray(value.limitations) || value.limitations.length < 4 || !value.limitations.every(t => typeof t === 'string') || !record(value.amounts)) return invalid();
  const amounts = value.amounts;
  if (Object.keys(amounts).length !== AMOUNTS.length || AMOUNTS.some(k => typeof amounts[k] !== 'number' || !Number.isSafeInteger(amounts[k]) || (amounts[k] as number) < 0) || (amounts.paid_principal_cents as number) <= 0) return invalid();
  const a = amounts as RecoveryPosition['amounts'];
  if (BigInt(a.paid_principal_cents) !== BigInt(a.pending_receipts_cents) + BigInt(a.recorded_cleared_receipts_cents) + BigInt(a.written_off_cents) + BigInt(a.unallocated_principal_cents)) return invalid();
  if (String(value.status).startsWith('closed_') && (a.pending_receipts_cents || a.unallocated_principal_cents || (value.status === 'closed_recovered' ? a.written_off_cents !== 0 : a.written_off_cents <= 0))) return invalid();
  return value as RecoveryPosition;
}

/** Independent API ID only: never receives or joins the core sample case. */
export function RecoveryFinancialPosition({ role }: { role: RoleId }) {
  const [input, setInput] = React.useState('');
  const [result, setResult] = React.useState<{ id: string; role: RoleId; data?: RecoveryPosition; error?: string; busy?: boolean }>();
  const attempt = React.useRef(0);
  React.useEffect(() => {
    // Clear cached output as well as invalidating pending requests: hiding by
    // role alone would expose the old snapshot after an A → B → A round trip.
    setResult(undefined);
    return () => { attempt.current++; };
  }, [role]);
  const current = result?.id === input.trim() && result.role === role ? result : undefined;
  async function load(event: React.FormEvent) {
    event.preventDefault(); const id = input.trim(); const seq = ++attempt.current;
    if (!id || id.length > 256 || /[\u0000-\u001f\u007f]/.test(id)) { setResult({ id, role, error: 'Enter an independent recovery API ID of up to 256 characters without control characters.' }); return; }
    setResult({ id, role, busy: true });
    try {
      const response = await fetch(`/api/v1/recovery-cases/${encodeURIComponent(id)}/financial-position`, { cache: 'no-store', headers: { ...authHeader(), 'x-nahashield-role': role } });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw Error(typeof body?.error?.message === 'string' ? body.error.message : `Recovery position request failed (${response.status}).`);
      const data = parseRecoveryPosition(body, id);
      if (attempt.current === seq) setResult({ id, role, data });
    } catch (e) { if (attempt.current === seq) setResult({ id, role, error: safeErrorText(e, 'Recovery position could not be read.') }); }
  }
  return <section aria-label="Independent recovery financial position" className="finding-review-surface rounded-xl border p-4 text-sm" style={{ backgroundColor: 'var(--ns-surface)', color: 'var(--ns-ink)', borderColor: 'var(--ns-rule)' }}>
    <h2 className="font-semibold">Recorded recovery financial position — separate API record</h2>
    <p className="mt-2 text-xs">Enter an existing independent recovery API case ID, not the core sample case selected elsewhere on this page. A signed-in session and server permission are required. No sample success, bank connection, import or claim linkage is substituted.</p>
    <form className="mt-3 space-y-2" onSubmit={event => void load(event)}>
      <label className="block">Independent recovery API case ID<input value={input} maxLength={256} onChange={event => { attempt.current++; setInput(event.target.value); setResult(undefined); }} className="mt-1 block w-full rounded border p-2" /></label>
      <button type="submit" disabled={current?.busy} className="rounded border px-3 py-2 disabled:opacity-50">{current?.busy ? 'Reading recorded position…' : 'Read recorded recovery position'}</button>
    </form>
    {current?.error && <p role="alert" className="mt-2 text-red-700">{current.error}</p>}
    {current?.data && <div aria-label="Recorded recovery position result" className="mt-3 space-y-2">
      <p className="break-all">Recovery API case {current.data.recovery_case_id} · recorded status {current.data.status} · snapshot {current.data.generated_at}</p>
      <p className="font-semibold text-amber-900">Recorded figures only — bank cash not independently verified. Currency is not recorded; do not infer ZAR or combine currencies. These are minor units, not fees or verified savings.</p>
      <dl className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        <dt>Recorded paid principal (minor units)</dt><dd>{current.data.amounts.paid_principal_cents}</dd>
        <dt>Pending receipts — not cleared (minor units)</dt><dd>{current.data.amounts.pending_receipts_cents}</dd>
        <dt>Recorded-cleared receipts — not authenticated bank cash (minor units)</dt><dd>{current.data.amounts.recorded_cleared_receipts_cents}</dd>
        <dt>Recorded write-off — not recovered cash (minor units)</dt><dd>{current.data.amounts.written_off_cents}</dd>
        <dt>Unallocated principal — not a verified debt (minor units)</dt><dd>{current.data.amounts.unallocated_principal_cents}</dd>
      </dl>
      <p className="text-xs">Point-in-time read only. Read again after authorised changes. This panel cannot record receipts, reconcile, write off, close, reopen, demand payment or approve a report.</p>
      <ul className="ml-5 list-disc text-xs">{current.data.limitations.map((text, i) => <li key={i}>{text}</li>)}</ul>
    </div>}
  </section>;
}

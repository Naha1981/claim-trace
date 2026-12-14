import React from 'react';
import type { PayoutScreen } from '../lib/engine/prePayout';
import type { ProductThresholds } from '../lib/engine/riskTiering';
import { bytesToBase64, decodeCsvBytes, isExcelName, readChosenFileBytes } from '../lib/intake/readUpload';
import { PayoutQueue } from './PayoutQueue';
import { authHeader } from '../lib/auth/clientAuth';
import { useIssuerCheckStatus } from './useIssuerCheckStatus';

// Before payout: check today's open claims against the whole book, inside the
// 48-hour deadline. Read-only: nothing here pays, holds or changes a claim.

type Result = { file_name: string; synthetic: boolean; thresholds: ProductThresholds; screen: PayoutScreen };
type Source = { sample: true } | { file_name: string; csv?: string; content_base64?: string };

const TH_KEY = 'claimtrace-product-thresholds';
const readThresholds = (): ProductThresholds => { try { return JSON.parse(localStorage.getItem(TH_KEY) || '{}') as ProductThresholds; } catch { return {}; } };

export function BeforePayoutView() {
  const [result, setResult] = React.useState<Result | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [thresholds, setThresholds] = React.useState<ProductThresholds>(readThresholds);
  const source = React.useRef<Source | null>(null);
  const checks = useIssuerCheckStatus(result?.file_name ?? 'none');

  const run = React.useCallback(async (src: Source, th: ProductThresholds) => {
    setBusy(true); setError('');
    try {
      let r: Response;
      try {
        r = await fetch('/api/leakage/screen', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ ...src, thresholds: th }) });
      } catch {
        throw new Error('The ClaimTrace server could not be reached, so the check did not run. Check your connection and try again.');
      }
      const body = await r.json().catch(() => ({})) as { error?: unknown };
      // The server's own sentence is shown as it is; a plain fallback only when it gave none.
      if (!r.ok) throw new Error(typeof body.error === 'string' && body.error.trim() ? body.error : r.status === 401 ? 'You are signed out, so the check did not run. Sign in and try again.' : `The check did not run: the server answered with status ${r.status} and no reason.`);
      source.current = src;
      setResult(body as unknown as Result);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }, []);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const bytes = await readChosenFileBytes(f);
      await run(isExcelName(f.name) ? { file_name: f.name, content_base64: bytesToBase64(bytes) } : { file_name: f.name, csv: decodeCsvBytes(bytes) }, thresholds);
    } catch { setError('This file could not be read. Choose it again.'); }
    e.target.value = '';
  };

  const products = React.useMemo(() => [...new Set((result?.screen.queue ?? []).map((q) => q.product))].sort(), [result]);
  const setTh = (product: string, field: 'high_at' | 'medium_at', v: number) => {
    const k = product.toLowerCase();
    setThresholds((prev) => ({ ...prev, [k]: { high_at: prev[k]?.high_at ?? 5, medium_at: prev[k]?.medium_at ?? 3, [field]: v } }));
  };
  const [thError, setThError] = React.useState('');
  const applyTh = () => {
    const bad = Object.entries(thresholds).find(([, t]) => !(Number.isInteger(t.high_at) && Number.isInteger(t.medium_at) && t.medium_at >= 1 && t.high_at > t.medium_at && t.high_at <= 20));
    if (bad) { setThError(`For ${bad[0]}, "Check first" must be higher than "Investigate", and both whole numbers from 1 to 20.`); return; }
    setThError('');
    try { localStorage.setItem(TH_KEY, JSON.stringify(thresholds)); } catch { /* still applied for this run */ }
    if (source.current) void run(source.current, thresholds);
  };

  return (
    <section className="bp" aria-label="Before payout">
      <div className="bp-start">
        <label className="ct-btn ct-btn-primary bp-upload">
          {busy ? 'Checking…' : 'Choose claims file'}
          <input type="file" accept=".csv,.xlsx,.xlsm" onChange={onFile} disabled={busy} aria-label="Choose claims file (CSV or Excel)" />
        </label>
        <button type="button" className="ct-btn ct-btn-secondary" onClick={() => run({ sample: true }, thresholds)} disabled={busy} data-testid="bp-sample">Load today’s sample</button>
        <small>One export with old and open claims; pending claims are checked. It takes seconds, and a person decides every claim.</small>
      </div>

      {error && <p role="alert" className="pq-bad">{error}</p>}
      {checks.error && <p role="alert" className="pq-bad">{checks.error}</p>}

      {result && (
        <>
          <p className="bp-file">
            <span className={result.synthetic ? 'sm-badge sm-syn' : 'sm-badge sm-up'}>{result.synthetic ? 'SAMPLE · fictional data' : 'UPLOADED · not verified by anyone'}</span> {result.file_name}
          </p>
          <PayoutQueue screen={result.screen} status={checks.status} onStatus={checks.set} />
          <details className="network-info bp-th">
            <summary>Thresholds by product</summary>
            <p className="pq-small">A claim scoring at or above “Check first” is red; at or above “Investigate” is amber. Defaults are 5 and 3, illustrative until tuned on your own book.</p>
            <table className="sm-table"><thead><tr><th>Product</th><th>Check first at</th><th>Investigate at</th></tr></thead>
              <tbody>{products.map((p) => {
                const t = thresholds[p.toLowerCase()] ?? { high_at: 5, medium_at: 3 };
                return (
                  <tr key={p}><td>{p}</td>
                    <td><input type="number" min={2} max={20} value={t.high_at} aria-label={`Check first score for ${p}`} onChange={(e) => setTh(p, 'high_at', Number(e.target.value))} /></td>
                    <td><input type="number" min={1} max={19} value={t.medium_at} aria-label={`Investigate score for ${p}`} onChange={(e) => setTh(p, 'medium_at', Number(e.target.value))} /></td>
                  </tr>
                );
              })}</tbody></table>
            <button type="button" className="ct-btn ct-btn-secondary" onClick={applyTh} disabled={busy}>Apply and re-check</button>
            {thError && <p role="alert" className="pq-bad">{thError}</p>}
          </details>
          <p className="pq-small">{result.screen.note}</p>
        </>
      )}
    </section>
  );
}

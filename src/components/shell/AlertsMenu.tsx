import React from 'react';
import { Bell, CheckCheck, ArrowUpRight } from 'lucide-react';
import type { AnomalyAlertRecord } from '../../lib/engine/anomaly';
import { formatZarCompact } from '../../utils/format';
import { clearLedgerAlerts } from '../../lib/engine/ledgerAlerts';
import { fromRandInput } from '../../lib/money';

interface Props {
  anomalyAlerts: AnomalyAlertRecord[];
  anomalyThresholdPct: number;
  ledgerAlerts: string[];
  onAcknowledgeAlert: (alertId: string) => Promise<void>;
  onInspectHeatmap?: () => void;
}

/** Notifications: one quiet bell with a count. Red only when something is waiting. */
export function AlertsMenu({ anomalyAlerts, anomalyThresholdPct, ledgerAlerts, onAcknowledgeAlert, onInspectHeatmap }: Props) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const ref = React.useRef<HTMLDivElement | null>(null);
  const waiting = anomalyAlerts.filter((a) => !a.acknowledged).length;
  const count = waiting + ledgerAlerts.length;

  React.useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);

  async function ack(id: string) {
    setBusy(id);
    try { await onAcknowledgeAlert(id); } finally { setBusy(null); }
  }

  return (
    <div ref={ref} className="ct-pop-anchor">
      <button
        type="button"
        className="ct-icon-btn"
        data-header-control=""
        data-testid="header-anomaly-alert-button"
        aria-label={count ? `Notifications, ${count} waiting` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={18} aria-hidden="true" />
        <span data-testid="header-anomaly-alert-badge" className={`ct-count${count ? '' : ' is-zero'}`}>{count}</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="ct-pop ct-pop-wide">
          <div className="ct-pop-head">
            <div>
              <strong>Notifications</strong>
              <small>Alert at {anomalyThresholdPct}% or more · {waiting} not yet seen</small>
            </div>
            {waiting > 0 && (
              <button type="button" className="ct-btn ct-btn-quiet" disabled={busy === 'all'} onClick={() => void ack('all')}>
                <CheckCheck size={14} aria-hidden="true" /> Ack All
              </button>
            )}
          </div>
          {ledgerAlerts.length > 0 && (
            <div data-testid="bell-ledger-alerts" className="ct-pop-section">
              <strong>Ledger alerts ({ledgerAlerts.length})</strong>
              <ul>{ledgerAlerts.map((t, i) => <li key={i}>{t}</li>)}</ul>
              <button type="button" className="ct-btn ct-btn-quiet" onClick={() => clearLedgerAlerts()}>Clear ledger alerts</button>
            </div>
          )}
          <div className="ct-pop-list">
            {anomalyAlerts.length === 0 ? (
              <p className="ct-pop-empty">Nothing needs you. No product is at {anomalyThresholdPct}% or more.</p>
            ) : anomalyAlerts.map((a) => (
              <div key={a.alert_id} className={`ct-pop-item${a.acknowledged ? ' is-done' : ''}`}>
                <div>
                  <span className={`ct-chip ${a.severity === 'critical' ? 'ct-chip-red' : 'ct-chip-amber'}`}>{a.severity === 'critical' ? 'Critical' : 'Watch'}</span>
                  <strong>{a.product_type}</strong>
                  <p>{a.pattern_label}</p>
                  <small className="ct-num">{a.density_pct}% · {a.affected_count} of {a.total_in_segment} · {formatZarCompact(fromRandInput(a.exposure_zar))} at stake</small>
                </div>
                {a.acknowledged ? <span className="ct-muted">Seen</span> : (
                  <button type="button" className="ct-btn ct-btn-quiet" disabled={busy === a.alert_id} onClick={() => void ack(a.alert_id)} aria-label={`Acknowledge ${a.product_type} ${a.pattern_label} alert`}>
                    {busy === a.alert_id ? 'Saving…' : 'Acknowledge'}
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="ct-pop-foot">
            <span>Every acknowledgement is logged.</span>
            {onInspectHeatmap && (
              <button type="button" className="ct-link" onClick={() => { setOpen(false); onInspectHeatmap(); }}>
                Inspect Heatmap <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

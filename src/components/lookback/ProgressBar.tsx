import React from 'react';

/** A plain progress bar with the current step written under it. */
export function ProgressBar({ pct, label }: { pct: number; label: string }) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className="ct-lab-progress" data-testid="lab-progress">
      <div className="ct-lab-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={label}>
        <div className="ct-lab-progress-fill" style={{ width: `${v}%` }} />
      </div>
      <p className="ct-muted" role="status">{label} · {v}%</p>
    </div>
  );
}

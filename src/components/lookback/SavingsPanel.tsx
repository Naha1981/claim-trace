import React from 'react';

// Savings calculator: the insurer's own numbers and assumptions only. Nothing
// is pre-filled and no saving is claimed until every box has a value.

export function savingsFrom(claimsPerMonth: string, costPerCheck: string, shareAvoided: string): { monthly: number; yearly: number; checksAvoided: number } | null {
  const c = Number(claimsPerMonth.replace(/[\s,]/g, ''));
  const k = Number(costPerCheck.replace(/[\s,R]/gi, ''));
  const s = Number(shareAvoided.replace(/[\s%]/g, ''));
  if (![claimsPerMonth, costPerCheck, shareAvoided].every((x) => x.trim() !== '')) return null;
  if (!Number.isFinite(c) || !Number.isFinite(k) || !Number.isFinite(s) || c < 0 || k < 0 || s < 0 || s > 100) return null;
  const checksAvoided = c * (s / 100);
  return { checksAvoided, monthly: checksAvoided * k, yearly: checksAvoided * k * 12 };
}

export function SavingsPanel() {
  const [claims, setClaims] = React.useState('');
  const [cost, setCost] = React.useState('');
  const [share, setShare] = React.useState('');
  const out = savingsFrom(claims, cost, share);
  const zar = (x: number) => `R${Math.round(x).toLocaleString('en-ZA')}`;
  return (
    <section className="ct-lab-panel" aria-label="Savings calculator" data-testid="lab-savings">
      <h2>Savings calculator</h2>
      <p className="ct-lab-badge">Your numbers, your assumptions</p>
      <p className="ct-muted">Nothing here is our estimate. Type your own figures; the result is only your inputs multiplied together.</p>
      <div className="ct-lab-form">
        <label>Claims per month<input inputMode="numeric" value={claims} onChange={(e) => setClaims(e.target.value)} aria-label="Claims per month" data-testid="sav-claims" /></label>
        <label>Cost of one Home Affairs check (rand)<input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} aria-label="Cost per Home Affairs check" data-testid="sav-cost" /></label>
        <label>Share of duplicate look-ups avoided (%)<input inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} aria-label="Share of duplicate look-ups avoided" data-testid="sav-share" /></label>
      </div>
      {out ? (
        <div className="ct-lab-tiles" data-testid="sav-result">
          <div className="ct-lab-tile"><b>{Math.round(out.checksAvoided).toLocaleString('en-ZA')}</b><span>look-ups avoided a month</span></div>
          <div className="ct-lab-tile"><b>{zar(out.monthly)}</b><span>a month, on your assumptions</span></div>
          <div className="ct-lab-tile"><b>{zar(out.yearly)}</b><span>a year, on your assumptions</span></div>
        </div>
      ) : <p className="ct-muted" data-testid="sav-empty">Fill in all three boxes to see the result. The share must be between 0 and 100.</p>}
      <p className="ct-muted">Formula: claims per month × share avoided × cost per check. It leaves out staff time, recoveries and any detection effect, which need a pilot on your own claims.</p>
    </section>
  );
}

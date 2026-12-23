// The red, amber, green front page as one self-contained HTML file: opens in
// any browser, prints to PDF, and needs nothing from the app or the network.
// Figures come from the review only. Nothing is estimated.

import type { SixMonthReview, SuspiciousClaim } from '../engine/sixMonthReview';
import type { Light } from '../engine/trafficLight';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const zar = (v: number | null | undefined) => (v == null ? 'Not recorded yet' : 'R\u00a0' + Math.round(v).toLocaleString('en-ZA').replace(/,/g, '\u00a0'));

export type FrontPageMoney = {
  leakage_zar: number;
  flagged_paid_zar: number;
  still_open_zar: number;
  protected_zar: number | null;
  recovered_zar: number | null;
};

/** The rands a Finance team signs: what was found, what can still be held, and what was proven. */
export function frontPageMoney(review: SixMonthReview): FrontPageMoney {
  const f = review.financial;
  return {
    leakage_zar: review.by_category?.leakage.exposure_zar ?? 0,
    flagged_paid_zar: f.paid_on_flagged_zar,
    still_open_zar: f.pending_flagged_zar,
    protected_zar: f.payment_prevented_zar,
    recovered_zar: f.bank_reconciled_zar,
  };
}

export function claimsByLight(review: SixMonthReview, light: Light): SuspiciousClaim[] {
  return review.suspicious.filter((s) => (s.light ?? (s.risk_tier === 'High' ? 'red' : 'amber')) === light);
}

export function frontPageHtml(review: SixMonthReview, fileName: string, generatedAt = new Date()): string {
  const t = review.traffic_light;
  const m = frontPageMoney(review);
  const o = review.overview;
  const reds = claimsByLight(review, 'red');
  const ambers = claimsByLight(review, 'amber');
  const row = (s: SuspiciousClaim) => `<tr><td>${esc(s.claim_ref)}</td><td>${esc(s.claim_date)}</td><td class="n">${s.amount_zar === null ? 'Unknown' : zar(s.amount_zar)}</td><td>${esc(s.rules.join('; '))}</td><td>${esc(s.recommended_next_step)}</td></tr>`;
  const tile = (light: Light) => `<div class="tile ${light}"><div class="k">${esc(t.labels[light])}</div><div class="v">${t[light].claims.toLocaleString('en-ZA')} claims</div><div class="s">${zar(t[light].value_zar)} claim value</div><p>${esc(t.meaning[light])}</p></div>`;
  return `<!doctype html><html lang="en-ZA"><head><meta charset="utf-8"><title>ClaimTrace front page: ${esc(fileName)}</title>
<style>
body{font-family:'Noto Sans','Segoe UI',Arial,sans-serif;color:#17203a;margin:24px;font-size:13px;line-height:1.45}
h1{font-size:22px;margin:0}h2{font-size:15px;margin:22px 0 6px;color:#1f6b47}
.meta{color:#5b645f;margin:4px 0 14px}.badge{display:inline-block;border-radius:10px;padding:2px 8px;font-size:11px;font-weight:700;background:#e4eefb;color:#1b3f73}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.tile{border-radius:10px;padding:12px;border:2px solid}
.tile .k{font-weight:700;font-size:12px;text-transform:uppercase;letter-spacing:.04em}.tile .v{font-size:22px;font-weight:700;margin-top:4px}.tile p{margin:6px 0 0;font-size:12px}
.red{border-color:#b42318;background:#fdecea}.red .k,.red .v{color:#8a1c12}.amber{border-color:#b54708;background:#fef4e6}.amber .k,.amber .v{color:#7a3e06}.green{border-color:#1f6b47;background:#e8f5ee}.green .k,.green .v{color:#14532d}
.money{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.money div{border:1px solid #cfd8d3;border-radius:8px;padding:8px}.money b{display:block;font-size:15px}.money small{color:#5b645f}
table{width:100%;border-collapse:collapse;font-size:11.5px}th{background:#1f6b47;color:#fff;text-align:left}th,td{border:1px solid #cfd8d3;padding:4px 6px;vertical-align:top}td.n{text-align:right;white-space:nowrap}tr{page-break-inside:avoid}
.foot{margin-top:18px;color:#5b645f;font-size:11px}
@media print{body{margin:10mm}}
</style></head><body>
<h1>Front page: claims review</h1>
<p class="meta"><span class="badge">${review.label === 'SYNTHETIC' ? 'SAMPLE · fictional data' : 'UPLOADED · not verified by anyone'}</span> ${esc(fileName)} · ${esc(o.period_start ?? '?')} to ${esc(o.period_end ?? '?')} · ${o.claims_received.toLocaleString('en-ZA')} rows in file · prepared ${esc(generatedAt.toLocaleString('en-ZA'))}</p>
<div class="tiles">${tile('red')}${tile('amber')}${tile('green')}</div>
<h2>In rands</h2>
<div class="money">
<div><b>${zar(m.leakage_zar)}</b><small>Leakage found: overpaid, paid twice, not recovered</small></div>
<div><b>${zar(m.flagged_paid_zar)}</b><small>Already paid on red and amber claims (upper bound)</small></div>
<div><b>${zar(m.still_open_zar)}</b><small>Still open: flagged and not yet paid, so it can be held</small></div>
<div><b>${zar(m.protected_zar)}</b><small>Protected: payment held after a person decided</small></div>
<div><b>${zar(m.recovered_zar)}</b><small>Recovered: matched to the bank and signed off by Finance</small></div>
</div>
<h2>Red: a person checks these first (${reds.length})</h2>
${reds.length ? `<table><tr><th>Claim</th><th>Date</th><th>Value</th><th>Why</th><th>Next step</th></tr>${reds.map(row).join('')}</table>` : '<p>No red claims.</p>'}
<h2>Amber: investigate (${ambers.length}${ambers.length > 50 ? ', first 50 shown' : ''})</h2>
${ambers.length ? `<table><tr><th>Claim</th><th>Date</th><th>Value</th><th>Why</th><th>Next step</th></tr>${ambers.slice(0, 50).map(row).join('')}</table>` : '<p>No amber claims.</p>'}
<p class="foot">Leads, not findings. Colour sets the order a person works in; it never decides a claim or stops a payment. Thresholds are illustrative until tuned on the insurer's own book. Protected and recovered stay empty until a person records them with evidence.</p>
</body></html>`;
}

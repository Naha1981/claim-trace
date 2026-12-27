import React from 'react';
import { formatZar } from '../utils/format';
import type { SixMonthReview } from '../lib/engine/sixMonthReview';
import type { Light } from '../lib/engine/trafficLight';
import { claimsByLight, frontPageHtml, frontPageMoney } from '../lib/reports/frontPage';
import { fromRandInput } from '../lib/money';

// Front page of a review: red, amber, green, then the rands Finance signs.
// Colour sets the order a person works in; it never decides a claim.

const LIGHTS: Light[] = ['red', 'amber', 'green'];

function saveHtml(name: string, html: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function FrontPageLights({ review, fileName, onPick }: { review: SixMonthReview; fileName: string; onPick?: (light: Light) => void }) {
  const t = review.traffic_light;
  if (!t) return null;
  const m = frontPageMoney(review);
  const reds = claimsByLight(review, 'red').slice(0, 6);
  const total = t.red.claims + t.amber.claims + t.green.claims;
  const money = (v: number | null) => (v == null ? 'Not recorded yet' : formatZar(fromRandInput(v)));
  return (
    <section className="ct-front" aria-label="Front page" data-testid="front-page">
      <div className="ct-front-head">
        <div>
          <h4>Front page</h4>
          <p>{total.toLocaleString('en-ZA')} claims sorted by what a person should look at first.</p>
        </div>
        <button type="button" className="network-cta" data-testid="front-page-download" onClick={() => saveHtml(`claimtrace-front-page-${fileName.replace(/\.[a-z0-9]+$/i, '')}.html`, frontPageHtml(review, fileName))}>
          Download front page
        </button>
      </div>
      {review.overview.amount_unknown_rows > 0 && <p role="status">{review.overview.amount_unknown_rows.toLocaleString('en-ZA')} rows have an unknown amount. Value totals include readable amounts only.</p>}
      <div className="ct-lights">
        {LIGHTS.map((l) => (
          <button type="button" key={l} className={`ct-light ct-light-${l}`} data-testid={`light-${l}`} onClick={() => onPick?.(l)} aria-label={`${t.labels[l]}: ${t[l].claims} claims`}>
            <span className="ct-light-k"><i aria-hidden="true" />{t.labels[l]}</span>
            <b>{t[l].claims.toLocaleString('en-ZA')}</b>
            <small>{formatZar(fromRandInput(t[l].value_zar))} claim value</small>
            <span className="ct-light-m">{t.meaning[l]}</span>
          </button>
        ))}
      </div>
      <div className="ct-front-money" data-testid="front-page-money">
        <span><b>{money(m.leakage_zar)}</b><small>Leakage found</small></span>
        <span><b>{money(m.flagged_paid_zar)}</b><small>Paid on red and amber</small></span>
        <span><b>{money(m.still_open_zar)}</b><small>Still open, can be held</small></span>
        <span><b>{money(m.protected_zar)}</b><small>Protected</small></span>
        <span><b>{money(m.recovered_zar)}</b><small>Recovered, bank-matched</small></span>
      </div>
      {reds.length > 0 && (
        <ul className="ct-front-reds" aria-label="Red claims">
          {reds.map((s) => (
            <li key={s.claim_ref}><b>{s.claim_ref}</b><span>{s.rules[0]}{s.rules.length > 1 ? ` +${s.rules.length - 1}` : ''}</span><em>{s.amount_zar === null ? 'Amount unknown' : formatZar(fromRandInput(s.amount_zar))}</em></li>
          ))}
        </ul>
      )}
    </section>
  );
}

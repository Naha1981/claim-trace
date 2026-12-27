import React from 'react';
import { formatZar } from '../utils/format';
import { SLA_LABEL, type PayoutItem, type PayoutScreen } from '../lib/engine/prePayout';
import { batchByIssuer, CHECK_STATUS_LABEL, claimVerification, VERIFICATION_LABEL, type CheckStatus, type IssuerCheck } from '../lib/engine/issuerChecks';
import type { Light } from '../lib/engine/trafficLight';
import { fromRandInput } from '../lib/money';

// The open-claims queue: colour, hours left on the 48-hour clock, SAPS hold
// and the checks to send. Presentational only: the page owns storage.

export type CheckStatusMap = Record<string, CheckStatus>;
const STATUSES = Object.keys(CHECK_STATUS_LABEL) as CheckStatus[];
const LIGHT_WORD: Record<Light, string> = { red: 'Check first', amber: 'Investigate', green: 'Pay' };

export function hoursText(q: Pick<PayoutItem, 'hours_left' | 'sla'>): string {
  if (q.hours_left == null) return 'No clock';
  if (q.hours_left < 0) return `${Math.abs(q.hours_left)} h over`;
  return `${q.hours_left} h left`;
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  try {
    const t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(t);
    return ok;
  } catch { return false; }
}

function CheckRow({ check, status, onStatus, onCopied }: { check: IssuerCheck; status: CheckStatus; onStatus: (s: CheckStatus) => void; onCopied: (msg: string) => void }) {
  return (
    <li className="pq-check" data-testid={`check-${check.id}`}>
      <div className="pq-check-main">
        <span className="pq-issuer">{check.issuer}</span>
        <span>{check.question}</span>
        <small>Because: {check.because.join('; ')}</small>
      </div>
      <div className="pq-check-act">
        <button type="button" onClick={async () => onCopied((await copyText(check.draft)) ? `Request for ${check.claim_ref} copied. Send it your usual way.` : 'Copy did not work in this browser. Open the claim and select the text.')}>Copy request</button>
        <select aria-label={`Status of ${check.issuer} check for ${check.claim_ref}`} value={status} onChange={(e) => onStatus(e.target.value as CheckStatus)}>
          {STATUSES.map((s) => <option key={s} value={s}>{CHECK_STATUS_LABEL[s]}</option>)}
        </select>
      </div>
    </li>
  );
}

export function PayoutQueue({ screen, status, onStatus, readOnly = false }: { screen: PayoutScreen; status: CheckStatusMap; onStatus: (id: string, s: CheckStatus) => void; readOnly?: boolean }) {
  const [tab, setTab] = React.useState<'queue' | 'checks'>('queue');
  const [filter, setFilter] = React.useState<Light | 'all' | 'saps'>('all');
  const [open, setOpen] = React.useState('');
  const [note, setNote] = React.useState('');
  const shown = screen.queue.filter((q) => filter === 'all' || (filter === 'saps' ? q.saps.needed : q.light === filter));
  const allChecks = screen.queue.flatMap((q) => q.checks);
  const batches = batchByIssuer(allChecks);
  const openChecks = allChecks.filter((c) => (status[c.id] ?? 'to_send') === 'to_send').length;
  const unknownAmountClaims = screen.queue.filter((q) => q.amount_zar === null).length;

  return (
    <div className="pq" data-testid="payout-queue">
      <div className="ct-lights">
        {(['red', 'amber', 'green'] as Light[]).map((l) => (
          <button type="button" key={l} className={`ct-light ct-light-${l}`} aria-pressed={filter === l} data-testid={`pq-light-${l}`} onClick={() => { setTab('queue'); setFilter(filter === l ? 'all' : l); }}>
            <span className="ct-light-k"><i aria-hidden="true" />{LIGHT_WORD[l]}</span>
            <b>{screen.lights[l].claims}</b>
            <small>{formatZar(fromRandInput(screen.lights[l].value_zar))}</small>
          </button>
        ))}
      </div>
      <p className="pq-meta" data-testid="pq-meta">
        {screen.screened} open claims checked against {screen.book_claims.toLocaleString('en-ZA')} claims in {screen.screen_ms < 1000 ? `${screen.screen_ms} ms` : `${(screen.screen_ms / 1000).toFixed(1)} s`}.
        {' '}<span className={screen.sla.overdue ? 'pq-bad' : ''}>{screen.sla.overdue} past 48 hours</span> · {screen.sla.due_soon} due within 12 hours · {screen.saps_holds} SAPS holds
      </p>
      {unknownAmountClaims > 0 && <p role="status" className="pq-meta">{unknownAmountClaims} open claims have an unknown amount. Value totals include readable amounts only.</p>}

      <div className="pq-tabs" role="tablist" aria-label="Queue or checks">
        <button type="button" role="tab" aria-selected={tab === 'queue'} onClick={() => setTab('queue')}>Open claims</button>
        <button type="button" role="tab" aria-selected={tab === 'checks'} onClick={() => setTab('checks')}>Checks to send{openChecks ? ` (${openChecks})` : ''}</button>
        {tab === 'queue' && (
          <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">All open claims</option>
            <option value="red">Check first</option>
            <option value="amber">Investigate</option>
            <option value="green">Pay</option>
            <option value="saps">SAPS holds</option>
          </select>
        )}
      </div>
      {note && <p role="status" className="pq-note">{note}</p>}

      {tab === 'queue' ? (
        <ul className="pq-list">
          {shown.map((q) => {
            const v = claimVerification(q.checks, status);
            return (
              <li key={q.claim_ref} className={`pq-item pq-${q.light}`}>
                <button type="button" className="pq-row" aria-expanded={open === q.claim_ref} onClick={() => setOpen(open === q.claim_ref ? '' : q.claim_ref)}>
                  <span className={`pq-dot pq-dot-${q.light}`} aria-label={LIGHT_WORD[q.light]} />
                  <b>{q.claim_ref}</b>
                  <span className="pq-why">{q.rules[0] ?? (q.saps.needed ? 'Unnatural death: confirm the SAPS case' : 'Nothing found')}{q.rules.length > 1 ? ` +${q.rules.length - 1}` : ''}</span>
                  {q.saps.needed && <span className="pq-chip pq-chip-saps">SAPS hold</span>}
                  {q.checks.length > 0 && <span className={`pq-chip pq-v-${v}`}>{VERIFICATION_LABEL[v]}</span>}
                  <span className={`pq-chip pq-sla-${q.sla}`} title={SLA_LABEL[q.sla]}>{hoursText(q)}</span>
                  <em>{q.amount_zar === null ? 'Amount unknown' : formatZar(fromRandInput(q.amount_zar))}</em>
                </button>
                {open === q.claim_ref && (
                  <div className="pq-detail">
                    <p className="pq-advice"><strong>{q.advice}</strong></p>
                    {q.rules.length > 0 && <p><strong>Why:</strong> {q.rules.join('; ')}.</p>}
                    <p><strong>Next step:</strong> {q.next_step}</p>
                    {q.saps.needed && <p><strong>SAPS:</strong> {q.saps.case_number === 'missing' ? 'No case number on file. Ask the claimant for it and the station.' : `Case number on file${q.saps.station ? ` at ${q.saps.station}` : ''}. Confirm it with the station.`}</p>}
                    <p className="pq-small">{q.product} · policy {q.policy_ref || 'not in file'} · 48-hour clock from the {q.clock_from ?? 'missing'} date{q.clock_start ? ` (${q.clock_start})` : ''}</p>
                    {q.checks.length > 0 && <ul className="pq-checks">{q.checks.map((c) => <CheckRow key={c.id} check={c} status={status[c.id] ?? 'to_send'} onStatus={(s) => !readOnly && onStatus(c.id, s)} onCopied={setNote} />)}</ul>}
                  </div>
                )}
              </li>
            );
          })}
          {!shown.length && <li className="pq-empty">No claims in this view.</li>}
        </ul>
      ) : (
        <div className="pq-batches">
          <p className="pq-small">ClaimTrace never sends these. Copy a request, send it your usual way, then record the answer. A check that is not confirmed, or never answered, keeps the claim flagged.</p>
          {batches.map((b) => (
            <section key={b.issuer} className="pq-batch" aria-label={b.issuer}>
              <header>
                <h4>{b.issuer} <small>{b.checks.length}</small></h4>
                <button type="button" onClick={async () => setNote((await copyText(b.checks.map((c) => c.draft).join('\n\n'))) ? `${b.checks.length} ${b.issuer} requests copied as one message.` : 'Copy did not work in this browser.')}>Copy all</button>
              </header>
              <ul className="pq-checks">{b.checks.map((c) => <CheckRow key={c.id} check={c} status={status[c.id] ?? 'to_send'} onStatus={(s) => !readOnly && onStatus(c.id, s)} onCopied={setNote} />)}</ul>
            </section>
          ))}
          {!batches.length && <p className="pq-empty">Nothing to send: every open claim is green.</p>}
        </div>
      )}
    </div>
  );
}

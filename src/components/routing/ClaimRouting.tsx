import React from 'react';
import { RiskLight, LIGHT_ICON, PendingLight } from '../RiskLight';
import { formatEventWhen, formatZar } from '../../utils/format';
import { ROUTE_DISPLAY, CHECK_STATUS_WORD, ROUTE_WORD } from '../../lib/engine/routing/display';
import type { RouteLight, RecommendedRoute } from '../../lib/engine/routing/types';
import type { RuleCatalogue } from '../../lib/engine/routing/catalogue';
import { authHeader, storedAuth } from '../../lib/auth/clientAuth';
import {
  fetchRoutingDetail, postRouting, useClaimRouting,
  type RoutingDetail, type RoutingMetrics, type RoutingReview, type RoutingRow,
  ROUTING_NOT_FOR_ROLE, sessionCanSeeRouting,
} from '../../lib/routing/useClaimRouting';

// The insurer traffic light on screen. One light and one sentence first; reasons
// and evidence on request; then the investigation view. ClaimTrace recommends a
// route; the insurer decides. Nothing here pays, declines or holds a claim.

const ICON = LIGHT_ICON;
const LIGHTS: RouteLight[] = ['green', 'amber', 'red', 'not_assessed'];
const rands = (cents: number) => formatZar(cents / 100);

export const RouteBadge = ({ light, size = 'sm' }: { light: RouteLight; size?: 'sm' | 'lg' }) => <RiskLight light={light} size={size} />;

/** Four tiles from the server's real counts. Never an assumed rate. */
export function RouteStrip({ metrics, active, onPick, label = 'Claims by route' }: { metrics: RoutingMetrics; active?: RouteLight | null; onPick?: (l: RouteLight) => void; label?: string }) {
  return (
    <section className="gl-strip rt-strip" aria-label={label} data-testid="route-strip">
      {LIGHTS.map((l) => {
        const Icon = ICON[l];
        const d = ROUTE_DISPLAY[l];
        const pct = metrics.percent[l];
        const body = (
          <>
            <span className="gl-strip-k"><Icon size={16} aria-hidden="true" />{d.label}</span>
            <strong className="gl-strip-n" data-testid={`route-count-${l}`}>{metrics.counts[l]}</strong>
            <small>{pct === null ? 'No claims yet' : `${pct}% of ${metrics.total}`} · {d.message}</small>
          </>
        );
        return onPick ? (
          <button key={l} type="button" className={`gl-strip-tile gl-${l}${active === l ? ' is-on' : ''}`} aria-pressed={active === l} onClick={() => onPick(l)} aria-label={`${d.label}: ${metrics.counts[l]} claims. ${d.message}.`}>{body}</button>
        ) : <div key={l} className={`gl-strip-tile gl-${l}`}>{body}</div>;
      })}
    </section>
  );
}

const RED_ACTIONS = [
  ['clear_for_normal_processing', 'Clear for normal processing', 'red_clear'],
  ['request_verification', 'Request verification', 'red_act'],
  ['refer_for_investigation', 'Refer for investigation', 'red_act'],
  ['escalate_for_authorised_decision', 'Escalate for an authorised decision', 'red_act'],
] as const;
const AMBER_ACTIONS = [
  ['mark_reviewed', 'Mark reviewed'],
  ['innocent_explanation', 'Innocent explanation'],
  ['request_investigation', 'Request investigation'],
  ['refer_for_recovery_assessment', 'Refer for recovery assessment'],
  ['close_with_reason', 'Close with reason'],
] as const;
export const ACTION_WORD: Record<string, string> = Object.fromEntries([...RED_ACTIONS.map(([k, v]) => [k, v]), ...AMBER_ACTIONS.map(([k, v]) => [k, v])]);
const STATUS_WORD: Record<string, string> = { none: 'No review', awaiting_review: 'Awaiting review', in_progress: 'In progress', disposed: 'Disposed', closed: 'Closed' };

function ReviewActions({ review, onDone }: { review: RoutingReview; onDone: () => void }) {
  const { data } = useClaimRouting();
  const perms = data?.permissions;
  const red = review.kind === 'red_pre_payout';
  const options = red
    ? RED_ACTIONS.filter(([, , p]) => perms?.[p]).map(([k, v]) => [k, v] as const)
    : (perms?.amber_act ? AMBER_ACTIONS.map(([k, v]) => [k, v] as const) : []);
  const [action, setAction] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [refs, setRefs] = React.useState<string[]>([]);
  const [irregular, setIrregular] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  if (review.status === 'disposed' || review.status === 'closed') return null;
  if (data && !data.signed_in) return <p className="ct-sub" data-testid="review-sign-in">Sign in to act on this review. A disposition always names the signed-in person who made it.</p>;
  if (!options.length) return <p className="ct-sub" data-testid="review-no-permission">Your role can read this review but cannot act on it.</p>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!action) { setMsg({ ok: false, text: 'Choose what you are doing first.' }); return; }
    if (reason.trim().length < 10) { setMsg({ ok: false, text: 'Write a reason of at least 10 characters. It goes on the audit record.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const out = await postRouting(`/reviews/${review.review_id}/${red ? 'disposition' : 'action'}`, { action, reason, evidence_refs: refs, ...(red ? {} : { confirmed_irregularity: irregular }) }) as { next?: string | null };
      setMsg({ ok: true, text: out.next || `${ACTION_WORD[action]} recorded with your name and reason.` });
      setReason(''); setAction(''); setRefs([]); onDone();
    } catch (err) { setMsg({ ok: false, text: (err as Error).message }); } finally { setBusy(false); }
  };
  return (
    <form className="rt-actions" onSubmit={submit} data-testid="review-actions">
      <fieldset>
        <legend>{red ? 'Your disposition (a person decides; this is not a decline)' : 'Your review (the claim has already been paid normally)'}</legend>
        <div className="rt-action-row">
          {options.map(([k, v]) => (
            <label key={k} className={`rt-choice${action === k ? ' is-on' : ''}`}><input type="radio" name={`act-${review.review_id}`} value={k} checked={action === k} onChange={() => setAction(k)} />{v}</label>
          ))}
        </div>
      </fieldset>
      <label className="ct-field-label" htmlFor={`reason-${review.review_id}`}>Reason (goes on the audit record)</label>
      <textarea id={`reason-${review.review_id}`} className="ct-textarea" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      {review.evidence.length > 0 && (
        <fieldset className="rt-refs"><legend>Evidence you relied on</legend>
          {review.evidence.map((ev) => (
            <label key={ev.ref}><input type="checkbox" checked={refs.includes(ev.ref)} onChange={(e) => setRefs((cur) => (e.target.checked ? [...cur, ev.ref] : cur.filter((x) => x !== ev.ref)))} /> {ev.label} <code>{ev.ref}</code></label>
          ))}
        </fieldset>
      )}
      {!red && (action === 'close_with_reason' || action === 'refer_for_recovery_assessment') && (
        <label className="rt-irregular"><input type="checkbox" checked={irregular} onChange={(e) => setIrregular(e.target.checked)} /> I confirmed an irregularity</label>
      )}
      <button type="submit" className="ct-btn ct-btn-primary" disabled={busy}>{busy ? 'Recording…' : 'Record'}</button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'ct-alert is-ok' : 'ct-alert is-risk'}>{msg.text}</p>}
    </form>
  );
}

function ReviewCard({ review, onDone }: { review: RoutingReview; onDone: () => void }) {
  const red = review.kind === 'red_pre_payout';
  return (
    <section className={`rt-review rt-review-${red ? 'red' : 'amber'}`} data-testid={red ? 'red-review' : 'amber-review'} aria-label={red ? 'Pre-payout review' : 'Post-payment review'}>
      <header>
        <strong>{red ? 'Pre-payout human review' : 'Post-payment review'}</strong>
        <span className="ct-tag">{STATUS_WORD[review.status]}</span>
        {review.outcome && <span className="ct-tag is-ok">Outcome: {ACTION_WORD[review.outcome] ?? review.outcome}</span>}
      </header>
      <dl className="ct-facts rt-facts">
        <div><dt>Claim</dt><dd>{review.claim_ref}</dd></div>
        <div><dt>{red ? 'Amount' : 'Amount paid'}</dt><dd>{red ? rands(review.amount_cents) : review.payment ? rands(review.payment.amount_paid_cents) : 'Not recorded'}</dd></div>
        {!red && <div><dt>Payment</dt><dd>{review.payment ? `Paid ${formatEventWhen(review.payment.paid_at)} (${review.payment.payment_ref}). Date unchanged.` : 'Not recorded'}</dd></div>}
        <div><dt>Owner</dt><dd>{review.owner}</dd></div>
        <div><dt>{red ? 'Review deadline' : 'Review due'}</dt><dd>{formatEventWhen(review.deadline_at)}{red ? ' (from the catalogue; the PPR clock is not paused)' : ''}</dd></div>
        {review.related_policies.length > 0 && <div><dt>Related policies</dt><dd>{review.related_policies.join(', ')}</dd></div>}
      </dl>
      <ul className="rt-reasons">{review.reasons.map((r) => <li key={r.rule_id}><b>{r.rule_id} {r.rule_name}.</b> {r.detail}</li>)}</ul>
      {review.required_verification.length > 0 && (
        <div className="rt-verify"><strong>Required verification</strong><ul>{review.required_verification.map((v) => <li key={v}>{v}</li>)}</ul></div>
      )}
      {review.assessment_changed && <p className="ct-sub" role="status">{review.assessment_changed}</p>}
      {review.actions.length > 0 && <strong className="rt-h">Review history (audited)</strong>}
      {review.actions.length > 0 && (
        <ol className="rt-trail" aria-label="Review history">
          {review.actions.map((a) => <li key={a.at + a.action}><b>{ACTION_WORD[a.action] ?? a.action}</b> by {a.by} ({a.by_role}), {formatEventWhen(a.at)}: {a.reason}{a.evidence_refs.length ? ` Evidence: ${a.evidence_refs.join(', ')}.` : ''}{a.confirmed_irregularity ? ' Irregularity confirmed.' : ''}</li>)}
        </ol>
      )}
      {review.elapsed_minutes !== null && <p className="ct-sub">Review took {review.elapsed_minutes} minutes from creation to disposition.</p>}
      <ReviewActions review={review} onDone={onDone} />
    </section>
  );
}

/** Records what the insurer's own system paid (synthetic). ClaimTrace never pays; this creates the amber review. */
function RecordPayment({ claim, onDone }: { claim: RoutingRow; onDone: () => void }) {
  const { data } = useClaimRouting();
  const [ref, setRef] = React.useState('');
  const [date, setDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (data && !data.signed_in) return <p className="ct-sub" data-testid="amber-awaiting-payment">Pay normally. The after-payment review opens when a signed-in finance user records the insurer's payment.</p>;
  if (!data?.permissions.record_payment) return <p className="ct-sub" data-testid="amber-awaiting-payment">Pay normally. The after-payment review opens when finance records the insurer's payment.</p>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await postRouting(`/claims/${encodeURIComponent(claim.claim_ref)}/payment-recorded`, { payment_ref: ref, paid_at: `${date}T10:00:00Z`, amount_paid_cents: claim.amount_cents });
      setMsg({ ok: true, text: 'Payment recorded as the insurer made it. The after-payment review is open; the payment date was not changed.' }); onDone();
    } catch (err) { setMsg({ ok: false, text: (err as Error).message }); } finally { setBusy(false); }
  };
  return (
    <form className="rt-actions" onSubmit={submit} data-testid="record-payment">
      <strong>Record the insurer's payment (ClaimTrace does not pay)</strong>
      <div className="rt-action-row">
        <label className="ct-field-label">Payment reference <input className="ct-input" value={ref} onChange={(e) => setRef(e.target.value)} required maxLength={64} /></label>
        <label className="ct-field-label">Paid on <input className="ct-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        <span className="ct-sub">Amount {rands(claim.amount_cents)}</span>
      </div>
      <button type="submit" className="ct-btn ct-btn-secondary" disabled={busy}>{busy ? 'Recording…' : 'Record payment'}</button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'ct-alert is-ok' : 'ct-alert is-risk'}>{msg.text}</p>}
    </form>
  );
}

/** Level 1: light and sentence. Level 2: reasons and evidence. Level 3: the investigation view. */
export function RouteDetail({ claimRef, inCase = false, hideReview = false }: { claimRef: string; /** Already inside the case workspace: no link back to it. */ inCase?: boolean; /** Evidence only: no review/payment action box inside (Step 4 — Needs Your OK owns the decision panel). */ hideReview?: boolean }) {
  const [d, setD] = React.useState<RoutingDetail | null>(null);
  const [error, setError] = React.useState('');
  const load = React.useCallback(() => { fetchRoutingDetail(claimRef).then((x) => { setD(x); setError(''); }, (e) => setError((e as Error).message)); }, [claimRef]);
  React.useEffect(() => { setD(null); load(); }, [load]);
  if (error) return <p className="pq-bad" role="alert">{error}</p>;
  if (!d) return <p className="ct-sub">Loading the route…</p>;
  const a = d.assessment;
  const display = ROUTE_DISPLAY[a.light];
  const counted = a.checks.filter((c) => c.counted);
  const notCounted = a.checks.filter((c) => c.status === 'done_flag' && !c.counted && c.not_counted_reason);
  const gaps = a.checks.filter((c) => !['done_no_flag', 'done_flag'].includes(c.status));
  const open = d.reviews.find((r) => r.status !== 'disposed' && r.status !== 'closed') ?? d.reviews.at(-1);
  return (
    <div className="rt-detail" data-testid="route-detail" data-route-light={a.light}>
      <div className={`gl-verdict gl-${a.light} rt-verdict`} data-testid="route-verdict">
        <RouteBadge light={a.light} size="lg" />
        <span className="rt-sentence">{display.sentence}</span>
      </div>
      {/* Step 4: the incomplete-checks note sits below the banner as calm text, never a pill glued inside the verdict. */}
      {a.completeness === 'not_fully_assessed' && a.light !== 'not_assessed' && <p className="ct-sub" data-testid="route-incomplete">NOT FULLY ASSESSED — some checks on this claim could not run.</p>}
      <p className="ct-sub rt-meta">
        Route: <b>{ROUTE_WORD[a.recommended_route as RecommendedRoute]}</b> · Payment: <b>{d.payment ? `paid ${formatEventWhen(d.payment.paid_at)}` : 'not recorded by the insurer'}</b> · Review: <b>{STATUS_WORD[d.claim.human_review_status]}</b> · Rules v{a.catalogue_version}
      </p>
      {hideReview ? (
        // Needs Your OK evidence mode: the counted reasons in plain short lines. The full
        // completeness table stays in the case workspace; this screen owns the decision panel.
        <div data-testid="route-why">
          {counted.length ? (
            <ul className="rt-reasons">{counted.map((c) => (
              <li key={c.rule_id}><b>{c.rule_name}</b> — {c.detail}</li>))}
            </ul>
          ) : <p className="ct-sub">No approved rule flagged this claim.</p>}
          {a.completeness === 'not_fully_assessed' && <p className="ct-sub">Some checks could not run on this claim; the missing items are listed in the case workspace.</p>}
        </div>
      ) : (
      <details className="rt-why" data-testid="route-why">
        <summary>Why: reasons and evidence</summary>
        {counted.length ? (
          <ul className="rt-reasons">{counted.map((c) => (
            <li key={c.rule_id}><b>{c.rule_id} {c.rule_name}</b> <span className="ct-tag">{c.kind === 'hard' ? 'Hard rule' : c.kind === 'combination' ? 'Combination rule' : 'Soft indicator'}</span><br />{c.detail}
              {c.evidence.length > 0 && <ul className="rt-evidence">{c.evidence.map((e) => <li key={e.ref}>{e.label}: <code>{e.ref}</code></li>)}</ul>}
            </li>))}
          </ul>
        ) : <p className="ct-sub">No approved rule flagged this claim.</p>}
        {notCounted.length > 0 && (
          <><h4 className="rt-h">Found but not counted</h4>
            <ul className="rt-reasons">{notCounted.map((c) => <li key={c.rule_id}><b>{c.rule_id} {c.rule_name}.</b> {c.not_counted_reason}</li>)}</ul></>
        )}
        <h4 className="rt-h">Completeness</h4>
        <table className="ct-table rt-checks" data-testid="route-checks">
          <thead><tr><th>Check</th><th>Status</th><th>What it means</th></tr></thead>
          <tbody>{a.checks.map((c) => (
            <tr key={c.rule_id} data-check-status={c.status}><td>{c.rule_id} {c.rule_name}</td><td>{CHECK_STATUS_WORD[c.status]}{c.simulated ? ' (simulated, not verified)' : ''}</td><td>{c.detail}{c.exemption_applied ? ` Exemption: ${c.exemption_applied}.` : ''}</td></tr>
          ))}</tbody>
        </table>
        {gaps.length > 0 && a.light === 'not_assessed' && <p className="ct-sub">Missing data is never shown as green and never made red automatically.</p>}
        <p className="ct-sub">Deterministic rules, catalogue {a.catalogue_id} v{a.catalogue_version}. Inputs fingerprint {a.inputs_sha256.slice(0, 12)}. No AI decides a route.</p>
      </details>
      )}
      {open && !hideReview && <ReviewCard review={open} onDone={load} />}
      {a.light === 'amber' && !d.payment && !hideReview && <RecordPayment claim={d.claim} onDone={load} />}
      {!inCase && <p><a className="ct-link-strong" href={`/case-workspace?claim=${encodeURIComponent(a.claim_ref)}`} onClick={(e) => openCase(e, a.claim_ref)} data-testid="route-investigate">Open the investigation view</a></p>}
    </div>
  );
}

/** Where a claim reference in a routing table goes: that claim in the case workspace. */
const caseHref = (ref: string) => `/case-workspace?claim=${encodeURIComponent(ref)}`;
/** Open the case workspace in the app (no reload); a modified click keeps the browser's own behaviour. */
function openCase(e: React.MouseEvent<HTMLAnchorElement>, ref: string) {
  e.stopPropagation();
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  window.history.pushState({}, '', caseHref(ref));
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0 });
}

export function RoutingTable({ rows, selected, onPick }: { rows: RoutingRow[]; selected?: string | null; onPick: (ref: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="ct-table" data-testid="routing-table">
        <thead><tr><th>Claim</th><th>Route and why</th><th>Payment</th><th>Human review</th><th className="text-right">Amount</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.claim_ref} data-route-row={r.light} onClick={() => onPick(r.claim_ref)} className={selected === r.claim_ref ? 'is-selected' : undefined} aria-selected={selected === r.claim_ref}>
            <td><a className="ct-link-strong" href={caseHref(r.claim_ref)} onClick={(e) => openCase(e, r.claim_ref)} data-testid={`route-open-case-${r.claim_ref}`}>{r.claim_ref}</a><div className="ct-sub">{r.source === 'scenario_book' ? 'Scenario book' : r.policy_ref}</div></td>
            <td><RouteBadge light={r.light} />{r.also_check_data && <span className="gl-light gl-not_assessed gl-sm rt-also">NOT FULLY ASSESSED</span>}<div className="ct-sub">{r.line}</div></td>
            <td>{r.payment_status === 'paid' ? `Paid ${formatEventWhen(r.paid_at!)}` : 'Not recorded'}</td>
            <td>{STATUS_WORD[r.human_review_status]}</td>
            <td className="text-right ct-money">{rands(r.amount_cents)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** Shown instead of routing to a signed-in role the server does not let read it (an administrator). */
export function RoutingNotForRole({ title }: { title: string }) {
  return <section className="ct-card" aria-label={title}><h3>{title}</h3><p className="ct-sub" role="status" data-testid="routing-not-for-role">{ROUTING_NOT_FOR_ROLE}</p></section>;
}

/** The 12 synthetic routing scenarios (or any source) with their real counts and the same detail view. */
export function ClaimRoutingPanel({ source }: { source?: RoutingRow['source'] }) {
  const { data, error, loading, notForRole, signInNeeded } = useClaimRouting();
  const [filter, setFilter] = React.useState<RouteLight | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const title = source === 'scenario_book' ? 'Routing scenarios' : 'Claim routing';
  if (signInNeeded) return null;
  // The scenario panel is sample material, not this organisation's claims: a role that cannot read
  // routes already sees one plain refusal on the page, so this panel stays out of the way.
  if (notForRole) return source === 'scenario_book' ? null : <RoutingNotForRole title={title} />;
  if (error) return <section className="ct-card" aria-label={title}><h3>{title}</h3><p className="pq-bad" role="alert" data-testid="routing-error">{error}</p></section>;
  if (!data) return <section className="ct-card" aria-label={title}><p className="ct-sub">{loading ? 'Loading claim routing…' : ''}</p></section>;
  const all = source ? data.claims.filter((c) => c.source === source) : data.claims;
  if (!all.length) return null;
  const counts = { red: 0, amber: 0, green: 0, not_assessed: 0 } as Record<RouteLight, number>;
  for (const c of all) counts[c.light] += 1;
  const pct = (n: number) => Math.round((n / all.length) * 1000) / 10;
  const metrics = { ...data.metrics, total: all.length, counts, percent: { red: pct(counts.red), amber: pct(counts.amber), green: pct(counts.green), not_assessed: pct(counts.not_assessed) } };
  const rows = filter ? all.filter((c) => c.light === filter) : all;
  return (
    <section className="ct-card rt-panel" aria-label={title} data-testid="claim-routing">
      <header className="rt-head">
        <div><h3>{title}</h3><p className="ct-sub">{source === 'scenario_book'
          ? 'Twelve synthetic claims that show each route: green, amber after payment, red before payout, and not fully assessed. Same rules and screens as the queue above.'
          : 'Every claim gets one light from approved rules.'} Green and amber are paid normally; red waits for a person; incomplete data is never green. {data.label}.</p></div>
      </header>
      <RouteStrip metrics={metrics} active={filter} onPick={(l) => setFilter((cur) => (cur === l ? null : l))} />
      <RoutingTable rows={rows} selected={selected} onPick={setSelected} />
      {selected && <RouteDetail key={selected} claimRef={selected} />}
      <p className="ct-sub">{data.note}</p>
    </section>
  );
}

/** Review lists inside existing screens: amber after payment (Claims queue), red before payout (Needs your OK). */
export function RoutingReviewList({ kind }: { kind: 'red_pre_payout' | 'amber_post_payment' }) {
  const { data, error, notForRole, signInNeeded } = useClaimRouting();
  const [open, setOpen] = React.useState<string | null>(null);
  const red = kind === 'red_pre_payout';
  const title = red ? 'Red: human review before payout' : 'Amber: reviews after payment';
  if (signInNeeded) return null;
  if (notForRole) return <RoutingNotForRole title={title} />;
  if (error) return <section className="ct-card" aria-label={title}><h3>{title}</h3><p className="pq-bad" role="alert">{error}</p></section>;
  if (!data) return null;
  const items = data.reviews.filter((r) => r.kind === kind);
  const outstanding = items.filter((r) => r.status !== 'disposed' && r.status !== 'closed');
  return (
    <section className="ct-card rt-panel" aria-label={title} data-testid={red ? 'red-review-list' : 'amber-review-list'}>
      <header className="rt-head"><div>
        <h3>{title}</h3>
        <p className="ct-sub">{red
          ? 'A person disposes each red claim before payout. Clearing it returns it to the insurer\'s normal process; ClaimTrace never pays, declines or holds anything.'
          : 'These claims were paid normally. A person reviews the reasons afterwards and records the outcome. The payment date is never changed.'}
        {' '}{outstanding.length} outstanding, {items.length - outstanding.length} done.</p>
      </div></header>
      {items.length === 0 ? <p className="ct-sub">No {red ? 'red' : 'amber'} reviews yet.</p> : (
        <div className="overflow-x-auto">
          <table className="ct-table">
            <thead><tr>
              <th>Claim</th>{red ? <><th className="text-right">Amount</th><th>Reason and rule</th><th>Deadline</th></> : <><th>Payment</th><th className="text-right">Amount paid</th><th>Indicators</th></>}
              <th>Evidence</th><th>Owner</th><th>Status</th><th>Outcome</th>
            </tr></thead>
            <tbody>{items.map((r) => (
              <React.Fragment key={r.review_id}>
                <tr data-route-row={red ? 'red' : 'amber'} onClick={() => setOpen((cur) => (cur === r.claim_ref ? null : r.claim_ref))}>
                  <td><button type="button" className="ct-link-strong" onClick={() => setOpen((cur) => (cur === r.claim_ref ? null : r.claim_ref))}>{r.claim_ref}</button></td>
                  {red ? <><td className="text-right ct-money">{rands(r.amount_cents)}</td><td>{r.reasons.map((x) => `${x.rule_id} ${x.rule_name}`).join('; ')}</td><td>{formatEventWhen(r.deadline_at)}</td></>
                    : <><td>{r.payment ? `Paid ${formatEventWhen(r.payment.paid_at)}` : 'Not recorded'}</td><td className="text-right ct-money">{r.payment ? rands(r.payment.amount_paid_cents) : '-'}</td><td>{r.reasons.map((x) => x.rule_name).join('; ')}</td></>}
                  <td>{r.evidence.length} record{r.evidence.length === 1 ? '' : 's'}</td>
                  <td>{r.owner}</td>
                  <td>{STATUS_WORD[r.status]}</td>
                  <td>{r.outcome ? ACTION_WORD[r.outcome] ?? r.outcome : '-'}</td>
                </tr>
                {open === r.claim_ref && <tr className="rt-open-row"><td colSpan={8}><RouteDetail claimRef={r.claim_ref} /></td></tr>}
              </React.Fragment>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Home: routing figures from real records. Suspected exposure, savings and recoveries stay separate. */
export function RoutingMetricsCard() {
  const { data, error } = useClaimRouting();
  if (error || !data) return null;
  const m = data.metrics;
  const fig = (v: number | null, suffix = '') => (v === null ? 'Not enough reviews yet' : `${v}${suffix}`);
  return (
    <section className="ct-card rt-panel" aria-label="Claim routing figures" data-testid="routing-metrics">
      <header className="rt-head"><div><h3>Claim routing</h3><p className="ct-sub">Counted from this workspace's records{data.claims.some((c) => c.source === 'scenario_book') ? `, including the ${data.claims.filter((c) => c.source === 'scenario_book').length} synthetic routing scenarios` : ''}. No assumed rates. {data.label}.</p></div></header>
      <RouteStrip metrics={m} label="Claims by route" />
      <dl className="ct-facts rt-figures">
        <div><dt>Red awaiting review</dt><dd data-testid="metric-red-awaiting">{m.red_awaiting_review}</dd></div>
        <div><dt>Median red review time</dt><dd>{fig(m.red_median_review_minutes, ' minutes')}</dd></div>
        <div><dt>Amber reviews outstanding</dt><dd>{m.amber_outstanding}</dd></div>
        <div><dt>Amber reviews completed</dt><dd>{m.amber_completed}</dd></div>
        <div><dt>Red cleared (false-positive rate)</dt><dd>{m.red_disposed ? `${m.red_cleared} of ${m.red_disposed} (${m.red_cleared_rate}%)` : 'Not enough reviews yet'}</dd></div>
        <div><dt>Confirmed irregularities</dt><dd>{m.confirmed_irregularities}</dd></div>
        <div><dt>Paid without intervention</dt><dd>{m.paid_without_intervention}</dd></div>
        <div><dt>Reviewer outcomes</dt><dd>{Object.keys(m.reviewer_outcomes).length ? Object.entries(m.reviewer_outcomes).map(([k, v]) => `${ACTION_WORD[k] ?? k}: ${v}`).join(' · ') : 'None yet'}</dd></div>
        <div><dt>Suspected exposure (not a saving)</dt><dd>{rands(m.suspected_exposure_cents)}</dd></div>
        <div><dt>Confirmed savings</dt><dd>Recorded in the savings ledger, not here</dd></div>
        <div><dt>Recovered money</dt><dd>Recorded in recovery cases, not here</dd></div>
      </dl>
      <p className="ct-sub">{m.money_note}</p>
    </section>
  );
}

/** The server's route light for one claim, for rows on any screen. */
export function ClaimRouteLight({ claimRef, size = 'sm' }: { claimRef: string; size?: 'sm' | 'lg' }) {
  const { byClaim, error, notForRole, absent, signInNeeded } = useClaimRouting();
  const row = byClaim.get(claimRef);
  return row ? <RiskLight light={row.light} size={size} title={row.line} /> : <PendingLight error={error} notForRole={notForRole} absent={absent} signInNeeded={signInNeeded} />;
}

/** The light-and-sentence banner for one claim (level 1 of the disclosure). */
export function ClaimRouteVerdict({ claimRef, testId }: { claimRef: string; testId: string }) {
  const { byClaim, error, notForRole, absent, signInNeeded } = useClaimRouting();
  const row = byClaim.get(claimRef);
  return (
    <>
      <div className={`gl-verdict gl-${row?.light ?? 'pending'}`} data-testid={testId} data-route-light={row?.light ?? 'pending'}>
        {row ? <RiskLight light={row.light} size="lg" /> : <PendingLight error={error} notForRole={notForRole} absent={absent} signInNeeded={signInNeeded} />}
        <span className="gl-verdict-why">{row ? `${ROUTE_DISPLAY[row.light].sentence} ${row.line}` : signInNeeded || error || notForRole || absent?.title || 'Loading the route from the server.'}</span>
      </div>
      {/* Step 4: below the banner as calm text, never a pill glued inside the verdict. */}
      {row?.also_check_data && <p className="ct-sub">NOT FULLY ASSESSED — some checks on this claim could not run.</p>}
    </>
  );
}

/** Row light attribute for the coloured left edge: the route, or grey while loading / not assessed. */
export function rowLightAttr(row: RoutingRow | undefined): string {
  return !row || row.light === 'not_assessed' ? 'grey' : row.light;
}

/** The versioned rule catalogue: what can colour a claim, who approved it, each product's waiting period. */
export function RuleCatalogueCard() {
  const [cat, setCat] = React.useState<{ catalogue: RuleCatalogue; can_change: boolean } | null>(null);
  const [error, setError] = React.useState('');
  const [edit, setEdit] = React.useState<{ rule_id: string; enabled?: boolean; approval?: 'approve' | 'revoke' } | null>(null);
  const [reason, setReason] = React.useState('');
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const session = storedAuth();
  const notForRole = !!session && !sessionCanSeeRouting(session);
  const load = React.useCallback(() => {
    if (notForRole) return;
    fetch('/api/v1/claim-routing/catalogue', { headers: { ...authHeader() } }).then(async (r) => {
      const body = await r.json().catch(() => ({}));
      if (r.status === 403) { setError(''); setCat(null); return; }
      if (!r.ok) { setError(body?.error?.message || `The rule catalogue did not load (status ${r.status}).`); return; }
      setCat(body); setError('');
    }, () => setError('The ClaimTrace server could not be reached, so the rule catalogue did not load.'));
  }, [notForRole]);
  React.useEffect(load, [load]);
  if (notForRole) return <RoutingNotForRole title="Claim routing rules" />;
  if (error) return <section className="ct-card" aria-label="Claim routing rules"><h3>Claim routing rules</h3><p className="pq-bad" role="alert">{error}</p></section>;
  if (!cat) return null;
  const c = cat.catalogue;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!edit) return; setMsg(null);
    try {
      await postRouting(`/catalogue/rules/${encodeURIComponent(edit.rule_id)}`, { ...edit, reason });
      setMsg({ ok: true, text: `Saved as a new catalogue version. ${edit.rule_id} changed; earlier assessments keep their version.` });
      setEdit(null); setReason(''); load();
    } catch (err) { setMsg({ ok: false, text: (err as Error).message }); }
  };
  return (
    <section className="ct-card rt-panel" aria-label="Claim routing rules" data-testid="rule-catalogue">
      <header className="rt-head"><div>
        <h3>Claim routing rules · {c.catalogue_id} v{c.version}</h3>
        <p className="ct-sub">Only approved and enabled rules count toward a light. Proposed rules are shown but never counted. The pilot approvals are synthetic and illustrative, not an insurer approval. Only a person with the rules permission can change a rule; every change makes a new version and is audited. No AI or agent can change a rule.</p>
      </div></header>
      <div className="overflow-x-auto">
        <table className="ct-table">
          <thead><tr><th>Rule</th><th>Kind</th><th>Enabled</th><th>Approval</th><th>Version</th><th>Effective</th>{cat.can_change && <th>Change</th>}</tr></thead>
          <tbody>{c.rules.map((r) => (
            <tr key={r.rule_id} data-rule={r.rule_id}>
              <td><b>{r.rule_id}</b> {r.name}<div className="ct-sub">{r.description}</div>{r.threshold_note && <div className="ct-sub"><b>Illustrative threshold:</b> {r.threshold_note}</div>}</td>
              <td>{r.kind === 'hard' ? 'Hard (red)' : r.kind === 'combination' ? 'Combination' : 'Soft (amber)'}</td>
              <td>{r.enabled ? 'Yes' : 'No'}</td>
              <td>{r.approval.status === 'approved' ? `Approved${r.approval.synthetic ? ' (synthetic pilot)' : ''}` : 'Proposed, not counted'}</td>
              <td>v{r.version}</td><td>{r.effective_date}</td>
              {cat.can_change && <td>
                <button type="button" className="ct-btn ct-btn-secondary" onClick={() => setEdit({ rule_id: r.rule_id, enabled: !r.enabled })}>{r.enabled ? 'Disable' : 'Enable'}</button>{' '}
                <button type="button" className="ct-btn ct-btn-secondary" onClick={() => setEdit({ rule_id: r.rule_id, approval: r.approval.status === 'approved' ? 'revoke' : 'approve' })}>{r.approval.status === 'approved' ? 'Revoke approval' : 'Approve'}</button>
              </td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {edit && (
        <form className="rt-actions" onSubmit={submit} data-testid="rule-change">
          <strong>{edit.rule_id}: {edit.enabled !== undefined ? (edit.enabled ? 'enable' : 'disable') : edit.approval}</strong>
          <label className="ct-field-label" htmlFor="rule-reason">Reason (goes on the audit record)</label>
          <textarea id="rule-reason" className="ct-textarea" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="rt-action-row"><button type="submit" className="ct-btn ct-btn-primary">Save new version</button><button type="button" className="ct-btn ct-btn-secondary" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'ct-alert is-ok' : 'ct-alert is-risk'}>{msg.text}</p>}
      <h4 className="rt-h">Waiting periods by product</h4>
      <table className="ct-table">
        <thead><tr><th>Product</th><th>Natural death</th><th>Reinstatement</th><th>Exceptions</th><th>Terms</th></tr></thead>
        <tbody>{c.products.map((p) => (
          <tr key={p.product_code}><td><b>{p.product_code}</b> {p.name}</td><td>{p.natural_death_waiting_months} months</td><td>{p.reinstatement_restarts_waiting ? 'Restarts the waiting period' : 'Does not restart it'}</td><td>{p.exceptions.join('; ') || 'None'}</td><td>{p.terms_verified ? `Verified (${p.terms_source})` : 'Not verified: claims on this product are not fully assessed for the waiting period'}</td></tr>
        ))}</tbody>
      </table>
      <p className="ct-sub">Review times ({c.review.status === 'approved' ? 'approved' : 'proposed, illustrative'}): red {c.review.red_review_business_hours} business hours before payout; amber {c.review.amber_review_business_days} business days after payment. {c.review.note}</p>
      {c.history.length > 0 && <details><summary>Change history ({c.history.length})</summary><ul>{c.history.map((h) => <li key={h.version}>v{h.version} {formatEventWhen(h.at)} · {h.rule_id} {h.change} by {h.by} ({h.by_role}): {h.reason}</li>)}</ul></details>}
    </section>
  );
}

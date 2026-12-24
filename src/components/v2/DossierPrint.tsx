import React from 'react';
import { SYNTHETIC_WATERMARK } from '../../lib/demoPreviewWords';
import { Printer } from 'lucide-react';
import { ROUTE_WORD } from '../../lib/engine/routing/display';
import { explanationFor } from '../../lib/engine/routing/explanations';
import type { Dossier } from './WorkspaceScreen';
import { formatEventWhen } from '../../utils/format';
import { HonestStatus, RouteIcon } from './Status';
import { LogoIcon } from './Logo';
import {
  HONEST_LABEL, INTERNAL_CHECKS_ONLY, MANUAL_CHECK_LABEL, ROUTE_WORDS, buildSections, leadCheck, missingItems, rand, stateOfCheck, type ManualVerificationRecord,
} from './model';

// Slice 9, the PDF dossier. Built from the same dossier object as the workspace (the server's claim
// detail), so the printed pages can never say something the screen does not. The browser's own
// "Save as PDF" makes the file: no extra software, nothing leaves the browser. Opening it and printing
// it are both written to the audit trail by the caller.

export interface DossierMeta { orgName: string; preparedBy: string; preparedRole: string; generatedAt: string; sample: boolean }

// Event times come from the one central formatter (Step 2, F10) so print and screen can never
// disagree — SAST-labelled there; here only the missing/invalid wording is the dossier's own.
const when = (iso: string | null | undefined) => {
  if (!iso || !Number.isFinite(Date.parse(iso))) return 'Not on record';
  return formatEventWhen(iso);
};

/** The printable pages. Pure: takes the dossier and who prepared it, renders the same on screen and paper. */
export function DossierDocument({ d, meta }: { d: Dossier; meta: DossierMeta }) {
  const a = d.assessment;
  const light = d.claim.light;
  const open = d.reviews.find((r) => r.status !== 'disposed' && r.status !== 'closed') ?? null;
  const sections = buildSections({
    light, checks: a.checks, manual: d.manual_records ?? [], reviewOpen: Boolean(open),
    reviewActions: d.reviews.reduce((n, r) => n + r.actions.length, 0), historyCount: d.history.length,
  }).filter((s) => s.id !== 'overview' && s.id !== 'notes' && s.id !== 'history');
  const missing = missingItems(a.checks);
  const manual = (d.manual_records ?? []).filter((m): m is ManualVerificationRecord => m.kind === 'verification');
  const corrections = (d.manual_records ?? []).filter((m) => m.kind === 'correction');
  const actions = d.reviews.flatMap((r) => r.actions.map((x) => ({ ...x, kind: r.kind })));
  const counted = a.checks.filter((c) => c.counted);
  return (
    <article className={`v2-dossier is-${light}`} data-testid="v2-dossier" data-light={light} aria-label={`Claim dossier ${d.claim.claim_ref}`}>
      {meta.sample && <p className="v2-dossier-watermark" aria-hidden="true">Synthetic Preview</p>}
      {meta.sample && <p className="v2-watermark" data-testid="v2-dossier-sample-mark">{SYNTHETIC_WATERMARK}</p>}
      <header className="v2-dossier-head">
        <span className="v2-dossier-brand"><LogoIcon size={44} title="ClaimTrace" /><span>ClaimTrace</span></span>
        <div className="v2-dossier-headtext">
          <p className="v2-dossier-kicker">Claim dossier · Confidential · Decision support only</p>
          <h1>{d.claim.claim_ref}</h1>
          <p>{meta.orgName}. Policy {d.claim.policy_ref || 'not on record'}. Claim amount {rand(d.claim.amount_cents)}.{meta.sample ? ' Synthetic data, no real people.' : ''}</p>
        </div>
      </header>

      <section className={`v2-dossier-route is-${light}`} data-testid="v2-dossier-route">
        <RouteIcon light={light} size={30} />
        <div>
          <h2>{ROUTE_WORDS[light].banner}</h2>
          <p>Suggested next step: {ROUTE_WORD[a.recommended_route]}. {a.completeness === 'complete' ? 'Every required check ran.' : 'Not fully assessed: a required check could not run, so this claim can never show as clear.'}</p>
        </div>
      </section>

      <section className="v2-dossier-sec" aria-labelledby="dos-why">
        <h2 id="dos-why">{ROUTE_WORDS[light].why}</h2>
        {counted.length === 0 && missing.length === 0 ? <p>No rule counted against this claim.</p> : null}
        {counted.length > 0 && (
          <ol className="v2-dossier-why">
            {counted.map((c) => {
              const ex = explanationFor(c.rule_id);
              return (
                <li key={c.rule_id}>
                  <p><HonestStatus state={stateOfCheck(c)} /> <strong>{c.rule_id} {c.rule_name}</strong> ({c.kind === 'hard' ? 'hard rule' : c.kind === 'combination' ? 'combination of soft signals' : 'soft rule'})</p>
                  <p>{c.detail}</p>
                  <p className="v2-dossier-small"><strong>Possible innocent reason:</strong> {ex.innocent} <strong>What clears it:</strong> {c.required_verification ?? ex.clears}</p>
                  {c.evidence.length > 0 && <p className="v2-dossier-small"><strong>Evidence:</strong> {c.evidence.map((e) => `${e.label} (${e.ref})`).join('; ')}</p>}
                </li>
              );
            })}
          </ol>
        )}
        {missing.length > 0 && (
          <>
            <h3>Still missing</h3>
            <ul className="v2-dossier-list">{missing.map((m) => <li key={`${m.rule_id}-${m.item}`}><strong>{m.state}</strong> {m.item}{m.insurer_side ? ' (insurer-side check)' : ''}. <span className="v2-dossier-small">{m.why}</span></li>)}</ul>
          </>
        )}
      </section>

      <section className="v2-dossier-sec" aria-labelledby="dos-sections">
        <h2 id="dos-sections">Checks by section</h2>
        <table className="v2-dossier-table">
          <thead><tr><th scope="col">Section</th><th scope="col">Status</th><th scope="col">Headline</th></tr></thead>
          <tbody>
            {sections.map((s) => {
              const lead = leadCheck(s.checks);
              return (
                <tr key={s.id}>
                  <td>{s.n}. {s.title}</td>
                  <td><HonestStatus state={s.state} /></td>
                  <td>{lead ? `${lead.rule_name}: ${lead.detail}` : s.reason || HONEST_LABEL[s.state]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="v2-dossier-sec" aria-labelledby="dos-checks">
        <h2 id="dos-checks">Every check that ran</h2>
        <table className="v2-dossier-table">
          <thead><tr><th scope="col">Rule</th><th scope="col">Result</th><th scope="col">Counted</th><th scope="col">What it found</th></tr></thead>
          <tbody>
            {a.checks.map((c) => (
              <tr key={c.rule_id}>
                <td><strong>{c.rule_id}</strong> {c.rule_name}</td>
                <td><HonestStatus state={stateOfCheck(c)} />{c.simulated ? <span className="v2-dossier-small"> Simulated, not verified</span> : null}</td>
                <td>{c.counted ? 'Yes' : c.not_counted_reason ? `No: ${c.not_counted_reason}` : 'No'}</td>
                <td>{c.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="v2-dossier-sec" aria-labelledby="dos-ext">
        <h2 id="dos-ext">External sources</h2>
        <p data-testid="v2-internal-checks-only"><strong>{INTERNAL_CHECKS_ONLY}</strong>.</p>
        <p className="v2-dossier-small">No live connection to Home Affairs, bank (AVS), SIM and RICA, HPCSA, CIPC, courts or sanctions lists. A source shows as confirmed only when a person logged a manual check with a reference, their name, the date and the file they relied on.</p>
        {manual.length === 0 ? <p>No manual verification has been recorded on this claim.</p> : (
          <table className="v2-dossier-table">
            <thead><tr><th scope="col">Source</th><th scope="col">Outcome</th><th scope="col">Reference</th><th scope="col">Checked by</th><th scope="col">Date</th><th scope="col">File relied on</th></tr></thead>
            <tbody>
              {manual.map((m) => (
                <tr key={m.record_id}>
                  <td>{MANUAL_CHECK_LABEL[m.check] ?? m.check}</td>
                  <td><HonestStatus state={m.outcome === 'confirmed' ? 'pass' : 'review'} /> {m.outcome.replace('_', ' ')}</td>
                  <td>{m.reference}</td>
                  <td>{m.verifier_name}</td>
                  <td>{m.verified_on}</td>
                  <td>{m.proof_name} <code className="v2-dossier-code">{m.proof_sha256.slice(0, 12)}…</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {corrections.length > 0 && (
          <>
            <h3>Corrections to what was read</h3>
            <ul className="v2-dossier-list">{corrections.map((c) => c.kind === 'correction' && <li key={c.record_id}>{c.field}: read “{c.read_value}”, corrected to “{c.corrected_value}”. Reason: {c.reason}. {when(c.recorded_at)}.</li>)}</ul>
          </>
        )}
      </section>

      <section className="v2-dossier-sec" aria-labelledby="dos-dec">
        <h2 id="dos-dec">Decisions and payment</h2>
        {actions.length === 0 ? <p>No person has recorded a decision on this claim yet.</p> : (
          <table className="v2-dossier-table">
            <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Reason</th></tr></thead>
            <tbody>{actions.map((x, i) => <tr key={i}><td>{when(x.at)}</td><td>{x.by_role.replace(/_/g, ' ')}</td><td>{x.action.replace(/_/g, ' ')}</td><td>{x.reason}</td></tr>)}</tbody>
          </table>
        )}
        <p>{d.payment ? `Payment recorded: ${rand(d.payment.amount_paid_cents)} on ${when(d.payment.paid_at)}, reference ${d.payment.payment_ref}.` : 'No payment has been recorded in ClaimTrace for this claim.'}</p>
      </section>

      <section className="v2-dossier-sec" aria-labelledby="dos-trail">
        <h2 id="dos-trail">Assessment record</h2>
        <dl className="v2-dossier-dl">
          <div><dt>Assessed</dt><dd>{when(a.assessed_at)}</dd></div>
          <div><dt>Rules version</dt><dd>{a.catalogue_id} v{a.catalogue_version}</dd></div>
          <div><dt>Inputs fingerprint (SHA-256)</dt><dd><code className="v2-dossier-code">{a.inputs_sha256}</code></dd></div>
          <div><dt>Earlier assessments</dt><dd>{d.history.length > 1 ? d.history.map((h) => `${when(h.assessed_at)} ${ROUTE_WORDS[h.light].word}`).join('; ') : 'None'}</dd></div>
        </dl>
        {d.audit.length > 0 && (
          <>
            <h3>Audit trail (latest 15)</h3>
            <ul className="v2-dossier-list">{d.audit.slice(-15).reverse().map((x) => <li key={x.audit_id}>{when(x.at)}: {x.action.replace(/[._]/g, ' ')} by {x.actor_role.replace(/_/g, ' ')}</li>)}</ul>
          </>
        )}
      </section>

      <footer className="v2-dossier-foot">
        <p>Prepared by {meta.preparedBy}{meta.preparedRole ? ` (${meta.preparedRole.replace(/_/g, ' ')})` : ''} on {when(meta.generatedAt)}. Opening and printing this dossier are recorded in the audit trail.</p>
        <p>Decision support only. These are leads for a person to weigh, not findings. A person decides every payout, hold and decline; ClaimTrace never pays, declines or contacts anyone by itself.</p>
      </footer>
    </article>
  );
}

/** The on-screen dossier with its print bar. `onPrint` must record the print before the browser dialog opens. */
export function DossierView({ d, meta, onBack, onPrint }: { d: Dossier; meta: DossierMeta; onBack: () => void; onPrint: () => Promise<void> }) {
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState('');
  const print = async () => {
    setBusy(true); setNote('');
    try { await onPrint(); window.print(); }
    catch { setNote('The print could not be recorded in the audit trail, so it was not started. Try again.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="v2-page v2-dossier-page">
      <div className="v2-dossier-bar" role="toolbar" aria-label="Dossier actions">
        <button type="button" className="v2-btn v2-btn-ghost" onClick={onBack}>Back to the claim</button>
        <span className="v2-muted v2-small">Choose “Save as PDF” in the print window to keep a PDF copy.</span>
        <button type="button" className="v2-btn v2-btn-primary" onClick={() => void print()} disabled={busy} data-testid="v2-dossier-print"><Printer size={18} aria-hidden="true" /> {busy ? 'Recording…' : 'Print or save as PDF'}</button>
      </div>
      {note && <p role="alert" className="v2-note is-warn">{note}</p>}
      <DossierDocument d={d} meta={meta} />
    </div>
  );
}

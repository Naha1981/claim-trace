import React from 'react';
import { X, ArrowRight } from 'lucide-react';
import { fetchFindingEvidence } from '../../lib/routing/useClaimRouting';
import { ROUTE_DISPLAY } from '../../lib/engine/routing/display';
import { formatDateTime } from '../../utils/format';
import type { RouteLight } from '../../lib/engine/routing/types';

// Supporting Evidence panel (PLAN.md §8): one finding, the evidence behind it, and every other claim
// that shares the detail. It reads the server's answer and decides nothing. Bank numbers arrive
// masked; nothing simulated is shown as verified; where ClaimTrace holds no record, it says so.

export type EvidenceState = 'passed' | 'mismatch' | 'needs_review' | 'missing' | 'not_checked' | 'unavailable' | 'simulated';
type Tri = 'same' | 'different' | 'unknown';

export interface FindingEvidenceView {
  synthetic: boolean;
  claim_ref: string;
  header: { rule_id: string; rule_name: string; light: RouteLight; kind: string; rule_version: number | null; catalogue_version: number; assessed_at: string; inputs_sha256: string; check_status: string; counted: boolean; simulated: boolean };
  why: { detail: string; why_it_matters: string | null; innocent_explanation: string; clears_when: string; next_step: string | null; exemption_applied: string | null; claims_sharing: number; first_detected_at: string | null };
  document: { evidence_ref: string | null; doc_type: string; original_on_file: boolean; page: number | null; statement_date: string | null; statement_age_days: number | null; requirement: string; meets_requirement: EvidenceState; extracted_fields: { name: string; masked_value: string; page: number | null; box: unknown; confidence: number | null; position: string }[]; provenance: string; note: string };
  matches: { policy_ref: string; claim_ref: string | null; claim_light: RouteLight | null; link: string | null; no_claim_note: string | null; shared: string[]; relationship: { kind: string; verified: boolean } | null; source_linked: boolean; state: EvidenceState; state_note: string; holder_name_same: Tri; deceased_differs: Tri; policy_differs: Tri; beneficiary_differs: Tri }[];
  verification: { check: string; status: EvidenceState; detail: string; source: string; checked_at: string | null }[];
  people: { providers: { role: string; name: string }[]; declared_links: { policy_ref: string; kind: string; verified: boolean; state: EvidenceState }[]; shared_bank_account: number; shared_phone: number; shared_ids: number; shared_address: { state: EvidenceState; detail: string }; legitimate_explanation: string };
  forensics: { indicators: { label: string; strength: string; evidence_ref: string }[]; metadata: unknown; fingerprint: string | null; upload_history: string[]; note: string };
  status: { items: { label: string; state: EvidenceState }[]; notes: string[]; reviewer_actions: { action: string; by_role: string; at: string; reason: string }[]; outcome: string | null; audit: { at: string; action: string; actor_role: string }[] };
  masking: { applied: boolean; note: string };
  decides: false;
  closing_line: string;
}

/** One word per state, used everywhere on the panel. */
export const STATE_WORD: Record<EvidenceState, string> = {
  passed: 'Passed', mismatch: 'Mismatch', needs_review: 'Needs review', missing: 'Missing',
  not_checked: 'Not checked', unavailable: 'Unavailable', simulated: 'Simulated, not verified',
};
const TRI_WORD: Record<Tri, string> = { same: 'Same', different: 'Different', unknown: 'Unknown' };
const PROVENANCE_WORD: Record<string, string> = { insurer_record: 'Insurer record', live_verification: 'Live verification', simulated: 'Simulated, not verified', uploaded: 'Uploaded', unavailable: 'Unavailable' };

export function StateChip({ state }: { state: EvidenceState }) {
  return <span className={`fe-chip fe-${state}`} data-state={state}>{STATE_WORD[state]}</span>;
}

function Section({ n, title, open = false, children, id }: { n: number; title: string; open?: boolean; children: React.ReactNode; id: string }) {
  return (
    <details className="fe-sec" open={open} data-testid={`fe-section-${id}`}>
      <summary className="fe-sum"><span className="fe-n" aria-hidden="true">{n}</span>{title}</summary>
      <div className="fe-body">{children}</div>
    </details>
  );
}

const when = (iso: string | null) => (iso ? formatDateTime(iso) : 'Not recorded');

/** The panel's content, drawn only from the server's answer. Pure, so a test can render it. */
export function FindingEvidenceBody({ ev, onOpenClaim }: { ev: FindingEvidenceView; onOpenClaim: (claimRef: string) => void }) {
  const h = ev.header;
  const open = (e: React.MouseEvent<HTMLAnchorElement>, ref: string) => { e.preventDefault(); onOpenClaim(ref); };
  return (
    <div className="fe-content" data-testid="finding-evidence" data-rule={h.rule_id} data-claim={ev.claim_ref}>
      <header className={`fe-head fe-light-${h.light}`}>
        <p className="fe-eyebrow">Supporting evidence{ev.synthetic ? ' · Synthetic data, no real people' : ''}</p>
        <h2 className="fe-title" id="fe-title"><span className="fe-rule">{h.rule_id}</span> {h.rule_name}</h2>
        <p className="fe-meta">
          Claim {ev.claim_ref} · {ROUTE_DISPLAY[h.light].label} · {h.kind} rule v{h.rule_version ?? '?'} · assessed {when(h.assessed_at)}
        </p>
        <p className="fe-meta">Inputs fingerprint <code className="fe-code">{h.inputs_sha256.slice(0, 16)}…</code> · {h.counted ? 'Counts toward the light' : 'Does not count toward the light'}</p>
      </header>

      <Section n={1} id="why" title="Why it was flagged" open>
        <p className="fe-p">{ev.why.detail}</p>
        <dl className="fe-dl">
          <div><dt>Policies sharing the detail (this one included)</dt><dd data-testid="fe-claims-sharing">{ev.why.claims_sharing || 'None'}</dd></div>
          <div><dt>First flagged</dt><dd>{ev.why.first_detected_at ? when(ev.why.first_detected_at) : 'Not flagged on any stored assessment'}</dd></div>
          {ev.why.why_it_matters && <div><dt>Why it matters</dt><dd>{ev.why.why_it_matters}</dd></div>}
          {ev.why.exemption_applied && <div><dt>Explained by</dt><dd>{ev.why.exemption_applied}</dd></div>}
        </dl>
        <p className="fe-p"><b>Innocent explanation:</b> {ev.why.innocent_explanation}</p>
        <p className="fe-p"><b>Clears when:</b> {ev.why.clears_when}</p>
        {ev.why.next_step && <p className="fe-p"><b>What to check next:</b> {ev.why.next_step}</p>}
      </Section>

      <Section n={2} id="document" title="The document itself">
        <dl className="fe-dl">
          <div><dt>Record</dt><dd>{ev.document.doc_type}{ev.document.evidence_ref ? <> · <code className="fe-code">{ev.document.evidence_ref}</code></> : ''}</dd></div>
          <div><dt>Where it came from</dt><dd>{PROVENANCE_WORD[ev.document.provenance] ?? ev.document.provenance}</dd></div>
          <div><dt>{ev.document.requirement}</dt><dd><StateChip state={ev.document.meets_requirement} />{ev.document.statement_date ? ` Statement dated ${ev.document.statement_date}` : ' No statement date on record'}</dd></div>
        </dl>
        {ev.document.extracted_fields.length > 0 && (
          <table className="fe-table" data-testid="fe-fields">
            <thead><tr><th>Field</th><th>Value</th><th>Page</th><th>Position</th></tr></thead>
            <tbody>{ev.document.extracted_fields.map((x) => (
              <tr key={x.name}><td>{x.name}</td><td><code className="fe-code fe-nowrap" data-testid="fe-masked-account">{x.masked_value}</code></td><td>{x.page ?? 'Not recorded'}</td><td>{x.position}</td></tr>
            ))}</tbody>
          </table>
        )}
        <p className="fe-note" data-testid="fe-document-note">{ev.document.note}</p>
        <p className="fe-note">{ev.masking.note}</p>
      </Section>

      <Section n={3} id="matches" title={`Cross-claim matches (${ev.matches.length})`} open>
        {ev.matches.length === 0 ? (
          <p className="fe-note" data-testid="fe-no-matches">No other policy in the book shares this claim's bank account, phone or beneficiary.</p>
        ) : (
          <ul className="fe-matches" data-testid="fe-matches">
            {ev.matches.map((m) => (
              <li key={m.policy_ref} className="fe-match" data-testid="fe-match" data-policy={m.policy_ref}>
                <div className="fe-match-top">
                  {m.link && m.claim_ref ? (
                    <a className="fe-link" href={m.link} onClick={(e) => open(e, m.claim_ref!)} data-testid="fe-related-claim">
                      {m.claim_ref} <ArrowRight size={13} aria-hidden="true" />
                    </a>
                  ) : <b>{m.policy_ref}</b>}
                  {m.claim_light && <span className={`fe-light fe-light-${m.claim_light}`}>{ROUTE_DISPLAY[m.claim_light].label}</span>}
                  <StateChip state={m.state} />
                </div>
                <p className="fe-small">Policy {m.policy_ref} · shares the {m.shared.join(', ')}</p>
                <p className="fe-small">{m.state_note}</p>
                {m.no_claim_note && <p className="fe-small">{m.no_claim_note}</p>}
                <p className="fe-small">Account holder name: {TRI_WORD[m.holder_name_same]} · Deceased: {TRI_WORD[m.deceased_differs]} · Beneficiary: {TRI_WORD[m.beneficiary_differs]} · Policy: {TRI_WORD[m.policy_differs]}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section n={4} id="verification" title="Verification results">
        <table className="fe-table" data-testid="fe-verification">
          <thead><tr><th>Check</th><th>Result</th><th>Source and time</th></tr></thead>
          <tbody>{ev.verification.map((v) => (
            <tr key={v.check}><td>{v.check}<br /><small>{v.detail}</small></td><td><StateChip state={v.status} /></td><td>{v.source}<br /><small>{when(v.checked_at)}</small></td></tr>
          ))}</tbody>
        </table>
      </Section>

      <Section n={5} id="people" title="People and providers">
        <dl className="fe-dl">
          <div><dt>Providers on the claim</dt><dd>{ev.people.providers.length ? ev.people.providers.map((p) => `${p.role}: ${p.name}`).join('; ') : 'None on record'}</dd></div>
          <div><dt>Declared relationships</dt><dd>{ev.people.declared_links.length ? ev.people.declared_links.map((l) => (
            <span key={l.policy_ref} className="fe-inline">{l.kind} with {l.policy_ref} <StateChip state={l.state} /></span>
          )) : 'None declared'}</dd></div>
          <div><dt>Matches by detail</dt><dd>Bank account {ev.people.shared_bank_account} · Phone {ev.people.shared_phone} · Beneficiary {ev.people.shared_ids}</dd></div>
          <div><dt>Address</dt><dd><StateChip state={ev.people.shared_address.state} /> {ev.people.shared_address.detail}</dd></div>
        </dl>
        <p className="fe-p"><b>Legitimate explanation:</b> {ev.people.legitimate_explanation}</p>
      </Section>

      <Section n={6} id="forensics" title="Document forensics">
        {ev.forensics.indicators.length > 0 && (
          <ul className="fe-list">{ev.forensics.indicators.map((i) => <li key={i.evidence_ref + i.label}>{i.label} <small>({i.strength})</small></li>)}</ul>
        )}
        <p className="fe-note">{ev.forensics.note}</p>
      </Section>

      <Section n={7} id="status" title="Status, notes, outcome and audit">
        <ul className="fe-status" data-testid="fe-status">
          {ev.status.items.map((i) => <li key={i.label}><StateChip state={i.state} /> {i.label}</li>)}
        </ul>
        <p className="fe-small"><b>Outcome:</b> {ev.status.outcome ?? 'No person has recorded an outcome yet. Record it on the review, as usual.'}</p>
        {ev.status.reviewer_actions.length > 0 && (
          <ul className="fe-list">{ev.status.reviewer_actions.map((x) => <li key={x.at + x.action}>{when(x.at)} · {x.by_role} · {x.action.replace(/_/g, ' ')}{x.reason ? `: ${x.reason}` : ''}</li>)}</ul>
        )}
        <details className="fe-audit">
          <summary>Audit trail ({ev.status.audit.length})</summary>
          <ul className="fe-list">{ev.status.audit.map((x, i) => <li key={i}>{when(x.at)} · {x.actor_role} · {x.action}</li>)}</ul>
        </details>
      </Section>

      <p className="fe-closing" data-testid="fe-closing">{ev.closing_line}</p>
      <p className="fe-small">ClaimTrace shows leads. A person decides. Nothing on this panel pays, declines, holds or changes a light.</p>
    </div>
  );
}

/** The side panel: loads the finding's evidence and shows it. Esc or the close button returns to the report. */
export function FindingEvidencePanel({ claimRef, ruleId, onClose, onOpenClaim }: { claimRef: string; ruleId: string; onClose: () => void; onOpenClaim: (claimRef: string) => void }) {
  const [ev, setEv] = React.useState<FindingEvidenceView | null>(null);
  const [error, setError] = React.useState('');
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => {
    setEv(null); setError('');
    let live = true;
    fetchFindingEvidence<FindingEvidenceView>(claimRef, ruleId).then((x) => { if (live) setEv(x); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [claimRef, ruleId]);
  React.useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fe-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="fe-panel" role="dialog" aria-modal="true" aria-labelledby="fe-title" data-testid="finding-evidence-panel">
        <div className="fe-bar">
          <span className="fe-bar-title">Supporting evidence · {claimRef} · {ruleId}</span>
          <button ref={closeRef} type="button" className="fe-close" onClick={onClose} aria-label="Close supporting evidence"><X size={18} aria-hidden="true" /></button>
        </div>
        {error ? <p className="fe-error" role="alert" id="fe-title">The supporting evidence did not load. {error}</p>
          : !ev ? <p className="fe-note" role="status" id="fe-title">Loading the supporting evidence…</p>
            : <FindingEvidenceBody ev={ev} onOpenClaim={onOpenClaim} />}
      </aside>
    </div>
  );
}

import React from 'react';
import { Printer, FileDown } from 'lucide-react';
import type { Dossier } from './WorkspaceScreen';
import { V2Link } from './bits';
import { HonestStatus } from './Status';
import { ROUTE_WORDS, rand, stateOfCheck } from './model';
import { ROUTE_WORD } from '../../lib/engine/routing/display';
import { explanationFor } from '../../lib/engine/routing/explanations';
import { CHECKLIST_STATUS_LABEL, SYNTHETIC_WATERMARK, tr4716Checklist, type ChecklistStatus } from '../../lib/demoPreview';
import { useClaimRouting } from '../../lib/routing/useClaimRouting';
import { claimDocuments } from '../../lib/engine/routing/claimDocuments';

// Demo Preview additions to the claim workspace (22 Dec 2026 walkthrough, P0 #1). Shown only in the
// signed-out, opted-in, server-confirmed synthetic preview (useDemoPreview). Every word here comes from
// the fictional claim's own assessment or is labelled synthetic; nothing claims a live source check.

export function Watermark({ testid = 'v2-watermark' }: { testid?: string }) {
  return <p className="v2-watermark" data-testid={testid} role="note">{SYNTHETIC_WATERMARK}</p>;
}

const CHECK_STATE: Record<ChecklistStatus, 'pass' | 'missing' | 'na' | 'not_connected'> = {
  received: 'pass', outstanding: 'missing', not_applicable: 'na', not_connected: 'not_connected',
};

export function PreviewWorkspaceExtras({ d, onPdf, onPrint, onNavigate }: { d: Dossier; onPdf: () => void; onPrint: () => void; onNavigate: (r: string) => void }) {
  const a = d.assessment;
  const routing = useClaimRouting();
  const counted = a.checks.filter((c) => c.counted);
  const checklist = React.useMemo(() => tr4716Checklist(a.light, a.checks, d.timing?.death_type?.value ?? null, claimDocuments(d.claim.claim_ref)), [a, d.timing, d.claim.claim_ref]);
  const evidence = (d.evidence_index ?? []).slice(0, 6);
  const relatedPolicies = [...new Set(a.checks.flatMap((c) => c.related_policies ?? []))];
  const relatedClaims = (routing.data?.claims ?? []).filter((r) => r.claim_ref !== d.claim.claim_ref && (relatedPolicies.includes(r.policy_ref) || r.policy_ref === d.claim.policy_ref)).slice(0, 6);
  const ref = encodeURIComponent(d.claim.claim_ref);
  return (
    <div className="v2-preview-kit" data-testid="v2-preview-kit">
      <Watermark />
      <section className="v2-card v2-pad" aria-labelledby="v2-exec-h" data-testid="v2-exec-summary">
        <div className="v2-preview-head">
          <h2 id="v2-exec-h">Executive Summary</h2>
          <div className="v2-btn-row">
            <button type="button" className="v2-btn v2-btn-ghost" onClick={onPrint} data-testid="v2-print-a4"><Printer size={18} aria-hidden="true" /> Print A4</button>
            <button type="button" className="v2-btn v2-btn-primary" onClick={onPdf} data-testid="v2-download-dossier"><FileDown size={18} aria-hidden="true" /> Download PDF Dossier</button>
          </div>
        </div>
        <p><strong>{ROUTE_WORDS[a.light].banner}.</strong> Fictional claim {d.claim.claim_ref}, {rand(d.claim.amount_cents)}, policy {d.claim.policy_ref || 'not on record'}. Suggested next step: {ROUTE_WORD[a.recommended_route]}.</p>
        <ul className="v2-exec-list">
          <li>{counted.length === 0 ? 'No rule counted against this claim.' : `${counted.length} rule${counted.length === 1 ? '' : 's'} counted: ${counted.map((c) => `${c.rule_id} ${c.rule_name}`).join('; ')}.`}</li>
          <li>{a.completeness === 'complete' ? 'Every required check ran on the claim record.' : 'Not fully assessed: a required check could not run.'}</li>
          <li>Home Affairs, bank (AVS), SIM, HPCSA, CIPC, court and sanctions checks are not connected in this preview. Nothing here was verified against a live source.</li>
          <li>ClaimTrace recommends a route. A person at the insurer decides; nothing here pays, declines or holds a claim.</li>
        </ul>
      </section>
      <div className="v2-preview-grid">
        <section className="v2-card v2-pad" aria-labelledby="v2-tr4716-h" data-testid="v2-tr4716">
          <h2 id="v2-tr4716-h">TR4716 claim pack checklist ({checklist.length} items)</h2>
          <ol className="v2-checklist">
            {checklist.map((i) => (
              <li key={i.n} data-status={i.status}>
                <HonestStatus state={CHECK_STATE[i.status]} compact />
                <span><strong>{i.n}. {i.item}</strong><small>{CHECKLIST_STATUS_LABEL[i.status]}. {i.note}</small></span>
              </li>
            ))}
          </ol>
        </section>
        <div className="v2-preview-col">
          <section className="v2-card v2-pad" aria-labelledby="v2-evprev-h" data-testid="v2-evidence-preview">
            <h2 id="v2-evprev-h">Supporting evidence preview</h2>
            {evidence.length === 0 ? <p className="v2-muted">No evidence reference is cited by this claim&apos;s checks.</p> : (
              <ul className="v2-evprev">
                {evidence.map((e) => <li key={e.ref}><strong>{e.label}</strong><small>Used by {e.rule_ids.join(', ')}. Synthetic record.</small></li>)}
              </ul>
            )}
            <p className="v2-small">Open any section below, then open its supporting evidence or finding details for the full view.</p>
          </section>
          <section className="v2-card v2-pad" aria-labelledby="v2-related-h" data-testid="v2-related-links">
            <h2 id="v2-related-h">Related (fictional)</h2>
            <ul className="v2-related">
              {relatedClaims.map((r) => <li key={r.claim_ref}><V2Link href={`/case-workspace?claim=${encodeURIComponent(r.claim_ref)}`} onNavigate={onNavigate}>{r.claim_ref}</V2Link> <span className="v2-muted">{ROUTE_WORDS[r.light].word}, {r.policy_ref}</span></li>)}
              {relatedPolicies.length > 0 && <li>Policies sharing details: {relatedPolicies.join(', ')}</li>}
              <li><V2Link href={`/needs-ok?claim=${ref}`} onNavigate={onNavigate}>This claim in Needs your OK</V2Link></li>
              <li><V2Link href={`/vault?claim=${ref}`} onNavigate={onNavigate}>This claim&apos;s documents in the Evidence vault</V2Link></li>
              <li><V2Link href={`/claims?route=${a.light}`} onNavigate={onNavigate}>Other {ROUTE_WORDS[a.light].word.toLowerCase()} claims</V2Link></li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

/** The funeral-parlour innocent control on the Green Pass Report: what rule H-01 checked and why a
 *  parlour shared across families never turns a claim red on its own. Read from the claim's H-01 result. */
export function ParlourControl({ d }: { d: Dossier }) {
  const h01 = d.assessment.checks.find((c) => c.rule_id === 'H-01');
  if (!h01) return null;
  const st = stateOfCheck(h01);
  const ex = explanationFor('H-01');
  return (
    <section className="v2-card v2-safeguard" data-testid="v2-parlour-control">
      <h2>Innocent control: funeral parlour</h2>
      <p><HonestStatus state={st} /> {h01.detail}</p>
      <p>{ex.innocent} A verified funeral parlour paid directly is an exemption in rule H-01, so a parlour that lodges for several families is never a red flag on its own.</p>
      {h01.exemption_applied && <p>Exemption on file: {h01.exemption_applied}.</p>}
    </section>
  );
}

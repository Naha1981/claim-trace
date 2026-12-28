import React from 'react';
import { fetchRoutingDetail, type RoutingDetail } from '../../lib/routing/useClaimRouting';
import { claimDocuments } from '../../lib/engine/routing/claimDocuments';
import { formatEventWhen } from '../../utils/format';
import { HONEST_LABEL, INTERNAL_CHECKS_ONLY, ROUTE_WORDS, stateOfCheck } from './model';

// The signed-out sample Sources tab. It lists the records behind one claim's
// routing from the routing detail the preview may already read: attached
// documents, every check with its honest state, cited evidence, missing items
// and the assessment fingerprint. It never calls the signed-in investigation
// endpoint and never describes a synthetic copy as verified against a live source.

const STATE_ORDER = ['mismatch', 'review', 'missing', 'unavailable', 'not_connected', 'not_checked', 'pass', 'na'] as const;
const SOURCE_CHECK_KINDS = new Set(['dha1663', 'dha1680', 'death_cert', 'bank_stmt', 'certifier']);

function docStatus(doc: { kind: string; discrepancy: string | null }): string {
  if (doc.discrepancy) return 'Discrepancy recorded on the document';
  if (SOURCE_CHECK_KINDS.has(doc.kind)) return 'Synthetic copy · source check not connected';
  return 'Synthetic copy on file';
}

export function SourceList({
  claimId,
  onNavigate,
  loadDetail = fetchRoutingDetail,
}: {
  claimId: string;
  onNavigate: (route: string) => void;
  loadDetail?: (ref: string) => Promise<RoutingDetail>;
}) {
  const [detail, setDetail] = React.useState<RoutingDetail | null>(null);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    setLoading(true);
    setDetail(null);
    setError('');
    loadDetail(claimId).then(
      (x) => { if (live) { setDetail(x); setLoading(false); } },
      (e: Error) => { if (live) { setError(e.message); setLoading(false); } },
    );
    return () => { live = false; };
  }, [claimId, loadDetail, reloadKey]);

  const workspacePath = `/case-workspace?claim=${encodeURIComponent(claimId)}`;

  if (loading) {
    return (
      <section aria-label={`Sources for ${claimId}`} data-testid="v2-sources">
        <h3>Sources for {claimId}</h3>
        <p className="v2-sub" role="status">Loading this sample claim’s documents, checks and cited evidence…</p>
      </section>
    );
  }

  if (error || !detail) {
    return (
      <section aria-label={`Sources for ${claimId}`} data-testid="v2-sources">
        <h3>Sources for {claimId}</h3>
        <p className="v2-note is-warn" role="alert">
          <span>The source list for {claimId} could not be loaded yet. {error || 'No routing detail was returned.'}</span>
          <button type="button" className="v2-btn v2-btn-ghost" onClick={() => setReloadKey((k) => k + 1)}>Try again</button>
          <button type="button" className="v2-btn v2-btn-ghost" onClick={() => onNavigate(workspacePath)}>Open claim workspace</button>
        </p>
        <p className="v2-sub">The full signed-in investigation opens after sign-in. It is not run silently in this sample preview.</p>
      </section>
    );
  }

  const a = detail.assessment;
  if (a.claim_ref !== claimId) {
    return (
      <section aria-label={`Sources for ${claimId}`} data-testid="v2-sources">
        <h3>Sources for {claimId}</h3>
        <p className="v2-note is-warn" role="alert">The routing detail returned was for {a.claim_ref}, not {claimId}, so nothing from it is shown here.</p>
      </section>
    );
  }

  const docs = detail.documents ?? claimDocuments(claimId);
  const checks = [...a.checks].sort((x, y) => {
    const byState = STATE_ORDER.indexOf(stateOfCheck(x)) - STATE_ORDER.indexOf(stateOfCheck(y));
    return byState || x.rule_name.localeCompare(y.rule_name);
  });
  const simulatedCount = checks.filter((c) => c.simulated).length;
  const citedRefs = new Set<string>();
  for (const c of checks) for (const e of c.evidence) citedRefs.add(e.ref || e.label);
  for (const d of docs) citedRefs.add(d.evidence_ref);

  return (
    <section aria-label={`Sources for ${claimId}`} data-testid="v2-sources">
      <h3>Sources for {claimId}</h3>
      <p className="v2-sub">
        The records behind this sample claim’s {ROUTE_WORDS[a.light].word} routing ({ROUTE_WORDS[a.light].action}). This is the
        signed-out sample preview: the documents are synthetic copies, {simulatedCount} of {checks.length} checks are simulated,
        and no live Home Affairs, bank, SIM/RICA or other bureau source was checked.
      </p>

      <h4>Documents on file ({docs.length})</h4>
      {docs.length ? (
        <ul className="v2-source-list">
          {docs.map((d) => (
            <li key={d.doc_id}>
              <strong>{d.title}</strong>
              <span className="v2-source-meta">{d.doc_id} · {d.kind.replace(/_/g, ' ')} · {docStatus(d)}</span>
              {d.discrepancy && <span className="v2-source-meta">Discrepancy: {d.discrepancy}</span>}
              <span className="v2-source-meta">Evidence ref: {d.evidence_ref}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="v2-sub">No documents are attached to this claim yet. The document check therefore has no attached document to read.</p>
      )}

      <h4>Checks and cited evidence ({checks.length})</h4>
      {checks.length ? (
        <ul className="v2-source-list">
          {checks.map((c) => (
            <li key={c.rule_id}>
              <strong>{c.rule_id} · {c.rule_name}</strong>{' '}
              <span className="v2-source-state">{HONEST_LABEL[stateOfCheck(c)]}</span>
              {c.simulated && <span className="v2-source-meta">Simulated source — not verified against a live source.</span>}
              <span className="v2-source-meta">{c.detail}</span>
              {c.counted
                ? <span className="v2-source-meta">Counted toward the {ROUTE_WORDS[a.light].word} route.</span>
                : c.not_counted_reason && <span className="v2-source-meta">Did not count toward the route: {c.not_counted_reason}</span>}
              {!!c.evidence.length && (
                <span className="v2-source-meta">Evidence cited: {c.evidence.map((e) => e.label + (e.ref ? ` (${e.ref})` : '')).join('; ')}</span>
              )}
              {!!c.related_policies.length && (
                <span className="v2-source-meta">Related policies: {c.related_policies.join(', ')}</span>
              )}
              {!!c.missing.length && (
                <span className="v2-source-meta">Still missing: {c.missing.join('; ')}</span>
              )}
              {c.required_verification && (
                <span className="v2-source-meta">Next verification: {c.required_verification}</span>
              )}
              {c.exemption_applied && (
                <span className="v2-source-meta">Exemption applied: {c.exemption_applied}</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="v2-sub">No checks ran for this claim, so there are no check sources to list.</p>
      )}

      <h4>Assessment record</h4>
      <dl className="v2-dl">
        <div><dt>Route</dt><dd>{ROUTE_WORDS[a.light].word} — {ROUTE_WORDS[a.light].action}</dd></div>
        <div><dt>Completeness</dt><dd>{a.completeness === 'complete' ? 'Every required check ran' : 'Not fully assessed'}</dd></div>
        <div><dt>Rules</dt><dd>{a.catalogue_id} v{a.catalogue_version}</dd></div>
        <div><dt>Assessed</dt><dd>{formatEventWhen(a.assessed_at)}</dd></div>
        <div><dt>Evidence references</dt><dd>{citedRefs.size} cited across the documents and checks above</dd></div>
        <div><dt>Inputs fingerprint</dt><dd><code>{a.inputs_sha256}</code></dd></div>
      </dl>
      <p className="v2-sub">{INTERNAL_CHECKS_ONLY}. Nothing in this list was verified against a live external source.</p>

      <div className="v2-btn-row">
        <button type="button" className="v2-btn v2-btn-primary" onClick={() => onNavigate(workspacePath)}>Open the full claim workspace</button>
        <button type="button" className="v2-btn v2-btn-ghost" onClick={() => onNavigate(`/vault?claim=${encodeURIComponent(claimId)}`)}>Open sealed evidence</button>
      </div>
      <p className="v2-sub">The full signed-in investigation (stored evidence summaries side by side) opens after you sign in with your workspace. It never runs silently here.</p>
    </section>
  );
}

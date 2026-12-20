import React from 'react';
import { fetchRoutingDetail, type RoutingDetail } from '../../lib/routing/useClaimRouting';
import { reportFrom } from '../../lib/routing/triage';
import { ClaimReportBody } from '../claim-report/ClaimReportView';
import { FindingEvidencePanel } from '../evidence/FindingEvidencePanel';
import { RouteDetail } from '../routing/ClaimRouting';

// A claim the server routes for this person but that is not in this screen's claim book: on a
// sample-data server, the twelve SYN-TL scenario-book claims the claims queue lists. The case
// workspace used to answer "Claim not available" for them, so the queue listed claims nobody could
// open (owner, 20 Dec 2026).
//
// Nothing here is filled in by hand. Everything comes from the server's stored assessment for this
// claim (GET /api/v1/claim-routing/claims/:ref), under the same guard as every other claim: a
// signed-in person in this workspace whose role may read routes; anything else is refused by the
// server and the refusal is shown. The parts are the ones already in use elsewhere: the evidence
// report body (findings, with "Open supporting evidence" on H-01), the Supporting Evidence panel,
// and the route detail with its human review. No light, count or rule is changed here.

export function RoutedClaimCase({ claimRef, onNavigate }: { claimRef: string; onNavigate: (route: string) => void }) {
  const [detail, setDetail] = React.useState<RoutingDetail | null>(null);
  const [error, setError] = React.useState('');
  const [evidenceRule, setEvidenceRule] = React.useState<string | null>(null);
  const closeEvidence = React.useCallback(() => setEvidenceRule(null), []);

  React.useEffect(() => {
    let live = true;
    setDetail(null); setError(''); setEvidenceRule(null);
    fetchRoutingDetail(claimRef).then((d) => { if (live) setDetail(d); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [claimRef]);

  if (error) {
    return (
      <section className="rounded-xl border border-slate-700 bg-slate-900 p-6" data-testid="case-routed-claim-error">
        <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Case workspace</p>
        <h1 className="text-2xl font-semibold text-slate-100 mt-2">Claim not available</h1>
        <p className="text-sm text-slate-300 mt-2" role="alert">{error} No other claim has been opened.</p>
      </section>
    );
  }
  if (!detail) {
    return (
      <section className="rounded-xl border border-slate-700 bg-slate-900 p-6">
        <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Case workspace</p>
        <p className="text-sm text-slate-300 mt-2" role="status">Loading claim {claimRef}…</p>
      </section>
    );
  }

  return (
    <div className="space-y-4" data-testid="case-routed-claim" data-claim={claimRef} data-source={detail.claim.source}>
      <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Case workspace</p>
      <ClaimReportBody report={reportFrom(detail)} onBack={() => onNavigate('/')} onOpenEvidence={setEvidenceRule} />
      <section className="ct-card" aria-label="Route and human review" data-testid="case-routed-review">
        <h2 className="text-sm font-semibold">Route and human review</h2>
        <RouteDetail key={claimRef} claimRef={claimRef} inCase />
      </section>
      {evidenceRule && (
        <FindingEvidencePanel
          claimRef={claimRef}
          ruleId={evidenceRule}
          onClose={closeEvidence}
          onOpenClaim={(ref) => { setEvidenceRule(null); onNavigate(`/claim-report?claim=${encodeURIComponent(ref)}`); }}
        />
      )}
    </div>
  );
}

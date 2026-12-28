import { useEffect, useState } from 'react';
import { InfoNote } from '../components/Note';
import { authHeader } from '../lib/auth/clientAuth';
import { WorkedCaseSelector } from '../components/worked-cases/WorkedCaseSelector';
import { ExecutiveValueBoard } from '../components/worked-cases/ExecutiveValueBoard';
import type { WorkedCaseSummary } from '../lib/demo/workedCases';
import { BOARD, FUTURE_PROTECTION, FEE_ROWS, ROI, ASISA, fmtR } from '../lib/demo/workedExample';
import { card, big, lab, badge } from '../components/worked-cases/shared';
import { setLookingAround } from '../lib/sampleAccess';
import { reloadClaimRouting } from '../lib/routing/useClaimRouting';

// Landing for /see-worked-case-example. Opens without sign-in. Insurer name
// is a variable typed by the viewer. All sample data; nothing is sent.
export function WorkedCaseLanding({ onOpenCase, onSeed }: { onOpenCase: (caseId: string) => void; onSeed?: () => void }) {
  const [insurer, setInsurer] = useState('Sample Insurer');
  const [cases, setCases] = useState<WorkedCaseSummary[]>([]);
  const [isLoading, setLoading] = useState(true);
  const [seedNote, setSeedNote] = useState('');

  useEffect(() => {
    fetch('/api/v1/worked-cases', { headers: authHeader() })
      .then((r) => r.json())
      .then((p) => setCases(p.data ?? []))
      .catch(() => setCases([]))
      .finally(() => setLoading(false));
  }, []);

  const seed = async () => {
    setSeedNote('Loading...');
    try {
      const res = await fetch('/api/v1/worked-example/seed', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tenant-id': 'ten_demo', 'idempotency-key': `worked-example-seed-${Date.now()}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? 'seed failed');
      // Entering the sample workspace: set the same sample flag the sign-in screen's
      // "look around" sets, so the next data load returns the populated fictional book
      // (ledger, recoveries, consent) instead of the empty signed-out shell.
      setLookingAround(true);
      // The visitor has now opted into the sample: refresh the routing desk so the
      // queue shows the full sample book (also covers arriving here after a direct
      // signed-out visit cached the "sign in needed" answer).
      void reloadClaimRouting();
      setSeedNote(`Loaded ${res.status === 200 ? 'previously; existing edits retained' : 'sample cases into the workspace'}. Original sample check for ${data.duplicate_check.claim_id}: duplicate risk ${data.duplicate_check.duplicate_risk_score} (${data.duplicate_check.risk_level}) with ${data.duplicate_check.matches.length} match(es). This is a stored sample result, not a fresh assessment of later edits.`);
    } catch (e) {
      setSeedNote('Could not load the sample case. ' + (e as Error).message);
    }
  };

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: '16px 12px 48px' }}>
      <h1 style={{ fontSize: 22, margin: '4px 0 2px' }}>See worked-out case example<span style={badge}>SAMPLE DATA</span></h1>
      <InfoNote title="About this"><p className="mt-1.5 leading-relaxed">
        Explore how ClaimTrace protects revenue, prevents fraud, and pays valid claims quickly. Fictional sample data. Nothing is sent to anyone.
      </p></InfoNote>

      <label className="ns-page-note" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4, display: 'block', marginBottom: 4 }}>Insurer name (fills the example)</label>
      <input
        aria-label="Insurer name"
        value={insurer}
        onChange={(e) => setInsurer(e.target.value)}
        placeholder="Your insurer's name"
        style={{ width: '100%', boxSizing: 'border-box', fontSize: 16, padding: '10px 12px', borderRadius: 10, border: '1px solid #cbd5e1', marginBottom: 16, background: '#fff', color: '#13283f' }}
      />

      <div style={card} className="ns-light-surface">
        <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 8 }}>Six months at {insurer}<span style={badge}>SAMPLE</span></div>
        <ExecutiveValueBoard
          protectedAmount={BOARD.protectedCents}
          savedAmount={BOARD.savedCents}
          foundAmount={BOARD.foundCents}
          recoveredAmount={BOARD.recoveredCents}
          flaggedAmount={BOARD.flaggedUnconfirmedCents}
          clearedAmount={BOARD.clearedLegitimateCents}
        />
        <p data-testid="worked-tie" style={{ fontSize: 13, color: '#334155', marginTop: 8 }}>These figures are a designed worked example, not read from a real book. To see the same value types move on real ledger rows with evidence, approval, Finance sign-off and bank match, open the <a href="/value-board">Value board</a> and the <a href="/rule-checks">rule checks</a>.</p>
        <details style={{ marginTop: 8 }}>
          <summary style={{ fontSize: 13, fontWeight: 700, color: '#0f766e', cursor: 'pointer' }}>How the counts add up</summary>
          <div style={{ fontSize: 13, color: '#334155', marginTop: 4 }}>
            {BOARD.claimsReviewed.toLocaleString('en-ZA')} reviewed; {BOARD.claimsPaid.toLocaleString('en-ZA')} paid. {BOARD.claimsFlagged} flagged, {BOARD.claimsHeld} held, {BOARD.clearedAfterHold} held then cleared, {BOARD.declinedOrReduced} declined or reduced. {BOARD.wrongfulPaymentsFound} wrongful payments found later; {BOARD.recoveredCases} recovered after bank reconciliation.
          </div>
        </details>
        <details style={{ marginTop: 4 }}>
          <summary style={{ fontSize: 13, fontWeight: 700, color: '#0f766e', cursor: 'pointer' }}>Future protection</summary>
          <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: 13 }}>
            {FUTURE_PROTECTION.map(([k, v]) => <li key={k}>{k}: <strong>{v}</strong></li>)}
          </ul>
        </details>
      </div>

      <WorkedCaseSelector cases={cases} isLoading={isLoading} onOpen={onOpenCase} />

      <div style={card} className="ns-light-surface">
        <button onClick={seed} style={{ background: '#0f766e', color: '#fff', border: 'none', borderRadius: 10, padding: '12px 16px', fontSize: 15, fontWeight: 700, width: '100%', cursor: 'pointer' }}>
          Load these SAMPLE cases into the workspace
        </button>
        <p style={{ fontSize: 13, color: '#475569', margin: '8px 0 0' }}>
          Plainly: the two worked cases above are story examples you can open and read. Loading them also opens the practice workspace — a small fictional book of 22 claims made for clicking around. Its rand totals are small because the book is small. They will not match the six-month board above, and that is expected: the board is a designed example at real insurer scale (12,000 claims), while the practice book is a tiny demo set. Both are sample data; no real money, claims or people are involved anywhere.
        </p>
        {seedNote ? <p style={{ fontSize: 13, color: '#0f766e', margin: '8px 0 0', overflowWrap: 'anywhere' }}>{seedNote}</p> : null}
        {seedNote.startsWith('Loaded') && onSeed ? (
          <button onClick={onSeed} style={{ marginTop: 8, width: '100%', background: '#f1f5f9', color: '#0f172a', border: 'none', borderRadius: 10, padding: '12px 16px', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}>
            Open the investigator queue (Daily Triage)
          </button>
        ) : null}
      </div>

      <div style={card} className="ns-light-surface">
        <div style={{ fontSize: 16, fontWeight: 800 }}>What it would cost<span style={badge}>SAMPLE PRICING - NOT AN OFFER</span></div>
        <p style={{ fontSize: 13, color: '#475569', margin: '4px 0 10px' }}>NahaLabs earns only on value people have verified. Protected revenue is never billed.</p>
        {FEE_ROWS.map((f) => (
          <div key={f.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
            <span style={{ color: '#334155', paddingRight: 8 }}>{f.label}</span>
            <strong>{fmtR(f.feeCents)}</strong>
          </div>
        ))}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 14 }}>
          <div><div style={big}>{fmtR(ROI.feeCents)}</div><div style={lab}>Sample fee, six months</div></div>
          <div><div style={big}>{fmtR(ROI.netBenefitCents)}</div><div style={lab}>Net benefit</div></div>
        </div>
        <p data-testid="net-build" style={{ fontSize: 13, color: '#475569', margin: '12px 0 0' }}>How net benefit is built: saved R3,420,000 + recovered R610,000 - overlap R684,000 = verified value {fmtR(ROI.totalValueCents)}. Less the fee {fmtR(ROI.feeCents)} (the fee lines above added up) = net benefit {fmtR(ROI.netBenefitCents)}.</p>
        <p style={{ fontSize: 15, fontWeight: 700, margin: '12px 0 0' }}>{ROI.multiple} back on every rand of fee</p>
        <p style={{ fontSize: 13, color: '#475569', margin: '4px 0 0' }}>
          Net benefit {fmtR(ROI.netBenefitCents)} / fee {fmtR(ROI.feeCents)} = {ROI.multiple}, a {ROI.roiPct} net return over the fee (net benefit divided by fee, times 100). Fee is {ROI.feePctOfValue} of verified value and {ROI.feePctOfClaimsPaid} of claims paid.
        </p>
        <details style={{ marginTop: 8 }}>
          <summary style={{ fontSize: 13, fontWeight: 700, color: '#0f766e', cursor: 'pointer' }}>Market context (third party)</summary>
          <div style={{ fontSize: 13, color: '#334155', marginTop: 4 }}>
            {ASISA.line} <a href={ASISA.url} target="_blank" rel="noreferrer" style={{ color: '#0f766e' }}>ASISA media release</a>. {ASISA.verified}
          </div>
        </details>
      </div>

      <InfoNote title="About this"><p className="mt-1.5 leading-relaxed">
        All figures on this page are sample figures for demonstration. Recovered counts only after bank reconciliation. Nothing here is sent, billed, or owed.
      </p></InfoNote>
    </div>
  );
}

import React from 'react';
import { type CheckResult, summarise } from '../lib/engine/checkResult';
import { estateChecks, withdrawalChecks } from '../lib/engine/estateRules';
import { applicationChecks, premiumDiversionChecks } from '../lib/engine/applicationRules';
import { deceasedIdentityChecks, unnaturalDeathChecks } from '../lib/engine/deceasedIdentityRules';
import { paymentSafetyChecks } from '../lib/engine/paymentSafetyRules';
import { analyseTimeline } from '../lib/engine/timelineEngine';
import { agentDimensionScores } from '../lib/engine/integrityScores';
import { CATALOGUE_SCENARIOS } from '../lib/engine/catalogueSamples';

// Fixed "today" so the fictional scenarios read the same on every visit.
const DEMO_TODAY = new Date('2026-12-01T00:00:00Z');

export const RESULT_WORDS: Record<CheckResult['status'], string> = {
  lead: 'Lead for review',
  clear: 'Not triggered',
  gap: 'Data gap',
  not_applicable: 'Not applicable',
};

function CheckTable({ rows, id }: { rows: CheckResult[]; id: string }) {
  return <table className="mw-table" data-testid={id}>
    <thead><tr><th>Rule</th><th>Result</th><th>Detail</th><th>Innocent explanation</th><th>Next step for a person</th></tr></thead>
    <tbody>{rows.map(r => <tr key={r.id} data-status={r.status}>
      <td><b>{r.id}</b> {r.rule}</td>
      <td>{RESULT_WORDS[r.status]}{r.status === 'lead' && r.severity === 'priority_review' ? ' (priority)' : ''}</td>
      <td>{r.detail}</td><td>{r.innocent}</td><td>{r.next_step}</td>
    </tr>)}</tbody>
  </table>;
}

function Family({ title, intro, rows, id }: { title: string; intro: string; rows: CheckResult[]; id: string }) {
  const s = summarise(rows);
  return <details className="mw-panel ct-family" data-testid={`${id}-panel`}>
    <summary className="ct-family-head"><h2>{title}</h2><span className="ct-family-counts"><span className={`map-chip ${s.leads ? 'amber' : 'green'}`}>{s.leads} lead{s.leads === 1 ? '' : 's'}</span>{s.gaps > 0 && <span className="map-chip">{s.gaps} gap{s.gaps === 1 ? '' : 's'}</span>}</span></summary>
    <p className="mw-grey">{intro}</p>
    <p data-testid={`${id}-summary`} className="mw-grey"><b>{s.leads}</b> lead(s), {s.priority_leads} priority, <b>{s.gaps}</b> data gap(s). Nothing is held, declined or paid by these checks.</p>
    <CheckTable rows={rows} id={id} />
  </details>;
}

export function CatalogueChecks() {
  const [sid, setSid] = React.useState(CATALOGUE_SCENARIOS[1].id);
  const sc = CATALOGUE_SCENARIOS.find(s => s.id === sid) ?? CATALOGUE_SCENARIOS[0];
  const timeline = analyseTimeline(sc.timeline, undefined, DEMO_TODAY);
  const agent = agentDimensionScores(sc.agent);
  return <div data-testid="catalogue-checks">
    <section className="mw-panel">
      <h2>Catalogue checks</h2>
      <p className="mw-grey">Pick a fictional scenario. Open a family to see each result. A person decides.</p>
      <div role="group" aria-label="Sample scenario">
        {CATALOGUE_SCENARIOS.map(s => <button key={s.id} type="button" className={s.id === sid ? 'mw-btn' : 'mw-btn ghost'} aria-pressed={s.id === sid} onClick={() => setSid(s.id)} style={{ marginRight: 6, marginBottom: 6 }}>{s.title}</button>)}
      </div>
      <p data-testid="scenario-summary">{sc.summary}</p>
    </section>

    <Family id="estate-checks" title="Deceased estate and executor letter" intro="Letter of executorship or Letter of Authority, issuing office, estate number, payee account. Verify with the Master's office; the R250,000 figure is a review aid that counsel confirms." rows={estateChecks(sc.estate, DEMO_TODAY)} />
    <Family id="identity-checks" title="Deceased identity and mortuary trail" intro="Registration, burial order, intake and release order, and how the body was identified. This tool never compares faces; a reviewer's note becomes a data gap to resolve with fingerprints or the mortuary." rows={deceasedIdentityChecks(sc.identity)} />
    <Family id="unnatural-checks" title="Unnatural and accidental deaths" intro="Police case number, forensic post-mortem, certificate versus police report, accidental benefit and exclusion periods. Policy wording and counsel decide exclusions." rows={unnaturalDeathChecks(sc.unnatural)} />
    <Family id="payment-checks" title="Payment safety: callbacks, one-time PINs, bank and beneficiary changes" intro="A callback must use a number from before the claim or a published number, never one from the claim pack. A PIN sent to a recently changed or swapped number does not prove identity." rows={paymentSafetyChecks(sc.payment)} />
    <Family id="withdrawal-checks" title="Withdrawals and disinvestments" intro="Requests on a deceased owner's investment, after contact changes or a SIM swap, to a new or third-party account." rows={withdrawalChecks(sc.withdrawal)} />
    <Family id="application-checks" title="Application misrepresentation" intro="What was declared at application compared with evidence already held. Consistency only: age, health and occupation are never predictors on their own. Medical data stays on the insurer's systems. An underwriter decides materiality." rows={applicationChecks(sc.application, DEMO_TODAY)} />
    <Family id="premium-checks" title="Premium diversion by an agent" intro="Receipts issued against premiums received, customers who say they paid, and collection accounts not on the approved list." rows={premiumDiversionChecks(sc.premium)} />

    <details className="mw-panel ct-family" data-testid="timeline-panel">
      <summary className="ct-family-head"><h2>Claim timeline</h2><span className="ct-family-counts">{sc.timeline.length === 0 ? <span className="map-chip">No events</span> : <><span className={`map-chip ${timeline.leads ? 'amber' : 'green'}`}>{timeline.leads} lead{timeline.leads === 1 ? '' : 's'}</span>{timeline.gaps > 0 && <span className="map-chip">{timeline.gaps} gap{timeline.gaps === 1 ? '' : 's'}</span>}</>}</span></summary>
      <p className="mw-grey">Every dated event in one order, checked against order rules (something happening before it could) and short-gap rules. A missing event is a data gap.</p>
      {sc.timeline.length === 0 ? <p data-testid="timeline-empty">No claim events in this scenario (it is an agent-level case).</p> : <>
        <table className="mw-table" data-testid="timeline-events"><thead><tr><th>When</th><th>Event</th><th>Source</th></tr></thead>
          <tbody>{timeline.timeline.map((e, i) => <tr key={i}><td>{e.at}</td><td>{e.type.replace(/_/g, ' ')}</td><td>{e.source}</td></tr>)}</tbody></table>
        <p data-testid="timeline-summary"><b>{timeline.leads}</b> timeline lead(s), <b>{timeline.gaps}</b> data gap(s).</p>
        {timeline.anomalies.length > 0 && <table className="mw-table" data-testid="timeline-anomalies"><thead><tr><th>Rule</th><th>Result</th><th>Detail</th><th>Innocent explanation</th></tr></thead>
          <tbody>{timeline.anomalies.map((a, i) => <tr key={i} data-status={a.status}><td><b>{a.rule_id}</b> {a.rule}</td><td>{a.status === 'lead' ? 'Lead for review' : 'Data gap'}</td><td>{a.detail}</td><td>{a.innocent}</td></tr>)}</tbody></table>}
      </>}
    </details>

    <details className="mw-panel ct-family" data-testid="agent-dimensions">
      <summary className="ct-family-head"><h2>Agent scores, kept separate: {sc.agent.agent_id}</h2><span className="ct-family-counts"><span className="map-chip">{Object.keys(agent).length} scores</span></span></summary>
      <p className="mw-grey">Sales quality, customer experience and operational reliability are scored apart from integrity, so a careless agent is not mistaken for a dishonest one. A score with no data says so; it never defaults to Trusted.</p>
      <table className="mw-table"><thead><tr><th>Score</th><th>Value</th><th>Band</th><th>What moved it</th><th>Missing inputs</th><th>Recommendation</th></tr></thead>
        <tbody>{Object.values(agent).map(d => <tr key={d.dimension} data-testid={`agent-${d.dimension}`}>
          <td>{d.dimension.replace(/_/g, ' ')}</td><td>{d.score ?? 'No data'}</td><td>{d.band === 'no_data' ? 'No data' : d.band}</td>
          <td>{d.detections.length ? d.detections.map(x => `${x.detail} (innocent: ${x.innocent_explanations[0]})`).join('; ') : 'Nothing'}</td>
          <td>{d.inputs_missing.length ? d.inputs_missing.join(', ') : 'None'}</td><td>{d.recommendation}</td>
        </tr>)}</tbody></table>
    </details>
  </div>;
}

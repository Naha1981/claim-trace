import React from 'react';
import '../manager.css';
import * as C from '../lib/engine/caseRules';
import * as S from '../lib/engine/simRules';
import { formatZar } from '../utils/format';
import { CatalogueChecks } from './CatalogueChecks';
import { fromRandInput } from '../lib/money';

function Rules({ rows, id }: { rows: S.RuleResult[]; id: string }) {
  return <table className="mw-table" data-testid={id}><thead><tr><th>Rule</th><th>Result</th><th>Detail</th><th>Innocent explanation</th></tr></thead><tbody>{rows.map(r => <tr key={r.id}><td>{r.rule}</td><td>{r.fired ? 'Lead for review' : 'Not triggered'}</td><td>{r.detail}</td><td>{r.innocent}</td></tr>)}</tbody></table>;
}
const SPLIT = [
  { claim: 'CLM-2026-00887', requested: 50000, approved: 50000, paid: 0, note: 'Held before payout, sample' },
  { claim: 'CLM-2026-00412', requested: 30000, approved: 30000, paid: 60000, note: 'Paid twice, the repeat is the surplus' },
  { claim: 'CLM-2026-00501', requested: 25000, approved: 10000, paid: 25000, note: 'Paid above the approved amount' },
];
const TABS = [['sim', 'SIM swap'], ['rica', 'RICA'], ['mule', 'Mule accounts'], ['staged', 'Staged incident'], ['pay', 'Payments'], ['catalogue', 'Catalogue']] as const;
type Tab = typeof TABS[number][0];
export function RulesLab() {
  const [tab, setTab] = React.useState<Tab>('sim');
  const [swap, setSwap] = React.useState('2026-10-01T10:00'); const [bank, setBank] = React.useState('2026-10-04T10:00'); const [claim, setClaim] = React.useState('2026-10-08T10:00');
  const [age, setAge] = React.useState(29); const [nums, setNums] = React.useState(2); const [shared, setShared] = React.useState(false);
  const [rn, setRn] = React.useState('A Dlamini'); const [cn, setCn] = React.useState('A Dlamini'); const [ra, setRa] = React.useState('12 Main Rd, Soweto'); const [ca, setCa] = React.useState('9 Hill St, Soweto');
  const [acc, setAcc] = React.useState(45); const [cr, setCr] = React.useState(6); const [py, setPy] = React.useState(4); const [out, setOut] = React.useState(true);
  const [sf, setSf] = React.useState<{ pm: string; acc: string; km: string; inj: string; cover: string; pol: number; shared: number }>({ pm: '2026-10-03T02:00', acc: '2026-10-03T09:00', km: '12', inj: 'no', cover: '10', pol: 2, shared: 1 });
  const staged = C.stagedIncidentChecks({ postMortemDeathAt: sf.pm || null, claimedAccidentAt: sf.acc || null, bodyFoundKmFromPhone: sf.km === '' ? null : Number(sf.km), injuryPatternMatchesDamage: sf.inj === 'unknown' ? null : sf.inj === 'yes', coverStartedOrRaisedDaysBeforeDeath: sf.cover === '' ? null : Number(sf.cover), policiesOnLife: sf.pol, claimsSharingBeneficiaryAddressOrPayer: sf.shared });
  const sim = S.simRules({ swapAt: swap, bankChangeAt: bank, claimAt: claim, simAgeDays: age, numbersIn90Days: nums, sharedNumber: shared });
  const rica = S.ricaMatch(rn, cn, ra, ca); const mule = S.muleRules({ accountAgeDays: acc, creditsLast30Days: cr, distinctPayers: py, paidOutWithin48h: out });
  return <div className="mw-page" data-testid="rules-lab">
    <h1>Rule checks</h1>
    <p className="mw-grey">Change the fictional inputs and see which rules fire. A lead is never a finding.</p>
    <div role="tablist" aria-label="Rule families" className="ct-seg">{TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
    <section className="mw-panel ct-tabs-panel" hidden={tab !== 'sim'}><h2>SIM-swap timing rules (72 hours, 168 hours, 30 days)</h2>
      <label>SIM swap <input type="datetime-local" aria-label="SIM swap" value={swap} onChange={e => setSwap(e.target.value)} /></label> <label>Bank detail change <input type="datetime-local" aria-label="Bank change" value={bank} onChange={e => setBank(e.target.value)} /></label> <label>Claim <input type="datetime-local" aria-label="Claim time" value={claim} onChange={e => setClaim(e.target.value)} /></label>
      <label>SIM age (days) <input type="number" aria-label="SIM age" value={age} onChange={e => setAge(Number(e.target.value))} /></label> <label>Numbers in 90 days <input type="number" aria-label="Numbers" value={nums} onChange={e => setNums(Number(e.target.value))} /></label> <label><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} /> Shared number</label>
      <Rules rows={sim} id="sim-rules" /></section>
    <section className="mw-panel ct-tabs-panel" hidden={tab !== 'rica'}><h2>RICA name and address match</h2>
      <label>RICA name <input aria-label="RICA name" value={rn} onChange={e => setRn(e.target.value)} /></label> <label>Claimant name <input aria-label="Claimant name" value={cn} onChange={e => setCn(e.target.value)} /></label> <label>RICA address <input aria-label="RICA address" value={ra} onChange={e => setRa(e.target.value)} /></label> <label>Claim address <input aria-label="Claim address" value={ca} onChange={e => setCa(e.target.value)} /></label>
      <p data-testid="rica-out">Name: {rica.nameMatch ? 'match' : 'differs'}. Address: {rica.addrMatch ? 'match' : 'differs'}. {rica.note}</p></section>
    <section className="mw-panel ct-tabs-panel" hidden={tab !== 'mule'}><h2>Mule-account rules: age and velocity</h2>
      <label>Account age (days) <input type="number" aria-label="Account age" value={acc} onChange={e => setAcc(Number(e.target.value))} /></label> <label>Credits in 30 days <input type="number" aria-label="Credits" value={cr} onChange={e => setCr(Number(e.target.value))} /></label> <label>Unrelated payers <input type="number" aria-label="Payers" value={py} onChange={e => setPy(Number(e.target.value))} /></label> <label><input type="checkbox" checked={out} onChange={e => setOut(e.target.checked)} /> Paid out within 48 hours</label>
      <Rules rows={mule} id="mule-rules" /></section>
    <section className="mw-panel ct-tabs-panel" hidden={tab !== 'staged'} data-testid="staged"><h2>Staged-incident indicators</h2>
      <p className="mw-grey">A death made to look like a road accident. Missing data shows as a data gap.</p>
      <label>Post-mortem time of death <input type="datetime-local" aria-label="Post-mortem time" value={sf.pm} onChange={e => setSf({ ...sf, pm: e.target.value })} /></label> <label>Claimed accident time <input type="datetime-local" aria-label="Accident time" value={sf.acc} onChange={e => setSf({ ...sf, acc: e.target.value })} /></label> <label>Km between body and last phone location (blank if no data) <input aria-label="Body to phone km" value={sf.km} onChange={e => setSf({ ...sf, km: e.target.value })} /></label> <label>Injuries fit the damage report <select aria-label="Injury fit" value={sf.inj} onChange={e => setSf({ ...sf, inj: e.target.value })}><option>yes</option><option>no</option><option>unknown</option></select></label> <label>Days from cover start or raise to death (blank if unknown) <input aria-label="Cover days" value={sf.cover} onChange={e => setSf({ ...sf, cover: e.target.value })} /></label> <label>Policies on the life <input type="number" aria-label="Policies on life" value={sf.pol} onChange={e => setSf({ ...sf, pol: Number(e.target.value) })} /></label> <label>Other claims sharing beneficiary, address or payer <input type="number" aria-label="Shared claims" value={sf.shared} onChange={e => setSf({ ...sf, shared: Number(e.target.value) })} /></label>
      <table className="mw-table" data-testid="staged-rules"><thead><tr><th>Rule</th><th>Result</th><th>Detail</th><th>Innocent explanation</th><th>Who decides</th></tr></thead><tbody>{staged.map(r => <tr key={r.id}><td>{r.rule}</td><td>{r.gap ? 'Data gap' : r.fired ? 'Lead for review' : 'Not triggered'}</td><td>{r.detail}</td><td>{r.innocent}</td><td>{r.decider}</td></tr>)}</tbody></table></section>
    <section className="mw-panel ct-tabs-panel" hidden={tab !== 'pay'}><h2>Requested, approved and paid per claim</h2>
      <table className="mw-table" data-testid="split"><thead><tr><th>Claim</th><th>Requested</th><th>Approved</th><th>Paid</th><th>Paid above approved</th><th>Note</th></tr></thead><tbody>{SPLIT.map(s => <tr key={s.claim}><td>{s.claim}</td><td>{formatZar(fromRandInput(s.requested))}</td><td>{formatZar(fromRandInput(s.approved))}</td><td>{formatZar(fromRandInput(s.paid))}</td><td>{formatZar(fromRandInput(Math.max(0, s.paid - s.approved)))}</td><td>{s.note}</td></tr>)}</tbody></table>
      <p className="mw-grey">Amounts paid above the approved figure are candidates for a person to review, not recoveries.</p></section>
    <div className="ct-tabs-panel" hidden={tab !== 'catalogue'}><CatalogueChecks /></div>
  </div>;
}

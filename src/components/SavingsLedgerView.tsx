// Constraint brief (refactoring-ui Workflow B, steps 1-3):
// Content ranking: PRIMARY = the money state (six lifecycle stages, big figures).
// SECONDARY = the reconciliation bridge. TERTIARY = the transaction ledger detail.
// The six financial event lifecycle states stay visibly separate (28 Nov alignment
// review, SCREEN_30): prevented is never recovered cash; backtest is never a live
// outcome. Rand found is the vault-sealed, archived statement of countable value,
// with amounts in exact cents and a logged PDF export. Tokens: project scale only,
// two weights, three text colours; tables scroll horizontally on phone.
import { InlineNavLink } from './InlineNavLink';
import { InfoNote } from './Note';
import React from 'react';
import { MoneyBadge, MONEY_MEANING, type MoneyStateId } from './MoneyState';
import type { LedgerEntryInput, RecoveryCaseInput, RoleId } from '../lib/engine/types';
import { evaluateLedgerEntry, summarizeLedger } from '../lib/engine/ledger';
import { lifecycleStages, randFoundParts } from '../lib/engine/ledgerStages';
import { summarizeRecoveryPortfolio } from '../lib/engine/triage';
import { apiFetch, formatZar, formatZarExact, ROLE_LABELS } from '../utils/format';
import { authHeader, storedAuth } from '../lib/auth/clientAuth';
import { summariseApiSavings, type ApiSavingsItem, type ApiSavingsSummary } from '../lib/savings/apiSavingsSummary';
import { safeErrorText } from '../lib/friendlyError';
import { ApiSavingsPanel } from './ApiSavingsPanel';


const LEDGER_TABS = [
  { id: 'position', label: 'Position' },
  { id: 'reconciliation', label: 'Reconciliation' },
  { id: 'transactions', label: 'Transactions' },
] as const;
type LedgerTab = typeof LEDGER_TABS[number]['id'];
// A link such as /savings-ledger#transactions opens that tab.
function ledgerTabFromHash(): LedgerTab {
  try { const h = window.location.hash.slice(1); return LEDGER_TABS.find((t) => t.id === h)?.id ?? 'position'; } catch { return 'position'; }
}

function approvalState(e: LedgerEntryInput): { label: string; tone: string } {
  if (e.cleared_fp) return { label: 'Excluded', tone: 'border-slate-600 bg-slate-800 text-slate-300' };
  if (!e.forensics_signoff || !e.finance_signoff) return { label: 'Pending', tone: 'border-amber-700 bg-amber-950 text-amber-300' };
  return { label: 'Approved', tone: 'border-emerald-700 bg-emerald-950 text-emerald-300' };
}

// Each lifecycle state wears one fixed money colour, icon and label. Fees are a cost, so they get none.
const STAGE_STATE: Record<number, MoneyStateId | undefined> = { 1: 'found', 2: 'protected', 3: 'found', 4: 'recovered', 5: 'recovered' };

export const SavingsLedgerView: React.FC<{
  entries: LedgerEntryInput[];
  recoveryCases: RecoveryCaseInput[];
  activeRole: RoleId;
  onNavigate: (route: import('../routes').NavRoute) => void;
  search: string;
}> = ({ entries, recoveryCases, activeRole, onNavigate, search }) => {
  const [tab, setTabState] = React.useState<LedgerTab>(() => ledgerTabFromHash());
  const [focus, setFocus] = React.useState<string | null>(() => new URLSearchParams(search).get('filter'));
  React.useEffect(() => {
    const next = new URLSearchParams(search).get('filter');
    setFocus(['net', 'protected', 'saved', 'recovered'].includes(next ?? '') ? next : null);
    if (next) setTabState('transactions');
  }, [search]);
  // F-20 single source: the confirmed figure on this screen is the claims-system
  // savings ledger's own total (GET /api/v1/savings-ledger), fetched once here and
  // passed to the panel below — the screen and the ledger can never diverge.
  const [apiSummary, setApiSummary] = React.useState<ApiSavingsSummary | null>(null);
  const [apiReady, setApiReady] = React.useState(false);
  const [apiNote, setApiNote] = React.useState('Loading confirmed savings…');
  React.useEffect(() => {
    let live = true;
    if (!storedAuth()) { setApiNote('Sign in to see savings confirmed through the claims system.'); return () => { live = false; }; }
    fetch('/api/v1/savings-ledger', { headers: { ...authHeader() } })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 401) return setApiNote('Sign in to see savings confirmed through the claims system.');
        if (r.status === 403) return setApiNote('Your role does not see the confirmed savings ledger.');
        if (!r.ok) return setApiNote(`Confirmed savings did not load (status ${r.status}).`);
        const j = await r.json() as { items?: ApiSavingsItem[] };
        setApiSummary(summariseApiSavings(j.items ?? []));
        setApiReady(true);
        setApiNote('');
      })
      .catch(() => { if (live) setApiNote('Confirmed savings did not load: the server could not be reached.'); });
    return () => { live = false; };
  }, []);
  const setTab = (id: LedgerTab) => { setTabState(id); try { window.history.replaceState(window.history.state, '', id === 'position' ? window.location.pathname : `#${id}`); } catch { /* history unavailable */ } };
  const summary = React.useMemo(
    () => summarizeLedger(entries, summarizeRecoveryPortfolio(recoveryCases).total_lost),
    [entries, recoveryCases],
  );
  const stages = React.useMemo(() => lifecycleStages(entries, summary), [entries, summary]);
  // Canonical confirmed figure: once the claims-system ledger has loaded, State 2
  // (Human-confirmed protected) shows ITS confirmed total, not the sample book's.
  const displayStages = React.useMemo(
    () => (apiReady && apiSummary ? stages.map((s) => (s.n === 2 ? { ...s, amount: apiSummary.confirmed_cents / 100 } : s)) : stages),
    [stages, apiReady, apiSummary],
  );
  const rows = React.useMemo(
    () => entries.map((entry) => ({ entry, out: evaluateLedgerEntry(entry) })),
    [entries],
  );
  const visibleRows = React.useMemo(() => rows.filter(({ entry, out }) => {
    if (focus === 'protected') return out.live_protected > 0;
    if (focus === 'saved') return out.futile_spend_avoided > 0;
    if (focus === 'recovered') return out.net_cash_recovered > 0;
    if (focus === 'net') return entry.basis === 'Live' && (out.live_protected > 0 || out.futile_spend_avoided > 0 || out.net_cash_recovered > 0 || out.fp_review_cost > 0 || entry.legal_costs > 0);
    return true;
  }), [rows, focus]);
  const grossProtected = displayStages[0].amount + displayStages[1].amount;
  // Step 8 (D7): the fee is 15% of creditable value (see the attribution model);
  // the old hardcoded worked-example panel was removed so one model shows everywhere.

  return (
    <section aria-label="Savings ledger" className="ct-legacy-merge">
      <div role="tablist" aria-label="Savings ledger views" className="ct-subtabs">
        {LEDGER_TABS.map((x) => <button key={x.id} type="button" role="tab" id={`sl-tab-${x.id}`} aria-controls={`sl-panel-${x.id}`} aria-selected={tab === x.id} className={tab === x.id ? 'is-on' : undefined} onClick={() => setTab(x.id)}>{x.label}</button>)}
      </div>
      <InfoNote title="How the ledger counts"><p className="mt-1.5 leading-relaxed">Prevented losses are never recovered cash. Backtest value is never a live outcome. Each state below is counted separately.</p></InfoNote>

      <div role="tabpanel" id="sl-panel-position" aria-labelledby="sl-tab-position" hidden={tab !== 'position'}>
      {summary.integrity&&(summary.integrity.duplicate_snapshot_count>0||summary.integrity.held_entry_ids.length>0)&&<p role="status">Ledger snapshot review: {summary.integrity.duplicate_snapshot_count} repeated snapshots counted once; {summary.integrity.held_entry_ids.length} missing or conflicting entry identities excluded from totals. Original rows remain available for review. Different entry IDs still require source transaction reconciliation.</p>}

      {/* Financial position: six lifecycle states */}
      <ol className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {displayStages.map((s) => (
          <li key={s.n} className={`ct-stage rounded-xl border border-slate-700 bg-slate-900 p-4 min-w-0${STAGE_STATE[s.n] ? ` is-${STAGE_STATE[s.n]}` : ''}`}>
            <div className="ct-stage-top"><p className="text-xs text-slate-400">State {s.n}</p>{STAGE_STATE[s.n] && <MoneyBadge state={STAGE_STATE[s.n] as MoneyStateId} />}</div>
            <p className="text-sm font-semibold text-slate-100 mt-0.5 break-words">{s.label}</p>
            <p className={`text-xl font-semibold mt-1 break-words ${s.isCost ? 'text-slate-400' : 'text-slate-100'}`}>{formatZarExact(s.amount)}</p>
            <p className="text-xs text-slate-400 mt-1 break-words">{s.meaning}</p>
          </li>
        ))}
      </ol>
      <ApiSavingsPanel summary={apiSummary} note={apiNote} />

      </div>

      <div role="tabpanel" id="sl-panel-reconciliation" aria-labelledby="sl-tab-reconciliation" hidden={tab !== 'reconciliation'}>
      {/* Reconciliation bridge */}
      <div className="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-4">
        <p className="mb-3 text-sm text-slate-300">Analyse financial outcomes conversationally in the <InlineNavLink onClick={() => onNavigate('/workbench')}>Intelligence Workbench</InlineNavLink> — exposure, verified savings and recovered cash stay as separate measures.</p>
        <h2 className="text-sm font-semibold text-slate-100">Reconciliation bridge</h2>
        <dl className="mt-3 space-y-2 text-[13px]">
          <div className="flex justify-between gap-3"><dt className="text-slate-300">Gross protected (potential + confirmed)</dt><dd className="font-semibold text-slate-100 shrink-0">{formatZarExact(grossProtected)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-300">Less: awaiting dual sign-off</dt><dd className="font-semibold text-slate-100 shrink-0">-{formatZarExact(displayStages[0].amount)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-300">Protected: {MONEY_MEANING.protected.toLowerCase()} (net attributable, live)</dt><dd className="font-semibold text-emerald-300 shrink-0">{formatZarExact(summary.incremental_protected_live)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-300">Recovered: cash received, bank-reconciled</dt><dd className="font-semibold text-emerald-300 shrink-0">{formatZarExact(summary.bank_reconciled_cash_received)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-300">Saved: {MONEY_MEANING.saved.toLowerCase()} (counted value)</dt><dd className="font-semibold text-slate-100 shrink-0">{formatZarExact(summary.futile_spend_avoided)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-300">Legal costs and fees spent</dt><dd className="font-semibold text-slate-400 shrink-0">-{formatZarExact(summary.legal_costs_spent)}</dd></div>
          <div className="flex justify-between gap-3 border-t border-slate-700 pt-2"><dt className="text-slate-300">Would have protected (backtest only, never a live outcome)</dt><dd className="font-semibold text-slate-400 shrink-0">{formatZarExact(summary.would_have_protected_backtest)}</dd></div>
        </dl>
      </div>


      </div>

      <div role="tabpanel" id="sl-panel-transactions" aria-labelledby="sl-tab-transactions" hidden={tab !== 'transactions'}>
      {/* Transaction ledger */}
      <div className="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-4">
        {focus && <p role="status" className="mb-3 text-sm text-slate-300">Showing {visibleRows.length} case entries behind this figure. <InlineNavLink onClick={() => onNavigate('/savings-ledger')}>Show all entries</InlineNavLink></p>}
        <InfoNote title="About this"><p className="mt-1.5 leading-relaxed">Fictional sample rows. Every transaction traces to claim, classification, integer-cents calculation, attribution, rule, evidence, sign-off and reconciliation.</p></InfoNote>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[13px] min-w-[560px]">
            <thead>
              <tr className="text-xs text-slate-400 border-b border-slate-700">
                <th className="py-2 pr-3 font-semibold">Claim</th>
                <th className="py-2 pr-3 font-semibold">Gross impact</th>
                <th className="py-2 pr-3 font-semibold">Attribution</th>
                <th className="py-2 pr-3 font-semibold">Evidence</th>
                <th className="py-2 font-semibold">Approval</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ entry, out }) => {
                const ap = approvalState(entry);
                return (
                  <tr key={entry.entry_id} className="border-b border-slate-800 align-top">
                    <td className="py-2 pr-3 text-slate-100 font-semibold whitespace-nowrap">{entry.case_ref}</td>
                    <td className="py-2 pr-3 text-slate-100 whitespace-nowrap">{formatZarExact(entry.amount_at_stake)}</td>
                    <td className="py-2 pr-3 text-slate-300">{out.language_label} · {entry.basis}</td>
                    <td className="py-2 pr-3 text-slate-300 whitespace-nowrap">{entry.entry_id}</td>
                    <td className="py-2"><span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${ap.tone}`}>{ap.label}</span></td>
                  </tr>
              );
              })}
            </tbody>
          </table>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-emerald-300">Traceability detail for every row</summary>
          <ul className="mt-2 space-y-2">
            {visibleRows.map(({ entry, out }) => (
              <li key={entry.entry_id} className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300 break-words">
                <span className="font-semibold text-slate-100">{entry.entry_id}</span> · {entry.event_type} · exact {formatZarExact(entry.amount_at_stake)} (integer-cents arithmetic, rule evaluateLedgerEntry v1) · {entry.basis} basis · sign-off: forensics {entry.forensics_signoff_by ?? 'pending'}, finance {entry.finance_signoff_by ?? 'pending'} · reconciliation: {entry.bank_reconciled ? 'bank-reconciled with transaction reference' : 'not bank-reconciled'} · {out.why_not_counted ?? 'counted rand value'}
              </li>
            ))}
          </ul>
        </details>
        <InfoNote title="About this"><p className="mt-1.5 leading-relaxed">Sign-off and recovery actions: <InlineNavLink onClick={() => onNavigate('/recovery')}>open Recovery desk</InlineNavLink>. Signed in as {ROLE_LABELS[activeRole]} (sample view).</p></InfoNote>
      </div>
      </div>
    </section>
  );
};

export const RandFoundView: React.FC<{
  entries: LedgerEntryInput[];
  recoveryCases: RecoveryCaseInput[];
  vaultValid: boolean;
  activeRole: RoleId;
}> = ({ entries, recoveryCases, vaultValid, activeRole }) => {
  const summary = React.useMemo(
    () => summarizeLedger(entries, summarizeRecoveryPortfolio(recoveryCases).total_lost),
    [entries, recoveryCases],
  );
  const found = React.useMemo(() => {
    const countable = entries
      .map((entry) => ({ entry, out: evaluateLedgerEntry(entry) }))
      .filter(({ out }) => out.is_counted_rand_value);
    const total = countable.reduce((acc, { out }) => acc + out.live_protected + out.net_cash_recovered + out.futile_spend_avoided, 0);
    return { countable, total: Math.round(total * 100) / 100 };
  }, [entries]);
  const parts = React.useMemo(() => randFoundParts(entries), [entries]);
  const [receipt, setReceipt] = React.useState('');

  const exportPdf = async () => {
    try {
      const j = await apiFetch<{ ok: boolean; report_id?: string }>('/api/audit/export-pdf', activeRole, {
        method: 'POST',
        body: JSON.stringify({ filter: 'rand-found', row_count: found.countable.length }),
      });
      setReceipt(`Export logged${j.report_id ? ` · report ${j.report_id}` : ''}. Your browser print dialog opens next; choose Save as PDF.`);
      window.print();
    } catch (e) {
      setReceipt(String(safeErrorText(e)));
    }
  };

  return (
    <section aria-label="Rand found">
      <p className="text-4xl font-semibold text-slate-100 mt-3 break-words">{formatZarExact(found.total)}</p>
      <p className="text-xs text-slate-400 mt-2 break-words" data-testid="rand-found-breakdown">
        {formatZarExact(parts.protected_live)} confirmed protected + {formatZarExact(parts.bank_reconciled_cash)} bank-reconciled cash + {formatZarExact(parts.futile_spend_avoided)} futile spend avoided. Unreconciled cash and unsigned estimates are left out.
      </p>
      <InfoNote title="About this"><p className="mt-1.5 leading-relaxed">Protected, found and recovered are separate. Found value below is human-confirmed and dual-signed; it counts as recovered cash only after bank reconciliation clears ({formatZarExact(summary.bank_reconciled_cash_received)} reconciled so far).</p></InfoNote>

      <ul className="mt-4 space-y-2">
        {found.countable.map(({ entry, out }) => (
          <li key={entry.entry_id} className="rounded-xl border border-slate-700 bg-slate-900 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-100 break-words">{entry.case_ref} · {entry.event_type}</p>
                <p className="text-xs text-slate-400 mt-1 break-words">Archived {entry.event_date} · evidence {entry.entry_id} · {out.language_label}</p>
              </div>
              <p className="text-lg font-semibold text-slate-100 shrink-0 whitespace-nowrap">{formatZarExact(out.live_protected + out.net_cash_recovered + out.futile_spend_avoided)}</p>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-semibold">
              <span className={`rounded-full border px-2 py-0.5 ${vaultValid ? 'border-emerald-700 bg-emerald-950 text-emerald-300' : 'border-slate-600 bg-slate-800 text-slate-300'}`}>{vaultValid ? 'Vault-sealed' : 'Vault seal unverified'}</span>
              <span className="rounded-full border border-emerald-700 bg-emerald-950 text-emerald-300 px-2 py-0.5">Dual sign-off</span>
              <span className={`rounded-full border px-2 py-0.5 ${entry.bank_reconciled ? 'border-emerald-700 bg-emerald-950 text-emerald-300' : 'border-slate-600 bg-slate-800 text-slate-300'}`}>{entry.bank_reconciled ? 'Bank-reconciled' : 'Not yet bank-reconciled'}</span>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-4">
        <button className="rounded-lg border border-emerald-700 bg-emerald-900 text-emerald-100 px-4 py-3 text-sm font-semibold w-full sm:w-auto" onClick={exportPdf}>
          Export PDF statement
        </button>
        <InfoNote title="About this"><p className="mt-1.5 leading-relaxed">Every export is logged in the audit trail with a report ID. Amounts are exact cents from integer-cents arithmetic. Sample statement; never a financial claim against a real insurer.</p></InfoNote>
        {receipt && <p className="text-[13px] text-emerald-300 mt-2 break-words">{receipt}</p>}
      </div>
    </section>
  );
};

import React from 'react';
import type { NavRoute } from '../../routes';
import type {
  ClaimPreviewRecord,
  LedgerEntryInput,
  RecoveryCaseInput,
} from '../../lib/engine/types';
import { summarizeLedger } from '../../lib/engine/ledger';
import { randFoundParts } from '../../lib/engine/ledgerStages';
import { executiveAttribution } from '../../lib/engine/executiveValue';
import { formatCents } from '../../lib/enterprise/format';
import { zarToCents } from '../../lib/engine/enterpriseOperations';
import { DraftDesk, type DraftSource } from './DraftDesk';
import { BankWorkbench } from './BankWorkbench';
import { RiskRadar } from './RiskRadar';
import { useOperations } from './useOperations';
import './operations.css';

const formatZar = (value: number) => formatCents(Math.round(value * 100));

export const ENTERPRISE_ROUTES: NavRoute[] = [
  '/risk-radar',
  '/inquiries',
  '/bank-reconciliation',
  '/legal-escalation',
  '/dispatch',
  '/finance',
  '/document-studio',
];
const moduleLinks: Array<[NavRoute, string]> = [
  ['/risk-radar', 'Risk radar'],
  ['/inquiries', 'Inquiries'],
  ['/bank-reconciliation', 'Bank matching'],
  ['/legal-escalation', 'Legal escalation'],
  ['/dispatch', 'Dispatch centre'],
  ['/finance', 'Finance'],
  ['/document-studio', 'Document studio'],
];

function LegalWorkspace({ cases }: { cases: RecoveryCaseInput[] }) {
  const [caseId, setCaseId] = React.useState(cases[0]?.case_id || '');
  const record = cases.find((item) => item.case_id === caseId);
  const valuesOf = (item?: RecoveryCaseInput) => ({
    proceeds: String(item?.est_sale_proceeds || 0),
    bonds: String(item?.senior_bonds || 0),
    arrears: String(item?.municipal_arrears || 0),
    costs: String(item?.legal_costs || 0),
  });
  const [values, setValues] = React.useState(() => valuesOf(record));
  const [generation, setGeneration] = React.useState(0);
  const [source, setSource] = React.useState<DraftSource | null>(null);
  let net = 0;
  let invalid = '';
  try {
    net =
      zarToCents(values.proceeds) -
      zarToCents(values.bonds) -
      zarToCents(values.arrears) -
      zarToCents(values.costs);
  } catch (cause) {
    invalid = cause instanceof Error ? cause.message : 'Invalid scenario.';
  }
  const makeSource = (): DraftSource => ({
    id: record?.case_id || 'SYN-LEGAL',
    title: record?.case_id || 'General legal review',
    body: `SAMPLE LEGAL REVIEW PACK — NOT FOR ISSUE\nCase: ${record?.case_id || 'Not selected'}\nClaim source: ${record?.claim_ref || 'Not supplied'}\n\nUSER-SUPPLIED SCENARIO ASSUMPTIONS\nEstimated sale proceeds: R ${values.proceeds}\nSenior bonds: R ${values.bonds}\nMunicipal arrears: R ${values.arrears}\nLegal costs: R ${values.costs}\nNet scenario: ${formatCents(net)}\nNo forced-sale discount or recovery probability is assumed in this simple scenario. No asset ownership or legal accessibility has been independently verified.\n\nCOUNSEL REVIEW REQUIRED\nConfirm the lawful basis, source documents, ownership and realisable value, prescription, affordability and applicable procedure. Check primary-residence and communal-tenure safeguards where relevant. Assess proportionality and innocent explanations.\n\n${net <= 0 ? 'The entered scenario is non-positive: do not treat it as an instruction to litigate or book a saving.' : 'A positive scenario is not authority to litigate and does not guarantee recovery.'}\n\nNo demand, court filing, referral or claim decision has been made. Independent counsel must verify facts and approve any legal action separately.`,
  });
  return (
    <>
      <section className="ops-card ops-form">
        <div className="ops-card-heading">
          <h2>Legal escalation & NRV scenarios</h2>
          <span className="enterprise-chip">Counsel review required</span>
        </div>
        <p>
          Test the arithmetic before preparing a source-linked legal review
          pack. These assumptions are not verified valuations.
        </p>
        <label>
          Recovery source
          <select
            value={caseId}
            onChange={(event) => {
              setCaseId(event.target.value);
              setValues(
                valuesOf(
                  cases.find((item) => item.case_id === event.target.value),
                ),
              );
            }}
          >
            {cases.map((item) => (
              <option key={item.case_id} value={item.case_id}>
                {item.case_id} · {item.claim_ref}
              </option>
            ))}
          </select>
        </label>
        <div className="ops-form-grid">
          {(
            [
              ['proceeds', 'Estimated sale proceeds (ZAR)'],
              ['bonds', 'Senior bonds (ZAR)'],
              ['arrears', 'Municipal arrears (ZAR)'],
              ['costs', 'Legal costs (ZAR)'],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                inputMode="decimal"
                value={values[key]}
                onChange={(event) =>
                  setValues((previous) => ({
                    ...previous,
                    [key]: event.target.value,
                  }))
                }
              />
            </label>
          ))}
        </div>
        {invalid ? (
          <p role="alert" className="ops-error">
            {invalid}
          </p>
        ) : (
          <div className="ops-scenario">
            <span>
              Modelled net realisable value · proceeds less bonds, arrears and
              costs
            </span>
            <strong>{formatCents(net)}</strong>
            <p>
              {net <= 0
                ? 'Non-positive scenario. No litigation instruction or saving is created.'
                : 'Positive estimate only. No enforcement authority or recovery guarantee.'}
            </p>
          </div>
        )}
        <button
          className="ops-primary"
          disabled={Boolean(invalid)}
          onClick={() => {
            setSource(makeSource());
            setGeneration((value) => value + 1);
          }}
        >
          Start a draft from this scenario
        </button>
        <small>This starts a new editor; save any current draft first.</small>
      </section>
      <DraftDesk
        key={generation}
        kind="legal"
        sources={[source || makeSource()]}
        intro="Assemble an internal legal review pack with source references, assumptions and counsel questions. No legal process is triggered."
      />
    </>
  );
}

function SavedDocuments({
  claims,
  entries,
  cases,
  dispatch = false,
}: {
  claims: ClaimPreviewRecord[];
  entries: LedgerEntryInput[];
  cases: RecoveryCaseInput[];
  dispatch?: boolean;
}) {
  const { state, error, load } = useOperations();
  const summary = summarizeLedger(entries, 0);
  const attribution = executiveAttribution(summary);
  const randFound = randFoundParts(entries);
  const netVsRandFound = `Net attributable value ${formatZar(attribution.net)} is the attribution rules' gross ${formatZar(attribution.gross)} less review and legal costs ${formatZar(attribution.deductions)}. Rand found ${formatZar(randFound.total)} (Rand found page) is a different measure: protected ${formatZar(randFound.protected_live)} + bank-reconciled cash ${formatZar(randFound.bank_reconciled_cash)} + spend avoided ${formatZar(randFound.futile_spend_avoided)}. The two are not meant to match.`;
  const now = new Date().toISOString();
  const sources: DraftSource[] =
    state?.drafts
      .filter(
        (draft) => draft.status === 'reviewed' && draft.kind !== 'dispatch',
      )
      .map((draft) => ({
        id: draft.id,
        title: `${draft.title} · reviewed content`,
        body: `SAMPLE DISPATCH MANIFEST — NO DELIVERY\nSource document: ${draft.id}\nContent SHA-256: ${draft.content_sha256}\nSource version: ${draft.version}\nSource reference: ${draft.case_ref}\nContent reviewer: ${draft.review?.actor || 'Not recorded'}\n\nPURPOSE\nPrepare this reviewed document for a separate delivery approval. Verify recipient identity, authority to disclose, lawful basis and the exact attachments before any external use.\n\nNo provider is configured. Content review does not authorise sending, filing or payment.`,
      })) || [];
  if (error)
    return (
      <div className="ops-error" role="alert">
        {error}
        <button onClick={() => void load()}>Reload workspace</button>
      </div>
    );
  if (!state) return <p role="status">Loading document register…</p>;
  if (dispatch && !sources.length)
    return (
      <section className="ops-card">
        <h2>Dispatch centre</h2>
        <p>
          No independently reviewed documents are available. Create a draft in
          Inquiries, Legal, Finance or Document Studio, then have a different
          authorised user review its content.
        </p>
        <div className="ops-warning">
          Provider not configured · Nothing has been sent, filed or paid.
        </div>
        <p>
          The dispatch workbench becomes available after a source document has
          been reviewed. Review is not delivery approval.
        </p>
      </section>
    );
  if (!dispatch) {
    sources.splice(
      0,
      sources.length,
      {
        id: 'SYN-BOARD-SNAPSHOT',
        title: 'Board financial snapshot · sample ledger',
        body: `SAMPLE BOARD BRIEFING — NOT A FINANCIAL STATEMENT\nSnapshot prepared: ${now}\nSource: current sample ledger, not a live bank or regulator feed.\n\nNet attributable value: ${formatZar(attribution.net)}\nGross protected plus avoided spend: ${formatZar(attribution.gross)}\nReview and legal costs: ${formatZar(attribution.deductions)}\nBank-reconciled sample cash: ${formatZar(summary.bank_reconciled_cash_received)}\nAgreed repayment plans: ${formatZar(summary.agreed_repayment_plans)}\nBacktest opportunity (excluded from net): ${formatZar(summary.would_have_protected_backtest)}\nAwaiting sign-off: ${summary.awaiting_signoff_count} ledger rows\n\nLedger source IDs: ${entries.map((entry) => entry.entry_id).join(', ') || 'None'}\nClaim source count: ${claims.length}\nRecovery scenario source count: ${cases.length}\n\nNET VS RAND FOUND\n${netVsRandFound}\n\nMEASUREMENT BOUNDARIES\nCash, plans and orders may overlap and must not be summed as distinct pools. No escrow, provider certification or commercial fee is inferred. Verify each original source before circulation. No claim decision or external delivery is authorised.`,
      },
      ...claims.map((claim) => ({
        id: claim.claim_id,
        title: `${claim.claim_id} · investigation briefing`,
        body: `SAMPLE INVESTIGATION BRIEFING — INTERNAL REVIEW\nSource claim: ${claim.claim_id}\nPolicy: ${claim.policy_ref}\nClaimed amount: ${formatZar(claim.claim_amount)}\nSource state: ${claim.status}\nAVS sample state: ${claim.avs_r_status}\n\nReview original source documents, record alternative explanations and assign the next human verification step. Missing or unverified information does not establish fraud.\n\nReviewer findings: [complete with source references]\nNext verification step: [complete]\n\nNo adverse decision, legal instruction or external message is authorised by this document.`,
      })),
    );
  }
  return (
    <>
    {!dispatch && <p role="note" data-testid="net-vs-rand-found" className="ops-note" style={{ margin: '0 0 12px', fontSize: 13 }}>{netVsRandFound}</p>}
    <DraftDesk
      kind={dispatch ? 'dispatch' : 'document'}
      sources={sources}
      intro={
        dispatch
          ? 'Build a dispatch manifest from independently reviewed documents. Provider delivery remains disabled; no timer-based or simulated sending.'
          : 'Create board and investigation documents from current source records. Save revisions, review content independently and export clearly marked draft PDFs.'
      }
    />
    </>
  );
}

export function EnterpriseWorkspace({
  route,
  claims,
  entries,
  cases,
  onNavigate,
}: {
  route: NavRoute;
  claims: ClaimPreviewRecord[];
  entries: LedgerEntryInput[];
  cases: RecoveryCaseInput[];
  onNavigate: (route: NavRoute) => void;
}) {
  const inquirySources: DraftSource[] = claims.map((claim) => ({
    id: claim.claim_id,
    title: `${claim.claim_id} · ${claim.policy_ref}`,
    body: `SAMPLE INQUIRY DRAFT — NOT SENT\nReference: ${claim.claim_id}\n\nHello. We are reviewing the documents supplied for this claim. Please confirm the appropriate contact channel and which outstanding documents can be provided securely.\n\nNo decision has been made on your claim. You may ask for assistance or raise a concern with the insurer's review team. Please do not send identity or banking details in an unsecured message.\n\nReviewer: verify consent, recipient identity, the exact document request and the insurer's approved wording before any external use.`,
  }));
  const invoiceSources: DraftSource[] = [
    {
      id: 'SYN-CONTRACT-REVIEW',
      title: 'Contract review · no approved rate assumed',
      body: 'SAMPLE COMMERCIAL DRAFT — NOT A TAX INVOICE\nEnter only the services, quantities and prices supported by the approved contract. Attach the contract reference and evidence for each billable milestone.\n\nNo performance fee rate, tax registration, credit note, settlement or bank instruction is assumed. This draft does not change savings or cash balances. Independent finance review is required before issue.',
    },
  ];
  return (
    <div className="enterprise-operations">
      <nav className="ops-module-tabs" aria-label="New enterprise modules">
        {moduleLinks.map(([path, label]) => (
          <button
            key={path}
            aria-current={route === path ? 'page' : undefined}
            onClick={() => onNavigate(path)}
          >
            {label}
          </button>
        ))}
      </nav>
      {route === '/risk-radar' && <RiskRadar claims={claims} />}
      {route === '/inquiries' && (
        <DraftDesk
          kind="inquiry"
          sources={inquirySources}
          intro="Prepare source-linked information requests, including WhatsApp and email drafts. Save, revise and route the wording for independent review without contacting anyone."
        />
      )}
      {route === '/bank-reconciliation' && <BankWorkbench />}
      {route === '/legal-escalation' && <LegalWorkspace cases={cases} />}
      {route === '/dispatch' && (
        <SavedDocuments
          claims={claims}
          entries={entries}
          cases={cases}
          dispatch
        />
      )}
      {route === '/finance' && (
        <DraftDesk
          kind="invoice"
          sources={invoiceSources}
          intro="Build a commercial draft with exact-cent line-item arithmetic. Rates come from your inputs—not invented fee tiers or inconsistent mockup totals."
        />
      )}
      {route === '/document-studio' && (
        <SavedDocuments claims={claims} entries={entries} cases={cases} />
      )}
    </div>
  );
}

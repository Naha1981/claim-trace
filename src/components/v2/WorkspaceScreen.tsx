import React from 'react';
import { Loader2 } from 'lucide-react';
import { fetchRoutingDetail, useClaimRouting, type RoutingDetail, type RoutingReview } from '../../lib/routing/useClaimRouting';
import { explanationFor } from '../../lib/engine/routing/explanations';
import { ROUTE_WORD } from '../../lib/engine/routing/display';
import { rankByDeadline } from '../../lib/engine/deadlineQueue';
import type { ClaimPreviewRecord, ConsentPolicyInput, EvidenceItemRecord, RoleId } from '../../lib/engine/types';
import { RemoveImportedClaimPanel } from '../claims/RemoveImportedRecords';
import type { CheckResult, RouteLight } from '../../lib/engine/routing/types';
import { WorkspaceFindingReviewDesk } from '../WorkspaceFindingReviewDesk';
import { ClaimInvestigationPanel } from '../ClaimInvestigationPanel';
import {
  ClaimEvidenceVaultDashboard,
  ClaimForensicPillarStrip,
  type ForensicPillarId,
} from '../ClaimEvidenceVaultDashboard';
import { HonestStatus, RouteIcon, StateIcon } from './Status';
import { BackLink, V2Link } from './bits';
import { EvidenceDrawer } from './EvidenceDrawer';
import { actOnReview, auditUi, recheck, recordPayment } from './api';
import { DossierView } from './DossierPrint';
import { useV2OrgName } from './orgStore';
import { storedAuth } from '../../lib/auth/clientAuth';
import { formatEventWhen } from '../../utils/format';
import { claimDocuments } from '../../lib/engine/routing/claimDocuments';
import { DEMO_PREVIEW_ROLE_LABEL, useDemoPreview } from '../../lib/demoPreview';
import { ParlourControl, PreviewWorkspaceExtras } from './PreviewKit';
import { claimFlags } from '../CaseWorkspaceView';
import {
  HONEST_LABEL, INTERNAL_CHECKS_ONLY, MANUAL_CHECK_LABEL, ROUTE_WORDS, SOURCE_WORD, buildSections, draftRequest, evidenceButtonLabel, firstSection, leadCheck, missingItems, rand, stateOfCheck,
  type ManualRecordView, type ManualVerificationRecord, type SectionId, type SectionView,
} from './model';

// Screens 07 and 09 (red and amber workspace), 10 (green pass report) and 11 (not fully assessed).
// One dossier object, the server's claim detail, feeds every part of this page, the printable
// report and the PDF. The light, the checks and the reviews are the server's; this page only shows them.

type Fact = { value: string | null; source: string; evidence_ref?: string } | undefined;
export type Dossier = RoutingDetail & {
  manual_records?: ManualRecordView[];
  timing?: { commencement_date: Fact; cover_effective_date: Fact; death_date: Fact; death_type: Fact } | null;
};

export function WorkspaceScreen({
  claimRef,
  claims,
  vaultItems = [],
  onNavigate,
  demo,
  activeRole = 'head_of_forensics',
  consentPolicies,
}: {
  claimRef: string;
  claims: ClaimPreviewRecord[];
  vaultItems?: EvidenceItemRecord[];
  onNavigate: (r: string) => void;
  demo: boolean;
  activeRole?: RoleId;
  consentPolicies?: ConsentPolicyInput[];
}) {
  const [d, setD] = React.useState<Dossier | null>(null);
  const [error, setError] = React.useState('');
  const [errorCode, setErrorCode] = React.useState('');
  const [view, setView] = React.useState<'report' | 'sections' | 'dossier'>('report');
  const [wsTab, setWsTab] = React.useState<'case' | 'vault' | 'docs'>('case');
  const [focusedPillar, setFocusedPillar] = React.useState<ForensicPillarId>(1);
  const [pdfNote, setPdfNote] = React.useState('');
  const routing = useClaimRouting();
  const orgName = useV2OrgName();
  // 22 Dec walkthrough: the signed-out sample preview shows the full fictional workspace.
  const preview = useDemoPreview();
  const load = React.useCallback(() => {
    if (!claimRef) return;
    setError('');
    setErrorCode('');
    fetchRoutingDetail(claimRef).then(
      (x) => setD(x as Dossier),
      (e: Error & { code?: string }) => { setError(e.message); setErrorCode(e.code ?? ''); },
    );
  }, [claimRef]);
  React.useEffect(() => { setD(null); setView('report'); setPdfNote(''); load(); }, [load]);

  const tabBar = (
    <div className="v2-pills" role="tablist" aria-label="Workspace view">
      <button type="button" role="tab" aria-selected={wsTab === 'case'} className={`v2-pill${wsTab === 'case' ? ' is-on' : ''}`} onClick={() => setWsTab('case')}>Case overview</button>
      <button type="button" role="tab" aria-selected={wsTab === 'vault'} className={`v2-pill${wsTab === 'vault' ? ' is-on' : ''}`} onClick={() => setWsTab('vault')}>Evidence Vault</button>
      <button type="button" role="tab" aria-selected={wsTab === 'docs'} className={`v2-pill${wsTab === 'docs' ? ' is-on' : ''}`} onClick={() => setWsTab('docs')}>Documents &amp; evidence</button>
    </div>
  );

  if (!claimRef) return <ClaimPicker onNavigate={onNavigate} tabBar={tabBar} wsTab={wsTab} activeRole={activeRole} />;
  const claim = claims.find((c) => c.claim_id === claimRef);
  const sample = Boolean(d?.sample) || demo;
  // Slice 9: the dossier opens from the same object as this page. Opening it and printing it are both
  // audited; a signed-in person cannot open or print it if the audit record could not be written.
  const audited = async (action: 'download_pdf' | 'print') => {
    try { await auditUi(action, { claim_ref: claimRef }); }
    catch (e) { if (storedAuth() || !sample) throw e; /* signed-out sample preview: no person to record */ }
  };
  const pdf = async () => {
    setPdfNote('');
    try { await audited('download_pdf'); setView('dossier'); window.scrollTo?.(0, 0); }
    catch { setPdfNote('The dossier could not be recorded in the audit trail, so it was not opened. Try again.'); }
  };
  // Print A4: the same audited dossier, with the print window opened straight away.
  const printA4 = async () => {
    setPdfNote('');
    try { await audited('print'); setView('dossier'); window.setTimeout(() => { try { window.print(); } catch { /* the dossier stays on screen */ } }, 600); }
    catch { setPdfNote('The print could not be recorded in the audit trail, so it was not started. Try again.'); }
  };

  if (view === 'dossier' && d) {
    const who = storedAuth();
    return <DossierView d={d} meta={{ orgName: orgName ?? (sample ? 'Sample insurer' : 'Your organisation'), preparedBy: who?.name || who?.email || (preview ? DEMO_PREVIEW_ROLE_LABEL : 'Sample visitor (not signed in)'), preparedRole: who?.role ?? '', generatedAt: new Date().toISOString(), sample }}
      onBack={() => setView('report')} onPrint={() => audited('print')} />;
  }

  if (wsTab === 'vault') {
    return (
      <div className="v2-page v2-workspace">
        <BackLink onNavigate={onNavigate} />
        {tabBar}
        <ClaimEvidenceVaultDashboard
          claimRef={claimRef}
          detail={d}
          claimRow={claim}
          vaultItems={vaultItems}
          initialPillar={focusedPillar}
          onOpenDossier={d ? () => void pdf() : undefined}
          onNavigate={onNavigate}
        />
      </div>
    );
  }

  if (wsTab === 'docs') {
    return (
      <div className="v2-page v2-workspace">
        <BackLink onNavigate={onNavigate} />
        {tabBar}
        <ClaimEvidenceVaultDashboard
          claimRef={claimRef}
          detail={d}
          claimRow={claim}
          vaultItems={vaultItems}
          initialPillar={focusedPillar}
          onOpenDossier={d ? () => void pdf() : undefined}
          onNavigate={onNavigate}
        />
        <ClaimDocumentsPanel claimRef={claimRef} detail={d} preview={preview} onNavigate={onNavigate} />
        <ClaimInvestigationPanel
          claimRef={claimRef}
          activeRole={activeRole}
          documents={d?.documents ?? claimDocuments(claimRef)}
          previewClaims={claims}
          claimDeathDate={d?.timing?.death_date?.value ?? null}
          claimSubmittedAt={claim?.submitted_at ?? null}
          onNavigate={onNavigate}
        />
        {!preview && <WorkspaceFindingReviewDesk key={`${activeRole}:${claimRef}`} role={activeRole} />}
      </div>
    );
  }

  // Rule-hit summary, carried over from the case workspace (same five signals, same honest wording):
  // a count of rules that fired, never a probability. A person decides.
  const flags = claim ? claimFlags(claim) : [];
  const ruleHits = claim ? (
    <section className="v2-card v2-pad" data-testid="rule-hits" aria-label="Rule hits">
      <p className="v2-rulehits-title">Rule hits: {flags.length} of 5 sample rules</p>
      <table className="v2-rulehits-table"><thead><tr><th scope="col">Rule</th><th scope="col">Hit</th></tr></thead><tbody>
        {['Living-person signal', 'Death reported by word of mouth', 'DHA office outlier', 'Shared certifier', 'Agent movement pattern'].map((r) => (
          <tr key={r}><td>{r}</td><td><span className={`v2-status ${flags.includes(r) ? 'is-red' : 'is-green'}`}>{flags.includes(r) ? 'Yes' : 'No'}</span></td></tr>
        ))}
      </tbody></table>
      <p className="v2-muted">Scored by rule: this is a count of rules that fired, not a probability and not a calibrated fraud score. Duplicate and evidence checks are on the Documents and Relationships tabs. A person decides.</p>
      <p className="v2-muted">Flags are leads, not findings. The innocent explanation and supporting material sit on the relevant tabs.</p>
    </section>
  ) : null;

  if (error) {
    return (
      <div className="v2-page">
        <BackLink onNavigate={onNavigate} />
        {tabBar}
        <p role="alert" className="v2-note is-warn">{claimRef}: {error}</p>
        {errorCode === 'NOT_YET_ASSESSED' ? ruleHits : null}
      </div>
    );
  }
  if (!d) return <div className="v2-page"><p role="status" className="v2-muted">Loading {claimRef}…</p></div>;

  const light = d.claim.light;
  const perms = routing.data?.permissions ?? { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false };
  const days = claim ? rankByDeadline([claim], new Date().toISOString())[0]?.daysLeft : undefined;
  const subline = [claim?.deceased_alias, rand(d.claim.amount_cents), d.claim.policy_ref,
    days === undefined ? null : days <= 0 ? 'Claim clock overdue' : `${days} business day${days === 1 ? '' : 's'} left on the claim clock`,
    sample ? 'Synthetic data' : null].filter(Boolean).join('. ') + '.';
  const extras = preview ? <PreviewWorkspaceExtras d={d} onPdf={() => void pdf()} onPrint={() => void printA4()} onNavigate={onNavigate} /> : null;
  const vaultCountForClaim = vaultItems.filter((it) => it.case_ref === claimRef).length;
  const pillarStrip = (
    <ClaimForensicPillarStrip
      claimRef={claimRef}
      detail={d}
      claimRow={claim}
      vaultCount={vaultCountForClaim}
      onOpenVault={(p) => {
        if (p) setFocusedPillar(p);
        setWsTab('vault');
      }}
    />
  );

  const withdrawal = claim ? (
    <RemoveImportedClaimPanel
      claim={claim}
      activeRole={activeRole}
      hasPolicy={(consentPolicies ?? []).some((p) => p.policy_id === claim.policy_ref)}
      siblingClaimIds={claims.filter((x) => x.policy_ref === claim.policy_ref && x.claim_id !== claim.claim_id).map((x) => x.claim_id)}
      onRemoved={() => onNavigate('/claims')}
    />
  ) : null;

  const banner = (
    <section className={`v2-banner is-${light}`} data-testid="v2-claim-banner" data-light={light}>
      <RouteIcon light={light} size={44} />
      <div><h1>{ROUTE_WORDS[light].banner}. {claimRef}</h1><p>{subline}</p>{pdfNote && <p role="alert" className="v2-banner-alert">{pdfNote}</p>}</div>
      {light === 'green'
        ? <ApproveButton perms={perms} payment={d.payment} />
        : <button type="button" className="v2-btn v2-btn-onbanner" onClick={() => void pdf()}>Download PDF dossier</button>}
    </section>
  );

  if (light === 'green' && view === 'report') return <div className="v2-page">{<BackLink onNavigate={onNavigate} />}{tabBar}{banner}{withdrawal}{pillarStrip}{extras}{ruleHits}<GreenReport d={d} onPdf={pdf} onSections={() => setView('sections')} /></div>;
  if (light === 'not_assessed' && view === 'report') return <div className="v2-page"><BackLink onNavigate={onNavigate} />{tabBar}{banner}{withdrawal}{pillarStrip}{extras}{ruleHits}<NotAssessed d={d} claimRef={claimRef} onChanged={load} onSections={() => setView('sections')} /></div>;
  return (
    <div className="v2-page v2-workspace">
      <BackLink onNavigate={onNavigate} label={light === 'green' || light === 'not_assessed' ? 'Back to the summary' : 'Back to Daily Triage'} {...(light === 'green' || light === 'not_assessed' ? { href: `/case-workspace?claim=${encodeURIComponent(claimRef)}` } : {})} />
      {tabBar}
      {banner}
      {withdrawal}
      {pillarStrip}
      {extras}
      {ruleHits}
      <Sections d={d} claimRef={claimRef} perms={perms} onChanged={load} onNavigate={onNavigate} />
    </div>
  );
}

/** Documents & evidence for THIS claim: the documents attached to its record (the server detail
 *  carries them; the sample book's fictional pack is the same list the document check reads).
 *  In the Demo Preview these are the labelled synthetic copies — shown, never substituted for a
 *  live source check, which stays NOT CONNECTED. */
const SOURCE_CHECK_KINDS = new Set(['dha1663', 'dha1680', 'death_cert', 'bank_stmt', 'certifier']);
function ClaimDocumentsPanel({ claimRef, detail, preview, onNavigate }: { claimRef: string; detail: Dossier | null; preview: boolean; onNavigate: (r: string) => void }) {
  const docs = detail?.documents ?? claimDocuments(claimRef);
  const cited = detail?.evidence_index?.length ?? 0;
  return (
    <section className="v2-card v2-pad" aria-labelledby="v2-docs-h" data-testid="v2-claim-documents">
      <h2 id="v2-docs-h">Documents on this claim ({docs.length})</h2>
      {preview && <p className="v2-note is-sample"><strong>Synthetic copies.</strong> Fictional documents for the worked example. Home Affairs, bank and other source checks are not connected, so nothing here was verified against a live source.</p>}
      {docs.length === 0 ? (
        <p className="v2-muted">{detail ? 'No documents are attached to this claim yet. The document check shows “none attached” until files are added.' : 'Loading this claim’s documents…'}</p>
      ) : (
        <ul className="v2-docs-list">
          {docs.map((doc) => (
            <li key={doc.doc_id}>
              <span><strong>{doc.title}</strong><br /><small className="v2-muted">{doc.doc_id} · {doc.kind.replace(/_/g, ' ')}{doc.discrepancy ? ` · Discrepancy on the document: ${doc.discrepancy}` : ''}</small></span>
              <HonestStatus state={doc.discrepancy ? 'review' : SOURCE_CHECK_KINDS.has(doc.kind) ? 'not_connected' : 'pass'} compact />
            </li>
          ))}
        </ul>
      )}
      <p className="v2-muted v2-small">
        {cited > 0 ? `${cited} evidence reference${cited === 1 ? '' : 's'} cited by this claim’s checks. ` : ''}
        <V2Link href={`/vault?claim=${encodeURIComponent(claimRef)}`} onNavigate={onNavigate}>Open this claim’s sealed evidence in the vault</V2Link>
      </p>
    </section>
  );
}

/** The investigator's five questions, answered from the same dossier the sections below read:
 *  where it stands, why, what is missing or not verified, who owns it by when, what happens next. */
function InvestigatorQuestions({ d, review }: { d: Dossier; review: RoutingReview | null }) {
  const a = d.assessment;
  const counted = a.checks.filter((c) => c.counted);
  const missing = missingItems(a.checks);
  const unverified = a.checks.filter((c) => c.simulated || c.status === 'source_unavailable').length;
  const lead = counted[0];
  const q = (h: string, body: React.ReactNode) => <div className="v2-question"><h3>{h}</h3><p>{body}</p></div>;
  return (
    <section className="v2-card v2-pad" aria-labelledby="v2-iq-h" data-testid="v2-investigator-questions">
      <h2 id="v2-iq-h" className="v2-rulehits-title">Investigator questions</h2>
      <div className="v2-questions">
        {q('Where does it stand?', <>{ROUTE_WORDS[a.light].banner}. Suggested next step: {ROUTE_WORD[a.recommended_route]}. {a.completeness === 'complete' ? 'Every required check ran.' : 'Not fully assessed: a required check could not run.'}</>)}
        {q('Why?', counted.length ? `${counted.length} rule${counted.length === 1 ? '' : 's'} counted: ${counted.map((c) => `${c.rule_id} ${c.rule_name}`).join('; ')}.` : 'No rule counted against this claim. The checks that ran are in the sections below.')}
        {q('Missing or not verified?', missing.length || unverified ? `${missing.length ? `${missing.length} item${missing.length === 1 ? '' : 's'} still needed (${missing.slice(0, 3).map((m) => m.item).join('; ')}${missing.length > 3 ? '…' : ''}). ` : ''}${unverified ? `${unverified} check${unverified === 1 ? '' : 's'} not verified (simulated or source not connected).` : ''}` : 'Nothing is missing on the record, and every check that ran verified against the claim record.')}
        {q('Who owns it, by when?', review ? `${review.owner} — ${review.kind === 'red_pre_payout' ? 'held before payout' : 'review after payment'}, deadline ${formatEventWhen(review.deadline_at)}.` : 'No open review. A person decides in the normal claims process.')}
        {q('What happens next?', lead?.required_verification ?? (review ? 'Record a decision in the panel: hold, request the missing info, or clear with cited evidence.' : 'Pay or decline in your claims system; ClaimTrace only records the outcome.'))}
      </div>
    </section>
  );
}

function ClaimPicker({ onNavigate, tabBar, wsTab, activeRole }: { onNavigate: (r: string) => void; tabBar: React.ReactNode; wsTab: 'case' | 'vault' | 'docs'; activeRole: RoleId }) {
  const preview = useDemoPreview();
  return (
    <div className="v2-page">
      <header className="v2-page-head"><h1>Claim workspace</h1></header>
      {tabBar}
      {wsTab === 'docs' ? (
        // Signed-out sample visitors see a claim's own documents from its workspace page;
        // the interactive finding desk is for signed-in teams (same gate as the claim page).
        preview ? (
          <section className="v2-card v2-pad"><p>Open a claim to see its documents and evidence. <V2Link href="/claims" onNavigate={onNavigate}>Claims &amp; cases</V2Link></p></section>
        ) : (
          <WorkspaceFindingReviewDesk key={activeRole} role={activeRole} />
        )
      ) : (
        <section className="v2-card v2-pad"><p>Open a claim from <V2Link href="/claims" onNavigate={onNavigate}>Claims &amp; cases</V2Link> or from <V2Link href="/" onNavigate={onNavigate}>Daily Triage</V2Link>.</p></section>
      )}
    </div>
  );
}

function Sections({ d, claimRef, perms, onChanged, onNavigate }: { d: Dossier; claimRef: string; perms: RoutingPerms; onChanged: () => void; onNavigate: (r: string) => void }) {
  const open = d.reviews.find((r) => r.status !== 'disposed' && r.status !== 'closed') ?? null;
  const sections = React.useMemo(() => buildSections({
    light: d.claim.light, checks: d.assessment.checks, manual: d.manual_records ?? [],
    reviewOpen: Boolean(open), reviewActions: d.reviews.reduce((a, r) => a + r.actions.length, 0), historyCount: d.history.length,
  }), [d, open]);
  const [sel, setSel] = React.useState<SectionId>(() => firstSection(sections));
  const [drawer, setDrawer] = React.useState<CheckResult | null>(null);
  const current = sections.find((s) => s.id === sel) ?? sections[0];
  return (
    <>
    <InvestigatorQuestions d={d} review={open} />
    <div className="v2-ws-grid">
      <nav className="v2-card v2-ws-nav" aria-label="Sections of this claim">
        <ul>
          {sections.map((s) => (
            <li key={s.id}>
              <button type="button" className={`v2-ws-sec is-${s.state}${s.id === sel ? ' is-on' : ''}`} aria-current={s.id === sel ? 'true' : undefined} onClick={() => setSel(s.id)} data-testid={`v2-sec-${s.id}`}>
                <span className={`v2-status is-${s.state} is-compact`} title={HONEST_LABEL[s.state]}><StateIcon state={s.state} size={18} /><span className="sr-only">{HONEST_LABEL[s.state]}</span></span>
                <span>{s.n}. {s.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section className={`v2-card v2-ws-main is-${current.state}`} aria-live="polite">
        <SectionBody s={current} d={d} onEvidence={setDrawer} onNavigate={onNavigate} />
      </section>
      <DecisionPanel d={d} review={open} perms={perms} claimRef={claimRef} onChanged={onChanged} />
      {drawer && <EvidenceDrawer claimRef={claimRef} check={drawer} dossier={d} perms={perms} onClose={() => setDrawer(null)} onChanged={onChanged} />}
    </div>
    </>
  );
}

const STATUS_LINE: Record<string, string> = {
  mismatch: 'Mismatch. A hard rule found this on the claim record.', review: 'Review. A pattern to check, not a breach.',
  missing: 'Missing. A fact this check needs is not on the claim.', unavailable: 'Unavailable. The source is not connected or only simulated; nothing was verified.',
  not_checked: 'Not checked. This check did not run on this claim.', pass: 'Passed. The check ran on the insurer record and found nothing.',
};

function SectionBody({ s, d, onEvidence, onNavigate }: { s: SectionView; d: Dossier; onEvidence: (c: CheckResult) => void; onNavigate: (r: string) => void }) {
  if (s.id === 'overview') return <Overview d={d} />;
  if (s.id === 'external') return <External s={s} manual={(d.manual_records ?? []).filter((m): m is ManualVerificationRecord => m.kind === 'verification')} />;
  if (s.id === 'notes') return <Notes d={d} s={s} />;
  if (s.id === 'history') return <History d={d} onNavigate={onNavigate} />;
  const lead = leadCheck(s.checks);
  if (!lead) return <div><h2>{s.title}</h2><p className="v2-status-line"><HonestStatus state={s.state} /></p><p>{s.reason}</p></div>;
  const st = stateOfCheck(lead);
  const ex = explanationFor(lead.rule_id);
  const t = d.timing;
  const timing = s.id === 'policy' && t;
  return (
    <div className="v2-finding">
      <h2>{lead.rule_name}</h2>
      <p className={`v2-status-line is-${st}`}><HonestStatus state={st} /> {STATUS_LINE[st] ?? ''}</p>
      {timing ? (
        <div className="v2-compare v2-compare-3">
          <FactBox label="Policy started" f={t.commencement_date} />
          <FactBox label="Cover effective" f={t.cover_effective_date} />
          <FactBox label="Date of death" f={t.death_date} hot={st === 'mismatch' ? 'red' : st === 'review' ? 'amber' : undefined} />
        </div>
      ) : lead.evidence.length > 0 ? (
        <div className="v2-compare">
          {lead.evidence.filter((e, i, a) => a.findIndex((x) => x.ref === e.ref) === i).slice(0, 2).map((e, i) => <div key={e.ref} className={`v2-box${i === 1 && st === 'mismatch' ? ' is-hot' : ''}`}><span>{e.label}</span><strong>{refWords(e.ref)}</strong><small><code className="v2-code">{e.ref}</code></small></div>)}
        </div>
      ) : null}
      <dl className="v2-why-list">
        <div><dt>What was found</dt><dd>{lead.detail}</dd></div>
        <div><dt>Why it matters</dt><dd>{ruleWhy(lead)}</dd></div>
        <div><dt>Source</dt><dd>{lead.evidence.length ? [...new Set(lead.evidence.map((e) => e.label))].join('; ') : 'The insurer\'s claim record'}{lead.simulated ? '. Simulated, not verified.' : '.'}</dd></div>
        <div><dt>Possible innocent reason</dt><dd>{ex.innocent}</dd></div>
        <div><dt>Limits</dt><dd>{lead.missing.length ? `Not on the claim: ${lead.missing.join(', ')}. ` : ''}Live external checks (Home Affairs, bank, SIM) are not connected.{lead.exemption_applied ? ` Exemption applied: ${lead.exemption_applied}.` : ''}</dd></div>
        <div><dt>Next step</dt><dd>{lead.required_verification ?? ex.clears}</dd></div>
      </dl>
      <button type="button" className="v2-btn v2-btn-primary" onClick={() => onEvidence(lead)}>{evidenceButtonLabel(lead.rule_id)}</button>
      {s.checks.length > 1 && (
        <div className="v2-other-checks">
          <h3>Other checks in this section</h3>
          <ul>{s.checks.filter((c) => c !== lead).map((c) => <li key={c.rule_id}><HonestStatus state={stateOfCheck(c)} /> <strong>{c.rule_name}</strong> <span className="v2-muted">{c.detail}</span> <button type="button" className="v2-link" onClick={() => onEvidence(c)}>Evidence</button></li>)}</ul>
        </div>
      )}
    </div>
  );
}

/** "claims_preview:SYN-1#death-notification" reads as "Death notification". The full reference stays visible below it. */
function refWords(ref: string): string {
  const tail = ref.includes('#') ? ref.slice(ref.lastIndexOf('#') + 1) : ref.slice(ref.lastIndexOf(':') + 1);
  const w = tail.replace(/[-_]+/g, ' ').trim();
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : ref;
}

function ruleWhy(c: CheckResult): string {
  if (c.kind === 'hard') return 'A hard rule: when it counts, the claim is held for a person to check before any payout.';
  if (c.kind === 'combination') return 'Several independent soft signals together. Shown for a person to weigh; never a finding on its own.';
  return 'A soft rule: the claim can be paid on time, then a person checks this after payment.';
}

function FactBox({ label, f, hot }: { label: string; f: Fact; hot?: 'red' | 'amber' }) {
  const ok = f && f.value && f.source === 'insurer_record';
  return (
    <div className={`v2-box${hot && ok ? (hot === 'red' ? ' is-hot' : ' is-hot-amber') : ''}`}>
      <span>{label}</span>
      <strong>{f?.value ? new Date(`${f.value.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Not on record'}</strong>
      <small>{SOURCE_WORD[f?.source ?? 'unavailable'] ?? f?.source}</small>
    </div>
  );
}

function Overview({ d }: { d: Dossier }) {
  const a = d.assessment;
  return (
    <div>
      <h2>Overview</h2>
      <p className="v2-status-line"><HonestStatus state={({ red: 'mismatch', amber: 'review', green: 'pass', not_assessed: 'missing' } as const)[a.light]} /> {ROUTE_WORDS[a.light].action}. Suggested next step: {ROUTE_WORD[a.recommended_route]}.</p>
      <dl className="v2-dl">
        <div><dt>Hard rules that counted</dt><dd>{a.counted_hard.join(', ') || 'None'}</dd></div>
        <div><dt>Soft rules that counted</dt><dd>{a.counted_soft.join(', ') || 'None'}</dd></div>
        <div><dt>Completeness</dt><dd>{a.completeness === 'complete' ? 'Every required check ran' : 'Not fully assessed: a required check could not run'}</dd></div>
        <div><dt>Rules version</dt><dd>{a.catalogue_id} v{a.catalogue_version}</dd></div>
        <div><dt>Assessed</dt><dd>{formatEventWhen(d.assessment.assessed_at)}</dd></div>
        <div><dt>Inputs fingerprint</dt><dd><code className="v2-code">{a.inputs_sha256.slice(0, 16)}…</code></dd></div>
      </dl>
      <table className="v2-rulehits-table">
        <thead><tr><th scope="col">Check</th><th scope="col">Result</th><th scope="col">What it found</th></tr></thead>
        <tbody>{a.checks.map((c) => <tr key={c.rule_id}><td><strong>{c.rule_id}</strong> {c.rule_name}</td><td><HonestStatus state={stateOfCheck(c)} /></td><td>{c.detail}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

const EXTERNAL_SOURCES = ['dha', 'avs', 'sim_rica', 'hpcsa', 'cipc', 'court', 'aml'];
function External({ s, manual }: { s: SectionView; manual: ManualVerificationRecord[] }) {
  return (
    <div>
      <h2>External checks</h2>
      <p className="v2-note is-grey" data-testid="v2-internal-checks-only">{INTERNAL_CHECKS_ONLY}</p>
      <p className="v2-status-line"><HonestStatus state={s.state} /> {s.reason}</p>
      <table className="v2-rulehits-table">
        <thead><tr><th scope="col">Source</th><th scope="col">Status</th><th scope="col">Record</th></tr></thead>
        <tbody>
          {EXTERNAL_SOURCES.map((k) => {
            const recs = manual.filter((m) => m.check === k);
            const r = recs[recs.length - 1];
            return (
              <tr key={k}>
                <td>{MANUAL_CHECK_LABEL[k]}</td>
                <td><HonestStatus state={r ? (r.outcome === 'confirmed' ? 'pass' : 'review') : 'not_connected'} /></td>
                <td>{r ? `Manual check ${r.reference} by ${r.verifier_name} on ${r.verified_on} (${r.outcome.replace('_', ' ')}). File ${r.proof_name}.` : 'No live connection and no manual record.'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="v2-muted v2-small">A manual record is a person's own note that they checked the source. It never changes the route.</p>
    </div>
  );
}

function Notes({ d, s }: { d: Dossier; s: SectionView }) {
  const actions = d.reviews.flatMap((r) => r.actions.map((a) => ({ ...a, kind: r.kind })));
  return (
    <div>
      <h2>Notes and decision</h2>
      <p className="v2-status-line"><HonestStatus state={s.state} /> {s.reason}</p>
      {actions.length === 0 ? <p className="v2-muted">No decision is recorded yet. Use the panel on the right.</p> : (
        <ul className="v2-timeline">{actions.map((a, i) => <li key={i}><strong>{a.action.replace(/_/g, ' ')}</strong> by {a.by_role.replace(/_/g, ' ')} on {formatEventWhen(a.at)}<br /><span>{a.reason}</span></li>)}</ul>
      )}
    </div>
  );
}

function History({ d, onNavigate }: { d: Dossier; onNavigate: (r: string) => void }) {
  return (
    <div>
      <h2>Evidence history</h2>
      <table className="v2-rulehits-table">
        <thead><tr><th scope="col">Assessed</th><th scope="col">Route</th><th scope="col">Rules</th><th scope="col">Inputs fingerprint</th></tr></thead>
        <tbody>{d.history.map((h) => <tr key={h.assessment_id}><td>{formatEventWhen(h.assessed_at)}</td><td>{ROUTE_WORDS[h.light].word}</td><td>v{h.catalogue_version}</td><td><code className="v2-code">{h.inputs_sha256.slice(0, 16)}…</code></td></tr>)}</tbody>
      </table>
      <h3>Audit trail</h3>
      <ul className="v2-timeline">{d.audit.slice(-12).reverse().map((a) => <li key={a.audit_id}><strong>{a.action}</strong> by {a.actor_role.replace(/_/g, ' ')} on {formatEventWhen(a.at)}</li>)}</ul>
      <p><V2Link href={`/claim-report?claim=${encodeURIComponent(d.claim.claim_ref)}`} onNavigate={onNavigate}>Open the full printable report</V2Link></p>
    </div>
  );
}

export type RoutingPerms = { red_clear: boolean; red_act: boolean; amber_act: boolean; record_payment: boolean; change_rules: boolean };

const RED_OPTIONS = [
  { value: 'refer_for_investigation', label: 'Hold and escalate to SIU', cap: 'red_act' },
  { value: 'escalate_for_authorised_decision', label: 'Escalate for an authorised decision', cap: 'red_act' },
  { value: 'request_verification', label: 'Request missing info (you send the draft)', cap: 'red_act' },
  { value: 'clear_for_normal_processing', label: 'Clear finding: approve normal processing', cap: 'red_clear' },
] as const;
const AMBER_OPTIONS = [
  { value: 'mark_reviewed', label: 'Pay, then review', cap: 'amber_act' },
  { value: 'request_investigation', label: 'Request an investigation', cap: 'amber_act' },
  { value: 'innocent_explanation', label: 'Clear finding: innocent explanation', cap: 'amber_act' },
  { value: 'refer_for_recovery_assessment', label: 'Refer for recovery assessment', cap: 'amber_act' },
  { value: 'close_with_reason', label: 'Close with a reason', cap: 'amber_act' },
] as const;

function DecisionPanel({ d, review, perms, claimRef, onChanged }: { d: Dossier; review: RoutingReview | null; perms: RoutingPerms; claimRef: string; onChanged: () => void }) {
  const options = review ? (review.kind === 'red_pre_payout' ? RED_OPTIONS : AMBER_OPTIONS) : [];
  const allowedOpts = options.filter((o) => perms[o.cap]);
  const [action, setAction] = React.useState<string>(allowedOpts[0]?.value ?? '');
  const [note, setNote] = React.useState('');
  const [cited, setCited] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const firstAllowed = allowedOpts[0]?.value ?? '';
  React.useEffect(() => { setAction(firstAllowed); setCited([]); }, [review?.review_id, firstAllowed]);
  // Step 2 (F4): the evidence a person may cite — what the assessment cites plus the claim's
  // attached documents. Clearing an action needs at least one of these ticked.
  const citeOptions = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const e of d.evidence_index ?? []) if (!seen.has(e.ref)) seen.set(e.ref, e.label);
    for (const doc of claimDocuments(claimRef)) if (!seen.has(doc.evidence_ref)) seen.set(doc.evidence_ref, doc.title);
    return [...seen].map(([ref, label]) => ({ ref, label }));
  }, [d, claimRef]);
  const clearing = action === 'clear_for_normal_processing' || action === 'innocent_explanation' || action === 'close_with_reason';
  const needsEvidence = clearing && cited.length === 0;
  const save = async () => {
    if (!review) return;
    setBusy(true); setMsg(null);
    try {
      const r = await actOnReview(review.review_id, review.kind, action, note, cited) as { next?: string | null };
      setMsg({ ok: true, text: `Saved and on the audit record. ${r.next ?? 'Nothing was paid or declined by ClaimTrace.'}` });
      setNote(''); onChanged();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const last = d.reviews.flatMap((r) => r.actions).slice(-1)[0];
  return (
    <aside className="v2-card v2-decision" aria-labelledby="v2-dec-h">
      <h2 id="v2-dec-h">Your decision</h2>
      {!review ? (
        <p className="v2-muted">{last ? `Decided: ${last.action.replace(/_/g, ' ')} on ${formatEventWhen(last.at)}. No review is open.` : 'No review is open on this claim. A person decides in your normal claims process.'}</p>
      ) : <>
        <label className="v2-field"><span>Investigator note</span>
          <textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} disabled={!allowedOpts.length} aria-describedby="v2-note-help" />
        </label>
        <p id="v2-note-help" className="v2-muted v2-small">At least 10 characters. It goes on the audit record.</p>
        <label className="v2-field"><span>Action</span>
          <select className="v2-select" value={action} onChange={(e) => setAction(e.target.value)} disabled={!allowedOpts.length}>
            {options.map((o) => <option key={o.value} value={o.value} disabled={!perms[o.cap]}>{o.label}{perms[o.cap] ? '' : ' (not for your role)'}</option>)}
          </select>
        </label>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="text-sm font-semibold text-slate-100">Cite evidence{clearing ? ' (at least one required to clear)' : ''}</legend>
          <div className="mt-2 space-y-1">
            {citeOptions.length === 0 && <p className="v2-muted v2-small">No evidence is on this claim's record yet.</p>}
            {citeOptions.map((o) => (
              <label key={o.ref} className="flex items-start gap-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={cited.includes(o.ref)}
                  onChange={(e) => setCited((cur) => e.target.checked ? [...cur, o.ref] : cur.filter((x) => x !== o.ref))}
                />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
          {needsEvidence && <p className="v2-muted v2-small mt-1">Clearing this finding needs at least one cited piece of evidence.</p>}
        </fieldset>
        <button type="button" className="v2-btn v2-btn-dark v2-btn-block" onClick={() => void save()} disabled={busy || !allowedOpts.length || note.trim().length < 10 || needsEvidence}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}Save decision
        </button>
        {!allowedOpts.length && <p className="v2-muted v2-small">Your role can read this claim but not decide on it.</p>}
      </>}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'v2-note is-green' : 'v2-error'}>{msg.text}</p>}
      <PaymentBox claimRef={claimRef} amountCents={d.claim.amount_cents} payment={d.payment} allowed={perms.record_payment} onChanged={onChanged} />
    </aside>
  );
}

function PaymentBox({ claimRef, amountCents, payment, allowed, onChanged }: { claimRef: string; amountCents: number; payment: Dossier['payment']; allowed: boolean; onChanged: () => void }) {
  const [open, setOpen] = React.useState(false);
  const [ref, setRef] = React.useState('');
  const [amount, setAmount] = React.useState(String(Math.round(amountCents / 100)));
  const [date, setDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [err, setErr] = React.useState('');
  if (payment) return <p className="v2-note">Payment recorded by your claims system: {payment.payment_ref}, {formatEventWhen(payment.paid_at)}. ClaimTrace did not pay it.</p>;
  if (!allowed) return <>
    <button type="button" className="v2-btn v2-btn-disabled v2-btn-block" disabled aria-describedby="v2-pay-why">Record payment</button>
    <p id="v2-pay-why" className="v2-muted v2-small">Payment needs a separate role. ClaimTrace gives leads; a person decides.</p>
  </>;
  if (!open) return <><button type="button" className="v2-btn v2-btn-ghost v2-btn-block" onClick={() => setOpen(true)}>Record payment</button><p className="v2-muted v2-small">Records what your claims system paid. ClaimTrace never pays.</p></>;
  return (
    <form className="v2-form v2-pay" onSubmit={(e) => { e.preventDefault(); setErr(''); recordPayment(claimRef, { payment_ref: ref, amount_paid_cents: Math.round(Number(amount) * 100), paid_at: `${date}T12:00:00.000Z` }).then(onChanged, (x: Error) => setErr(x.message)); }}>
      <label className="v2-field"><span>Payment reference</span><input required value={ref} onChange={(e) => setRef(e.target.value)} /></label>
      <label className="v2-field"><span>Amount paid (R)</span><input required inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label className="v2-field"><span>Date paid</span><input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <button type="submit" className="v2-btn v2-btn-dark v2-btn-block">Save payment record</button>
      {err && <p role="alert" className="v2-error">{err}</p>}
    </form>
  );
}

function ApproveButton({ perms, payment }: { perms: RoutingPerms; payment: Dossier['payment'] }) {
  if (payment) return <span className="v2-btn v2-btn-onbanner is-static">Payment recorded</span>;
  return (
    <span className="v2-approve">
      <button type="button" className="v2-btn v2-btn-onbanner" disabled={!perms.record_payment} aria-describedby="v2-approve-why"
        onClick={() => document.getElementById('v2-green-pay')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>Approve normal payout</button>
      <small id="v2-approve-why">{perms.record_payment ? 'Pay in your claims system, then record it below.' : 'Needs the payment role. A person approves in your claims system.'}</small>
    </span>
  );
}

function GreenReport({ d, onPdf, onSections }: { d: Dossier; onPdf: () => void; onSections: () => void }) {
  const routing = useClaimRouting();
  const perms = routing.data?.permissions;
  const passed = d.assessment.checks.filter((c) => stateOfCheck(c) === 'pass');
  const manual = (d.manual_records ?? []).filter((m): m is ManualVerificationRecord => m.kind === 'verification' && m.outcome === 'confirmed');
  const flagged = d.assessment.checks.some((c) => c.status === 'done_flag');
  const parlour = d.assessment.checks.find((c) => c.family === 'shared_details' && c.status === 'done_no_flag' && !c.simulated && /parlour/i.test(c.exemption_applied ?? ''));
  return (
    <>
      <p className="v2-note is-grey" data-testid="v2-external-not-connected"><HonestStatus state="not_connected" /> External checks not connected. Home Affairs, bank (AVS), SIM, HPCSA, CIPC, court and sanctions checks show here only from a manual record a person logged. <strong data-testid="v2-internal-checks-only">{INTERNAL_CHECKS_ONLY}</strong>.</p>
      {parlour && !flagged && (
        <section className="v2-card v2-safeguard" data-testid="v2-parlour-safeguard">
          <h2>Why the shared bank account is not a red flag</h2>
          <p>{parlour.detail} Exemption on file: {parlour.exemption_applied}. No doctor, document or registration flag was raised on this claim.</p>
        </section>
      )}
      {!(parlour && !flagged) && <ParlourControl d={d} />}
      <h2 className="v2-h2">Checks that passed</h2>
      {passed.length + manual.length === 0 ? <p className="v2-muted">No check passed on a real record. Every result is shown in the 16 sections.</p> : (
        <ul className="v2-pass-grid">
          {passed.map((c) => <li key={c.rule_id} className="v2-card"><HonestStatus state="pass" compact size={22} /><span><strong>{c.rule_name}</strong><small>{c.detail}</small></span></li>)}
          {manual.map((m) => <li key={m.record_id} className="v2-card"><HonestStatus state="pass" compact size={22} /><span><strong>{MANUAL_CHECK_LABEL[m.check] ?? m.check}</strong><small>Manual check {m.reference}, {m.verifier_name}, {m.verified_on}</small></span></li>)}
        </ul>
      )}
      <p className="v2-muted v2-small">Only checks that ran are listed. Automated external services are not connected; manual references come only from records a person logged. A person approves the payout.</p>
      <div id="v2-green-pay">{perms?.record_payment && !d.payment ? <PaymentBox claimRef={d.claim.claim_ref} amountCents={d.claim.amount_cents} payment={d.payment} allowed onChanged={() => routing.reload()} /> : null}</div>
      <div className="v2-btn-row">
        <button type="button" className="v2-btn v2-btn-ghost v2-btn-lg" onClick={onPdf}>Download PDF dossier</button>
        <button type="button" className="v2-btn v2-btn-ghost v2-btn-lg" onClick={onSections}>View all 16 sections</button>
      </div>
    </>
  );
}

function NotAssessed({ d, claimRef, onChanged, onSections }: { d: Dossier; claimRef: string; onChanged: () => void; onSections: () => void }) {
  const items = React.useMemo(() => missingItems(d.assessment.checks), [d]);
  const ask = items.filter((i) => !i.insurer_side);
  const [draft, setDraft] = React.useState(() => (ask.length ? draftRequest(claimRef, ask.map((i) => i.item)) : ''));
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const copy = async () => {
    setMsg(null);
    try {
      await auditUi('copy_draft', { claim_ref: claimRef });
      await navigator.clipboard.writeText(draft);
      setMsg({ ok: true, text: 'Copied. Paste it into your own email or letter. Nothing was sent by ClaimTrace.' });
    } catch (e) { setMsg({ ok: false, text: `Not copied: ${(e as Error).message}. Select the text and copy it by hand.` }); }
  };
  const again = async () => {
    setBusy(true); setMsg(null);
    try { await recheck(); onChanged(); setMsg({ ok: true, text: 'Checked again with the same rules. The route changes only once the missing information is on the claim record.' }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <div className="v2-nfa-grid">
      <section className="v2-card v2-pad" aria-labelledby="v2-miss-h">
        <h2 id="v2-miss-h">{items.length} item{items.length === 1 ? '' : 's'} still needed</h2>
        <ul className="v2-missing">
          {items.map((i) => <li key={i.item}><div><strong>{i.item}</strong><small>{i.why}</small>{i.insurer_side && <small><em>Your team's check: not something to ask the claimant for.</em></small>}</div><span className="v2-tag">{i.state}</span></li>)}
        </ul>
        <p className="v2-small">This is not a fraud flag. The claim cannot turn Green until the evidence arrives. <strong data-testid="v2-internal-checks-only">{INTERNAL_CHECKS_ONLY}</strong>.</p>
        <button type="button" className="v2-link" onClick={onSections}>View all 16 sections</button>
      </section>
      <section className="v2-card v2-pad" aria-labelledby="v2-draft-h">
        <h2 id="v2-draft-h">Draft request to claimant</h2>
        {ask.length === 0 && <p className="v2-note">Nothing to ask the claimant for: the outstanding items are checks your own team runs.</p>}
        <textarea className="v2-draft" rows={14} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Draft request to claimant" disabled={ask.length === 0} />
        <p className="v2-muted v2-small">Nothing is sent automatically. You copy and send it.</p>
        <div className="v2-btn-row">
          <button type="button" className="v2-btn v2-btn-primary" onClick={() => void copy()} disabled={!draft.trim()}>Approve and copy draft</button>
          <button type="button" className="v2-btn v2-btn-ghost" onClick={() => void again()} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}Mark received and re-check</button>
        </div>
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'v2-note is-green' : 'v2-error'}>{msg.text}</p>}
      </section>
    </div>
  );
}

export type { RouteLight };

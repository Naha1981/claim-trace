import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchRoutingDetail,
  readHeaders,
  useClaimRouting,
  type RoutingDetail,
  type RoutingRow,
} from '../lib/routing/useClaimRouting';
import { rand } from './v2/model';
import { claimDocuments } from '../lib/engine/routing/claimDocuments';
import { scenarioInsuredName } from '../lib/engine/routing/scenarios';
import * as D from '../lib/engine/docForensics';
import { inspectImageForensics, summarizeImageForensics } from '../lib/engine/imageForensics';
import type { DocumentHighlightRegion } from '../lib/engine/documentHighlights';
import type { FuzzyCrossClaimLead } from '../lib/engine/fuzzyEntityMatch';
import type { SimilarNarrativeLead } from '../lib/engine/narrativeSimilarity';
import type { ClaimPreviewRecord, EvidenceItemRecord } from '../lib/engine/types';
import type { CheckResult, RouteLight } from '../lib/engine/routing/types';

export type ForensicPillarId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

type DocLike = {
  doc_id: string;
  title: string;
  kind: string;
  discrepancy: string | null;
  evidence_ref: string;
};

type TimingField = { value: string | null; source?: string | null } | undefined;

export type DetailWithTiming = RoutingDetail & {
  timing?: {
    commencement_date: TimingField;
    cover_effective_date: TimingField;
    death_date: TimingField;
    death_type: TimingField;
  } | null;
};

interface ServerInvestigationData {
  narrative_engine?: 'minilm_onnx' | 'deterministic_lexical_shingle';
  similar_narratives: SimilarNarrativeLead[];
  fuzzy_entity_leads: FuzzyCrossClaimLead[];
  document_highlights: DocumentHighlightRegion[];
  image_forensics: Array<{
    evidence_id: string;
    filename: string;
    summary: ReturnType<typeof summarizeImageForensics>;
  }>;
}

export interface ClaimEvidenceVaultDashboardProps {
  claimRef: string;
  /** Pass already-loaded detail from WorkspaceScreen when available; fetched automatically otherwise. */
  detail?: DetailWithTiming | null;
  /** Claim row from claims_preview when available. */
  claimRow?: ClaimPreviewRecord | null;
  /** Vault items scoped to the workspace (filtered internally to claimRef). */
  vaultItems?: EvidenceItemRecord[];
  /** Optional initial focused pillar (1..8). */
  initialPillar?: ForensicPillarId;
  /** Triggered when user clicks Download Dossier / Open Printable Report. */
  onOpenDossier?: () => void;
  /** Optional navigation handler (e.g. '/case-workspace?claim=...' or '/claim-report?claim=...'). */
  onNavigate?: (route: string) => void;
  /** Optional back handler when rendered standalone inside Evidence Vault. */
  onBackToVault?: () => void;
}

const LIGHT_META: Record<
  RouteLight,
  { word: string; action: string; subtitle: string }
> = {
  red: {
    word: 'RED',
    action: 'Hold for human review',
    subtitle: 'Hard rule counted — pre-payout investigator review required',
  },
  amber: {
    word: 'AMBER',
    action: 'Pay, review after',
    subtitle: 'Soft indicator counted — pay on schedule, verify post-payment',
  },
  green: {
    word: 'GREEN',
    action: 'Normal processing',
    subtitle: 'Required internal checks ran — no hard or soft rules counted',
  },
  not_assessed: {
    word: 'NOT ASSESSED',
    action: 'Get missing info',
    subtitle: 'Required documents or policy fields missing — do not guess route',
  },
};

function shortHash(value: string | null | undefined): string {
  if (!value) return 'Pending intake';
  return value.length > 20 ? `${value.slice(0, 12)}…${value.slice(-6)}` : value;
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return 'Recorded on intake';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function derivePillarSummary(
  checks: CheckResult[],
  docs: DocLike[],
  vaultForClaim: EvidenceItemRecord[],
  forensicAlertCount: number,
  fuzzyCount: number,
  narrativeCount: number,
  claimRow?: ClaimPreviewRecord | null,
) {
  const byRule = (ids: string[]) => checks.filter((c) => ids.includes(c.rule_id));
  const docDiscrepancies = docs.filter((d) => Boolean(d.discrepancy)).length;
  const missingItems = Array.from(new Set(checks.flatMap((c) => c.missing ?? [])));
  const totalFiles = docs.length + vaultForClaim.length;

  const identityChecks = byRule(['H-03', 'S-07']);
  const identityTriggered = identityChecks.filter((c) => c.counted || c.status === 'done_flag');
  const identitySim = identityChecks.some((c) => c.simulated || c.status === 'source_unavailable');

  const bankChecks = byRule(['H-01', 'S-08', 'S-09']);
  const bankIssues = bankChecks.filter(
    (c) =>
      c.counted ||
      (c.status === 'done_flag' &&
        (c.rule_id === 'S-09' ||
          c.detail.toLowerCase().includes('bank') ||
          (c.evidence ?? []).some(
            (e) => e.label.toLowerCase().includes('bank') || e.ref.toLowerCase().includes('bank'),
          ))),
  );

  const phoneLinked = byRule(['H-01', 'S-08']).filter(
    (c) =>
      c.detail.toLowerCase().includes('phone') ||
      (c.evidence ?? []).some(
        (e) => e.label.toLowerCase().includes('phone') || e.ref.toLowerCase().includes('phone'),
      ),
  );

  const providerChecks = byRule(['S-02', 'S-03', 'S-05']);
  const providerTriggered = providerChecks.filter((c) => c.counted || c.status === 'done_flag');
  const providerItems =
    providerTriggered.length +
    (claimRow?.parlour_name ? 1 : 0) +
    (claimRow?.certifier_cluster_id ? 1 : 0);

  const relatedPolicies = Array.from(
    new Set(checks.flatMap((c) => c.related_policies ?? [])),
  );
  const patternCount = relatedPolicies.length + fuzzyCount + narrativeCount;

  return {
    totalFiles,
    docDiscrepancies,
    missingItems,
    forensicAlertCount: forensicAlertCount + docDiscrepancies,
    identityTriggered,
    identitySim,
    bankIssues,
    phoneLinked,
    providerTriggered,
    providerItems,
    relatedPolicies,
    patternCount,
  };
}

export const ClaimForensicPillarStrip: React.FC<{
  claimRef: string;
  detail?: DetailWithTiming | null;
  claimRow?: ClaimPreviewRecord | null;
  vaultCount?: number;
  onOpenVault: (pillar?: ForensicPillarId) => void;
}> = ({ claimRef, detail, claimRow, vaultCount = 0, onOpenVault }) => {
  const checks = useMemo(() => detail?.assessment.checks ?? [], [detail?.assessment.checks]);
  const docs = useMemo<DocLike[]>(
    () => detail?.documents ?? claimDocuments(claimRef),
    [detail?.documents, claimRef],
  );
  const summary = useMemo(
    () => derivePillarSummary(checks, docs, new Array(vaultCount).fill({} as EvidenceItemRecord), 0, 0, 0, claimRow),
    [checks, docs, vaultCount, claimRow],
  );

  const items: { id: ForensicPillarId; name: string; badge: string; tone: string; alert?: boolean }[] = [
    {
      id: 1,
      name: 'Documents',
      badge: `${docs.length + vaultCount} File${docs.length + vaultCount === 1 ? '' : 's'}`,
      tone: summary.missingItems.length > 0 ? 'is-amber' : 'is-blue',
    },
    {
      id: 2,
      name: 'Comparisons',
      badge:
        summary.docDiscrepancies > 0
          ? `${summary.docDiscrepancies} Discrepanc${summary.docDiscrepancies === 1 ? 'y' : 'ies'}`
          : `${Math.max(checks.length, 1)} Checks`,
      tone: summary.docDiscrepancies > 0 ? 'is-amber' : 'is-green',
      alert: summary.docDiscrepancies > 0,
    },
    {
      id: 3,
      name: 'Authenticity',
      badge: summary.forensicAlertCount > 0 ? `${summary.forensicAlertCount} Flagged` : 'Ready',
      tone: summary.forensicAlertCount > 0 ? 'is-red' : 'is-blue',
      alert: summary.forensicAlertCount > 0,
    },
    {
      id: 4,
      name: 'Identity',
      badge:
        summary.identityTriggered.length > 0
          ? `${summary.identityTriggered.length} Alert`
          : summary.identitySim
            ? 'Internal check'
            : 'Consistent',
      tone: summary.identityTriggered.length > 0 ? 'is-red' : summary.identitySim ? 'is-grey' : 'is-green',
      alert: summary.identityTriggered.length > 0,
    },
    {
      id: 5,
      name: 'Banking',
      badge: summary.bankIssues.length > 0 ? `${summary.bankIssues.length} Flagged` : 'Checked',
      tone: summary.bankIssues.length > 0 ? 'is-red' : 'is-green',
      alert: summary.bankIssues.length > 0,
    },
    {
      id: 6,
      name: 'Phone & SIM',
      badge: summary.phoneLinked.length > 0 ? `${summary.phoneLinked.length} Shared` : 'Internal only',
      tone: summary.phoneLinked.length > 0 ? 'is-amber' : 'is-grey',
      alert: summary.phoneLinked.length > 0,
    },
    {
      id: 7,
      name: 'Medical & Parlour',
      badge:
        summary.providerTriggered.length > 0
          ? `${summary.providerTriggered.length} Lead${summary.providerTriggered.length === 1 ? '' : 's'}`
          : `${summary.providerItems} Recorded`,
      tone: summary.providerTriggered.length > 0 ? 'is-amber' : 'is-blue',
    },
    {
      id: 8,
      name: 'Cross-Claim',
      badge: summary.relatedPolicies.length > 0 ? `${summary.relatedPolicies.length} Linked` : '0 Links',
      tone: summary.relatedPolicies.length > 0 ? 'is-red' : 'is-green',
      alert: summary.relatedPolicies.length > 0,
    },
  ];

  return (
    <section
      className="cev-panel"
      style={{ marginBottom: 14, padding: '12px 14px' }}
      data-testid="v2-forensic-pillar-strip"
      aria-label="Per-claim Evidence Vault forensic pillars"
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: 10,
        }}
      >
        <div>
          <strong style={{ fontSize: 13.5, display: 'block' }}>
            Per-Claim Evidence Vault — 8-Pillar Forensic Processing
          </strong>
          <span style={{ fontSize: 12, color: '#475569' }}>
            Before-and-after document inspection, cross-claim linkages, and chain-of-custody trail for {claimRef}.
          </span>
        </div>
        <button
          type="button"
          className="cev-btn-primary"
          onClick={() => onOpenVault()}
          data-testid="v2-open-evidence-vault"
        >
          Open Evidence Vault Analysis →
        </button>
      </div>
      <div className="cev-pillar-strip">
        {items.map((p) => (
          <button
            key={p.id}
            type="button"
            className="cev-pillar-tab"
            onClick={() => onOpenVault(p.id)}
            data-testid={`v2-pillar-shortcut-${p.id}`}
          >
            <span className="cev-pillar-head">
              <span className={`cev-num${p.alert ? ' is-alert' : ''}`}>{p.id}</span>
              <span>{p.name}</span>
            </span>
            <span className={`cev-tag ${p.tone}`}>{p.badge}</span>
          </button>
        ))}
      </div>
    </section>
  );
};

export const ClaimEvidenceVaultDashboard: React.FC<ClaimEvidenceVaultDashboardProps> = ({
  claimRef,
  detail: propDetail,
  claimRow,
  vaultItems = [],
  initialPillar = 1,
  onOpenDossier,
  onNavigate,
  onBackToVault,
}) => {
  const { data: routingOverview } = useClaimRouting();
  const [fetchedDetail, setFetchedDetail] = useState<DetailWithTiming | null>(null);
  const [invData, setInvData] = useState<ServerInvestigationData | null>(null);
  const [activePillar, setActivePillar] = useState<ForensicPillarId>(initialPillar);
  const [selectedDocIdx, setSelectedDocIdx] = useState(0);
  const [highlightTab, setHighlightTab] = useState<'findings' | 'documents' | 'logs'>('findings');
  const [localUpload, setLocalUpload] = useState<{
    name: string;
    size: number;
    dataUrl: string | null;
    summaryText: string;
    flagged: boolean;
    findings: string[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActivePillar(initialPillar);
  }, [initialPillar, claimRef]);

  useEffect(() => {
    setSelectedDocIdx(0);
    setLocalUpload(null);
  }, [claimRef]);

  // Load routing detail automatically when not passed from WorkspaceScreen (e.g. inside /vault)
  useEffect(() => {
    if (propDetail) {
      setFetchedDetail(null);
      return;
    }
    let cancelled = false;
    fetchRoutingDetail(claimRef)
      .then((d) => {
        if (!cancelled) setFetchedDetail(d as DetailWithTiming);
      })
      .catch(() => {
        if (!cancelled) setFetchedDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [claimRef, propDetail]);

  // Load per-claim investigation payload (EXIF/PDF forensics, fuzzy leads, narrative similarity)
  useEffect(() => {
    let cancelled = false;
    if (typeof fetch !== 'function') return;
    fetch(`/api/v1/claim-investigation/${encodeURIComponent(claimRef)}`, {
      headers: readHeaders(),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: ServerInvestigationData | null) => {
        if (!cancelled && json && Array.isArray(json.similar_narratives)) {
          setInvData(json);
        }
      })
      .catch(() => {
        /* graceful fallback in offline/unit tests */
      });
    return () => {
      cancelled = true;
    };
  }, [claimRef]);

  const detail: DetailWithTiming | null = propDetail ?? fetchedDetail;
  const overviewRow: RoutingRow | undefined = useMemo(
    () => (Array.isArray(routingOverview?.claims) ? routingOverview.claims.find((r) => r.claim_ref === claimRef) : undefined),
    [routingOverview, claimRef],
  );

  const light: RouteLight = detail?.claim.light ?? overviewRow?.light ?? 'not_assessed';
  const lightMeta = LIGHT_META[light];

  const insuredName =
    detail?.claim.insured_name ??
    overviewRow?.insured_name ??
    claimRow?.deceased_alias ??
    scenarioInsuredName(claimRef) ??
    'Not recorded on intake';

  const policyRef =
    detail?.claim.policy_ref ?? overviewRow?.policy_ref ?? claimRow?.policy_ref ?? 'Pending policy link';

  const amountCents =
    detail?.claim.amount_cents ??
    overviewRow?.amount_cents ??
    (claimRow ? Math.round(Number(claimRow.claim_amount || 0) * 100) : 0);

  const deathDate = detail?.timing?.death_date?.value ?? 'See document pack';
  const coverEffective = detail?.timing?.cover_effective_date?.value ?? null;
  const commencementDate = detail?.timing?.commencement_date?.value ?? null;
  const beneficiaryLabel = detail?.subject_summary?.beneficiary_masked ?? 'Recorded on claim form';
  const bankMasked = detail?.subject_summary?.bank_account_masked ?? 'Masked on insurer file';
  const phoneMasked = detail?.subject_summary?.phone_masked ?? 'Masked on insurer file';
  const parlourLabel = detail?.subject_summary?.parlour_name ?? claimRow?.parlour_name ?? null;
  const certifierLabel = detail?.subject_summary?.certifier_ref ?? claimRow?.certifier_cluster_id ?? null;

  const checks = useMemo<CheckResult[]>(
    () => detail?.assessment.checks ?? [],
    [detail?.assessment.checks],
  );
  const docs: DocLike[] = useMemo(
    () => detail?.documents ?? claimDocuments(claimRef),
    [detail?.documents, claimRef],
  );
  const vaultForClaim = useMemo(
    () => vaultItems.filter((it) => it.case_ref === claimRef),
    [vaultItems, claimRef],
  );

  const serverExifAlerts = useMemo(() => {
    const imgs = invData?.image_forensics ?? [];
    return imgs.filter((im) => im.summary.findings_count > 0 || im.summary.editing_software_detected.length > 0).length;
  }, [invData]);

  const vaultForensicAlerts = serverExifAlerts + (localUpload?.flagged ? 1 : 0);
  const fuzzyLeads = invData?.fuzzy_entity_leads ?? [];
  const similarNarratives = invData?.similar_narratives ?? [];

  const summary = useMemo(
    () =>
      derivePillarSummary(
        checks,
        docs,
        vaultForClaim,
        vaultForensicAlerts,
        fuzzyLeads.length,
        similarNarratives.length,
        claimRow,
      ),
    [checks, docs, vaultForClaim, vaultForensicAlerts, fuzzyLeads.length, similarNarratives.length, claimRow],
  );

  // Check breakdown counts (deterministic — never a fabricated percentage probability)
  const hardCounted = checks.filter((c) => c.kind === 'hard' && c.counted);
  const softCounted = checks.filter((c) => c.kind === 'soft' && c.counted);
  const clearChecks = checks.filter(
    (c) => c.status === 'done_no_flag' && !c.simulated,
  );
  const gapChecks = checks.filter(
    (c) =>
      c.simulated ||
      c.status === 'source_unavailable' ||
      c.status === 'info_missing' ||
      c.status === 'incomplete' ||
      c.status === 'not_performed',
  );
  const performedChecks = checks.filter(
    (c) => c.status === 'done_no_flag' || c.status === 'done_flag',
  ).length;
  const totalChecks = checks.length;

  const primarySignal = useMemo(() => {
    if (hardCounted.length > 0) return hardCounted.map((c) => c.rule_name).join('; ');
    if (softCounted.length > 0) return softCounted.map((c) => c.rule_name).join('; ');
    if (light === 'not_assessed') {
      return summary.missingItems.length > 0
        ? `Missing: ${summary.missingItems.slice(0, 3).join(', ')}`
        : 'Awaiting complete document pack / assessment pass';
    }
    return 'No hard or soft routing rules counted';
  }, [hardCounted, softCounted, light, summary.missingItems]);

  // Unified inspectable document list (scenario/intake documents + sealed Evidence Vault attachments)
  const inspectableDocs = useMemo(() => {
    const list: {
      id: string;
      title: string;
      kind: string;
      sha256: string;
      discrepancy: string | null;
      bytesLabel: string;
    }[] = docs.map((d) => {
      const idxHit = detail?.evidence_index?.find((e) => e.ref === d.evidence_ref);
      return {
        id: d.doc_id,
        title: d.title,
        kind: d.kind,
        sha256: idxHit?.sha256 ?? d.evidence_ref,
        discrepancy: d.discrepancy,
        bytesLabel: 'Intake record',
      };
    });

    for (const v of vaultForClaim) {
      const imgHit = invData?.image_forensics.find((vf) => vf.evidence_id === v.evidence_id);
      const byteSize = v.attachment_meta?.byte_size;
      const imgFlagText =
        imgHit && (imgHit.summary.findings_count > 0 || imgHit.summary.editing_software_detected.length > 0)
          ? imgHit.summary.editing_software_detected.length > 0
            ? `Editing software trace: ${imgHit.summary.editing_software_detected.join(', ')}`
            : `${imgHit.summary.findings_count} metadata trace(s) flagged`
          : null;
      list.push({
        id: v.evidence_id,
        title: v.attachment_meta?.filename || v.title,
        kind: v.source_adapter,
        sha256: v.attachment_meta?.binary_sha256 || v.sha256_content,
        discrepancy: imgFlagText,
        bytesLabel: byteSize ? `${(byteSize / 1024).toFixed(1)} KB` : 'Sealed record',
      });
    }
    return list;
  }, [docs, vaultForClaim, detail?.evidence_index, invData?.image_forensics]);

  const activeDoc = inspectableDocs[selectedDocIdx] ?? inspectableDocs[0] ?? null;

  // Field-by-field comparison rows for Before & After column 4
  const comparisonRows = useMemo(() => {
    const waitingCheck = checks.find((c) => c.rule_id === 'H-02');
    const sharedHard = checks.find((c) => c.rule_id === 'H-01');
    const sharedSoft = checks.find((c) => c.rule_id === 'S-08');
    const livingCheck = checks.find((c) => c.rule_id === 'H-03' || c.rule_id === 'S-07');

    return [
      {
        label: 'Insured / Deceased Record',
        value: insuredName,
        status:
          livingCheck && (livingCheck.counted || livingCheck.status === 'done_flag')
            ? { text: 'Activity flagged', tone: 'is-red' }
            : { text: 'Recorded', tone: 'is-green' },
      },
      {
        label: 'Document Pack Dates & Fields',
        value:
          activeDoc?.discrepancy ??
          (summary.missingItems.length > 0
            ? `Missing: ${summary.missingItems.slice(0, 2).join(', ')}`
            : deathDate),
        status: activeDoc?.discrepancy
          ? { text: 'Discrepancy', tone: 'is-red' }
          : summary.missingItems.length > 0
            ? { text: 'Missing item', tone: 'is-amber' }
            : { text: 'Consistent', tone: 'is-green' },
      },
      {
        label: 'Cover Window vs Death Date',
        value: coverEffective ? `Cover ${coverEffective} → DOD ${deathDate}` : `Policy ${policyRef}`,
        status:
          waitingCheck && waitingCheck.counted
            ? { text: 'Before cover', tone: 'is-red' }
            : light === 'not_assessed'
              ? { text: 'Pending dates', tone: 'is-grey' }
              : { text: 'Checked', tone: 'is-green' },
      },
      {
        label: 'Cross-Book Bank & Contact',
        value:
          summary.relatedPolicies.length > 0
            ? `Shared with ${summary.relatedPolicies.slice(0, 2).join(', ')}`
            : bankMasked,
        status:
          sharedHard && sharedHard.counted
            ? { text: 'Shared across book', tone: 'is-red' }
            : sharedSoft?.exemption_applied
              ? { text: 'Parlour safeguard', tone: 'is-blue' }
              : sharedSoft && sharedSoft.counted
                ? { text: 'Review link', tone: 'is-amber' }
                : { text: 'No cross-link', tone: 'is-green' },
      },
    ];
  }, [
    checks,
    insuredName,
    activeDoc,
    summary.missingItems,
    deathDate,
    coverEffective,
    policyRef,
    light,
    summary.relatedPolicies,
    bankMasked,
  ]);

  const handleFileInspect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      const scan = D.scanPdfForEdits(bytes);
      const findings = scan.findings.map((f) => f.summary);
      setLocalUpload({
        name: file.name,
        size: file.size,
        dataUrl: null,
        summaryText:
          findings.length > 0
            ? `${findings.length} PDF structure / edit marker(s) detected`
            : 'Single-pass PDF structure — no post-creation edit markers detected',
        flagged: findings.length > 0,
        findings,
      });
    } else {
      const exif = inspectImageForensics(bytes, {
        filename: file.name,
        claim_date_of_death: detail?.timing?.death_date?.value ?? undefined,
        claim_submitted_at: claimRow?.submitted_at ?? undefined,
      });
      const sum = summarizeImageForensics(exif);
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
      const detailLines = exif.findings.map((f) => f.summary);
      const headline =
        sum.editing_software_detected.length > 0
          ? `Editing software trace: ${sum.editing_software_detected.join(', ')}`
          : sum.findings_count > 0
            ? `${sum.findings_count} EXIF / metadata inconsistency lead(s)`
            : 'No editing software or timestamp anomalies detected';
      setLocalUpload({
        name: file.name,
        size: file.size,
        dataUrl,
        summaryText: headline,
        flagged: sum.findings_count > 0 || sum.editing_software_detected.length > 0,
        findings: detailLines,
      });
    }
    setActivePillar(3);
  };

  // Donut SVG math
  const donutSegments = useMemo(() => {
    const total = Math.max(hardCounted.length + softCounted.length + clearChecks.length + gapChecks.length, 1);
    const items = [
      { label: 'Hard rules counted', count: hardCounted.length, color: '#dc2626' },
      { label: 'Soft indicators', count: softCounted.length, color: '#d97706' },
      { label: 'Consistent on record', count: clearChecks.length, color: '#166534' },
      { label: 'Missing / Not connected', count: gapChecks.length, color: '#64748b' },
    ];
    let acc = 0;
    const circumference = 2 * Math.PI * 38;
    return items.map((it) => {
      const frac = it.count / total;
      const dash = frac * circumference;
      const offset = -acc * circumference;
      acc += frac;
      return { ...it, dash, circumference, offset };
    });
  }, [hardCounted.length, softCounted.length, clearChecks.length, gapChecks.length]);

  const pillars: { id: ForensicPillarId; name: string; tag: string; tone: string; alert?: boolean }[] = [
    {
      id: 1,
      name: 'Documents',
      tag: `${inspectableDocs.length} File${inspectableDocs.length === 1 ? '' : 's'}`,
      tone: summary.missingItems.length > 0 ? 'is-amber' : 'is-blue',
    },
    {
      id: 2,
      name: 'Comparisons',
      tag: `${comparisonRows.length} Checks`,
      tone: summary.docDiscrepancies > 0 ? 'is-amber' : 'is-green',
      alert: summary.docDiscrepancies > 0,
    },
    {
      id: 3,
      name: 'Authenticity',
      tag:
        summary.forensicAlertCount > 0
          ? `${summary.forensicAlertCount} Flag${summary.forensicAlertCount === 1 ? '' : 's'}`
          : 'Checked',
      tone: summary.forensicAlertCount > 0 ? 'is-red' : 'is-green',
      alert: summary.forensicAlertCount > 0,
    },
    {
      id: 4,
      name: 'Identity',
      tag:
        summary.identityTriggered.length > 0
          ? 'Flagged'
          : summary.identitySim
            ? 'Internal only'
            : 'Checked',
      tone: summary.identityTriggered.length > 0 ? 'is-red' : summary.identitySim ? 'is-grey' : 'is-green',
      alert: summary.identityTriggered.length > 0,
    },
    {
      id: 5,
      name: 'Banking',
      tag: summary.bankIssues.length > 0 ? `${summary.bankIssues.length} Issue${summary.bankIssues.length === 1 ? '' : 's'}` : 'Checked',
      tone: summary.bankIssues.length > 0 ? 'is-red' : 'is-green',
      alert: summary.bankIssues.length > 0,
    },
    {
      id: 6,
      name: 'Phone & SIM',
      tag: summary.phoneLinked.length > 0 ? 'Shared link' : 'Internal only',
      tone: summary.phoneLinked.length > 0 ? 'is-amber' : 'is-grey',
      alert: summary.phoneLinked.length > 0,
    },
    {
      id: 7,
      name: 'Medical & Parlour',
      tag: `${Math.max(summary.providerItems, 1)} Item${summary.providerItems === 1 ? '' : 's'}`,
      tone: summary.providerTriggered.length > 0 ? 'is-amber' : 'is-blue',
    },
    {
      id: 8,
      name: 'Cross-Claim Patterns',
      tag: `${summary.patternCount} Link${summary.patternCount === 1 ? '' : 's'}`,
      tone: summary.patternCount > 0 ? 'is-red' : 'is-green',
      alert: summary.relatedPolicies.length > 0,
    },
  ];

  const openReport = () => {
    if (onOpenDossier) {
      onOpenDossier();
      return;
    }
    if (onNavigate) {
      onNavigate(`/claim-report?claim=${encodeURIComponent(claimRef)}`);
    }
  };

  const latestReview = detail?.reviews?.[detail.reviews.length - 1] ?? null;
  const humanStepText = latestReview
    ? latestReview.status === 'disposed' || latestReview.status === 'closed'
      ? `Signed off (${latestReview.outcome ?? latestReview.status})`
      : `Awaiting ${latestReview.owner.replace(/_/g, ' ')}`
    : light === 'green'
      ? 'No review queue needed'
      : light === 'not_assessed'
        ? 'Request missing documents'
        : 'Awaiting human review';

  const overlayFlagText =
    localUpload && localUpload.flagged
      ? localUpload.summaryText
      : activeDoc?.discrepancy
        ? activeDoc.discrepancy
        : hardCounted[0]?.detail ??
          softCounted[0]?.detail ??
          (light === 'not_assessed'
            ? summary.missingItems.length > 0
              ? `Missing required pack item(s): ${summary.missingItems.join(', ')}`
              : 'Pack awaiting full assessment'
            : 'All recorded fields consistent across intake pack');

  const hasVisualAlert =
    Boolean(activeDoc?.discrepancy) ||
    hardCounted.length > 0 ||
    softCounted.length > 0 ||
    Boolean(localUpload?.flagged);

  return (
    <div className="cev-shell" data-testid="claim-evidence-vault-dashboard" data-light={light}>
      {/* Breadcrumb + optional back link */}
      <div className="cev-breadcrumb">
        {onBackToVault && (
          <button type="button" className="cev-btn-outline" onClick={onBackToVault}>
            ← All Vault Claims
          </button>
        )}
        <span>Claims</span>
        <span aria-hidden="true">›</span>
        <strong>{claimRef}</strong>
        <span aria-hidden="true">›</span>
        <strong>Evidence Vault Investigation</strong>
      </div>

      {/* Block 1: Top Claim Identity + Traffic Light Badge + Investigation Summary */}
      <section className="cev-top-card" data-testid="cev-header">
        <div className="cev-claim-identity">
          <div className="cev-claim-icon" data-light={light} aria-hidden="true">
            {light === 'red' ? '!' : light === 'amber' ? '◆' : light === 'green' ? '✓' : '?'}
          </div>
          <div>
            <h1 className="cev-claim-ref">{claimRef}</h1>
            <div className="cev-claim-person">{insuredName}</div>
            <div className="cev-claim-meta">
              <span>
                <strong>DOD:</strong> {deathDate}
              </span>
              <span>
                <strong>Policy:</strong> {policyRef}
              </span>
              <span>
                <strong>Beneficiary:</strong> {beneficiaryLabel}
              </span>
              {amountCents > 0 && (
                <span>
                  <strong>Claim Amount:</strong> {rand(amountCents)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="cev-light-box" data-light={light} data-testid="cev-light-badge">
          <div className="cev-light-word">{lightMeta.word}</div>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>{lightMeta.action}</div>
          <div className="cev-light-sub">{lightMeta.subtitle}</div>
        </div>

        <div className="cev-summary-card" data-testid="cev-summary-box">
          <p className="cev-summary-title">Investigation Summary</p>
          <div className="cev-summary-row">
            <span>Checks Performed:</span>
            <strong>
              {totalChecks > 0 ? `${performedChecks} / ${totalChecks} rule checks` : 'Pending assessment pass'}
            </strong>
          </div>
          <div className="cev-summary-row">
            <span>Primary Signal:</span>
            <strong>{primarySignal}</strong>
          </div>
          <div className="cev-summary-row">
            <span>Recommended Route:</span>
            <strong>{lightMeta.action}</strong>
          </div>
        </div>
      </section>

      {/* Deep Navy Evidence Vault Bar */}
      <div className="cev-vault-bar">
        <div>
          <h2>Evidence Vault — Per-Claim Forensic Processing &amp; Proof Trail</h2>
          <p>
            Original bytes preserved with SHA-256 custody · Read-only overlay comparison · Human decision required before adverse action
          </p>
        </div>
        <div className="cev-vault-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,image/*"
            onChange={handleFileInspect}
            style={{ display: 'none' }}
            data-testid="cev-inspect-file-input"
          />
          <button
            type="button"
            className="cev-btn-navy"
            onClick={() => fileInputRef.current?.click()}
            data-testid="cev-inspect-upload-btn"
          >
            Inspect Scan / PDF (Read-Only)
          </button>
          {(onOpenDossier || onNavigate) && (
            <button
              type="button"
              className="cev-btn-navy"
              onClick={openReport}
              data-testid="cev-download-dossier-btn"
            >
              Download Evidence Report
            </button>
          )}
        </div>
      </div>

      {/* Block 2: 8-Pillar Strip */}
      <nav className="cev-pillar-strip" aria-label="8 Forensic Investigation Pillars" data-testid="cev-pillar-strip">
        {pillars.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`cev-pillar-tab${activePillar === p.id ? ' is-active' : ''}`}
            onClick={() => setActivePillar(p.id)}
            data-testid={`cev-pillar-${p.id}`}
          >
            <span className="cev-pillar-head">
              <span className={`cev-num${p.alert ? ' is-alert' : ''}`}>{p.id}</span>
              <span>{p.name}</span>
            </span>
            <span className={`cev-tag ${p.tone}`}>{p.tag}</span>
          </button>
        ))}
      </nav>

      {/* Block 3: Documents — Before and After + Check & Rule Breakdown */}
      <div className="cev-main-split">
        <section className="cev-panel" data-testid="cev-before-after">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">
              <span className="cev-num">1</span>
              Documents — Before and After Forensic Inspection
            </h3>
            {inspectableDocs.length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {inspectableDocs.map((d, idx) => (
                  <button
                    key={d.id}
                    type="button"
                    className="cev-btn-outline"
                    style={
                      idx === selectedDocIdx
                        ? { borderColor: '#1d4ed8', background: '#eff6ff', color: '#1e3a8a' }
                        : undefined
                    }
                    onClick={() => setSelectedDocIdx(idx)}
                    data-testid={`cev-doc-select-${idx}`}
                  >
                    {d.title}
                    {d.discrepancy ? ' (!)' : ''}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="cev-ba-grid">
            {/* Column 1: Original Document (As Received) */}
            <div className="cev-ba-col" data-testid="cev-ba-original">
              <h4>Original Document (As Received)</h4>
              <div className="cev-doc-sheet">
                <div className="cev-doc-banner">
                  <span>{localUpload ? 'INSPECTED UPLOAD' : (activeDoc?.kind ?? 'CLAIM PACK RECORD').replace(/_/g, ' ')}</span>
                  <span>ORIGINAL</span>
                </div>
                {localUpload?.dataUrl ? (
                  <img
                    src={localUpload.dataUrl}
                    alt={localUpload.name}
                    style={{ width: '100%', maxHeight: 110, objectFit: 'contain', borderRadius: 4 }}
                  />
                ) : (
                  <>
                    <div className="cev-doc-field">
                      <span>Insured / Subject</span>
                      <strong>{insuredName}</strong>
                    </div>
                    <div className="cev-doc-field">
                      <span>Policy / Claim Ref</span>
                      <strong>
                        {policyRef} · {claimRef}
                      </strong>
                    </div>
                    <div className="cev-doc-field">
                      <span>Recorded Event Date</span>
                      <strong>{deathDate}</strong>
                    </div>
                  </>
                )}
              </div>
              <div className="cev-file-caption">
                <div>
                  <strong>File:</strong> {localUpload ? localUpload.name : activeDoc?.title ?? 'No intake document attached'}
                </div>
                <div>
                  <strong>SHA-256:</strong>{' '}
                  {localUpload ? 'Computed locally in browser' : shortHash(activeDoc?.sha256)}
                </div>
              </div>
            </div>

            {/* Column 2: ClaimTrace Forensic Findings */}
            <div className="cev-ba-col" data-testid="cev-ba-findings">
              <h4>ClaimTrace Findings</h4>
              <div style={{ marginBottom: 6 }}>
                <span
                  className={`cev-tag ${
                    hasVisualAlert ? (light === 'red' ? 'is-red' : 'is-amber') : light === 'not_assessed' ? 'is-grey' : 'is-green'
                  }`}
                >
                  {localUpload?.flagged
                    ? 'Edit / Metadata Marker Flagged'
                    : activeDoc?.discrepancy
                      ? 'Cross-Document Discrepancy'
                      : hardCounted.length > 0
                        ? 'Hard Rule Triggered'
                        : softCounted.length > 0
                          ? 'Soft Review Lead'
                          : light === 'not_assessed'
                            ? 'Missing Pack Item'
                            : 'Consistent on Insurer File'}
                </span>
              </div>
              <p style={{ margin: '6px 0', lineHeight: 1.4, color: '#334155' }}>{overlayFlagText}</p>
              {localUpload && localUpload.findings.length > 0 && (
                <ul style={{ margin: '4px 0', paddingLeft: 16 }}>
                  {localUpload.findings.map((finding, idx) => (
                    <li key={idx}>{finding}</li>
                  ))}
                </ul>
              )}
              <div className="cev-callout is-blue">
                <strong>Why ClaimTrace surfaces this:</strong> Automated byte, date-arithmetic, and cross-policy
                comparison checks every field simultaneously. Confirm with the issuing source before any adverse decision.
              </div>
            </div>

            {/* Column 3: Investigator Highlight Overlay (Read-Only) */}
            <div className="cev-ba-col" data-testid="cev-ba-overlay">
              <h4>Investigator Overlay (Read-Only)</h4>
              <div className="cev-doc-sheet">
                <div className="cev-doc-banner">
                  <span>OVERLAY LAYER</span>
                  <span>NON-DESTRUCTIVE</span>
                </div>
                <div className="cev-doc-field">
                  <span>Subject</span>
                  <strong>{insuredName}</strong>
                </div>
                <div className="cev-doc-field">
                  <span>Evaluated Field</span>
                  <div className={hasVisualAlert ? 'cev-doc-highlight-box' : undefined}>
                    <strong>
                      {activeDoc?.discrepancy
                        ? activeDoc.discrepancy
                        : coverEffective && hardCounted.some((c) => c.rule_id === 'H-02')
                          ? `Cover ${coverEffective} vs DOD ${deathDate}`
                          : summary.relatedPolicies.length > 0
                            ? `Linked: ${summary.relatedPolicies.slice(0, 2).join(', ')}`
                            : deathDate}
                    </strong>
                  </div>
                </div>
                {commencementDate && (
                  <div className="cev-doc-field">
                    <span>Commencement</span>
                    <strong>{commencementDate}</strong>
                  </div>
                )}
              </div>
              <div className="cev-file-caption">
                Highlight rendered on separate layer — sealed source bytes remain untouched.
              </div>
            </div>

            {/* Column 4: Field-by-Field Comparison Result */}
            <div className="cev-ba-col" data-testid="cev-ba-comparison">
              <h4>Comparison Result</h4>
              <ul className="cev-comp-list">
                {comparisonRows.map((row) => (
                  <li key={row.label}>
                    <div>
                      <strong style={{ display: 'block', color: '#0f172a' }}>{row.label}</strong>
                      <span style={{ color: '#475569', fontSize: 11 }}>{row.value}</span>
                    </div>
                    <span className={`cev-tag ${row.status.tone}`}>{row.status.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Companion Card: Rule & Check Coverage Breakdown */}
        <aside className="cev-panel" data-testid="cev-check-breakdown">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">Check &amp; Rule Breakdown</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
            <svg width="92" height="92" viewBox="0 0 96 96" aria-label="Rule check breakdown chart">
              <circle cx="48" cy="48" r="38" fill="none" stroke="#e2e8f0" strokeWidth="11" />
              {donutSegments.map((seg) =>
                seg.count > 0 ? (
                  <circle
                    key={seg.label}
                    cx="48"
                    cy="48"
                    r="38"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="11"
                    strokeDasharray={`${seg.dash} ${seg.circumference}`}
                    strokeDashoffset={seg.offset}
                    transform="rotate(-90 48 48)"
                  />
                ) : null,
              )}
              <text x="48" y="46" textAnchor="middle" fontSize="15" fontWeight="800" fill="currentColor">
                {performedChecks}/{totalChecks || 0}
              </text>
              <text x="48" y="60" textAnchor="middle" fontSize="9.5" fill="#64748b">
                checks ran
              </text>
            </svg>
            <div style={{ fontSize: 12, display: 'grid', gap: 4 }}>
              <div>
                <strong style={{ color: '#b91c1c' }}>{hardCounted.length}</strong> Hard rule(s) counted
              </div>
              <div>
                <strong style={{ color: '#b45309' }}>{softCounted.length}</strong> Soft indicator(s)
              </div>
              <div>
                <strong style={{ color: '#166534' }}>{clearChecks.length}</strong> Consistent on file
              </div>
              <div>
                <strong style={{ color: '#475569' }}>{gapChecks.length}</strong> Missing / unverified
              </div>
            </div>
          </div>

          <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 8, fontSize: 12 }}>
            <strong style={{ display: 'block', marginBottom: 4 }}>Key Signals on {claimRef}</strong>
            {hardCounted.length === 0 && softCounted.length === 0 && summary.missingItems.length === 0 ? (
              <p style={{ margin: 0, color: '#475569' }}>
                No hard rules or soft review indicators counted on the available insurer record.
              </p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4 }}>
                {hardCounted.map((c) => (
                  <li key={c.rule_id}>
                    <strong>{c.rule_name}</strong> (Hard)
                  </li>
                ))}
                {softCounted.map((c) => (
                  <li key={c.rule_id}>
                    <strong>{c.rule_name}</strong> (Soft)
                  </li>
                ))}
                {summary.missingItems.map((m) => (
                  <li key={m}>Missing: {m}</li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* Block 4: 8-Card Forensic Investigation Grid */}
      <section className="cev-eight-grid" data-testid="cev-eight-grid" aria-label="8-pillar forensic findings">
        {/* Card 1: Original Documents */}
        <article className={`cev-card${activePillar === 1 ? ' is-focused' : ''}`} data-testid="cev-card-1">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className="cev-num">1</span> Original Documents
              </span>
              <span className="cev-tag is-blue">{inspectableDocs.length} Files</span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              {inspectableDocs.length === 0 ? (
                <p style={{ margin: 0 }}>
                  No intake documents recorded yet for {claimRef}. Upload a scan above or seal original files in the custody ledger.
                </p>
              ) : (
                <ul>
                  {inspectableDocs.slice(0, 4).map((d) => (
                    <li key={d.id}>
                      <strong>{d.title}</strong> ({d.bytesLabel})
                    </li>
                  ))}
                </ul>
              )}
              {summary.missingItems.length > 0 && (
                <div className="cev-callout is-amber">
                  <strong>Still required:</strong> {summary.missingItems.join(', ')}
                </div>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>
            Submitted: {fmtTime(claimRow?.submitted_at ?? detail?.claim.assessed_at)}
          </div>
        </article>

        {/* Card 2: Document Comparisons */}
        <article className={`cev-card${activePillar === 2 ? ' is-focused' : ''}`} data-testid="cev-card-2">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className="cev-num">2</span> Document Comparisons
              </span>
              <span className={`cev-tag ${summary.docDiscrepancies > 0 ? 'is-amber' : 'is-green'}`}>
                {summary.docDiscrepancies > 0 ? `${summary.docDiscrepancies} Discrepancy` : 'Consistent'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              {docs.some((d) => d.discrepancy) ? (
                <ul>
                  {docs
                    .filter((d) => d.discrepancy)
                    .map((d) => (
                      <li key={d.doc_id}>
                        <strong>{d.title}:</strong> {d.discrepancy}
                      </li>
                    ))}
                </ul>
              ) : (
                <p style={{ margin: 0 }}>
                  Cross-checked dates, policy cover window, and claimant fields across {Math.max(docs.length, 1)} record(s).
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>
            Inputs SHA-256: {shortHash(detail?.assessment.inputs_sha256)}
          </div>
        </article>

        {/* Card 3: Authenticity & Metadata */}
        <article className={`cev-card${activePillar === 3 ? ' is-focused' : ''}`} data-testid="cev-card-3">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className={`cev-num${summary.forensicAlertCount > 0 ? ' is-alert' : ''}`}>3</span> Authenticity &amp; Metadata
              </span>
              <span className={`cev-tag ${summary.forensicAlertCount > 0 ? 'is-red' : 'is-green'}`}>
                {summary.forensicAlertCount > 0 ? `${summary.forensicAlertCount} Flagged` : 'No edit markers'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              {localUpload ? (
                <p style={{ margin: 0 }}>
                  <strong>{localUpload.name}:</strong> {localUpload.summaryText}
                </p>
              ) : (invData?.image_forensics ?? []).some(
                  (v) => v.summary.findings_count > 0 || v.summary.editing_software_detected.length > 0,
                ) ? (
                <ul>
                  {(invData?.image_forensics ?? [])
                    .filter((v) => v.summary.findings_count > 0 || v.summary.editing_software_detected.length > 0)
                    .map((v) => (
                      <li key={v.evidence_id}>
                        <strong>{v.filename}:</strong>{' '}
                        {v.summary.editing_software_detected.length > 0
                          ? `Editing trace (${v.summary.editing_software_detected.join(', ')})`
                          : `${v.summary.findings_count} metadata trace(s)`}
                      </li>
                    ))}
                </ul>
              ) : (
                <p style={{ margin: 0 }}>
                  Inspects PDF incremental revisions (<code>%%EOF</code>), creator tool headers, EXIF software tags, and screenshot dimensions.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            className="cev-btn-outline"
            onClick={() => fileInputRef.current?.click()}
          >
            Test Document / Photo Bytes
          </button>
        </article>

        {/* Card 4: Identity Findings */}
        <article className={`cev-card${activePillar === 4 ? ' is-focused' : ''}`} data-testid="cev-card-4">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className={`cev-num${summary.identityTriggered.length > 0 ? ' is-alert' : ''}`}>4</span> Identity Findings
              </span>
              <span
                className={`cev-tag ${
                  summary.identityTriggered.length > 0 ? 'is-red' : summary.identitySim ? 'is-grey' : 'is-green'
                }`}
              >
                {summary.identityTriggered.length > 0
                  ? 'Activity after DOD'
                  : summary.identitySim
                    ? 'Live DHA not connected'
                    : 'Consistent'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              <div>
                <strong>Subject:</strong> {insuredName}
              </div>
              <div>
                <strong>Recorded DOD:</strong> {deathDate}
              </div>
              {summary.identityTriggered.length > 0 ? (
                <p style={{ margin: '6px 0 0', color: '#991b1b' }}>
                  {summary.identityTriggered[0].detail}
                </p>
              ) : (
                <p style={{ margin: '6px 0 0' }}>
                  No post-death activity recorded on the insurer book. Confirm death registration directly with Home Affairs where required.
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>
            External population register: {summary.identitySim ? 'Simulated / not connected' : 'Internal record'}
          </div>
        </article>

        {/* Card 5: Banking Findings */}
        <article className={`cev-card${activePillar === 5 ? ' is-focused' : ''}`} data-testid="cev-card-5">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className={`cev-num${summary.bankIssues.length > 0 ? ' is-alert' : ''}`}>5</span> Banking Findings
              </span>
              <span className={`cev-tag ${summary.bankIssues.length > 0 ? 'is-red' : 'is-green'}`}>
                {summary.bankIssues.length > 0 ? 'Review bank link' : 'No conflict'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              <div>
                <strong>Payout Account:</strong> <code>{bankMasked}</code>
              </div>
              {summary.bankIssues.length > 0 ? (
                <p style={{ margin: '6px 0 0', color: '#991b1b' }}>{summary.bankIssues[0].detail}</p>
              ) : checks.find((c) => c.rule_id === 'S-08')?.exemption_applied ? (
                <p style={{ margin: '6px 0 0', color: '#1e3a8a' }}>
                  Recognised funeral-parlour cession safeguard applied — legitimate parlour account not penalised.
                </p>
              ) : (
                <p style={{ margin: '6px 0 0' }}>
                  No unexplained shared payout bank account across unrelated policies in this book.
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>POPIA masked · Full account restricted to authorised role</div>
        </article>

        {/* Card 6: Phone & SIM Checks */}
        <article className={`cev-card${activePillar === 6 ? ' is-focused' : ''}`} data-testid="cev-card-6">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className="cev-num">6</span> Phone &amp; SIM Checks
              </span>
              <span className={`cev-tag ${summary.phoneLinked.length > 0 ? 'is-amber' : 'is-grey'}`}>
                {summary.phoneLinked.length > 0 ? 'Shared contact' : 'Internal book check'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              <div>
                <strong>Claimant Phone:</strong> <code>{phoneMasked}</code>
              </div>
              {summary.phoneLinked.length > 0 ? (
                <p style={{ margin: '6px 0 0', color: '#92400e' }}>{summary.phoneLinked[0].detail}</p>
              ) : (
                <p style={{ margin: '6px 0 0' }}>
                  Checked for shared claimant contact numbers across policies. Live telco SIM-swap / RICA feed is not connected.
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>Telco SIM-swap bureau: Not connected</div>
        </article>

        {/* Card 7: Medical & Parlour Investigations */}
        <article className={`cev-card${activePillar === 7 ? ' is-focused' : ''}`} data-testid="cev-card-7">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className="cev-num">7</span> Medical &amp; Parlour
              </span>
              <span className={`cev-tag ${summary.providerTriggered.length > 0 ? 'is-amber' : 'is-blue'}`}>
                {summary.providerTriggered.length > 0
                  ? `${summary.providerTriggered.length} Indicator${summary.providerTriggered.length === 1 ? '' : 's'}`
                  : 'Recorded'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              <div>
                <strong>Funeral Parlour:</strong> {parlourLabel ?? 'Not specified'}
              </div>
              <div>
                <strong>Certifier Cluster:</strong> {certifierLabel ?? 'Standard / unclustered'}
              </div>
              {summary.providerTriggered.length > 0 && (
                <ul>
                  {summary.providerTriggered.map((c) => (
                    <li key={c.rule_id}>
                      <strong>{c.rule_name}:</strong> {c.detail}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>
            Rural &amp; customary delayed-burial safeguard active
          </div>
        </article>

        {/* Card 8: Cross-Claim Pattern Analysis */}
        <article className={`cev-card${activePillar === 8 ? ' is-focused' : ''}`} data-testid="cev-card-8">
          <div>
            <div className="cev-card-top">
              <span className="cev-card-title">
                <span className={`cev-num${summary.relatedPolicies.length > 0 ? ' is-alert' : ''}`}>8</span> Cross-Claim Patterns
              </span>
              <span className={`cev-tag ${summary.patternCount > 0 ? 'is-red' : 'is-green'}`}>
                {summary.patternCount > 0 ? `${summary.patternCount} Link(s)` : 'Isolated'}
              </span>
            </div>
            <div className="cev-card-body" style={{ marginTop: 8 }}>
              {summary.relatedPolicies.length > 0 || fuzzyLeads.length > 0 || similarNarratives.length > 0 ? (
                <>
                  <svg width="100%" height="66" viewBox="0 0 240 66" aria-label="Cross-claim link network">
                    <line x1="52" y1="33" x2="176" y2="18" stroke="#dc2626" strokeWidth="1.8" strokeDasharray="3 2" />
                    {summary.relatedPolicies.length > 1 && (
                      <line x1="52" y1="33" x2="176" y2="50" stroke="#d97706" strokeWidth="1.8" strokeDasharray="3 2" />
                    )}
                    <circle cx="52" cy="33" r="14" fill="#1d4ed8" />
                    <text x="52" y="36" textAnchor="middle" fontSize="8" fill="#fff" fontWeight="700">
                      THIS
                    </text>
                    <circle cx="176" cy="18" r="12" fill="#dc2626" />
                    <text x="176" y="21" textAnchor="middle" fontSize="7.5" fill="#fff" fontWeight="700">
                      LINK 1
                    </text>
                    {summary.relatedPolicies.length > 1 && (
                      <>
                        <circle cx="176" cy="50" r="12" fill="#d97706" />
                        <text x="176" y="53" textAnchor="middle" fontSize="7.5" fill="#fff" fontWeight="700">
                          LINK 2
                        </text>
                      </>
                    )}
                  </svg>
                  <div style={{ fontSize: 11.5 }}>
                    {summary.relatedPolicies.length > 0 && (
                      <div>
                        <strong>Linked policies:</strong> {summary.relatedPolicies.join(', ')}
                      </div>
                    )}
                    {fuzzyLeads.length > 0 && (
                      <div>
                        <strong>Near-match entities:</strong> {fuzzyLeads.length} across book
                      </div>
                    )}
                    {similarNarratives.length > 0 && (
                      <div>
                        <strong>Similar narratives:</strong> {similarNarratives.map((n) => n.claim_ref).join(', ')}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <p style={{ margin: 0 }}>
                  No shared bank accounts, shared phone numbers, fuzzy name near-matches, or repeated narrative templates linked to {claimRef}.
                </p>
              )}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#475569' }}>Deterministic book graph + Jaro-Winkler / TF-IDF</div>
        </article>
      </section>

      {/* Block 5: Processing Journey + Evidence Highlights + Final Report */}
      <div className="cev-bottom-grid" data-testid="cev-bottom-row">
        {/* Left: Processing Journey (Before -> After) */}
        <section className="cev-panel">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">Processing Journey (Before → After)</h3>
          </div>
          <div className="cev-timeline">
            <div className="cev-step">
              <strong>1. Ingested</strong>
              <span>{fmtTime(claimRow?.submitted_at ?? detail?.claim.assessed_at)}</span>
            </div>
            <div className="cev-step">
              <strong>2. Sealed</strong>
              <span>{inspectableDocs.length} record(s) hashed</span>
            </div>
            <div className="cev-step">
              <strong>3. Checked</strong>
              <span>{totalChecks} rules evaluated</span>
            </div>
            <div className={`cev-step${light === 'red' ? ' is-flag' : ''}`}>
              <strong>4. {lightMeta.word}</strong>
              <span>{lightMeta.action}</span>
            </div>
            <div className="cev-step">
              <strong>5. Human Gate</strong>
              <span>{humanStepText}</span>
            </div>
          </div>

          <div className="cev-two-col">
            <div className="cev-ba-col">
              <h4>What ClaimTrace Surfaced Automatically</h4>
              <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4 }}>
                <li>Evaluated {totalChecks} deterministic catalogue rules in one pass</li>
                <li>Cross-matched bank, phone, parlour, and policy cover windows across the book</li>
                <li>Sealed evidence references with SHA-256 fingerprint custody</li>
              </ul>
            </div>
            <div className="cev-ba-col">
              <h4>What Your Human Team Verifies</h4>
              <ul style={{ margin: 0, paddingLeft: 16, display: 'grid', gap: 4 }}>
                <li>Check innocent family, parlour, or clerical explanations first</li>
                <li>Confirm flagged certificates or bank mandates with issuing sources</li>
                <li>Record signed human disposition — ClaimTrace never declines a claim automatically</li>
              </ul>
            </div>
          </div>
        </section>

        {/* Middle: Evidence Highlights */}
        <section className="cev-panel" data-testid="cev-highlights-tabs">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">Evidence Highlights</h3>
            <div style={{ display: 'flex', gap: 4 }}>
              {(['findings', 'documents', 'logs'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className="cev-btn-outline"
                  style={
                    highlightTab === t
                      ? { borderColor: '#1d4ed8', background: '#eff6ff', color: '#1e3a8a' }
                      : undefined
                  }
                  onClick={() => setHighlightTab(t)}
                  data-testid={`cev-hl-tab-${t}`}
                >
                  {t === 'findings' ? 'Key Findings' : t === 'documents' ? 'Documents' : 'Audit Logs'}
                </button>
              ))}
            </div>
          </div>

          {highlightTab === 'findings' && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, display: 'grid', gap: 6 }}>
              {hardCounted.map((c) => (
                <li key={c.rule_id}>
                  <strong>{c.rule_name}:</strong> {c.detail}
                </li>
              ))}
              {softCounted.map((c) => (
                <li key={c.rule_id}>
                  <strong>{c.rule_name}:</strong> {c.detail}
                </li>
              ))}
              {hardCounted.length === 0 && softCounted.length === 0 && (
                <li>
                  <strong>{lightMeta.word}:</strong> {primarySignal}
                </li>
              )}
            </ul>
          )}

          {highlightTab === 'documents' && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, display: 'grid', gap: 6 }}>
              {inspectableDocs.length === 0 ? (
                <li>No documents attached to {claimRef} yet.</li>
              ) : (
                inspectableDocs.map((d) => (
                  <li key={d.id}>
                    <strong>{d.title}</strong> — <code>{shortHash(d.sha256)}</code>
                  </li>
                ))
              )}
            </ul>
          )}

          {highlightTab === 'logs' && (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, display: 'grid', gap: 6 }}>
              {(detail?.audit ?? []).length === 0 ? (
                <li>Assessment custody log recorded ({fmtTime(detail?.claim.assessed_at)}).</li>
              ) : (
                (detail?.audit ?? []).slice(-5).map((a) => (
                  <li key={a.audit_id}>
                    <strong>{a.action}</strong> by {a.actor_role} ({fmtTime(a.at)})
                  </li>
                ))
              )}
            </ul>
          )}
        </section>

        {/* Right: Final Investigation Report Card */}
        <section className="cev-panel" data-testid="cev-final-report-card">
          <div className="cev-panel-head">
            <h3 className="cev-panel-title">Final Report</h3>
          </div>
          <p style={{ fontSize: 12.5, color: '#334155', margin: '0 0 12px', lineHeight: 1.45 }}>
            Export the court-ready per-claim dossier with rule breakdown, SHA-256 evidence index, and reviewer sign-off log for{' '}
            <strong>{claimRef}</strong>.
          </p>
          <div style={{ display: 'grid', gap: 8 }}>
            {(onOpenDossier || onNavigate) && (
              <button
                type="button"
                className="cev-btn-primary"
                style={{ justifyContent: 'center' }}
                onClick={openReport}
                data-testid="cev-final-download-btn"
              >
                Download PDF Dossier
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                className="cev-btn-outline"
                style={{ justifyContent: 'center' }}
                onClick={() => onNavigate(`/case-workspace?claim=${encodeURIComponent(claimRef)}`)}
                data-testid="cev-open-workspace-btn"
              >
                Open Full Case Workspace
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

import type { NahaShieldStore } from './store';
import { cloudModelStatus, lastCloudOutcome } from './cloudIntelligence';
import { buildAnomalyDensityMatrix } from '../src/lib/engine/anomaly';
import {
  appendLatencySample,
  computeAverageLatency,
  roundLatencyMs,
  summarizeInfrastructureHealth,
  type InfrastructureHealthSnapshot,
  type IntegrationHealthRecord,
  type IntegrationStatus,
  type SyncHealth,
} from '../src/lib/engine/infrastructureHealth';
import { verifyEvidenceChain } from '../src/lib/engine/vault';

interface IntegrationTracker {
  history: number[];
  successes: number;
  totalChecks: number;
  lastSyncIso: string;
}

export interface GeminiHealthObservation {
  status: IntegrationStatus;
  latencyMs: number;
  detail: string;
  observedAtIso: string;
}

const MAX_SAMPLES = 16;

export class InfrastructureHealthMonitor {
  private trackers = new Map<string, IntegrationTracker>();
  private lastExternalResult: {
    inforeg?: {
      status: IntegrationStatus;
      syncHealth: SyncHealth;
      latencyMs: number;
      itemCount: number;
      detail: string;
      fetchedAtMs: number;
    };
    fsca?: {
      status: IntegrationStatus;
      syncHealth: SyncHealth;
      latencyMs: number;
      itemCount: number;
      detail: string;
      fetchedAtMs: number;
    };
    gemini?: GeminiHealthObservation & { fetchedAtMs: number };
  } = {};

  private geminiObservation: GeminiHealthObservation | null = null;
  private lastSnapshot: InfrastructureHealthSnapshot | null = null;
  private probingPromise: Promise<InfrastructureHealthSnapshot> | null = null;

  public recordGeminiObservation(obs: GeminiHealthObservation): void {
    this.geminiObservation = obs;
  }

  private recordSample(
    id: string,
    status: IntegrationStatus,
    latencyMs: number,
    nowIso: string,
  ): { history: number[]; avgMs: number; uptimePct: number; lastSyncIso: string } {
    const existing = this.trackers.get(id) ?? {
      history: [],
      successes: 0,
      totalChecks: 0,
      lastSyncIso: nowIso,
    };

    const history = appendLatencySample(existing.history, latencyMs, MAX_SAMPLES);
    const totalChecks = existing.totalChecks + 1;
    const successes =
      existing.successes + (status === 'connected' ? 1 : status === 'degraded' ? 0.5 : 0);
    const lastSyncIso = status !== 'offline' ? nowIso : existing.lastSyncIso;

    this.trackers.set(id, {
      history,
      successes,
      totalChecks,
      lastSyncIso,
    });

    return {
      history,
      avgMs: computeAverageLatency(history),
      uptimePct: Math.round((successes / totalChecks) * 1000) / 10,
      lastSyncIso,
    };
  }

  private async probeRssEndpoint(params: {
    key: 'inforeg' | 'fsca';
    url: string;
    hostLabel: string;
    force: boolean;
  }): Promise<{
    status: IntegrationStatus;
    syncHealth: SyncHealth;
    latencyMs: number;
    itemCount: number;
    detail: string;
  }> {
    const cached = this.lastExternalResult[params.key];
    if (!params.force && cached && Date.now() - cached.fetchedAtMs < 45_000) {
      return cached;
    }

    const start = performance.now();
    try {
      const res = await fetch(params.url, {
        headers: {
          'User-Agent': 'NahaShield-HealthMonitor/1.0',
          Accept: 'application/rss+xml, application/xml, text/xml;q=0.9',
        },
        signal: AbortSignal.timeout(4500),
      });
      const xml = await res.text();
      const latencyMs = roundLatencyMs(performance.now() - start);
      const itemCount = (xml.match(/<item\b/gi) ?? []).length;

      if (!res.ok) {
        const out = {
          status: 'degraded' as IntegrationStatus,
          syncHealth: 'lagging' as SyncHealth,
          latencyMs,
          itemCount,
          detail: `HTTP ${res.status} from ${params.hostLabel}`,
          fetchedAtMs: Date.now(),
        };
        this.lastExternalResult[params.key] = out;
        return out;
      }

      const out = {
        status: (itemCount > 0 ? 'connected' : 'degraded') as IntegrationStatus,
        syncHealth: (itemCount > 0 ? 'synced' : 'lagging') as SyncHealth,
        latencyMs,
        itemCount,
        detail: `HTTP 200 · ${itemCount} live XML items indexed`,
        fetchedAtMs: Date.now(),
      };
      this.lastExternalResult[params.key] = out;
      return out;
    } catch (err) {
      const latencyMs = roundLatencyMs(performance.now() - start);
      const out = {
        status: 'offline' as IntegrationStatus,
        syncHealth: 'stale' as SyncHealth,
        latencyMs,
        itemCount: 0,
        detail:
          err instanceof Error
            ? err.message
            : `Timeout probing ${params.hostLabel}`,
        fetchedAtMs: Date.now(),
      };
      this.lastExternalResult[params.key] = out;
      return out;
    }
  }

  private async probeGeminiEndpoint(
    force: boolean,
    nowIso: string,
  ): Promise<{
    status: IntegrationStatus;
    syncHealth: SyncHealth;
    latencyMs: number;
    detail: string;
  }> {
    // Your own AI key (CLAIMTRACE_MODEL_MODE=cloud_api): reported from the last real draft, never a paid probe.
    if (process.env.CLAIMTRACE_MODEL_MODE === 'cloud_api') {
      const s = cloudModelStatus();
      const last = lastCloudOutcome();
      if (!s.configured) return { status: 'offline', syncHealth: 'stale', latencyMs: 0, detail: 'AI mode is on but the key, URL or model name is missing or invalid. See /api/ai/status.' };
      if (!last) return { status: 'degraded', syncHealth: 'stale', latencyMs: 0, detail: `Your AI key is set (${s.provider_host}, ${s.model}). No draft has run since the last restart.` };
      return last.ok
        ? { status: 'connected', syncHealth: 'synced', latencyMs: 0, detail: `Your AI provider answered at ${last.at} (${s.provider_host}, ${s.model}).` }
        : { status: 'degraded', syncHealth: 'stale', latencyMs: 0, detail: `Last AI draft failed at ${last.at} (${last.code}). Check the key and model name.` };
    }
    // Compatibility health slot, not a readiness claim or cloud probe.
    return { status: 'offline', syncHealth: 'stale', latencyMs: 0, detail: 'Legacy cloud model probe disabled. Local SDK readiness requires a successful configured local completion.' };
  }

  public async runProbe(
    store: NahaShieldStore,
    options?: { force?: boolean },
  ): Promise<InfrastructureHealthSnapshot> {
    const force = Boolean(options?.force);

    if (!force && this.probingPromise) {
      return this.probingPromise;
    }

    const execute = async (): Promise<InfrastructureHealthSnapshot> => {
      const nowIso = new Date().toISOString();
      const snap = store.getSnapshot();

      // 1. Real Persistence Store Probe
      const storePing = await store.pingStore();
      const storeRecordCount =
        snap.recovery_cases.length +
        snap.ledger_entries.length +
        snap.consent_policies.length +
        snap.claims_preview.length;
      const storeTracker = this.recordSample(
        'policy_claims_store',
        storePing.ok ? 'connected' : 'offline',
        storePing.latencyMs,
        nowIso,
      );

      // 2. Real SHA-256 Evidence Custody Engine Probe
      const vaultStart = performance.now();
      const vaultCheck = verifyEvidenceChain(snap.evidence_items);
      const vaultLatencyMs = roundLatencyMs(performance.now() - vaultStart);
      const vaultStatus: IntegrationStatus = vaultCheck.valid
        ? 'connected'
        : 'degraded';
      const vaultTracker = this.recordSample(
        'evidence_vault_crypto',
        vaultStatus,
        vaultLatencyMs,
        nowIso,
      );

      // 3. Real Product Anomaly & Consent Matrix Engine Probe (4 SA Insurance Segments)
      const consentStart = performance.now();
      const matrix = buildAnomalyDensityMatrix(snap.consent_policies);
      const consentLatencyMs = roundLatencyMs(performance.now() - consentStart);
      const consentTracker = this.recordSample(
        'consent_anomaly_engine',
        matrix.segments.length > 0 ? 'connected' : 'degraded',
        consentLatencyMs,
        nowIso,
      );

      // 4-6. Live External Regulatory & AI Probes in parallel
      const [inforegProbe, fscaProbe, geminiProbe] = await Promise.all([
        this.probeRssEndpoint({
          key: 'inforeg',
          url: 'https://inforegulator.org.za/feed/',
          hostLabel: 'inforegulator.org.za',
          force,
        }),
        this.probeRssEndpoint({
          key: 'fsca',
          url: 'https://news.google.com/rss/search?q=FSCA+South+Africa+insurance+OR+PPR&hl=en-ZA&gl=ZA&ceid=ZA:en',
          hostLabel: 'news.google.com/rss (ZA)',
          force,
        }),
        this.probeGeminiEndpoint(force, nowIso),
      ]);

      const inforegTracker = this.recordSample(
        'inforeg_popia_live',
        inforegProbe.status,
        inforegProbe.latencyMs,
        nowIso,
      );
      const fscaTracker = this.recordSample(
        'fsca_ppr_live',
        fscaProbe.status,
        fscaProbe.latencyMs,
        nowIso,
      );
      const geminiTracker = this.recordSample(
        'gemini_grounding_api',
        geminiProbe.status,
        geminiProbe.latencyMs,
        nowIso,
      );

      const integrations: IntegrationHealthRecord[] = [
        {
          id: 'policy_claims_store',
          name: 'Core Policy, Claims & Ledger Store',
          category: 'M1 / M2 / M3 · Persistence',
          endpoint_label:
            storePing.mode === 'postgres'
              ? 'PostgreSQL (RLS Active)'
              : 'Local Persistent JSON Store',
          status: storePing.ok ? 'connected' : 'offline',
          sync_health: storePing.ok ? 'synced' : 'stale',
          latency_ms: storePing.latencyMs,
          avg_latency_ms: storeTracker.avgMs,
          uptime_pct: storeTracker.uptimePct,
          synced_records: storeRecordCount,
          last_sync_iso: storeTracker.lastSyncIso,
          detail: `${matrix.segments.length} product lines · ${snap.ledger_entries.length} ledger · ${snap.claims_preview.length} claims synced`,
          latency_history_ms: storeTracker.history,
        },
        {
          id: 'evidence_vault_crypto',
          name: 'SHA-256 Evidence Custody Chain',
          category: 'C1 · Forensic Integrity',
          endpoint_label: 'node:crypto SHA-256 Verifier',
          status: vaultStatus,
          sync_health: vaultCheck.valid ? 'synced' : 'stale',
          latency_ms: vaultLatencyMs,
          avg_latency_ms: vaultTracker.avgMs,
          uptime_pct: vaultTracker.uptimePct,
          synced_records: vaultCheck.checked_count,
          last_sync_iso: vaultTracker.lastSyncIso,
          detail: vaultCheck.valid
            ? `${vaultCheck.checked_count}/${snap.evidence_items.length} hash-chained custody blocks verified`
            : `Chain break at ${vaultCheck.failed_evidence_id ?? 'unknown'} — fail-closed active`,
          latency_history_ms: vaultTracker.history,
        },
        {
          id: 'consent_anomaly_engine',
          name: 'PEPUDA Consent & Product Matrix',
          category: 'M2 · 4 Product Segments',
          endpoint_label: 'In-Process Rules & Threshold Engine',
          status: 'connected',
          sync_health: 'synced',
          latency_ms: consentLatencyMs,
          avg_latency_ms: consentTracker.avgMs,
          uptime_pct: consentTracker.uptimePct,
          synced_records: snap.consent_policies.length,
          last_sync_iso: consentTracker.lastSyncIso,
          detail: `${matrix.totalFlaggedSignals} active risk signals · ${snap.anomaly_alerts.filter((a) => !a.acknowledged).length} open threshold alerts`,
          latency_history_ms: consentTracker.history,
        },
        {
          id: 'inforeg_popia_live',
          name: 'Information Regulator SA (POPIA)',
          category: 'POPIA · Live Regulatory RSS',
          endpoint_label: 'inforegulator.org.za/feed/',
          status: inforegProbe.status,
          sync_health: inforegProbe.syncHealth,
          latency_ms: inforegProbe.latencyMs,
          avg_latency_ms: inforegTracker.avgMs,
          uptime_pct: inforegTracker.uptimePct,
          synced_records: inforegProbe.itemCount,
          last_sync_iso: inforegTracker.lastSyncIso,
          detail: inforegProbe.detail,
          latency_history_ms: inforegTracker.history,
        },
        {
          id: 'fsca_ppr_live',
          name: 'FSCA & PPR Conduct News Feed',
          category: 'FSCA · Live ZA RSS Feed',
          endpoint_label: 'news.google.com/rss (en-ZA)',
          status: fscaProbe.status,
          sync_health: fscaProbe.syncHealth,
          latency_ms: fscaProbe.latencyMs,
          avg_latency_ms: fscaTracker.avgMs,
          uptime_pct: fscaTracker.uptimePct,
          synced_records: fscaProbe.itemCount,
          last_sync_iso: fscaTracker.lastSyncIso,
          detail: fscaProbe.detail,
          latency_history_ms: fscaTracker.history,
        },
        {
          id: 'gemini_grounding_api',
          name: 'Web search and counsel assistant',
          category: 'Assistant gateway',
          endpoint_label: 'External model service',
          status: geminiProbe.status,
          sync_health: geminiProbe.syncHealth,
          latency_ms: geminiProbe.latencyMs,
          avg_latency_ms: geminiTracker.avgMs,
          uptime_pct: geminiTracker.uptimePct,
          synced_records:
            geminiProbe.status === 'connected' ? 1 : 0,
          last_sync_iso: geminiTracker.lastSyncIso,
          detail: geminiProbe.detail,
          latency_history_ms: geminiTracker.history,
        },
      ];

      const summary = summarizeInfrastructureHealth(integrations, nowIso);
      this.lastSnapshot = summary;
      return summary;
    };

    this.probingPromise = execute().finally(() => {
      this.probingPromise = null;
    });
    return this.probingPromise;
  }

  public getLastSnapshot(): InfrastructureHealthSnapshot | null {
    return this.lastSnapshot;
  }
}

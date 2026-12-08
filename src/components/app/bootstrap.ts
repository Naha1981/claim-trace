// Shape of GET /api/state, the workspace bootstrap the main shell renders from.
import type {
  AuditLogRecord,
  ClaimAgentProposalRecord,
  ClaimAgentRunRecord,
  ClaimPreviewRecord,
  ConsentPolicyInput,
  EvidenceItemRecord,
  HumanDecisionRecord,
  KpiAuditNoteRecord,
  LedgerEntryInput,
  RecoveryCaseInput,
  RoleId,
  VaultVerificationResult,
} from '../../lib/engine/types';
import type { AnomalyAlertRecord } from '../../lib/engine/anomaly';
import type { LedgerApprovalWorkflowRecord } from '../../lib/engine/approvalWorkflow';
import type { SimulatedAdapterMeta } from '../../lib/adapters';

export interface AppBootstrapPayload {
  org_id: string;
  org_name: string;
  recovery_cases: RecoveryCaseInput[];
  ledger_entries: LedgerEntryInput[];
  consent_policies: ConsentPolicyInput[];
  claims_preview: ClaimPreviewRecord[];
  evidence_items: EvidenceItemRecord[];
  decisions: HumanDecisionRecord[];
  audit_log: AuditLogRecord[];
  anomaly_threshold_pct: number;
  anomaly_alerts: AnomalyAlertRecord[];
  kpi_audit_notes: KpiAuditNoteRecord[];
  approval_workflows: Record<string, LedgerApprovalWorkflowRecord>;
  agent_runs?: ClaimAgentRunRecord[];
  agent_proposals?: ClaimAgentProposalRecord[];
  guardrails: Array<{
    id: string;
    statute: string;
    title: string;
    detail: string;
    status: string;
  }>;
  adapters: SimulatedAdapterMeta[];
  vault_verification: VaultVerificationResult;
  tamper_simulated: boolean;
  active_actor: {
    role: RoleId;
    userId: string;
    displayName: string;
  };
}

export type DraftKind =
  | 'inquiry'
  | 'legal'
  | 'dispatch'
  | 'invoice'
  | 'document';
export type DraftStatus =
  | 'draft'
  | 'pending_review'
  | 'reviewed'
  | 'changes_requested';
export interface InvoiceLine {
  description: string;
  quantity: number;
  unit_cents: number;
}
export interface InvoiceInput {
  lines: InvoiceLine[];
  tax_basis_points: number;
}
export interface InvoiceTotals {
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
}
export interface DraftInput {
  kind: DraftKind;
  title: string;
  case_ref: string;
  body: string;
  channel: 'internal' | 'email' | 'whatsapp' | 'print';
  invoice?: InvoiceInput;
  source_document?: { id: string; version: number; content_sha256: string };
}
export interface OperationsDraft extends DraftInput {
  id: string;
  version: number;
  status: DraftStatus;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  content_sha256: string;
  invoice_totals?: InvoiceTotals;
  review?: {
    actor: string;
    reason: string;
    at: string;
    content_sha256: string;
  };
}
export interface BankLine {
  line_id: string;
  date: string;
  reference: string;
  amount_cents: number;
}
export interface MatchProposal {
  line_id: string;
  expected_id: string | null;
  status: 'proposed' | 'no_match' | 'ambiguous';
  amount_cents: number;
}
export interface BankBatch {
  id: string;
  label: string;
  imported_by: string;
  imported_at: string;
  statement_sha256: string;
  expected_sha256: string;
  statement: BankLine[];
  expected: BankLine[];
  proposals: MatchProposal[];
  status: 'proposals_only';
  ledger_updated: false;
}
export interface OperationsEvent {
  id: string;
  at: string;
  actor: string;
  action: string;
  object_id: string;
  version: number;
  prev_hash: string;
  hash: string;
}
export interface OperationsState {
  drafts: OperationsDraft[];
  batches: BankBatch[];
  audit: OperationsEvent[];
  audit_valid: boolean;
  provider_status: 'not_configured';
  external_delivery_enabled: false;
  synthetic_only: true;
}

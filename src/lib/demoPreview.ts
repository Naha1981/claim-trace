// Demo Preview: the signed-out, opted-in sample workspace (22 Dec 2026 live walkthrough).
//
// Everything in this file is FICTIONAL and is shown only when all of these hold:
//   1. nobody is signed in in this browser;
//   2. this browser chose "Explore worked example (no sign-in)" (src/lib/sampleAccess.ts);
//   3. the server confirmed the sample preview (routing overview `signed_out_summary: true`), which it
//      only sends on a synthetic-data host to a browser carrying the sample cookie.
// A real organisation's workspace never reaches any of this: once signed in, (1) is false, and an
// insurer-data server never sends (3). Nothing here writes anything or reads another organisation.
import { storedAuth } from './auth/clientAuth';
import { lookingAround } from './sampleAccess';
import { useDataMode } from './uiSettings';
import { useClaimRouting } from './routing/useClaimRouting';
import { csvRow } from './csvCell';
import type { ClaimDocument, ClaimDocumentKind } from './engine/routing/claimDocuments';
import type { AuditLogRecord } from './engine/types';
import type { CheckResult, RouteLight } from './engine/routing/types';

export { DEMO_PREVIEW_ROLE_LABEL, SYNTHETIC_WATERMARK, CREATE_WORKSPACE_CTA, PREVIEW_CTA } from './demoPreviewWords';
import { SYNTHETIC_WATERMARK } from './demoPreviewWords';

/** Pure gate, for tests and non-React callers. */
export function demoPreviewGate(a: { signedIn: boolean; optedIn: boolean; dataMode: string; serverConfirmedSample: boolean }): boolean {
  return !a.signedIn && a.optedIn && a.dataMode !== 'insurer' && a.serverConfirmedSample;
}

/** True only in the signed-out, opted-in, server-confirmed synthetic preview. */
export function useDemoPreview(): boolean {
  const mode = useDataMode();
  const routing = useClaimRouting();
  return demoPreviewGate({
    signedIn: Boolean(storedAuth()),
    optedIn: lookingAround(),
    dataMode: mode,
    serverConfirmedSample: routing.data?.signed_out_summary === true && routing.data.synthetic === true && routing.data.signed_in === false,
  });
}

// ------------------------------------------------------------------ CSV
export const previewCsvName = (route: string | null | undefined): string => `SYNTHETIC-SAMPLE-${(route || 'all').replace(/[^a-z_-]/gi, '')}.csv`;

/** A CSV whose every row carries the watermark, so a copied row can never pass as real data. */
export function watermarkedCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return [csvRow([...header, 'watermark']), ...rows.map((r) => csvRow([...r, SYNTHETIC_WATERMARK]))].join('\n');
}

// ------------------------------------------------------------------ TR4716 checklist (fictional)
export type ChecklistStatus = 'received' | 'outstanding' | 'not_applicable' | 'not_connected';
export const CHECKLIST_STATUS_LABEL: Record<ChecklistStatus, string> = {
  received: 'Received (synthetic copy)',
  outstanding: 'Outstanding',
  not_applicable: 'Not applicable',
  not_connected: 'Received · source check not connected',
};
export interface ChecklistItem { n: number; item: string; status: ChecklistStatus; note: string }

/** The 12 documents a fictional TR4716 funeral claim pack carries. Status words never say "verified":
 *  a received synthetic copy is only that, and a live source check (Home Affairs, bank) is not connected. */
export function tr4716Checklist(
  light: RouteLight,
  checks: readonly Pick<CheckResult, 'rule_id' | 'status' | 'missing'>[],
  deathType?: string | null,
  /** The claim's attached documents (Step 2, F3): an item is Received only when its document is attached. Omitted in direct tests, where every item counts as on file. */
  docs?: readonly ClaimDocument[],
): ChecklistItem[] {
  const unnatural = /unnatural|accident/i.test(deathType ?? '');
  const missing = new Set(checks.flatMap((c) => c.missing ?? []).map((m) => m.toLowerCase()));
  const gap = light === 'not_assessed';
  const has = (word: string) => [...missing].some((m) => m.includes(word));
  const attached = docs === undefined ? null : new Set(docs.map((d) => d.kind));
  const items: Array<[string, ChecklistStatus, string, ClaimDocumentKind]> = [
    ['Safrican TR4716 claim form, completed and signed', 'received', 'Fictional form on file for this sample claim.', 'tr4716'],
    ['BI/DHA-1663 notification of death (3 pages)', 'not_connected', 'Synthetic copy on file. Home Affairs is not connected, so nothing was checked against the register.', 'dha1663'],
    ['BI/DHA-1680 Home Affairs death form', 'not_connected', 'Synthetic copy on file. Not checked against Home Affairs.', 'dha1680'],
    ['Death certificate (abridged)', 'not_connected', 'Synthetic copy on file. Not checked against Home Affairs.', 'death_cert'],
    ['Deceased Smart ID card, front and back', 'received', 'Synthetic image. No real ID number is used.', 'deceased_id'],
    ['Claimant Smart ID card, front and back', gap && has('claimant') ? 'outstanding' : 'received', 'Synthetic image. No real ID number is used.', 'claimant_id'],
    ['Bank statement less than 3 months old', gap || has('bank') ? 'outstanding' : 'not_connected', 'Bank account holder check (AVS) is not connected.', 'bank_stmt'],
    ['Proof of relationship or beneficiary nomination', gap ? 'outstanding' : 'received', 'Taken from the fictional policy record.', 'relationship'],
    ['SAPS accident report or CAS number (unnatural death only)', unnatural ? 'not_connected' : 'not_applicable', unnatural ? 'Synthetic report on file. SAPS is not connected.' : 'No unnatural death is recorded on this sample claim.', 'saps'],
    ['Funeral parlour invoice and registration', 'received', 'Fictional parlour invoice.', 'invoice'],
    ['Policy schedule: cover start and waiting period', 'received', 'Fictional product terms used by the waiting-period rule.', 'policy_schedule'],
    ['Certifying doctor details (HPCSA number on BI-1663)', 'not_connected', 'HPCSA register is not connected.', 'certifier'],
  ];
  return items.map(([item, status, note, kind], i) => {
    // The checklist reads the claim's attached documents: a document that is not attached is
    // Outstanding, whatever the route says; "not applicable" stays not applicable.
    const onFile = attached === null || attached.has(kind);
    const resolved: ChecklistStatus = status === 'not_applicable' ? 'not_applicable' : onFile ? status : 'outstanding';
    return { n: i + 1, item, status: resolved, note: resolved === 'outstanding' && !onFile ? 'Not attached to this claim.' : note };
  });
}

// ------------------------------------------------------------------ Evidence vault documents (fictional)
export interface PreviewDocument { doc_id: string; claim_ref: string; title: string; kind: string; pages: number; received: string; note: string }

/** Fictional funeral-claim documents linked to the sample SYN-CLM claims. */
export function previewDocuments(claimRefs: readonly string[]): PreviewDocument[] {
  const refs = claimRefs.filter((r) => /^SYN-CLM-\d{3}$/.test(r)).sort().slice(0, 3);
  const docs: PreviewDocument[] = [];
  const set: Array<[string, string, number]> = [
    ['Safrican TR4716 Claim Form', 'Claim form', 2],
    ['BI/DHA-1663 Notification of death', 'Home Affairs form', 3],
    ['BI/DHA-1680 Home Affairs death form', 'Home Affairs form', 1],
    ['Death Certificate (abridged)', 'Home Affairs certificate', 1],
    ['Smart ID card, front', 'Identity document', 1],
    ['Smart ID card, back', 'Identity document', 1],
    ['Bank statement (less than 3 months old)', 'Bank document', 2],
    ['SAPS accident report (AR/CAS number)', 'Police document', 1],
  ];
  refs.forEach((ref, ri) => set.forEach(([title, kind, pages], di) => {
    docs.push({
      doc_id: `SYN-DOC-${ref.slice(-3)}-${String(di + 1).padStart(2, '0')}`, claim_ref: ref, title, kind, pages,
      received: `2026-11-${String(10 + ri * 3 + Math.floor(di / 3)).padStart(2, '0')}`,
      note: kind.startsWith('Home Affairs') || kind === 'Bank document' ? 'Synthetic copy. Source check not connected.' : 'Synthetic copy.',
    });
  }));
  return docs;
}

/** Deterministic 64-hex string standing in for a hash on a fictional document: never a digest of real bytes. */
export function fakeHash(seed: string): string {
  let a = 0x811c9dc5; let b = 0x01000193;
  for (let i = 0; i < seed.length; i += 1) { a = Math.imul(a ^ seed.charCodeAt(i), 16777619) >>> 0; b = Math.imul(b + seed.charCodeAt(i) * (i + 7), 2246822519) >>> 0; }
  let out = '';
  for (let i = 0; i < 8; i += 1) { out += a.toString(16).padStart(8, '0'); a = Math.imul(a ^ (b + i), 2654435761) >>> 0; b = Math.imul(b ^ (a >>> 3), 1597334677) >>> 0; }
  return out.slice(0, 64);
}

// ------------------------------------------------------------------ Audit (fictional examples)
/** Clearly marked fictional audit lines, shown only in the Demo Preview and never counted with real records. */
export function previewAuditExamples(): AuditLogRecord[] {
  const row = (n: number, at: string, actor: string, role: string, action: string, object_id: string, details: Record<string, unknown>): AuditLogRecord => ({
    audit_id: `SYN-AUD-${String(n).padStart(3, '0')}`, org_id: 'sample', actor_id: actor, actor_role: role as AuditLogRecord['actor_role'],
    action, object_type: 'claim', object_id, details: { ...details, fictional_example: true }, created_at: at,
  });
  return [
    // Step 2 (F57): no pre-seeded disposition. The walkthrough records real decisions live; a
    // fictional "red disposition" on SYN-CLM-002 contradicted the claim's still-open review.
    // Step 12: SYN-AUD-001 is a neutral sign-in so the Demo Preview shows six examples (one per
    // kind of action the KPI cards count) without pre-deciding any claim.
    row(1, '2026-12-21T08:05:00.000Z', 'Fictional · S. Khumalo', 'insurer_admin', 'auth.sign_in', 'Demo workspace', { what: 'Signed in to the fictional workspace' }),
    row(2, '2026-12-21T09:20:00.000Z', 'Fictional · T. Mokoena', 'head_of_forensics', 'ui.download_pdf', 'SYN-CLM-002', { what: 'PDF dossier' }),
    row(3, '2026-12-21T10:05:00.000Z', 'Fictional · L. Naidoo', 'investigator', 'routing.manual_verification', 'SYN-CLM-001', { check: 'Bank account holder (AVS)', reference: 'SYN-MV-0007' }),
    row(4, '2026-12-21T10:40:00.000Z', 'Fictional · L. Naidoo', 'investigator', 'evidence.upload', 'SYN-CLM-001', { document: 'BI/DHA-1663 Notification of death' }),
    row(5, '2026-12-21T11:15:00.000Z', 'Fictional · P. Dlamini', 'claims_manager', 'ui.export_csv', 'red', { rows: 7 }),
    row(6, '2026-12-21T12:02:00.000Z', 'Fictional · A. van Wyk', 'insurer_admin', 'identity.role_change', 'usr-fictional-12', { from: 'assessor', to: 'investigator', second_approver: 'Fictional · S. Khumalo' }),
  ];
}


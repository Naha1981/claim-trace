// The claim's ATTACHED DOCUMENTS — the single source the document check (S-01) and the TR4716
// pack checklist read (Step 2, F3). Nothing here is inferred from a route or a canned scenario:
// a check result comes from the documents attached to the claim, and a claim with no attachments
// has no documents — said honestly, never guessed.
//
// The sample book carries a fictional document pack per claim (SYNTHETIC SAMPLE · NOT REAL DATA).
// Imported and real claims start with an empty list: until documents are attached to them, the
// document check reports that there are none.

export type ClaimDocumentKind =
  | 'tr4716'
  | 'dha1663'
  | 'dha1680'
  | 'death_cert'
  | 'deceased_id'
  | 'claimant_id'
  | 'bank_stmt'
  | 'relationship'
  | 'saps'
  | 'invoice'
  | 'policy_schedule'
  | 'certifier';

export interface ClaimDocument {
  doc_id: string;
  title: string;
  kind: ClaimDocumentKind;
  /** A discrepancy recorded on the attached document itself; the document check reads it from here. */
  discrepancy: string | null;
  /** Where the document sits in the claim's record — cited by the check and by decisions. */
  evidence_ref: string;
}

/** The TR4716 funeral pack a sample claim carries. Titles match the checklist items 1:1 (minus SAPS: unnatural deaths only). */
const PACK: ReadonlyArray<{ kind: ClaimDocumentKind; title: string }> = [
  { kind: 'tr4716', title: 'Safrican TR4716 claim form, completed and signed' },
  { kind: 'dha1663', title: 'BI/DHA-1663 notification of death (3 pages)' },
  { kind: 'dha1680', title: 'BI/DHA-1680 Home Affairs death form' },
  { kind: 'death_cert', title: 'Death certificate (abridged)' },
  { kind: 'deceased_id', title: 'Deceased Smart ID card, front and back' },
  { kind: 'claimant_id', title: 'Claimant Smart ID card, front and back' },
  { kind: 'bank_stmt', title: 'Bank statement less than 3 months old' },
  { kind: 'relationship', title: 'Proof of relationship or beneficiary nomination' },
  { kind: 'invoice', title: 'Funeral parlour invoice and registration' },
  { kind: 'policy_schedule', title: 'Policy schedule: cover start and waiting period' },
  { kind: 'certifier', title: 'Certifying doctor details (HPCSA number on BI-1663)' },
];

/** Discrepancies recorded ON the attached documents of two sample claims (moved out of canned scenario facts). */
const DOCUMENT_DISCREPANCIES: Record<string, Partial<Record<ClaimDocumentKind, string>>> = {
  'SYN-TL-02': { tr4716: 'Date of death on the claim form differs by one day from the death notification' },
  'SYN-TL-11': { deceased_id: 'Beneficiary surname spelt differently on the ID copy' },
};

const SAMPLE_BOOK_REF = /^(?:SYN-CLM-\d{3}|SYN-TL-\d{2})$/;

/** The documents attached to a claim. The sample book carries its fictional pack; any other claim has none yet. */
export function claimDocuments(claimRef: string): ClaimDocument[] {
  if (!SAMPLE_BOOK_REF.test(claimRef)) return [];
  const discrepancies = DOCUMENT_DISCREPANCIES[claimRef] ?? {};
  const slug = claimRef.replace(/^SYN-/, '').replace(/-/g, '');
  return PACK.map(({ kind, title }, i) => {
    const doc_id = `SYN-DOC-${slug}-${String(i + 1).padStart(2, '0')}`;
    return {
      doc_id,
      title,
      kind,
      discrepancy: discrepancies[kind] ?? null,
      evidence_ref: `claim-documents:${claimRef}#documents/${doc_id}`,
    };
  });
}

/** The discrepancies the document check finds by reading a claim's attached documents. */
export function documentDiscrepancies(claimRef: string): { id: string; summary: string; evidence_ref: string }[] {
  return claimDocuments(claimRef)
    .filter((d) => d.discrepancy !== null)
    .map((d) => ({ id: d.doc_id, summary: d.discrepancy as string, evidence_ref: d.evidence_ref }));
}

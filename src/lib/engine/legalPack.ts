/**
 * Legal pack: draft documents generated from case data. Not legal advice.
 * On a sample-data server every document is labelled SAMPLE DRAFT - SYNTHETIC DATA;
 * on an insurer's own data it is labelled DRAFT FOR LEGAL REVIEW.
 */
import type { RecoveryCaseInput } from './types';

export type LegalDocKind =
  | 'letter_of_demand'
  | 'rule46a_notice'
  | 's300_referral_memo';

export interface LegalDoc {
  kind: LegalDocKind;
  title: string;
  body: string;
}

export const SAMPLE_BANNER =
  'SAMPLE DRAFT - SYNTHETIC DATA - NOT LEGAL ADVICE - requires review and signature by the insurer\'s legal panel before any use.';
export const INSURER_BANNER =
  'DRAFT FOR LEGAL REVIEW - NOT LEGAL ADVICE - requires review and signature by the insurer\'s legal panel before any use.';

const rand = (n: number): string =>
  `R ${n.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;

export function generateLetterOfDemand(c: RecoveryCaseInput, own = false): LegalDoc {
  const banner = own ? INSURER_BANNER : SAMPLE_BANNER;
  const body = `${banner}

LETTER OF DEMAND

Date: [date of issue]
To: ${c.defendant_alias}
Our ref: ${c.case_id} | Policy: ${c.policy_ref} | Claim: ${c.claim_ref}

Dear Sir / Madam,

RE: CLAIM PAID UNDER POLICY ${c.policy_ref} - DEMAND FOR REPAYMENT

1. We act for the insurer named in our letterhead ("the Insurer").
2. On or about ${c.payout_date}, the Insurer paid ${rand(c.original_payout)} in respect of claim ${c.claim_ref}.
3. The Insurer's investigation records the following basis for recovery: ${c.fraud_basis}.
4. The payment was therefore made in circumstances entitling the Insurer to recover it in full, together with interest and costs.
5. We are instructed to demand, as we hereby do, payment of ${rand(c.original_payout)} within 14 (fourteen) days of receipt of this letter, failing which the Insurer will institute recovery proceedings without further notice, and seek costs on the attorney-and-client scale.

This letter is written without prejudice to any of the Insurer's rights, all of which remain strictly reserved.

Yours faithfully,
[Attorney of record - to be inserted]

${banner}`;
  return { kind: 'letter_of_demand', title: 'Letter of demand', body };
}

export function generateRule46ANotice(c: RecoveryCaseInput, own = false): LegalDoc {
  const banner = own ? INSURER_BANNER : SAMPLE_BANNER;
  const body = `${banner}

UNIFORM RULE 46A - RESERVE PRICE SUBMISSION (DRAFT)

Case ref: ${c.case_id} | Claim: ${c.claim_ref}
Property: primary residence (${c.title_type})
Registered owner: ${c.registered_owner ?? '[to confirm]'}
Defendant: ${c.defendant_alias}

1. The immovable property which is the subject of the execution is the primary residence of the execution debtor.
2. In terms of Uniform Rule 46A(8)(e), the court is requested to set a reserve price.
3. Estimated market value: ${rand(c.est_sale_proceeds)}.
4. Senior bond obligations: ${rand(c.senior_bonds)}.
5. Municipal arrears and rates: ${rand(c.municipal_arrears)}.
6. Estimated legal costs to date: ${rand(c.legal_costs)}.
7. A sale below the reserve price would not satisfy the above obligations and would visit disproportionate prejudice on the debtor.
8. The Insurer submits that execution against the primary residence should proceed only after the court has considered the proportionality factors in Rule 46A(8)(a)-(f), including alternative means of satisfying the judgment.

Dated at [place] on [date].
[Attorney of record - to be inserted]

${banner}`;
  return { kind: 'rule46a_notice', title: 'Rule 46A reserve-price draft', body };
}

export function generateS300ReferralMemo(c: RecoveryCaseInput, own = false): LegalDoc {
  const banner = own ? INSURER_BANNER : SAMPLE_BANNER;
  const body = `${banner}

SECTION 300 PRESERVATION REFERRAL - INTERNAL MEMORANDUM (DRAFT)

Case ref: ${c.case_id} | Policy: ${c.policy_ref} | Claim: ${c.claim_ref}
Defendant: ${c.defendant_alias}
s300 deadline on record: ${c.s300_deadline ?? '[to confirm]'}

1. Amount subject to preservation: ${rand(c.original_payout)} (original payout).
2. Basis: ${c.fraud_basis}.
3. Ownership chain on record: registered ${c.registered_owner ?? '-'}, legal ${c.legal_owner ?? '-'}, beneficial ${c.beneficial_owner ?? '-'}, assigned ${c.assigned_owner ?? '-'}.
4. Employment status: ${c.employment}. Ring-related indicator: ${c.ring_flag ? 'flagged' : 'not flagged'}.
5. Recommended action: refer for a preservation order under s300 of the Criminal Procedure Act 51 of 1977 before the deadline above, with the evidence vault chain (hash-linked, Merkle-rooted) attached as the integrity record.
6. All supporting evidence is sealed in the append-only vault under case ${c.case_id}.

Prepared by: [forensic analyst - to be inserted]
Reviewed by: [legal panel - to be inserted]

${banner}`;
  return { kind: 's300_referral_memo', title: 's300 preservation memo', body };
}

/** All sample drafts applicable to this case. Rule 46A only applies to primary residences. */
/** own: the insurer's own data (insurer data mode), which changes only the banner. */
export function buildLegalPack(c: RecoveryCaseInput, own = false): LegalDoc[] {
  const docs: LegalDoc[] = [generateLetterOfDemand(c, own)];
  if (c.primary_residence) docs.push(generateRule46ANotice(c, own));
  docs.push(generateS300ReferralMemo(c, own));
  return docs;
}

// Checks to confirm with whoever issued the record. ClaimTrace cannot spot a good
// forgery from the file alone, so every red or amber lead turns into a short
// list of questions for the issuer: Home Affairs, the bank, SAPS, the funeral
// parlour, the doctor, the claimant, or the insurer's own payment records.
//
// ClaimTrace never sends these. A person copies the draft, sends it through the
// insurer's normal channel and records the answer. A check that is not
// confirmed, or never answered, keeps the claim flagged: unverifiable is
// flagged, not approved.

export type Issuer = 'Home Affairs' | 'Bank' | 'SAPS' | 'Funeral parlour' | 'Doctor' | 'Claimant' | 'Own records';
export type CheckStatus = 'to_send' | 'sent' | 'confirmed' | 'not_confirmed' | 'no_reply';

export const ISSUERS: Issuer[] = ['Home Affairs', 'Bank', 'SAPS', 'Funeral parlour', 'Doctor', 'Claimant', 'Own records'];

export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = {
  to_send: 'To send',
  sent: 'Sent, waiting',
  confirmed: 'Confirmed',
  not_confirmed: 'Not confirmed',
  no_reply: 'No reply',
};

export type IssuerCheck = {
  id: string; // stable: claim_ref + check kind
  claim_ref: string;
  issuer: Issuer;
  kind: CheckKind;
  question: string; // one line a person reads
  because: string[]; // the rules that asked for it
  draft: string; // the request text a person can copy; no personal values, only the claim reference
};

type CheckKind =
  | 'dha_identity' | 'dha_death' | 'bank_account' | 'saps_case' | 'parlour_invoice' | 'doctor_notification'
  | 'claimant_contact' | 'own_payment' | 'own_policy';

const KIND: Record<CheckKind, { issuer: Issuer; question: string; draft: (ref: string) => string }> = {
  dha_identity: {
    issuer: 'Home Affairs',
    question: 'Confirm the ID number, name, gender and date of birth on the population register.',
    draft: (ref) => `Claim ${ref}: please confirm that the ID number on file matches the name, gender and date of birth on the National Population Register. We are verifying claim details before payment.`,
  },
  dha_death: {
    issuer: 'Home Affairs',
    question: 'Confirm the death is registered, the date of death and the registering office.',
    draft: (ref) => `Claim ${ref}: please confirm that the death is recorded on the National Population Register, with the date of death, the date of registration and the registering office.`,
  },
  bank_account: {
    issuer: 'Bank',
    question: 'Confirm the account exists, is open and is in the payee\u2019s name.',
    draft: (ref) => `Claim ${ref}: please confirm by account verification (AVS) that the account on file is open, accepts credits and is held in the name of the payee on the claim.`,
  },
  saps_case: {
    issuer: 'SAPS',
    question: 'Confirm the case number exists at the station and matches the deceased and the date.',
    draft: (ref) => `Claim ${ref}: please confirm that the case number on file is registered at your station, and that it relates to the death of the person and the date on the claim.`,
  },
  parlour_invoice: {
    issuer: 'Funeral parlour',
    question: 'Ask for the invoice and evidence the funeral took place (burial order or cemetery record).',
    draft: (ref) => `Claim ${ref}: please send your invoice for this funeral and evidence that it took place, such as the burial order or cemetery record.`,
  },
  doctor_notification: {
    issuer: 'Doctor',
    question: 'Confirm the doctor completed the death notification and is registered with the HPCSA.',
    draft: (ref) => `Claim ${ref}: please confirm that you completed the notification of death for this patient, the date of death and the cause recorded (natural or unnatural).`,
  },
  claimant_contact: {
    issuer: 'Claimant',
    question: 'Phone or write to each claimant on details found independently and ask who the phone, e-mail or address belongs to.',
    draft: (ref) => `Claim ${ref}: we are confirming contact details before payment. Please tell us whose phone number, e-mail address and home address are on the claim form.`,
  },
  own_payment: {
    issuer: 'Own records',
    question: 'Match each payment to the bank statement and the policy schedule.',
    draft: (ref) => `Claim ${ref}: Finance, please match every payment on this claim to the bank statement and confirm the amount against the policy schedule and benefit due.`,
  },
  own_policy: {
    issuer: 'Own records',
    question: 'Check the policy schedule: start date, waiting period, premiums received, reinstatement and cover amount.',
    draft: (ref) => `Claim ${ref}: please confirm from the policy system the start date, waiting period, premium history, any reinstatement and the cover amount on the date of death.`,
  },
};

const RULE_CHECKS: Record<string, CheckKind[]> = {
  'ID number fails its check digit': ['dha_identity'],
  'ID gender digit differs from the recorded gender': ['dha_identity'],
  'Birth date differs from the ID number': ['dha_identity'],
  'One ID number under different names': ['dha_identity'],
  'Same insured identity paid more than once': ['dha_identity', 'own_payment'],
  'Bank account number cannot be valid': ['bank_account'],
  'Shared bank account across unrelated claims': ['bank_account', 'claimant_contact'],
  'Shared payout account': ['bank_account', 'claimant_contact'],
  'Shared phone number across unrelated claims': ['claimant_contact'],
  'Shared e-mail address across unrelated claims': ['claimant_contact'],
  'Shared address across unrelated claims': ['claimant_contact'],
  'Beneficiary across unrelated lives': ['claimant_contact', 'dha_identity'],
  "Cover held over another person's life": ['own_policy', 'dha_identity'],
  'Reused document across claims': ['dha_death'],
  'Many late death registrations at one Home Affairs office': ['dha_death'],
  'Claim reported long after the event': ['dha_death'],
  'Natural death inside the waiting period': ['doctor_notification', 'own_policy'],
  'Claim soon after policy start': ['own_policy', 'doctor_notification'],
  'Policy reinstated shortly before death': ['own_policy'],
  'Paid while premiums had stopped': ['own_policy', 'own_payment'],
  'Premium arrears not deducted from the payout': ['own_payment'],
  'Possible duplicate payment': ['own_payment'],
  'Paid twice under one claim reference': ['own_payment'],
  'Same insured, date and amount on different references': ['own_payment', 'dha_identity'],
  'Paid above the cover amount': ['own_payment'],
  'Paid more than the benefit due': ['own_payment'],
  'Paid less than the benefit due': ['own_payment'],
  'Excess not recovered': ['own_payment'],
  'Salvage not recovered': ['own_payment'],
  'Third-party recovery not claimed': ['own_payment'],
  'Parlour paid more than its invoice': ['parlour_invoice', 'own_payment'],
  'Funeral parlour across many claims': ['parlour_invoice'],
  'Certifying doctor across many claims': ['doctor_notification'],
  'Amount far above typical claim': ['own_policy'],
  'Unnatural death: SAPS case to confirm': ['saps_case'],
  'SAPS case opened before the death': ['saps_case'],
  'Unnatural death without a SAPS case number': ['saps_case'],
  'SAPS case number is not in the usual format': ['saps_case'],
};

/** Checks for one claim, one per kind, each listing every rule that asked for it. */
export function checksForClaim(claimRef: string, rules: string[]): IssuerCheck[] {
  const byKind = new Map<CheckKind, string[]>();
  for (const rule of rules) {
    const kinds = RULE_CHECKS[rule] ?? ['own_policy'];
    for (const k of kinds) byKind.set(k, [...(byKind.get(k) ?? []), rule]);
  }
  return [...byKind.entries()]
    .sort((a, b) => ISSUERS.indexOf(KIND[a[0]].issuer) - ISSUERS.indexOf(KIND[b[0]].issuer))
    .map(([kind, because]) => ({
      id: `${claimRef}:${kind}`,
      claim_ref: claimRef,
      issuer: KIND[kind].issuer,
      kind,
      question: KIND[kind].question,
      because,
      draft: KIND[kind].draft(claimRef),
    }));
}

export type ClaimVerification = 'not_started' | 'waiting' | 'all_confirmed' | 'problem';

/**
 * Where a claim stands once answers come back. Not confirmed or no reply is a
 * problem: the claim stays flagged and a person decides. All confirmed means
 * the issuers agree with the file; the person still makes the payment decision.
 */
export function claimVerification(checks: IssuerCheck[], status: Record<string, CheckStatus>): ClaimVerification {
  if (!checks.length) return 'not_started';
  const s = checks.map((c) => status[c.id] ?? 'to_send');
  if (s.some((x) => x === 'not_confirmed' || x === 'no_reply')) return 'problem';
  if (s.every((x) => x === 'confirmed')) return 'all_confirmed';
  if (s.every((x) => x === 'to_send')) return 'not_started';
  return 'waiting';
}

export const VERIFICATION_LABEL: Record<ClaimVerification, string> = {
  not_started: 'Checks not sent',
  waiting: 'Waiting for answers',
  all_confirmed: 'All checks confirmed',
  problem: 'Not verified: stays flagged',
};

/** A batch per issuer, so one e-mail to the bank can carry every account question. */
export function batchByIssuer(checks: IssuerCheck[]): Array<{ issuer: Issuer; checks: IssuerCheck[] }> {
  return ISSUERS.map((issuer) => ({ issuer, checks: checks.filter((c) => c.issuer === issuer) })).filter((b) => b.checks.length);
}

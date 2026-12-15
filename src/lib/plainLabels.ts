// Plain-English labels for internal claim codes. Display only: the stored values,
// engine rules and audit records keep their original codes.

const STATUS: Record<string, string> = {
  'Pre-EFT Gate Hold': 'Held before payment',
  'Green Lane (<48h)': 'Fast track',
  'Assessor Queue (SLA Alert)': 'Assessor, late',
  'Agent Churn Review': 'Agent review',
  '14-Day Dispute Open': 'In dispute',
  // Stored code for a claim added from the insurer's own claims file; shown as what it is.
  UPLOADED_SAMPLE: 'Added from your file',
  // Stored code for a claim saved from a connector pull (Intake, "Add these claims to my queue").
  ADDED_FROM_CONNECTOR: 'Added from connector',
};

/** "Pre-EFT Gate Hold" -> "Held before payment". Unknown values pass through unchanged. */
export function plainStatus(status: string | null | undefined): string {
  if (!status) return 'Unknown';
  return STATUS[status] ?? status.replace(/_/g, ' ');
}

/** AVS-R (bank account verification) result in words. */
export function plainBankCheck(status: string | null | undefined): string {
  switch (status) {
    case 'MATCHED': return 'Matches';
    case 'MISMATCH': return 'Mismatch';
    case 'PENDING': return 'Pending';
    case 'UNVERIFIED': return 'Not verified';
    default: return status ? status.toLowerCase() : 'Not checked';
  }
}

/** The claims SLA clock in words, without rule numbers. */
export function plainClock(label: string | null | undefined): string {
  if (!label) return 'Not set';
  return label
    .replace('2-day initial SLA breached (Basdeo notice required)', 'Late: notice due')
    .replace('14-day dispute SLA breached', 'Dispute deadline missed')
    .replace(/^(?:14-day dispute|2-day) clock: (\d+) biz day\(s\) left$/, '$1 working days left')
    .replace(/biz day\(s\)/g, 'working days')
    .replace(/SLA/g, 'deadline');
}

const TERMS: Array<[RegExp, string]> = [
  [/AVS-R(?:\s+(?:status|gate|matches?))?/g, 'bank account check'],
  // Form numbers: name the form; keep the current Home Affairs number for people who file it.
  [/DHA-1663\s*\/\s*BI-1663 death report/g, 'Home Affairs death notice (form DHA-1663)'],
  [/Death Notice\s*\/\s*BI-1663/g, 'Death notice (DHA-1663)'],
  [/BI-1663 box 24 word-of-mouth/gi, 'death reported by word of mouth'],
  [/BI-1663(?:\s+Box\s*2\.4)?(?:\s+(?:flags?|gaps?))?/g, 'death-report gaps'],
  [/Basdeo(?:\s+(?:deferment|SLA|notice))*(?:\s+status)?/g, 'delay-notice'],
  [/\bPPR\s*2\s*\+\s*14(?:\s+clock)?/g, '2- and 14-day deadlines'],
  [/\b2\s*\+\s*14\b/g, '2- and 14-day'],
  [/\bSLA\b/g, 'deadline'],
  [/Evidence Vault/g, 'evidence store'],
  [/SHA-256 chain custody/g, 'tamper-evident custody'],
  [/\bpre-EFT\b/gi, 'pre-payment'],
  [/voluntary Rule 2A\.10 parlour elections/g, 'parlour choices'],
  [/\(?Vol(?:ume)?\.?\s*2A\.10\)?/g, ''],
  [/entity triangulation/gi, 'linked-party checks'],
  [/[Tt]riangulation/g, 'cross-checks'],
  [/\bA2UI\b\s*·?\s*/g, ''],
  [/\bNRV\b/g, 'expected recovery'],
  [/Language Lock/g, 'plain-language check'],
  [/\bfixtures?\b/g, 'sample data'],
];

/** Rewrites internal codes inside a display sentence. Display only; never feed the result back to the engine. */
export function plainText(text: string | null | undefined): string {
  if (!text) return '';
  return TERMS.reduce((s, [re, to]) => s.replace(re, to), text).replace(/\s{2,}/g, ' ').replace(/\s+([,.;)])/g, '$1').trim();
}

// SIM-swap, RICA and mule-account timing rules on fictional events. Each rule is a lead for a person, never a finding.
export interface SimFacts { swapAt: string; bankChangeAt: string; claimAt: string; simAgeDays: number; numbersIn90Days: number; sharedNumber: boolean }
export interface RuleResult { id: string; rule: string; fired: boolean; detail: string; innocent: string }
const hours = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 3600000;
export function simRules(f: SimFacts): RuleResult[] {
  const swapToBank = hours(f.swapAt, f.bankChangeAt); const swapToClaim = hours(f.swapAt, f.claimAt);
  return [
    { id: 'S1', rule: 'SIM swap within 72 hours before a bank-detail change', fired: swapToBank >= 0 && swapToBank <= 72, detail: `${swapToBank.toFixed(0)} hours between swap and bank change`, innocent: 'A lost phone is often replaced just before a customer updates their bank details.' },
    { id: 'S2', rule: 'SIM swap within 168 hours before the claim', fired: swapToClaim >= 0 && swapToClaim <= 168, detail: `${swapToClaim.toFixed(0)} hours between swap and claim`, innocent: 'A bereaved family may change SIM or number around a death.' },
    { id: 'S3', rule: 'SIM younger than 30 days', fired: f.simAgeDays < 30, detail: `SIM is ${f.simAgeDays} days old`, innocent: 'A new SIM after a lost or stolen phone.' },
    { id: 'S4', rule: 'More than one number in 90 days', fired: f.numbersIn90Days > 1, detail: `${f.numbersIn90Days} numbers in 90 days`, innocent: 'Customers change numbers when they change networks.' },
    { id: 'S5', rule: 'Number shared with an agent or another claim', fired: f.sharedNumber, detail: f.sharedNumber ? 'Shared' : 'Not shared', innocent: 'Families often share one phone.' },
  ];
}
export interface MuleFacts { accountAgeDays: number; creditsLast30Days: number; distinctPayers: number; paidOutWithin48h: boolean }
export function muleRules(f: MuleFacts): RuleResult[] {
  return [
    { id: 'M1', rule: 'Account younger than 90 days', fired: f.accountAgeDays < 90, detail: `${f.accountAgeDays} days old`, innocent: 'A customer who just changed banks.' },
    { id: 'M2', rule: 'Velocity: 5 or more credits in 30 days', fired: f.creditsLast30Days >= 5, detail: `${f.creditsLast30Days} credits`, innocent: 'A small business account receives many payments.' },
    { id: 'M3', rule: 'Credits from 3 or more unrelated payers', fired: f.distinctPayers >= 3, detail: `${f.distinctPayers} payers`, innocent: 'A burial society collects from members.' },
    { id: 'M4', rule: 'Paid out within 48 hours of the credit', fired: f.paidOutWithin48h, detail: f.paidOutWithin48h ? 'Yes' : 'No', innocent: 'Funeral costs are paid quickly.' },
  ];
}
// RICA record against the claimant: name and address match detail.
export function ricaMatch(ricaName: string, claimName: string, ricaAddr: string, claimAddr: string) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  const nameMatch = norm(ricaName) === norm(claimName); const addrMatch = norm(ricaAddr) === norm(claimAddr);
  return { nameMatch, addrMatch, note: nameMatch && addrMatch ? 'Name and address match.' : 'A mismatch is a lead only. A SIM can be registered to a relative, or at an old address.' };
}

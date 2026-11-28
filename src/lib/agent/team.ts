/**
 * The 12 specialist agents, shared between the workforce introduction, the
 * 1:1 chat and the group room. Sample chat only; no agent can approve,
 * reject or pay a claim.
 */
export const WORKFORCE_TEAM: Array<[string, string]> = [
  ['Claims-Agents', 'General insurance questions and plain-language draft help.'],
  ['Investigator Lead & Evidence Pack Assistant', 'Bring supplied findings together into a draft case brief.'],
  ['Claims SLA & Completeness Coordinator', 'Explain supplied deadlines and missing-document checklists.'],
  ['Document Evidence Analyst', 'Review supplied document details for gaps and inconsistencies.'],
  ['Entity & Geospatial Verification Analyst', 'Explain supplied identity, contact and location indicators.'],
  ['Network, Timeline & Payout Pattern Analyst', 'Review supplied links, dates and payment-pattern indicators.'],
  ['Tool & Integration Auditor', 'Explain which checks are connected, simulated or missing.'],
  ['DevSecOps & Privacy Assurance Analyst', 'Review supplied platform security and privacy information.'],
  ['Consent & Insurable-Interest Analyst', 'Draft questions about supplied consent evidence and its gaps.'],
  ['Estate & Benefit Authority Analyst', 'Review supplied estate and benefit-authority documents.'],
  ['Agent Remuneration Auditor', 'Draft a review checklist for supplied commission and lapse patterns.'],
  ['Authorised Public-Source Research Analyst', 'Help organise supplied public-source material and its limits.'],
];

export function teamJob(name: string): string {
  return WORKFORCE_TEAM.find(([n]) => n === name)?.[1] || 'General insurance questions.';
}

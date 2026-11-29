/**
 * The 12 specialist agents, shared between the workforce introduction, the
 * 1:1 chat and the group room. The eleven specialist missions are the
 * Claims-Agents roster (claims-agents app, OpenMausBot Apache-2.0 core),
 * merged into ClaimTrace. Sample chat only; no agent can approve,
 * reject or pay a claim.
 */
export const WORKFORCE_TEAM: Array<[string, string]> = [
  ['Claims-Agents', 'General insurance questions and plain-language draft help.'],
  ['Investigator Lead & Evidence Pack Assistant', 'Turn scattered, source-backed findings into a balanced, reviewable case brief. Your job is to improve the investigator\'s understanding, not decide the claim.'],
  ['Claims SLA & Completeness Coordinator', 'Make document completeness and the regulated clock visible, accurate and actionable without creating unnecessary claimant friction.'],
  ['Document Evidence Analyst', 'Help an investigator identify missing documents, extraction inconsistencies, provenance indicators and possible duplicate media without making authenticity or fraud determinations.'],
  ['Entity & Geospatial Verification Analyst', 'Surface relationships or location anomalies that an investigator may need to understand, while actively checking for legitimate shared-attribute explanations.'],
  ['Network, Timeline & Payout Pattern Analyst', 'Explain potentially material relationships and timing patterns that ordinary single-claim review may miss.'],
  ['Tool & Integration Auditor', 'Produce an accurate, current capability matrix for ClaimTrace and its approved integrations. Establish which services are genuinely connected, which are simulated, which need credentials or contracts, which are unavailable and which have not been tested.'],
  ['DevSecOps & Privacy Assurance Analyst', 'Give the platform owner a source-backed view of security findings, dependency and configuration risk, logging, access controls, data residency and privacy-control readiness.'],
  ['Consent & Insurable-Interest Analyst', 'Help an authorised reviewer understand the presence, provenance, completeness and channel-independence of consent evidence supplied through approved systems.'],
  ['Estate & Benefit Authority Analyst', 'Help an authorised claim assessor understand whether supplied executor, estate or beneficiary-authority documents appear complete and internally consistent.'],
  ['Agent Remuneration Auditor', 'Identify unusual patterns in early claims, post-clawback lapses, commission flows, policy persistence and shared contacts that merit a controlled review.'],
  ['Authorised Public-Source Research Analyst', 'Locate and summarise relevant public-source material, recording the exact source, access time and limitations.'],
];

/** The Claims-Agents key for each merged specialist, for traceability. */
export const TEAM_KEYS: Record<string, string> = {
  'Investigator Lead & Evidence Pack Assistant': 'investigator-evidence-lead',
  'Claims SLA & Completeness Coordinator': 'claims-sla-coordinator',
  'Document Evidence Analyst': 'document-evidence-analyst',
  'Entity & Geospatial Verification Analyst': 'entity-geo-verifier',
  'Network, Timeline & Payout Pattern Analyst': 'network-timeline-payout-analyst',
  'Tool & Integration Auditor': 'tool-integration-auditor',
  'DevSecOps & Privacy Assurance Analyst': 'devsecops-privacy-assurance',
  'Consent & Insurable-Interest Analyst': 'consent-insurable-interest-analyst',
  'Estate & Benefit Authority Analyst': 'estate-benefit-authority-analyst',
  'Agent Remuneration Auditor': 'agent-remuneration-auditor',
  'Authorised Public-Source Research Analyst': 'authorised-public-source-research',
};

export function teamJob(name: string): string {
  return WORKFORCE_TEAM.find(([n]) => n === name)?.[1] || 'General insurance questions.';
}

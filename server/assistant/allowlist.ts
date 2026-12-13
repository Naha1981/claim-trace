// ClaimTrace Assistant: the only public websites the Assistant may ever reach.
// Six approved lookup sources (owner rule 4). Each site is named host by host:
// no wildcards, no "*.gov.za", no redirects to other hosts. Adding a host is a
// reviewed code change, never a setting.

export interface LookupSite {
  id: 'hpcsa' | 'lpc' | 'fsca' | 'cipc' | 'saflii' | 'municipal';
  label: string;
  hosts: readonly string[];
}

export const APPROVED_LOOKUP_SITES: readonly LookupSite[] = Object.freeze([
  { id: 'hpcsa', label: 'HPCSA register (doctors and health practitioners)', hosts: ['www.hpcsa.co.za', 'hpcsa.co.za', 'isystems.hpcsa.co.za'] },
  { id: 'lpc', label: 'Legal Practice Council', hosts: ['www.lpc.org.za', 'lpc.org.za'] },
  { id: 'fsca', label: 'FSCA (financial services providers)', hosts: ['www.fsca.co.za', 'fsca.co.za'] },
  { id: 'cipc', label: 'CIPC and BizPortal (companies)', hosts: ['www.cipc.co.za', 'cipc.co.za', 'www.bizportal.gov.za', 'bizportal.gov.za'] },
  { id: 'saflii', label: 'SAFLII (court judgments)', hosts: ['www.saflii.org', 'saflii.org'] },
  // Municipal undertaker lists: named metro sites only. Add a municipality by its exact host.
  { id: 'municipal', label: 'Municipal undertaker lists (named metros)', hosts: ['www.joburg.org.za', 'www.tshwane.gov.za', 'www.capetown.gov.za', 'www.durban.gov.za'] },
] as const);

const LOOKUP_HOSTS = new Set(APPROVED_LOOKUP_SITES.flatMap((s) => s.hosts));

/** Exact host match only (lower-case, no trailing dot). Lookups are HTTPS on port 443 only. */
export function isApprovedLookupHost(host: string, port?: number): boolean {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!LOOKUP_HOSTS.has(h)) return false;
  return port === undefined || port === 443;
}

export function approvedLookupHosts(): string[] {
  return [...LOOKUP_HOSTS];
}

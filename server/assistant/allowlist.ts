// ClaimTrace Assistant: the only public websites the Assistant may ever reach.
// Six approved lookup sources (owner rule 4). Each site is named host by host:
// no wildcards, no "*.gov.za", no redirects to other hosts. Adding a host is a
// reviewed code change, never a setting.

export interface LookupSite {
  id: 'hpcsa' | 'lpc' | 'fsca' | 'cipc' | 'saflii' | 'municipal';
  label: string;
  hosts: readonly string[];
  /** Public home page a PERSON opens to do the check themselves. Assistant lookups do not open it: they
   *  open only the exact page the owner confirmed by hand (registerPages.ts), or are refused. */
  start: string;
}

export const APPROVED_LOOKUP_SITES: readonly LookupSite[] = Object.freeze([
  { id: 'hpcsa', label: 'HPCSA register (doctors and health practitioners)', hosts: ['www.hpcsa.co.za', 'hpcsa.co.za', 'isystems.hpcsa.co.za'], start: 'https://isystems.hpcsa.co.za/iregister/' },
  { id: 'lpc', label: 'Legal Practice Council', hosts: ['www.lpc.org.za', 'lpc.org.za'], start: 'https://www.lpc.org.za/' },
  { id: 'fsca', label: 'FSCA (financial services providers)', hosts: ['www.fsca.co.za', 'fsca.co.za'], start: 'https://www.fsca.co.za/' },
  { id: 'cipc', label: 'CIPC and BizPortal (companies)', hosts: ['www.cipc.co.za', 'cipc.co.za', 'www.bizportal.gov.za', 'bizportal.gov.za'], start: 'https://www.bizportal.gov.za/' },
  { id: 'saflii', label: 'SAFLII (court judgments)', hosts: ['www.saflii.org', 'saflii.org'], start: 'https://www.saflii.org/' },
  // Municipal undertaker lists: named metro sites only. Add a municipality by its exact host.
  { id: 'municipal', label: 'Municipal undertaker lists (named metros)', hosts: ['www.joburg.org.za', 'www.tshwane.gov.za', 'www.capetown.gov.za', 'www.durban.gov.za'], start: 'https://www.joburg.org.za/' },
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

/** The register start page for a check card. Only ever one of the approved sites above. */
export function registerLink(id: unknown): { id: LookupSite['id']; label: string; url: string } | null {
  const site = APPROVED_LOOKUP_SITES.find((s) => s.id === id);
  if (!site) return null;
  const u = new URL(site.start);
  if (u.protocol !== 'https:' || !isApprovedLookupHost(u.hostname)) return null;
  return { id: site.id, label: site.label, url: u.toString() };
}

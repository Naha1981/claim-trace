import type { ProviderKind } from '../providers/catalogue';

export type Adapter = { name: string; answers: string; kind?: ProviderKind; additional?: boolean; restricted?: boolean };
/** Inventory, not a claim that a licensed connection has been commissioned. */
export const ADAPTERS: readonly Adapter[] = [
  { name: 'DHA NPR', answers: 'Identity and recorded death status.', kind: 'home_affairs' },
  { name: 'BankservAfrica AVS-R', answers: 'Bank account ownership and verification.', kind: 'bank_verification' },
  { name: 'Telco SIM/RICA', answers: 'SIM registration, ownership and recent SIM swaps.', kind: 'telecom' },
  { name: 'HPCSA/SANC', answers: 'Health practitioner registration and standing.', kind: 'doctor_register' },
  { name: 'CIPC', answers: 'Company registration, standing and directors.', kind: 'company_register' },
  { name: 'Court Registrar', answers: 'Licensed court record checks.', kind: 'court_records' },
  { name: 'AML/Sanctions', answers: 'Licensed sanctions and watchlist screening.' },
  { name: 'Cross-Insurer Pool', answers: 'Permitted cross-insurer matching.', restricted: true },
  { name: 'AI Model Host', answers: 'Configured model hosting for assisted review.' },
  { name: 'Public-record person search', answers: 'Public profiles and listings.', kind: 'person_search', additional: true },
  { name: 'Photo and video check', answers: 'Signs of machine-created or changed media.', kind: 'media_check', additional: true },
  { name: 'Address to map', answers: 'Address location and distance checks.', kind: 'geocode', additional: true },
  { name: 'Send a message', answers: 'Delivery through an approved messaging provider.', kind: 'messaging', additional: true },
];
export type Connection = { kind: ProviderKind; effective: string; provider_name: string };
export function adapterStatus(adapter: Adapter, demo: boolean, connections: readonly Connection[]) {
  if (adapter.restricted) return { state: 'Disabled — requires POPIA s57', provider: '—' };
  const source = connections.find((s) => s.kind === adapter.kind);
  if (source?.effective === 'live' && source.provider_name) return { state: 'Connected', provider: source.provider_name };
  if (demo && adapter.kind && (!source || source.effective === 'synthetic')) return { state: 'Synthetic sample (not live)', provider: 'Demo Preview' };
  return { state: 'Not connected — manual verification required', provider: '—' };
}

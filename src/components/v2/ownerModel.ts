// Owner portal helpers: filter and sort the server's overview. No React, so node tests can import it.

export interface OwnerUser { email: string; role: string; status: string; created_at: string; last_active_at: string | null; mfa_enabled?: boolean; awaiting_second_admin?: boolean }
export interface OwnerOrg { tenant_id: string; name: string; signed_up_at: string; last_active_at: string | null; claims_loaded: number; users: OwnerUser[] }
export interface OwnerOverview { generated_at: string; totals: { organisations: number; users: number; claims_loaded: number }; organisations: OwnerOrg[]; note: string }

export function ownerRows(data: OwnerOverview, query: string, sort: 'active' | 'name' | 'claims'): OwnerOrg[] {
  const q = query.trim().toLowerCase();
  const list = data.organisations.filter((o) => !q || o.name.toLowerCase().includes(q) || o.tenant_id.toLowerCase().includes(q) || o.users.some((u) => u.email.toLowerCase().includes(q)));
  const t = (s: string | null) => (s ? Date.parse(s) || 0 : 0);
  return [...list].sort((a, b) => (
    sort === 'name' ? a.name.localeCompare(b.name)
      : sort === 'claims' ? b.claims_loaded - a.claims_loaded || a.name.localeCompare(b.name)
        : t(b.last_active_at) - t(a.last_active_at) || a.name.localeCompare(b.name)
  ));
}

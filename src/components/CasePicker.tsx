import React from 'react';
import { plainStatus } from '../lib/plainLabels';

export interface ClaimOption {
  claim_id: string;
  policy_ref: string;
  deceased_alias: string;
  status: string;
}

/** Loads the workspace's synthetic claims for the case picker. null = unavailable (static preview). */
export function useClaimsList(): ClaimOption[] | null {
  const [claims, setClaims] = React.useState<ClaimOption[] | null>(null);
  React.useEffect(() => {
    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('state unavailable'))))
      .then((j) => setClaims(Array.isArray(j.claims_preview) ? j.claims_preview : []))
      .catch(() => setClaims(null));
  }, []);
  return claims;
}

/** Shared sample-case picker for the chat surfaces. Hidden where the claims list cannot load. */
export function CasePicker({ value, onChange, claims }: { value: string; onChange: (v: string) => void; claims: ClaimOption[] | null }) {
  if (!claims || claims.length === 0) return null;
  return (
    <label className="block mt-4" data-testid="case-picker">
      Sample case the agents work on
      <select
        aria-label="Choose the sample case"
        className="block w-full bg-slate-800 rounded p-3 mt-2"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {claims.map((c) => (
          <option key={c.claim_id} value={c.claim_id}>
            {c.claim_id} · {c.deceased_alias.replace(/\s*\([^)]*\)\s*$/, '')} · {plainStatus(c.status)}
          </option>
        ))}
      </select>
    </label>
  );
}

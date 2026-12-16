import React from 'react';
import { plainStatus } from '../lib/plainLabels';
import { authHeader } from '../lib/auth/clientAuth';
import { useDataMode } from '../lib/uiSettings';

export interface ClaimOption {
  claim_id: string;
  policy_ref: string;
  deceased_alias: string;
  status: string;
}

/** Loads the signed-in organisation's claims for the case picker (the visitor workspace when signed out).
 * Sends the sign-in, so a signed-in insurer never sees, or sends, another workspace's cases. null = unavailable. */
export function useClaimsList(): ClaimOption[] | null {
  const [claims, setClaims] = React.useState<ClaimOption[] | null>(null);
  React.useEffect(() => {
    const load = () => {
      fetch('/api/state', { headers: authHeader() })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('state unavailable'))))
        .then((j) => setClaims(Array.isArray(j.claims_preview) ? j.claims_preview : []))
        .catch(() => setClaims(null));
    };
    load();
    const events = ['claims-added', 'claimtrace-auth-changed', 'ct-session'];
    events.forEach((e) => window.addEventListener(e, load));
    return () => events.forEach((e) => window.removeEventListener(e, load));
  }, []);
  return claims;
}

/** The case to send: the chosen one when it is in this organisation's list, else the first listed claim,
 * else none (the server then uses its built-in fictional case). Never a case from another workspace. */
export function effectiveCaseRef(chosen: string, claims: ClaimOption[] | null): string | undefined {
  if (claims === null) return chosen || undefined;
  if (claims.some((c) => c.claim_id === chosen)) return chosen;
  return claims[0]?.claim_id;
}

/** Shared sample-case picker for the chat surfaces. Hidden where the claims list cannot load. */
export function CasePicker({ value, onChange, claims }: { value: string; onChange: (v: string) => void; claims: ClaimOption[] | null }) {
  const insurer = useDataMode() === 'insurer';
  if (!claims || claims.length === 0) return null;
  return (
    <label className="block mt-4" data-testid="case-picker">
      Case the agents work on
      <select
        aria-label={insurer ? 'Choose the case' : 'Choose the sample case'}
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

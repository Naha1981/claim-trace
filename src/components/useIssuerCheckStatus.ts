import React from 'react';
import { CHECK_STATUS_LABEL, type CheckStatus } from '../lib/engine/issuerChecks';

// Answers to issuer checks, kept in this browser per file. Not shared, not a
// system of record: the insurer's claims system stays the record.

export const CHECK_SAVE_FAILURE = 'This browser could not save the answer. It is shown here but will be lost on reload. Record it in the claims system.';
const ok = (v: unknown): v is Record<string, CheckStatus> =>
  Boolean(v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((s) => typeof s === 'string' && Object.hasOwn(CHECK_STATUS_LABEL, s)));

function read(key: string): Record<string, CheckStatus> {
  try { const raw = localStorage.getItem(key); const v: unknown = raw ? JSON.parse(raw) : {}; return ok(v) ? v : {}; } catch { return {}; }
}

export function useIssuerCheckStatus(fileKey: string) {
  const key = 'claimtrace-issuer-checks:' + fileKey;
  const [status, setStatus] = React.useState<Record<string, CheckStatus>>(() => read(key));
  const [error, setError] = React.useState('');
  React.useEffect(() => { setStatus(read(key)); setError(''); }, [key]);
  const set = (id: string, s: CheckStatus) => {
    setStatus((prev) => {
      const next = { ...prev, [id]: s };
      try { localStorage.setItem(key, JSON.stringify(next)); setError(''); } catch { setError(CHECK_SAVE_FAILURE); }
      return next;
    });
  };
  return { status, set, error };
}

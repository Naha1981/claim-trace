import React from 'react';
import { apiHeaders, ROLE_LABELS } from '../utils/format';
import type { RoleId } from '../lib/engine/types';

// The claim's audit trail for original evidence files: every download of an original writes an
// EVIDENCE_ORIGINAL_READ row on the server. This reads those rows back and shows who downloaded which
// file, when, and the SHA-256 of the bytes that were served.

export type EvidenceRead = { audit_id: string; at: string; reader_id: string; reader_role: string; reader_name: string | null; evidence_id: string; evidence_title: string | null; filename: string | null; binary_sha256: string | null };

const when = (iso: string) => new Date(iso).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'medium' });

export function EvidenceReadTrail({ claimId, role, refreshKey = 0 }: { claimId: string; role: RoleId; refreshKey?: number }) {
  const [reads, setReads] = React.useState<EvidenceRead[] | null>(null);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    let live = true;
    setReads(null); setError('');
    fetch(`/api/vault/claims/${encodeURIComponent(claimId)}/evidence-reads`, { headers: apiHeaders(role), cache: 'no-store' })
      .then(async (r) => {
        const body = await r.json().catch(() => ({})) as { reads?: EvidenceRead[]; error?: unknown };
        if (!r.ok) throw Error(typeof body.error === 'string' && body.error ? body.error : r.status === 401 ? 'You are signed out, so the audit trail was not read. Sign in again.' : `The audit trail was not read: the server answered with status ${r.status} and no reason.`);
        if (live) setReads(Array.isArray(body.reads) ? body.reads : []);
      })
      .catch((e: Error) => { if (live) setError(e.message === 'Failed to fetch' ? 'The ClaimTrace server could not be reached, so the audit trail was not read.' : e.message); });
    return () => { live = false; };
  }, [claimId, role, refreshKey]);
  return (
    <section className="space-y-2" aria-label="Original evidence downloads" data-testid="evidence-read-trail">
      <h4 className="text-sm font-bold">Original evidence downloads ({claimId})</h4>
      {error && <p role="alert" className="iq-note is-bad">{error}</p>}
      {!error && reads === null && <p className="text-xs">Reading the audit trail...</p>}
      {reads && reads.length === 0 && <p className="text-xs" data-testid="evidence-read-empty">No one has downloaded an original evidence file for this claim yet. Each download is recorded here with the reader, the time and the file's SHA-256.</p>}
      {reads && reads.length > 0 && (
        <ul className="space-y-2">
          {reads.map((r) => (
            <li key={r.audit_id} className="rounded-lg border p-2 text-[13px]" data-testid="evidence-read-row">
              <p><strong>EVIDENCE_ORIGINAL_READ</strong> · {r.filename ?? 'original file'} ({r.evidence_id}{r.evidence_title ? `, ${r.evidence_title}` : ''})</p>
              <p data-testid="evidence-read-reader">Read by {r.reader_name ?? r.reader_id} ({ROLE_LABELS[r.reader_role as RoleId] ?? r.reader_role.replace(/_/g, ' ')}) on {when(r.at)}</p>
              <p className="font-mono break-all" data-testid="evidence-read-sha">SHA-256 {r.binary_sha256 ?? 'not recorded on this row'}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

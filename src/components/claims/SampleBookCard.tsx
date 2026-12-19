import React from 'react';
import { FlaskConical, Trash2, ArrowRight } from 'lucide-react';
import type { RoleId } from '../../lib/engine/types';
import { apiFetch } from '../../utils/format';
import { safeErrorText } from '../../lib/friendlyError';

// A sample book a stranger can load in one click, inside their own organisation.
// Twelve fictional claims that show how a claim gets its light. Every row is
// marked SAMPLE- and labelled, and the whole book can be cleared in one click
// before a real file is imported. Nothing here is real, and it is never shown to
// another organisation.

/**
 * Whether a claim is ClaimTrace's own sample data. Read from the server's
 * provenance flag on the row, never from the reference string: an insurer's own
 * claim could be called anything, including something that starts SAMPLE-.
 */
export const isSampleClaim = (claim: { sample_book?: boolean }) => claim.sample_book === true;

interface Props {
  activeRole: RoleId;
  /** How many sample claims are in this workspace right now. */
  sampleCount: number;
  onChanged: () => Promise<void> | void;
  onNavigate?: (route: string) => void;
  /** Compact: the strip shown above a book that already holds the sample claims. */
  compact?: boolean;
}

export function SampleBookCard({ activeRole, sampleCount, onChanged, onNavigate, compact = false }: Props) {
  const [busy, setBusy] = React.useState<'load' | 'remove' | null>(null);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);

  const call = async (method: 'POST' | 'DELETE') => {
    setBusy(method === 'POST' ? 'load' : 'remove');
    setMsg(null);
    try {
      const out = await apiFetch<{ added?: number; removed?: number; note?: string }>('/api/intake/sample-book', activeRole, { method });
      setMsg({ ok: true, text: out.note ?? (method === 'POST' ? 'Sample book loaded.' : 'Sample book removed.') });
      await onChanged();
    } catch (e) {
      setMsg({ ok: false, text: safeErrorText(e, 'The sample book could not be changed.') });
    } finally { setBusy(null); }
  };

  const body = (
    <>
      <header className="sb-head">
        <span className="sb-k"><FlaskConical size={16} aria-hidden="true" />Sample data</span>
        {compact && <span className="sb-count">{sampleCount} sample claim{sampleCount === 1 ? '' : 's'} in this workspace</span>}
      </header>
      {compact ? (
        <p className="sb-text">These are fictional sample claims, marked SAMPLE-. They are not your book. Remove them before you import your own file.</p>
      ) : (
        <p className="sb-text">
          Twelve fictional claims, each marked SAMPLE-, so you can see how a claim gets its light before you import your own file.
          Three land on red, three on amber, three on green and three on not fully assessed. Nothing here is a real person or a real claim, and it is visible only inside your organisation.
        </p>
      )}
      <div className="sb-actions">
        {sampleCount === 0 ? (
          <button type="button" className="ct-btn ct-btn-primary" onClick={() => call('POST')} disabled={busy !== null} data-testid="load-sample-book">
            {busy === 'load' ? 'Loading…' : 'Load the sample book'} <ArrowRight size={14} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className="ct-btn ct-btn-secondary" onClick={() => call('DELETE')} disabled={busy !== null} data-testid="remove-sample-book">
            <Trash2 size={14} aria-hidden="true" /> {busy === 'remove' ? 'Removing…' : 'Remove the sample book'}
          </button>
        )}
        {!compact && onNavigate && (
          <button type="button" className="ct-link" onClick={() => onNavigate('/intake')} data-testid="sample-book-import">
            Import my own claims file instead
          </button>
        )}
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'ct-alert is-ok' : 'ct-alert is-risk'} data-testid="sample-book-msg">{msg.text}</p>}
    </>
  );

  return <section className={`sb${compact ? ' is-compact' : ''}`} aria-label="Sample data" data-testid={compact ? 'sample-book-strip' : 'sample-book-card'}>{body}</section>;
}

/** The label on one sample claim, wherever a claim is named. */
export function SampleTag() {
  return <span className="sb-tag" data-testid="sample-tag" title="Fictional sample data, created by ClaimTrace to show how a claim gets its light. Not a real claim.">SAMPLE DATA</span>;
}

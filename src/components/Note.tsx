import React from 'react';
import { Info, X } from 'lucide-react';

/** Explanations live behind a small "i" button and open in a right-hand drawer,
 *  so screens stay short. The text stays in the page (hidden) for search and print. */
export function InfoNote({ title = 'About this', children }: { title?: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open]);
  return (
    <span className="ct-note">
      <button type="button" className="ct-note-btn" aria-label={title} title={title} aria-expanded={open} onClick={() => setOpen(true)}>
        <Info size={14} aria-hidden="true" />
      </button>
      <span className="ct-note-scrim" hidden={!open} onClick={() => setOpen(false)}>
        <span role="dialog" aria-modal="true" aria-label={title} className="ct-note-drawer" onClick={(e) => e.stopPropagation()}>
          <span className="ct-note-head"><strong>{title}</strong>
            <button ref={closeRef} type="button" className="ct-note-close" aria-label="Close" onClick={() => setOpen(false)}><X size={16} aria-hidden="true" /></button></span>
          <span className="ct-note-body">{children}</span>
        </span>
      </span>
    </span>
  );
}

/** Kept for older callers. */
export const Note = InfoNote;

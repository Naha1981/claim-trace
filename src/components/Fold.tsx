import React from 'react';

// One quiet, collapsible section. Keeps every feature on the page while the
// first screen stays short. Native <details>, so it works without scripts.
export function Fold({ title, hint, open, id, children }: { title: string; hint?: string; open?: boolean; id?: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDetailsElement>(null);
  React.useEffect(() => { if (ref.current) ref.current.open = Boolean(open); }, [open]);
  return (
    <details ref={ref} id={id} className="ct-fold" open={open}>
      <summary><span>{title}</span>{hint ? <small>{hint}</small> : null}</summary>
      <div className="ct-fold-body">{children}</div>
    </details>
  );
}

export type RoleView = 'executive' | 'claims' | 'investigator';
export const ROLE_VIEWS: { id: RoleView; label: string }[] = [
  { id: 'executive', label: 'Executive' },
  { id: 'claims', label: 'Claims manager' },
  { id: 'investigator', label: 'Investigator' },
];

export function RoleViewTabs({ value, onChange, hidden = [] }: { value: RoleView; onChange: (v: RoleView) => void; hidden?: readonly string[] }) {
  return (
    <div className="ct-seg" role="tablist" aria-label="View for">
      {ROLE_VIEWS.filter((r) => !hidden.includes(r.id)).map((r) => (
        <button key={r.id} type="button" role="tab" aria-selected={value === r.id} className={value === r.id ? 'on' : ''} onClick={() => onChange(r.id)}>{r.label}</button>
      ))}
    </div>
  );
}

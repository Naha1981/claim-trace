import React from 'react';
import type { LucideIcon } from 'lucide-react';

/** One calm empty / sign-in state used by pages that have nothing to show yet. Styles live in unify.css (.ct-empty). */
export function EmptyState({ icon: Icon, title, body, points, action, note, headingLevel = 'h2' }: {
  icon: LucideIcon;
  title: string;
  body: string;
  points?: string[];
  action?: React.ReactNode;
  note?: string;
  headingLevel?: 'h1' | 'h2';
}) {
  const H = headingLevel;
  return (
    <section className="ct-empty" aria-label={title}>
      <span className="ct-empty-icon" aria-hidden="true"><Icon size={22} /></span>
      <H>{title}</H>
      <p>{body}</p>
      {points && points.length > 0 && (
        <ul className="ct-empty-points">{points.map(p => <li key={p}>{p}</li>)}</ul>
      )}
      {action && <div className="ct-empty-actions">{action}</div>}
      {note && <p className="ct-empty-note">{note}</p>}
    </section>
  );
}

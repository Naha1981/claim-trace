import React from 'react';

/** A real link (works with a new tab and a refresh) that moves inside the app on a plain click. */
export function V2Link({ href, onNavigate, className = 'v2-link', children, ...rest }: { href: string; onNavigate: (r: string) => void; className?: string; children: React.ReactNode } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick' | 'className'>) {
  return (
    <a href={href} className={className} {...rest} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault(); onNavigate(href);
    }}>{children}</a>
  );
}

/** Smoothly bring an in-page target (an opened list, a filtered table) to the top of
 *  the viewport — the thing the user just asked to see. Instant for reduced motion,
 *  and a no-op where scrollIntoView is unavailable (tests). */
export function scrollElementIntoView(el: Element | null | undefined): void {
  if (!el || typeof el.scrollIntoView !== 'function') return;
  const reduce = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

export function BackLink({ href = '/', label = 'Back to Daily Triage', onNavigate }: { href?: string; label?: string; onNavigate: (r: string) => void }) {
  return <p className="v2-back"><V2Link href={href} onNavigate={onNavigate}>{label}</V2Link></p>;
}

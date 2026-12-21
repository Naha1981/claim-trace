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

export function BackLink({ href = '/', label = 'Back to Daily Triage', onNavigate }: { href?: string; label?: string; onNavigate: (r: string) => void }) {
  return <p className="v2-back"><V2Link href={href} onNavigate={onNavigate}>{label}</V2Link></p>;
}

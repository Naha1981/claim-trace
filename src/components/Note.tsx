import React from 'react';

/** Long explanatory text collapses behind a one-line summary so screens stay scannable. */
export function Note({ title = 'About this', children }: { title?: string; children: React.ReactNode }) {
  return (
    <details className="rounded-lg border border-slate-700/50 bg-slate-900/40 px-3 py-2 my-2 text-xs text-slate-400">
      <summary className="cursor-pointer font-medium text-slate-300 select-none">{title}</summary>
      <div className="mt-1.5 leading-relaxed">{children}</div>
    </details>
  );
}

import React from 'react';
import { TEMPLATES, addTemplateToTeam, type AddResult, type TemplateProduct } from '../lib/agent/marketplaceTemplates';

const LABEL: Record<TemplateProduct | 'all', string> = { all: 'All', life: 'Life insurance', funeral: 'Funeral insurance' };

/** Template marketplace: pick a ready-made set of teaching notes and add it to the team in one click. */
export function TemplateMarketplace({ onAdded }: { onAdded: (r: AddResult) => void }) {
  const [filter, setFilter] = React.useState<TemplateProduct | 'all'>('all');
  const [msg, setMsg] = React.useState('');
  const list = filter === 'all' ? TEMPLATES : TEMPLATES.filter((t) => t.product === filter);
  return (
    <div className="rounded-lg border border-emerald-800 bg-slate-950 p-4 mt-6" aria-label="Template marketplace" data-testid="template-marketplace">
      <h3 className="font-semibold">Template marketplace: life and funeral insurance</h3>
      <p className="text-xs text-slate-300 mt-1">Each template is a set of teaching notes for one specialist, plus a sample question. Adding one copies the notes into that specialist's memory in this browser. You can edit or forget any note afterwards. Templates add no tools and no new powers, use fictional data, and are starting points, not insurer rules or legal advice.</p>
      <div className="flex gap-2 mt-3" role="group" aria-label="Filter templates">
        {(['all', 'life', 'funeral'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={filter === k} className={'rounded px-3 py-1 text-sm ' + (filter === k ? 'bg-emerald-700 text-white' : 'bg-slate-800 text-slate-200')} onClick={() => setFilter(k)}>{LABEL[k]}</button>
        ))}
      </div>
      <ul className="grid sm:grid-cols-2 gap-3 mt-3">
        {list.map((t) => (
          <li key={t.id} className="rounded border border-slate-700 bg-slate-900 p-3" data-testid="template-card">
            <p className="text-xs uppercase tracking-wide text-emerald-300">{LABEL[t.product]}</p>
            <p className="font-semibold text-sm">{t.name}</p>
            <p className="text-xs text-slate-300 mt-1">{t.summary}</p>
            <p className="text-xs text-slate-400 mt-1">For: {t.botName}. {t.notes.length} notes.</p>
            <details className="mt-1 text-xs text-slate-300"><summary className="cursor-pointer">Preview the notes</summary><ol className="list-decimal ml-5 mt-1 space-y-1">{t.notes.map((n) => <li key={n}>{n}</li>)}</ol></details>
            <button type="button" className="mt-2 bg-emerald-800 hover:bg-emerald-700 rounded px-3 py-1.5 text-sm" onClick={() => {
              try {
                const r = addTemplateToTeam(t.id); onAdded(r);
                setMsg(r.added ? `Added to ${r.botName}: ${r.added} new note${r.added === 1 ? '' : 's'}${r.alreadyThere ? `, ${r.alreadyThere} already there` : ''}. The sample question is in the box above.` : `Already on ${r.botName}: all ${r.alreadyThere} notes were there. The sample question is in the box above.`);
              } catch { setMsg('That template could not be added.'); }
            }}>Add to my team</button>
          </li>
        ))}
      </ul>
      {msg && <p role="status" className="mt-3 rounded border border-emerald-700 bg-emerald-950 p-2 text-sm text-emerald-100" data-testid="template-added">{msg}</p>}
    </div>
  );
}

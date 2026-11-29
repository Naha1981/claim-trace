import React from 'react';
import { Search, ArrowUpRight } from 'lucide-react';
import type { NavRoute } from '../routes';

export interface ModuleDestination { route: NavRoute; label: string; sublabel: string }

/** Local module search only. Never submits claimant identifiers to a provider. */
export function ModuleCommandSearch({ destinations, onNavigate }: { destinations: ModuleDestination[]; onNavigate: (route: NavRoute) => void }) {
  const input = React.useRef<HTMLInputElement>(null);
  const root = React.useRef<HTMLDivElement>(null);
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState(0);
  const matches = destinations.filter(item => `${item.label} ${item.sublabel} ${item.route}`.toLowerCase().includes(query.trim().toLowerCase()));
  const results = matches.slice(0, 7);
  React.useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      const editing = target.matches('input, textarea, select') || target.isContentEditable;
      if ((event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) || (event.key === '/' && !editing && !event.metaKey && !event.ctrlKey && !event.altKey)) {
        event.preventDefault(); input.current?.focus(); setOpen(true);
      }
    }
    function outside(event: PointerEvent) { if (!root.current?.contains(event.target as Node)) setOpen(false); }
    document.addEventListener('keydown', shortcut); document.addEventListener('pointerdown', outside);
    return () => { document.removeEventListener('keydown', shortcut); document.removeEventListener('pointerdown', outside); };
  }, []);
  function go(route: NavRoute) { setOpen(false); setQuery(''); setSelected(0); input.current?.blur(); onNavigate(route); }
  return <div className="enterprise-search" ref={root} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }}>
    <Search size={17} aria-hidden="true" />
    <input ref={input} type="search" role="combobox" aria-label="Search modules" aria-autocomplete="list" aria-expanded={open} aria-controls="module-command-results" aria-activedescendant={open && results[selected] ? `module-result-${selected}` : undefined} placeholder="Search modules and workspaces…" value={query}
      onFocus={() => setOpen(true)} onChange={event => { setQuery(event.target.value); setSelected(0); setOpen(true); }}
      onKeyDown={event => {
        // Suppress native search clearing: its change event would reopen the menu.
        if (event.key === 'Escape') { event.preventDefault(); setOpen(false); input.current?.blur(); }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setSelected(index => results.length ? (index + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length : 0); }
        if (event.key === 'Enter' && open && results[selected]) { event.preventDefault(); go(results[selected].route); }
      }} />
    <kbd aria-hidden="true">⌘K /</kbd>
    {open && <div className="enterprise-search-menu"><p>Module navigation · no claimant lookup</p>
      <ul id="module-command-results" role="listbox" aria-label="Matching modules">
        {results.map((item, index) => <li key={item.route} id={`module-result-${index}`} role="option" aria-selected={selected === index} onPointerMove={() => setSelected(index)} onPointerDown={event => event.preventDefault()} onClick={() => go(item.route)}>
          <span><strong>{item.label}</strong><small>{item.sublabel}</small></span><ArrowUpRight size={16} aria-hidden="true" />
        </li>)}
      </ul>
      {results.length === 0 && <p role="status">No matching module. Claim and identity search is not connected.</p>}
    </div>}
  </div>;
}

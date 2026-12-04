import React from 'react';
const WorkforceTabs = React.lazy(() => import('./WorkforceTabs').then(m => ({ default: m.WorkforceTabs })));
const Loading = <div className="p-6 text-sm" role="status">Loading...</div>;
import { AiOperationsView } from './AiOperationsView';
import { BrowserAgentLab } from './BrowserAgentLab';

type Section = 'team' | 'chat' | 'ops' | 'browser';

const TABS: Array<{ id: Section; label: string; path: string }> = [
  { id: 'team', label: 'AI team', path: '/ai-agents' },
  { id: 'chat', label: 'AI team chat', path: '/ai-agents/chat' },
  { id: 'ops', label: 'Claims-Agents & AI', path: '/ai-agents/ops' },
  { id: 'browser', label: 'Browser agent', path: '/ai-agents/browser' },
];

export function AIAgentsView({
  section,
  activeRole,
  agentRuns,
  agentProposals,
  claims,
  onNavigate,
  onRecorded,
}: {
  section: string;
  activeRole: React.ComponentProps<typeof AiOperationsView>['activeRole'];
  agentRuns: React.ComponentProps<typeof AiOperationsView>['agentRuns'];
  agentProposals: React.ComponentProps<typeof AiOperationsView>['agentProposals'];
  claims: React.ComponentProps<typeof AiOperationsView>['claims'];
  onNavigate: (path: string) => void;
  onRecorded: () => void;
}) {
  const active: Section = (TABS.some((t) => t.id === section) ? section : 'team') as Section;
  return (
    <section aria-label="AI agents">
      <div role="tablist" aria-label="AI agents sections" className="ct-seg">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={active === t.id}
            onClick={() => onNavigate(t.path)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {active === 'team' && <React.Suspense fallback={Loading}><WorkforceTabs activeRole={activeRole} onRecorded={onRecorded} /></React.Suspense>}
      {active === 'chat' && <React.Suspense fallback={Loading}><WorkforceTabs activeRole={activeRole} onRecorded={onRecorded} initialTab="chat" focused /></React.Suspense>}
      {active === 'ops' && (
        <AiOperationsView
          agentRuns={agentRuns}
          agentProposals={agentProposals}
          claims={claims}
          activeRole={activeRole}
          onNavigate={(r) => onNavigate(r)}
        />
      )}
      {active === 'browser' && <BrowserAgentLab />}
    </section>
  );
}

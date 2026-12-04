import React from 'react';
import { WorkforceTabs } from './WorkforceTabs';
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
      <h1 className="text-xl font-semibold mb-1">AI agents</h1>
      <p className="text-sm text-slate-600 mb-3">
        Everything AI in one place. Sample data; a person approves every action.
      </p>
      <div role="tablist" aria-label="AI agents sections" className="flex flex-wrap gap-1 mb-4">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={active === t.id}
            onClick={() => onNavigate(t.path)}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #355241',
              background: active === t.id ? '#355241' : 'white',
              color: active === t.id ? 'white' : '#355241',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {active === 'team' && <WorkforceTabs activeRole={activeRole} onRecorded={onRecorded} />}
      {active === 'chat' && <WorkforceTabs activeRole={activeRole} onRecorded={onRecorded} initialTab="chat" focused />}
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

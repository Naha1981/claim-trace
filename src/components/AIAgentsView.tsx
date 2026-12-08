// Agent Operations Hub (/ai-agents): one place for every agent.
// Workforce · Bot builder · Orchestrator · Research & evidence ·
// Execution centre · Approvals & audit. All six areas read one overview and
// share one task contract (src/lib/agent/taskContract.ts).
import React from 'react';
import './agentOps/agentOps.css';
import type { RoleId } from '../lib/engine/types';
import { ROLE_LABELS } from '../utils/format';
import { AiOperationsView } from './AiOperationsView';
import { BrowserAgentLab } from './BrowserAgentLab';
import { useAgentOps } from './agentOps/useAgentOps';
import { WorkforcePanel } from './agentOps/WorkforcePanel';
import { BotBuilder } from './agentOps/BotBuilder';
import { OrchestratorPanel } from './agentOps/OrchestratorPanel';
import { ResearchEvidencePanel } from './agentOps/ResearchEvidencePanel';
import { ExecutionPanel } from './agentOps/ExecutionPanel';
import { ApprovalsPanel } from './agentOps/ApprovalsPanel';

type Area = 'workforce' | 'bots' | 'orchestrator' | 'research' | 'execution' | 'approvals';

export const HUB_TABS: Array<{ id: Area; label: string; path: string; aliases: string[] }> = [
  { id: 'workforce', label: 'Workforce', path: '/ai-agents', aliases: ['team', ''] },
  { id: 'bots', label: 'Bot builder', path: '/ai-agents/bots', aliases: [] },
  { id: 'orchestrator', label: 'Orchestrator', path: '/ai-agents/orchestrator', aliases: ['chat'] },
  { id: 'research', label: 'Research & evidence', path: '/ai-agents/research', aliases: [] },
  { id: 'execution', label: 'Execution centre', path: '/ai-agents/execution', aliases: ['browser'] },
  { id: 'approvals', label: 'Approvals & audit', path: '/ai-agents/approvals', aliases: ['ops'] },
];

export function hubArea(section: string): Area {
  return HUB_TABS.find((t) => t.id === section || t.aliases.includes(section))?.id ?? 'workforce';
}

export function AIAgentsView({
  section, activeRole, agentRuns, agentProposals, claims, onNavigate, onRecorded,
}: {
  section: string;
  activeRole: React.ComponentProps<typeof AiOperationsView>['activeRole'];
  agentRuns: React.ComponentProps<typeof AiOperationsView>['agentRuns'];
  agentProposals: React.ComponentProps<typeof AiOperationsView>['agentProposals'];
  claims: React.ComponentProps<typeof AiOperationsView>['claims'];
  onNavigate: (path: string) => void;
  onRecorded: () => void;
}) {
  const area = hubArea(section);
  const [viewAs, setViewAs] = React.useState<RoleId>(activeRole);
  React.useEffect(() => setViewAs(activeRole), [activeRole]);
  const { ov, error, busy, post } = useAgentOps(viewAs);
  const [preselect, setPreselect] = React.useState('');
  const run = (agentId: string) => { setPreselect(agentId); onNavigate('/ai-agents/orchestrator'); };
  const needsData = area !== 'workforce';
  return (
    <section aria-label="AI agents" className="ao">
      <div className="ao-head">
        <div role="tablist" aria-label="AI agents sections" className="ct-seg">
          {HUB_TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={area === t.id} onClick={() => onNavigate(t.path)}>
              {t.label}{t.id === 'approvals' && ov && ov.summary.awaiting_approval > 0 ? <span aria-hidden="true"> ({ov.summary.awaiting_approval})</span> : null}
            </button>
          ))}
        </div>
        {needsData && (
          <label className="ao-viewas">View as
            <select value={viewAs} onChange={(e) => setViewAs(e.target.value as RoleId)} data-testid="ao-view-as">
              {(Object.keys(ROLE_LABELS) as RoleId[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
        )}
      </div>
      {needsData && ov && ov.actor_role !== viewAs && <p className="ao-muted" style={{ margin: 0 }} data-testid="ao-signed-role">Signed in as {ROLE_LABELS[ov.actor_role]}. Your sign-in sets what you can do.</p>}
      {error && <p role="alert" className="ao-alert" data-testid="ao-error">{error}</p>}
      {area === 'workforce' && <WorkforcePanel ov={ov} activeRole={activeRole} onRecorded={onRecorded} onRun={run} />}
      {needsData && !ov && !error && <div role="status" className="ao-muted">Loading agent operations…</div>}
      {ov && area === 'bots' && <BotBuilder ov={ov} busy={busy} post={post} onRun={run} />}
      {ov && area === 'orchestrator' && (
        <OrchestratorPanel ov={ov} busy={busy} post={post} preselect={preselect} activeRole={activeRole} onRecorded={onRecorded}
          view={section === 'chat' ? 'chat' : 'tasks'} onView={(v) => onNavigate(v === 'chat' ? '/ai-agents/chat' : '/ai-agents/orchestrator')} />
      )}
      {ov && area === 'research' && <ResearchEvidencePanel ov={ov} busy={busy} onNavigate={onNavigate} onRun={run} />}
      {ov && area === 'execution' && <ExecutionPanel ov={ov} onRun={run} />}
      {area === 'execution' && !ov && error && <BrowserAgentLab />}
      {ov && area === 'approvals' && (
        <ApprovalsPanel ov={ov} busy={busy} post={post} ops={{ agentRuns, agentProposals, claims, activeRole, onNavigate }} />
      )}
      {area === 'approvals' && !ov && error && <AiOperationsView agentRuns={agentRuns} agentProposals={agentProposals} claims={claims} activeRole={activeRole} onNavigate={onNavigate} />}
    </section>
  );
}


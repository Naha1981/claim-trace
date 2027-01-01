// AI agents (/ai-agents): a signed-in person lands on the AI workspace (rail + brief + thread +
// ask box; see agentOps/AiWorkspace). Signed-out and sample-book visitors keep the Step 10 (D8)
// landing — one calm surface (demo cards, or the single not-connected card; see
// agentOps/AiWorkforceLanding) with no assistant API calls signed-out. Technical areas
// sit behind "Admin" (/ai-agents/team and the tabs below):
// New task · My agents (Assistant bots: builder, review, stop switches) · Needs you · Activity. Those areas read one overview and share one
// task contract (src/lib/agent/taskContract.ts).
import React from 'react';
import './agentOps/agentOps.css';
import type { RoleId } from '../lib/engine/types';
import { ROLE_LABELS } from '../utils/format';
import { AiOperationsView } from './AiOperationsView';
import { BrowserAgentLab } from './BrowserAgentLab';
import { useAgentOps } from './agentOps/useAgentOps';
import { WorkforcePanel } from './agentOps/WorkforcePanel';
import { AgentRoster } from './agentOps/AgentRoster';
import { BotBuilder } from './agentOps/BotBuilder';
import { OrchestratorPanel } from './agentOps/OrchestratorPanel';
import { ResearchEvidencePanel } from './agentOps/ResearchEvidencePanel';
import { ExecutionPanel } from './agentOps/ExecutionPanel';
import { ApprovalsPanel } from './agentOps/ApprovalsPanel';
import { AgentHubOverview } from './agentOps/AgentHubOverview';
import { AssistantLog } from './agentOps/AssistantPanel';
import { AiWorkforceLanding } from './agentOps/AiWorkforceLanding';
import { AiWorkspace } from './agentOps/AiWorkspace';
import { AssistantBots } from './agentOps/AssistantBots';
import { AssistantRegisterChecks, AssistantSchedules } from './agentOps/AssistantRegisterChecks';
import { storedAuth } from '../lib/auth/clientAuth';

type Area = 'assistant' | 'assistant_log' | 'assistant_bots' | 'assistant_checks' | 'assistant_schedules' | 'hub' | 'workforce' | 'orchestrator' | 'agents' | 'bots' | 'approvals' | 'execution' | 'research';
type Group = 'new' | 'mine' | 'needs' | 'activity';

/** Every area keeps its own URL; old aliases (team, chat, browser, ops) still resolve. */
export const HUB_TABS: Array<{ id: Area; group: Group; label: string; path: string; aliases: string[] }> = [
  { id: 'workforce', group: 'new', label: 'Pick a task', path: '/ai-agents/team', aliases: ['team'] },
  { id: 'orchestrator', group: 'new', label: 'Run an agent', path: '/ai-agents/orchestrator', aliases: ['chat'] },
  { id: 'assistant_bots', group: 'mine', label: 'Assistant bots', path: '/ai-agents/assistant-bots', aliases: ['assistant-bots'] },
  { id: 'assistant_schedules', group: 'mine', label: 'Scheduled tasks', path: '/ai-agents/schedules', aliases: ['schedules'] },
  { id: 'agents', group: 'mine', label: 'All agents', path: '/ai-agents/agents', aliases: ['roster'] },
  { id: 'bots', group: 'mine', label: 'Bot builder', path: '/ai-agents/bots', aliases: [] },
  { id: 'approvals', group: 'needs', label: 'Approvals & audit', path: '/ai-agents/approvals', aliases: ['ops'] },
  { id: 'execution', group: 'activity', label: 'Running now', path: '/ai-agents/execution', aliases: ['browser'] },
  { id: 'assistant_checks', group: 'activity', label: 'Register checks', path: '/ai-agents/register-checks', aliases: ['lookups', 'register-checks'] },
  { id: 'research', group: 'activity', label: 'Research sources', path: '/ai-agents/research', aliases: [] },
  { id: 'hub', group: 'activity', label: 'Overview', path: '/ai-agents/hub', aliases: ['overview'] },
  { id: 'assistant_log', group: 'activity', label: 'Assistant log', path: '/ai-agents/assistant-log', aliases: ['assistant-log'] },
];

/** The four-item sub-menu: New task · My agents · Needs you · Activity. */
export const HUB_GROUPS: Array<{ id: Group; label: string }> = [
  { id: 'new', label: 'New task' },
  { id: 'mine', label: 'My agents' },
  { id: 'needs', label: 'Needs you' },
  { id: 'activity', label: 'Activity' },
];

export function hubArea(section: string): Area {
  if (!section || section === 'assistant') return 'assistant';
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
  const signedIn = Boolean(storedAuth());
  const [viewAs, setViewAs] = React.useState<RoleId>(activeRole);
  React.useEffect(() => setViewAs(activeRole), [activeRole]);
  const { ov, error, busy, post } = useAgentOps(viewAs);
  const [preselect, setPreselect] = React.useState('');
  const run = (agentId: string) => { setPreselect(agentId); onNavigate('/ai-agents/orchestrator'); };
  if (area === 'assistant') {
    return signedIn
      ? <AiWorkspace claims={claims} runs={agentRuns} proposals={agentProposals} onNavigate={onNavigate} />
      : <AiWorkforceLanding claims={claims} runs={agentRuns} proposals={agentProposals} onNavigate={onNavigate} />;
  }
  const needsData = area !== 'workforce' && area !== 'assistant_log' && area !== 'assistant_bots' && area !== 'assistant_checks' && area !== 'assistant_schedules';
  const group = HUB_TABS.find((t) => t.id === area)!.group;
  const siblings = HUB_TABS.filter((t) => t.group === group);
  const waiting = ov?.summary.awaiting_approval ?? 0;
  return (
    <section aria-label="AI agents" className="ao">
      <div className="ao-head">
        <button type="button" className="ao-btn ghost" onClick={() => onNavigate('/ai-agents')} data-testid="ao-back-assistant">← Assistant</button>
        <div role="tablist" aria-label="AI agents sections" className="ct-seg">
          {HUB_GROUPS.map((g) => (
            <button key={g.id} type="button" role="tab" aria-selected={group === g.id} onClick={() => onNavigate(HUB_TABS.find((t) => t.group === g.id)!.path)}>
              {g.label}{g.id === 'needs' && waiting > 0 ? <span className="ao-count" aria-label={`${waiting} waiting`}>{waiting}</span> : null}
            </button>
          ))}
        </div>
        {/* F-31: a signed-in person's own role decides what they see; the role preview is for the sample only. */}
        {needsData && !signedIn && (
          <label className="ao-viewas">View as
            <select value={viewAs} onChange={(e) => setViewAs(e.target.value as RoleId)} data-testid="ao-view-as">
              {(Object.keys(ROLE_LABELS) as RoleId[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
        )}
      </div>
      {siblings.length > 1 && (
        <div role="tablist" aria-label={`${HUB_GROUPS.find((g) => g.id === group)!.label} views`} className="ct-subtabs ao-subtabs">
          {siblings.map((t) => <button key={t.id} type="button" role="tab" aria-selected={area === t.id} className={area === t.id ? 'is-on' : undefined} onClick={() => onNavigate(t.path)}>{t.label}</button>)}
        </div>
      )}
      {needsData && !signedIn && ov && ov.actor_role !== viewAs && <p className="ao-muted" style={{ margin: 0 }} data-testid="ao-signed-role">Signed in as {ROLE_LABELS[ov.actor_role]}. Your sign-in sets what you can do.</p>}
      {error && <p role="alert" className="ao-alert" data-testid="ao-error">{error}</p>}
      {area === 'workforce' && <WorkforcePanel activeRole={activeRole} onRecorded={onRecorded} />}
      {area === 'assistant_log' && <AssistantLog />}
      {area === 'assistant_bots' && <AssistantBots />}
      {area === 'assistant_checks' && <AssistantRegisterChecks />}
      {area === 'assistant_schedules' && <AssistantSchedules claims={claims} />}
      {ov && area === 'hub' && <AgentHubOverview ov={ov} busy={busy} post={post} onNavigate={onNavigate} />}
      {ov && area === 'agents' && <AgentRoster ov={ov} onRun={run} />}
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


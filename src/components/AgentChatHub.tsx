import React from 'react';
import { ClipboardList, MessageSquare, Users, UsersRound } from 'lucide-react';
import { BotGroupChat } from './BotGroupChat';
import { InsuranceTeamChat } from './InsuranceTeamChat';
import { WORKFORCE_TEAM } from '../lib/agent/team';
import { useDataMode } from '../lib/uiSettings';

// AI team chat, one tool at a time. Every tool stays mounted (hidden when not
// selected) so a typed question or a chosen agent survives switching tabs.

type View = 'room' | 'chat' | 'meeting' | 'team';
const VIEWS: Array<{ id: View; label: string; Icon: typeof Users }> = [
  { id: 'room', label: 'Group room', Icon: UsersRound },
  { id: 'chat', label: 'Ask one agent', Icon: MessageSquare },
  { id: 'meeting', label: 'Meeting notes', Icon: ClipboardList },
  { id: 'team', label: 'Meet the team', Icon: Users },
];

export function AgentChatHub() {
  const insurer = useDataMode() === 'insurer';
  const [view, setView] = React.useState<View>('room');
  return (
    <div className="space-y-4" data-testid="agent-chat-hub">
      <div role="tablist" aria-label="Chat tools" className="ct-seg">
        {VIEWS.map(({ id, label, Icon }) => (
          <button key={id} role="tab" type="button" aria-selected={view === id} onClick={() => setView(id)} className="inline-flex items-center gap-1.5">
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      <div hidden={view !== 'room'}><BotGroupChat /></div>
      <div hidden={view === 'room' || view === 'team'}>
        <InsuranceTeamChat show={view === 'meeting' ? 'meeting' : 'chat'} />
      </div>
      <section hidden={view !== 'team'} aria-label="Your specialist team" className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-5">
        <h2 className="text-xl font-bold">Your specialist team</h2>
        <p className="text-sm text-slate-600 mt-1">{insurer ? 'Twelve specialists for questions about your claims.' : 'Twelve specialists for fictional questions.'} None can approve, reject or pay a claim.</p>
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3 mt-4">
          {WORKFORCE_TEAM.map(([name, job]) => (
            <article key={name} className="rounded-xl border border-slate-200 p-4">
              <h3 className="font-semibold text-sm">{name}</h3>
              <p className="text-xs text-slate-500 mt-1">{job}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

// ClaimTrace Assistant screen (AI agents landing page), from the owner's sketch:
//   1. Needs your OK: approval cards, one sentence each, two buttons.
//   2. Start a task: six big buttons; one click runs the task on the chosen case.
//   3. One chat box with a case picker, and a "Team" switch for the group room.
// The Assistant only proposes. Approve records a person's decision; nothing is sent, paid,
// held or changed automatically. Verify cards open an official register in the person's own browser;
// the person searches it themselves and records the result with the page and a screenshot.
// Nothing automated ever opens or searches a register.
// Bot picker (Phase D): each bot has its own chat; the Assistant is the default. Sample data only.
// Technical settings, the bot builder and the stop switches live under Admin.
import React from 'react';
import { Bot, CalendarClock, Cpu, Globe2, ListChecks, Plus, Users, Workflow } from 'lucide-react';
import { AiConnectionCard } from '../AiConnectionCard';
import { authHeader } from '../../lib/auth/clientAuth';
import { useDataMode } from '../../lib/uiSettings';

type Kind = 'hold' | 'send' | 'pay' | 'contact' | 'change_claim' | 'verify';
interface Proposal { proposal_id: string; kind: Kind; case_id: string; title: string; why: string; summary?: string; draft?: string; register?: string; link?: { url: string; label: string } | null; status: string; result?: string; bot_id?: string; source?: string; not_found_off?: string; page_changed?: { at: string; by: string } }
interface Answer { bot: { id: string; name: string }; reply: string; stand_in: boolean; ai?: boolean; label?: string; provider?: string; model?: string }
interface Turn { who: 'you' | 'bots'; text?: string; answers?: Answer[]; room?: boolean }
interface Status { available: boolean; reason: string | null; engine?: 'assistant_service' | 'ai_model' | null; setup_hint?: string | null; bot: { name: string }; tasks: Array<{ id: string; label: string }>; room: Array<{ id: string; name: string; preset: string }>; all_stopped?: { by: string; at: string } | null }
interface ChatBot { id: string; name: string; tasks: string[]; preset_label: string }
const LEAD: ChatBot = { id: 'claimtrace-assistant', name: 'ClaimTrace Assistant', tasks: ['check_claim', 'find_connections', 'verify_professional', 'review_document', 'draft_letter', 'explain_lead'], preset_label: 'Needs approval' };

const TASKS: Array<{ id: string; label: string }> = [
  { id: 'check_claim', label: 'Check a claim' },
  { id: 'find_connections', label: 'Find connections' },
  { id: 'verify_professional', label: 'Verify a doctor, lawyer or parlour' },
  { id: 'review_document', label: 'Review a document' },
  { id: 'draft_letter', label: 'Draft a letter' },
  { id: 'explain_lead', label: 'Explain a lead' },
];

const REGISTER_WHO: Record<string, string> = { hpcsa: 'Verify doctor', lpc: 'Verify lawyer', fsca: 'Verify adviser', cipc: 'Verify parlour', municipal: 'Verify parlour', saflii: 'Check court records' };
function kindLine(p: Proposal): string {
  if (p.kind === 'verify') return REGISTER_WHO[p.register ?? ''] ?? 'Verify';
  return { hold: 'Hold payment', send: 'Draft email', pay: 'Payment', contact: 'Contact', change_claim: 'Save to evidence vault' }[p.kind] ?? p.kind;
}
const PRIMARY: Record<Kind, string> = { hold: 'Approve hold', send: 'Review draft', pay: 'Approve payment', contact: 'Review', change_claim: 'Approve', verify: 'Open register' };
const SECONDARY: Record<Kind, string> = { hold: 'Not now', send: 'Decline', pay: 'Not now', contact: 'Decline', change_claim: 'Not now', verify: 'Skip' };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/assistant${path}`, { ...init, headers: { 'content-type': 'application/json', ...authHeader(), ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String((j as { error?: string }).error ?? 'Something went wrong. Nothing was done.'));
  return j as T;
}

/** Reads an image file the person picked as base64 (PNG or JPEG; the server checks it again). */
function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ''));
    r.onerror = () => reject(new Error('The screenshot could not be read.'));
    r.readAsDataURL(file);
  });
}
type Evidence = { page_url?: string; screenshot?: string };

function Card({ p, busy, decide, opened }: { p: Proposal; busy: boolean; decide: (p: Proposal, d: string, e?: Evidence) => void; opened: (p: Proposal) => void }) {
  const [open, setOpen] = React.useState(false);
  const [pageUrl, setPageUrl] = React.useState('');
  const [shot, setShot] = React.useState<{ name: string; data: string } | null>(null);
  const [shotError, setShotError] = React.useState('');
  const step = p.kind === 'verify' ? (open ? 'record' : 'start') : p.kind === 'send' || p.kind === 'contact' ? (open ? 'review' : 'start') : 'start';
  const evidence = (): Evidence => ({ ...(pageUrl.trim() ? { page_url: pageUrl.trim() } : {}), ...(shot ? { screenshot: shot.data } : {}) });
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setShotError('');
    const f = e.target.files?.[0];
    if (!f) { setShot(null); return; }
    if (!/^image\/(png|jpeg)$/.test(f.type) || f.size > 3 * 1024 * 1024) { setShot(null); setShotError('Choose a PNG or JPEG screenshot under 3 MB.'); return; }
    try { setShot({ name: f.name, data: await readImage(f) }); } catch (err) { setShotError((err as Error).message); }
  };
  const id = p.proposal_id;
  return (
    <li className="as-card" data-testid="assistant-proposal" data-kind={p.kind}>
      <div className="as-card-kind">{p.case_id} · {kindLine(p)}{p.source === 'schedule' ? ' · from a scheduled task' : ''}</div>
      <div className="as-card-text">{p.summary ?? p.title}</div>
      {step === 'review' && p.draft && <pre className="as-draft" data-testid="assistant-draft">{p.draft}</pre>}
      {step === 'record' && (
        <div className="as-evidence" data-testid="assistant-evidence">
          <p className="as-muted">Search the register yourself, then record what you saw. A screenshot is needed for Found and Not found.</p>
          <label className="as-field">Page you searched (optional)
            <input type="url" value={pageUrl} onChange={(e) => setPageUrl(e.target.value)} maxLength={500} placeholder={p.link?.url ?? 'https://'} data-testid="assistant-page-url" />
          </label>
          <label className="as-field">Screenshot of that page
            <input type="file" accept="image/png,image/jpeg" onChange={(e) => void pick(e)} data-testid="assistant-screenshot" />
          </label>
          {shot && <span className="as-muted" data-testid="assistant-screenshot-name">Attached: {shot.name}</span>}
          {shotError && <span role="alert" className="as-alert">{shotError}</span>}
        </div>
      )}
      <div className="as-card-actions">
        {step === 'start' && p.kind === 'verify' && p.link && (
          <a className="as-btn" href={p.link.url} target="_blank" rel="noopener noreferrer" onClick={() => { opened(p); setOpen(true); }}>{PRIMARY.verify}</a>
        )}
        {step === 'start' && p.kind !== 'verify' && (
          <button type="button" className="as-btn" disabled={busy} onClick={() => (p.kind === 'send' || p.kind === 'contact' ? setOpen(true) : decide(p, 'approve'))}>{PRIMARY[p.kind]}</button>
        )}
        {step === 'review' && <button type="button" className="as-btn" disabled={busy} onClick={() => decide(p, 'approve')}>Approve</button>}
        {step === 'record' && (<>
          <button type="button" className="as-btn" disabled={busy || !shot} onClick={() => decide(p, 'found', evidence())}>Found</button>
          <button type="button" className="as-btn ghost" disabled={busy || !shot || !!p.not_found_off} title={p.not_found_off} aria-describedby={p.not_found_off ? `nf-${id}` : undefined} onClick={() => decide(p, 'not_found', evidence())} data-testid="assistant-not-found">Not found</button>
          <button type="button" className="as-btn ghost" disabled={busy} onClick={() => decide(p, 'unclear', evidence())}>Can't tell</button>
          <button type="button" className="as-btn ghost" disabled={busy || !!p.page_changed} onClick={() => decide(p, 'page_changed', evidence())} data-testid="assistant-page-changed">Page looks different</button>
          {p.link && <a className="as-btn ghost" href={p.link.url} target="_blank" rel="noopener noreferrer" onClick={() => opened(p)}>Open the register yourself</a>}
        </>)}
        {p.kind === 'verify' && p.not_found_off && <p className="lk-changed" id={`nf-${id}`} data-testid="assistant-not-found-off">{p.not_found_off}</p>}
        {step !== 'record' && <button type="button" className="as-btn ghost" disabled={busy} onClick={() => decide(p, p.kind === 'verify' ? 'skip' : 'decline')}>{SECONDARY[p.kind]}</button>}
      </div>
    </li>
  );
}

export function AssistantPanel({ claims, onNavigate }: { claims: Array<{ claim_id: string }>; onNavigate: (path: string) => void }) {
  const ownData = useDataMode() === 'insurer';
  // Every claim in this organisation's own workspace (sample and uploaded). The server refuses outside synthetic mode.
  const cases = React.useMemo(() => claims.map((c) => c.claim_id).filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id)).slice(0, 200), [claims]);
  const [caseId, setCaseId] = React.useState('');
  const [question, setQuestion] = React.useState('');
  const [team, setTeam] = React.useState(false);
  // One chat per bot (and one for the group room), each with its own conversation.
  const [bots, setBots] = React.useState<ChatBot[]>([LEAD]);
  const [botId, setBotId] = React.useState(LEAD.id);
  // Conversation history is kept in this signed-in browser session only. Claim text is not written to local storage.
  const [conversations, setConversations] = React.useState<Array<{ id: string; title: string; botId: string; room: boolean }>>([
    { id: 'chat-1', title: 'New conversation', botId: LEAD.id, room: false },
  ]);
  const [activeConversationId, setActiveConversationId] = React.useState('chat-1');
  const [chats, setChats] = React.useState<Record<string, { turns: Turn[]; conv?: string }>>({});
  const [proposals, setProposals] = React.useState<Proposal[]>([]);
  const [status, setStatus] = React.useState<Status | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState('');
  const chatEnd = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => { if (!caseId && cases.length) setCaseId(cases[0]); }, [cases, caseId]);
  const refresh = React.useCallback(() => {
    api<Status>('/status').then(setStatus).catch((e: Error) => setError(e.message));
    api<{ proposals: Proposal[] }>('/proposals').then((j) => setProposals(j.proposals)).catch(() => {});
    api<{ bots: Array<ChatBot & { usable: boolean; settings: { roles: string[] } }>; me: { role: string } }>('/bots')
      .then((j) => { const mine = j.bots.filter((b) => b.usable && b.settings.roles.includes(j.me.role)); setBots(mine.length ? mine : [LEAD]); })
      .catch(() => {});
  }, []);
  const bot = bots.find((b) => b.id === botId) ?? bots[0] ?? LEAD;
  const chatKey = `${activeConversationId}:${team ? 'room' : bot.id}`;
  const startNewChat = () => {
    const id = `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    setConversations((items) => [{ id, title: 'New conversation', botId: bot.id, room: false }, ...items].slice(0, 12));
    setActiveConversationId(id);
    setTeam(false);
    setQuestion('');
    setError('');
    setNote('');
  };
  const selectBot = (id: string) => {
    setBotId(id);
    setTeam(false);
    setConversations((items) => items.map((item) => item.id === activeConversationId ? { ...item, botId: id, room: false } : item));
  };
  const openConversation = (item: { id: string; botId: string; room: boolean }) => {
    setActiveConversationId(item.id);
    setBotId(item.botId);
    setTeam(item.room);
    setQuestion('');
  };
  const turns = React.useMemo(() => chats[chatKey]?.turns ?? [], [chats, chatKey]);
  const setTurns = (key: string, f: (t: Turn[]) => Turn[]) => setChats((c) => ({ ...c, [key]: { ...c[key], turns: f(c[key]?.turns ?? []) } }));
  React.useEffect(refresh, [refresh]);
  React.useEffect(() => { chatEnd.current?.scrollIntoView?.({ block: 'nearest' }); }, [turns]);

  const run = async (task: string, q: string, label: string) => {
    if (!caseId || busy) return;
    setBusy(true); setError(''); setNote('');
    const key = chatKey;
    setTurns(key, (t) => [...t, { who: 'you', text: `${label} · ${caseId}` }]);
    setConversations((items) => items.map((item) => item.id === activeConversationId
      ? { ...item, title: item.title === 'New conversation' ? label.slice(0, 44) : item.title, botId: bot.id, room: team }
      : item));
    try {
      const j = await api<{ answers: Answer[]; conversation_id?: string; room: boolean; skipped?: Array<{ bot_id: string; error: string }> }>('/ask', { method: 'POST', body: JSON.stringify({ case_id: caseId, task, question: q || undefined, room: team, bot_id: team ? undefined : bot.id, conversation_id: chats[key]?.conv }) });
      setChats((c) => ({ ...c, [key]: { conv: j.conversation_id, turns: [...(c[key]?.turns ?? []), { who: 'bots', answers: j.answers, room: j.room, text: j.skipped?.length ? j.skipped.map((x) => x.error).join(' ') : undefined }] } }));
      refresh();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  const ask = (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    void run('ask', q, q);
  };

  const decide = async (p: Proposal, decision: string, evidence?: { page_url?: string; screenshot?: string }) => {
    setBusy(true); setError('');
    try {
      const j = await api<{ note: string }>(`/proposals/${p.proposal_id}/decision`, { method: 'POST', body: JSON.stringify({ decision, ...(evidence ?? {}) }) });
      setNote(j.note);
      refresh();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const opened = (p: Proposal) => { void api(`/proposals/${p.proposal_id}/opened`, { method: 'POST', body: '{}' }).catch(() => {}); };

  const waiting = proposals.filter((p) => p.status === 'awaiting_approval');
  const off = status?.available === false || !!status?.all_stopped;
  return (
    <section aria-label="ClaimTrace Assistant" className="as as-workspace" data-testid="assistant-panel">
      <div className="as-system-note" data-testid="assistant-software-independent">
        <span className="as-system-state"><span className="as-system-dot" /> Software core operational</span>
        <span>AI agents are optional. Claims intake, validation, rules, triage, evidence and reporting continue without AI.</span>
      </div>
      <div className="as-workspace-shell">
        <aside className="as-sidebar" aria-label="Agent workspace">
          <button type="button" className="as-new-chat" onClick={startNewChat} data-testid="assistant-new-chat"><Plus size={16} aria-hidden="true" /> New chat</button>
          <div className="as-sidebar-section">
            <div className="as-sidebar-label">Your agents</div>
            <div className="as-agent-list">
              {bots.map((item) => (
                <button key={item.id} type="button" className="as-agent-choice" aria-pressed={!team && bot.id === item.id} onClick={() => selectBot(item.id)}>
                  <span className="as-agent-avatar"><Bot size={16} aria-hidden="true" /></span>
                  <span className="as-agent-copy"><strong>{item.name}</strong><small>{item.preset_label}</small></span>
                  {!team && bot.id === item.id ? <span className="as-agent-active" aria-label="Selected" /> : null}
                </button>
              ))}
              <button type="button" className="as-agent-choice as-team-choice" aria-pressed={team} onClick={() => setTeam(true)}>
                <span className="as-agent-avatar"><Users size={16} aria-hidden="true" /></span>
                <span className="as-agent-copy"><strong>Team room</strong><small>Ask your available agents together</small></span>
                {team ? <span className="as-agent-active" aria-label="Selected" /> : null}
              </button>
            </div>
          </div>
          <div className="as-sidebar-section">
            <div className="as-sidebar-label">Manage & automate</div>
            <nav className="as-workspace-links" aria-label="Agent tools">
              <button type="button" onClick={() => onNavigate('/ai-agents/assistant-bots')}><Bot size={15} aria-hidden="true" /> My bots & builder</button>
              <button type="button" onClick={() => onNavigate('/ai-agents/bots')}><Workflow size={15} aria-hidden="true" /> Tool builder</button>
              <button type="button" onClick={() => onNavigate('/ai-agents/schedules')}><CalendarClock size={15} aria-hidden="true" /> Scheduled tasks</button>
              <button type="button" onClick={() => onNavigate('/ai-agents/execution')}><Globe2 size={15} aria-hidden="true" /> Browser & computer</button>
              <button type="button" onClick={() => onNavigate('/ai-agents/approvals')}><ListChecks size={15} aria-hidden="true" /> Approvals & audit</button>
              <button type="button" onClick={() => onNavigate('/ai-agents/hub')}><Workflow size={15} aria-hidden="true" /> Activity & operations</button>
              <button type="button" onClick={() => onNavigate('/ai-agents/assistant-log')}><Cpu size={15} aria-hidden="true" /> AI connection & audit</button>
            </nav>
          </div>
          <div className="as-sidebar-section as-session-section">
            <div className="as-sidebar-label">Chats this session</div>
            <div className="as-session-list">
              {conversations.map((item) => (
                <button key={item.id} type="button" className="as-session-choice" aria-current={activeConversationId === item.id ? 'page' : undefined} onClick={() => openConversation(item)} title={item.title} data-testid="assistant-session-item">
                  <span className="as-session-mark" /><span>{item.title}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="as-sidebar-foot">
            <span className="as-sidebar-label">Operating principle</span>
            <strong>Software first. AI optional.</strong>
            <small>Agents assist; ClaimTrace's rules and workflows remain in control.</small>
          </div>
        </aside>

        <div className="as-main">
          <header className="as-main-head">
            <div className="as-main-title">
              <span className="as-eyebrow">CLAIMTRACE · AGENT WORKSPACE</span>
              <h1>Assistant</h1>
              <p>Work with specialist agents on claims, evidence and investigation tasks.</p>
            </div>
            <div className="as-main-actions">
              <span className="as-label" data-testid="assistant-label">{ownData ? "Your organisation's own claims" : 'SYNTHETIC DATA, no real people'}</span>
              <span className="as-engine-pill" data-testid="assistant-engine-state">{status?.engine === 'ai_model' ? 'AI draft mode' : status?.engine === 'assistant_service' ? 'Rules-backed assistant' : 'Optional agent layer'}</span>
              <button type="button" className="as-link" onClick={() => onNavigate('/ai-agents/team')} data-testid="assistant-admin">Admin</button>
            </div>
          </header>
          {!ownData && <p className="as-synthetic-note">Sample data, fictional. Leads, not findings. A person decides.</p>}
          {off && (
            <p role="status" className="as-alert" data-testid="assistant-unavailable">
              {status?.all_stopped ? 'All bots are stopped by an administrator.' : status?.reason === 'switched_off' ? 'The Assistant is switched off.' : 'The Assistant is not set up for your organisation yet.'}
              {status?.setup_hint && <> {status.setup_hint}</>}
              <span> The ClaimTrace claims workflow remains available.</span>
            </p>
          )}
          {error && <p role="alert" className="as-alert" data-testid="assistant-error">{error} The software workflow is not dependent on this service.</p>}
          {note && <p role="status" className="as-note" data-testid="assistant-note">{note}</p>}

          <div className="as-workbench">
            <main className="as-chat-column">
              <section className={turns.length ? 'as-welcome is-compact' : 'as-welcome'} aria-label="Start a task">
                <div className="as-welcome-head">
                  <div><span className="as-eyebrow">WORKSPACE</span><h2>Start a task</h2><p>Choose a focused check, or ask the selected agent a question about a claim.</p></div>
                  <span className="as-current-agent">{team ? 'Team room' : bot.name}</span>
                </div>
                <div className="as-tasks" data-testid="assistant-tasks">
                  {TASKS.map((t) => (
                    <button key={t.id} type="button" className="as-task" disabled={busy || off || !caseId || (!team && !bot.tasks.includes(t.id))}
                      onClick={() => void run(t.id, '', t.label)} data-testid={`assistant-task-${t.id}`}>{t.label}</button>
                  ))}
                </div>
              </section>

              {turns.length > 0 ? (
                <ol className="as-chat" data-testid="assistant-chat" aria-live="polite">
                  {turns.slice(-8).map((t, i) => t.who === 'you'
                    ? <li key={i} className="as-you">{t.text}</li>
                    : (
                      <li key={i} className={t.room ? 'as-room' : 'as-bot-wrap'} data-testid={t.room ? 'assistant-room' : undefined}>
                        {(t.answers ?? []).map((a) => (
                          <div key={a.bot.id} className="as-bot" data-testid="assistant-answer">
                            {t.room && <div className="as-bot-name">{a.bot.name}</div>}
                            <div className="as-bot-text">{a.reply}</div>
                            {a.ai && <div className="as-muted as-small" data-testid="assistant-ai-label">{a.label ?? 'AI draft for human review'}{a.model ? ` · ${a.model}` : ''} · a person checks it; it decides nothing</div>}
                          </div>
                        ))}
                        {t.text && <div className="as-muted as-small" data-testid="assistant-skipped">{t.text}</div>}
                        {t.answers?.some((a) => a.stand_in) && <div className="as-muted as-small">Answered by ClaimTrace rules. No AI model connected yet.</div>}
                      </li>
                    ))}
                  <div ref={chatEnd} />
                </ol>
              ) : (
                <div className="as-chat-empty">
                  <div className="as-empty-mark"><Bot size={22} aria-hidden="true" /></div>
                  <h2>What would you like to investigate?</h2>
                  <p>Select a claim, run a task or ask a question. The agent returns leads and supporting context for a person to review.</p>
                </div>
              )}

              <form onSubmit={ask} className="as-ask" aria-label="Ask about a case">
                <div className="as-ask-label">Ask about a case</div>
                <div className="as-ask-row">
                  {bots.length > 1 && (
                    <select value={bot.id} onChange={(e) => selectBot(e.target.value)} disabled={team} aria-label="Bot" title={team ? 'The group room asks every bot in it' : bot.preset_label} data-testid="assistant-bot">
                      {bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  )}
                  <select value={caseId} onChange={(e) => setCaseId(e.target.value)} aria-label="Case" data-testid="assistant-case">
                    {cases.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question about this claim..." maxLength={2000} aria-label="Question" data-testid="assistant-question" />
                  <button type="button" className={team ? 'as-btn ghost is-on' : 'as-btn ghost'} aria-pressed={team} onClick={() => setTeam((v) => !v)} title="Ask every bot in the group room" data-testid="assistant-team">Team</button>
                  <button type="submit" className="as-btn" disabled={busy || off || !question.trim() || !caseId} data-testid="assistant-ask">{busy ? 'Working…' : 'Ask'}</button>
                </div>
                <div className="as-compose-foot">
                  <span>Context: <strong>{caseId || 'No claim selected'}</strong> · {team ? 'Multiple agents' : bot.name}</span>
                  <span>{status?.engine === 'ai_model' ? 'AI response is a draft' : 'Rules-based support available without an AI model'}</span>
                </div>
              </form>
            </main>

            <aside className="as-review-panel" aria-label="Human review queue">
              <div className="as-review-head">
                <div><span className="as-eyebrow">HUMAN CONTROL</span><h2 className="as-h as-h-ok">Needs your OK ({waiting.length})</h2></div>
                <button type="button" className="as-link" onClick={() => onNavigate('/ai-agents/approvals')}>View all</button>
              </div>
              {waiting.length === 0 && <p className="as-muted" data-testid="assistant-no-waiting">Nothing waiting.</p>}
              <ul className="as-cards" data-testid="assistant-proposals">
                {waiting.slice(0, 6).map((p) => <Card key={p.proposal_id} p={p} busy={busy} decide={decide} opened={opened} />)}
              </ul>
              {waiting.length > 6 && <p className="as-muted">{waiting.length - 6} more waiting.</p>}
              <div className="as-capability-note">
                <span className="as-eyebrow">TOOLS & AUTOMATION</span>
                <div><strong>Scheduled tasks</strong><span>Daily or weekly draft runs</span><button type="button" onClick={() => onNavigate('/ai-agents/schedules')}>Manage schedules</button></div>
                <div><strong>Browser & computer use</strong><span>Approved, configured workspaces only</span><button type="button" onClick={() => onNavigate('/ai-agents/execution')}>Open browser workspace</button></div>
                <p>Live insurer browser connections require configuration and approval. Register searches remain person-led.</p>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Admin → Assistant log: status, the group room's bots and their limits, and the audit download. */
export function AssistantLog() {
  const ownData = useDataMode() === 'insurer';
  const [status, setStatus] = React.useState<Status | null>(null);
  const [rows, setRows] = React.useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    api<Status>('/status').then(setStatus).catch((e: Error) => setError(e.message));
    api<{ rows: Array<Record<string, unknown>> }>('/audit').then((j) => setRows(j.rows.slice(-50).reverse())).catch((e: Error) => setError(e.message));
  }, []);
  const download = async () => {
    try {
      const r = await fetch('/api/assistant/audit?format=csv', { headers: authHeader() });
      if (!r.ok) throw new Error('Your role cannot download the Assistant log.');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = 'claimtrace-assistant-audit.csv'; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <section aria-label="Assistant log" className="ao-card" data-testid="assistant-log">
      <p className="ao-muted"><strong>{ownData ? "Your organisation's own claims." : 'SYNTHETIC DATA, no real people.'}</strong> Who asked, which bot, what it saw, what it suggested, who decided. Nothing is ever executed by a bot.</p>
      {error && <p role="alert" className="ao-alert">{error}</p>}
      <AiConnectionCard />
      {status && <p>Assistant: <strong>{status.available ? 'on' : status.reason === 'switched_off' ? 'switched off' : 'not set up for this organisation'}</strong>. {status.engine === 'ai_model' ? 'Answers are AI drafts for human review, from your AI connection.' : status.engine === 'assistant_service' ? 'Answers come from your organisation\'s own Assistant copy.' : 'No AI connection yet: an administrator tests it in Admin, AI connection.'}</p>}
      {status && (
        <table className="ao-table"><caption>Group room bots</caption><thead><tr><th>Bot</th><th>Limit</th></tr></thead>
          <tbody>{status.room.map((b) => <tr key={b.id}><td>{b.name}</td><td>{b.preset}</td></tr>)}</tbody></table>
      )}
      <button type="button" className="ao-btn" onClick={() => void download()} data-testid="assistant-log-download">Download log (spreadsheet)</button>
      <table className="ao-table"><caption>Latest 50 entries</caption><thead><tr><th>When</th><th>What</th><th>Who</th><th>Case</th><th>Result</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}><td>{String(r.at ?? '').replace('T', ' ').slice(0, 16)}</td><td>{String(r.type)}{r.task ? ` · ${String(r.task)}` : ''}</td><td>{String(r.user ?? '')}</td><td>{String(r.case_id ?? '')}</td><td>{String(r.decision ?? r.outcome ?? '')}</td></tr>)}</tbody></table>
    </section>
  );
}

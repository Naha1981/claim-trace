import React from 'react';
import { authHeader } from '../../lib/auth/clientAuth';
import { Bot, ExternalLink, Globe, Plus, RefreshCw, Send, Server, ShieldCheck, Workflow } from 'lucide-react';
import type { RoleId } from '../../lib/engine/types';

interface ModelChoice { id: string; label: string; effortLevels: string[] }
interface ModelInstance {
  instanceId: string;
  displayName: string;
  state: string;
  defaultModel: string;
  effortLevels: string[];
  models: ModelChoice[];
}
interface RuntimeStatus {
  configured: boolean;
  connected: boolean;
  tasks_enabled: boolean;
  workspace_host: string | null;
  workspace_url: string | null;
  runtime: string | null;
  bots_count: number | null;
  model_instances?: ModelInstance[];
  error?: string;
  setup?: string;
  computer_control?: string;
}
interface BotTask {
  taskId: string;
  title?: string;
  createdAt?: string;
  busy?: boolean;
  working?: boolean;
  activity?: string;
  active?: boolean;
}
interface BotRecord {
  id?: string;
  bot_id?: string;
  name?: string;
  title?: string;
  description?: string;
  activeTaskId?: string;
  tasks?: BotTask[];
  busy?: boolean;
  activity?: string;
  status?: string;
}
interface MessageRecord {
  id?: string;
  role?: string;
  sender?: string;
  content?: unknown;
  text?: string;
  message?: string;
  at?: string;
}

function botIdOf(bot: BotRecord): string {
  return String(bot.id ?? bot.bot_id ?? '');
}
function messageText(message: MessageRecord): string {
  const value = message.text ?? message.message ?? message.content;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((part) => {
    if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') return String((part as { text: string }).text);
    return '';
  }).filter(Boolean).join('\n');
  return '';
}
function messageRole(message: MessageRecord): 'you' | 'agent' {
  const role = String(message.role ?? message.sender ?? '').toLowerCase();
  return role === 'user' || role === 'human' || role === 'you' ? 'you' : 'agent';
}

async function api<T>(path: string, activeRole: RoleId, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-nahashield-role': activeRole,
    ...authHeader(),
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (method !== 'GET') headers['idempotency-key'] = headers['idempotency-key'] ?? crypto.randomUUID();
  const response = await fetch(`/api/v1/agents/openmausbot${path}`, { ...init, headers });
  const json = await response.json().catch(() => ({})) as { error?: string | { message?: string }; [key: string]: unknown };
  if (!response.ok) {
    const nested = typeof json.error === 'object' && json.error ? json.error.message : json.error;
    throw new Error(typeof nested === 'string' ? nested : 'The insurer agent workspace could not complete the request.');
  }
  return json as T;
}

export function OpenMausBotWorkspace({ activeRole }: { activeRole: RoleId }) {
  const [status, setStatus] = React.useState<RuntimeStatus | null>(null);
  const [bots, setBots] = React.useState<BotRecord[]>([]);
  const [selectedId, setSelectedId] = React.useState('');
  const [selectedTaskId, setSelectedTaskId] = React.useState('');
  const [messages, setMessages] = React.useState<MessageRecord[]>([]);
  const [text, setText] = React.useState('');
  const [newName, setNewName] = React.useState('');
  const [newTitle, setNewTitle] = React.useState('');
  const [newDescription, setNewDescription] = React.useState('');
  const [newInstanceId, setNewInstanceId] = React.useState('');
  const [newModel, setNewModel] = React.useState('');
  const [newEffort, setNewEffort] = React.useState('');
  const [building, setBuilding] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [creatingChat, setCreatingChat] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [runState, setRunState] = React.useState('');

  const selected = bots.find((bot) => botIdOf(bot) === selectedId) ?? null;
  const selectedTask = selected?.tasks?.find((task) => task.taskId === selectedTaskId) ?? null;
  const availableModels = (status?.model_instances ?? []).filter((instance) => instance.state === 'available');
  const selectedModelInstance = availableModels.find((instance) => instance.instanceId === newInstanceId) ?? null;
  const modelChoices = selectedModelInstance
    ? [
      ...(selectedModelInstance.defaultModel && !selectedModelInstance.models.some((model) => model.id === selectedModelInstance.defaultModel)
        ? [{ id: selectedModelInstance.defaultModel, label: selectedModelInstance.defaultModel, effortLevels: selectedModelInstance.effortLevels }]
        : []),
      ...selectedModelInstance.models,
    ]
    : [];
  const selectedModelChoice = modelChoices.find((model) => model.id === newModel) ?? null;

  const loadStatus = React.useCallback(async () => {
    setError('');
    try {
      const result = await api<RuntimeStatus>('/status', activeRole);
      setStatus(result);
      if (result.connected) {
        const list = await api<{ bots: BotRecord[] }>('/bots', activeRole);
        const items = Array.isArray(list.bots) ? list.bots.filter((b) => botIdOf(b)) : [];
        setBots(items);
        setSelectedId((current) => items.some((b) => botIdOf(b) === current) ? current : botIdOf(items[0] ?? {}));
      } else {
        setBots([]);
        setSelectedId('');
        setSelectedTaskId('');
        setMessages([]);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [activeRole]);

  React.useEffect(() => { void loadStatus(); }, [loadStatus]);

  React.useEffect(() => {
    const chosen = bots.find((bot) => botIdOf(bot) === selectedId);
    if (!chosen) { setSelectedTaskId(''); return; }
    const taskList = chosen.tasks ?? [];
    setSelectedTaskId((current) => taskList.some((task) => task.taskId === current)
      ? current
      : String(chosen.activeTaskId ?? taskList.find((task) => task.active)?.taskId ?? taskList[0]?.taskId ?? ''));
  }, [bots, selectedId]);

  const loadMessages = React.useCallback(async (taskId = selectedTaskId) => {
    if (!selectedId || !status?.connected) { setMessages([]); return; }
    setError('');
    try {
      const query = taskId ? `?task_id=${encodeURIComponent(taskId)}` : '';
      const result = await api<{ result?: unknown }>(`/bots/${encodeURIComponent(selectedId)}/messages${query}`, activeRole);
      const raw = result.result;
      const rows = raw && typeof raw === 'object'
        ? (raw as { messages?: unknown[]; items?: unknown[] }).messages ?? (raw as { items?: unknown[] }).items ?? []
        : [];
      setMessages(rows.filter((m): m is MessageRecord => !!m && typeof m === 'object').slice(-80));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [activeRole, selectedId, selectedTaskId, status?.connected]);

  React.useEffect(() => { void loadMessages(); }, [loadMessages]);

  const createBot = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true); setError(''); setNotice('');
    try {
      const result = await api<{ bot: unknown }>('/bots', activeRole, {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          ...(newTitle.trim() ? { title: newTitle.trim() } : {}),
          ...(newDescription.trim() ? { description: newDescription.trim() } : {}),
          ...(newInstanceId && newModel ? { instance_id: newInstanceId, model: newModel, ...(newEffort ? { effort: newEffort } : {}) } : {}),
        }),
      });
      const created = result.bot && typeof result.bot === 'object' ? result.bot as BotRecord : {};
      const createdId = botIdOf(created);
      setNewName(''); setNewTitle(''); setNewDescription(''); setNewInstanceId(''); setNewModel(''); setNewEffort(''); setBuilding(false);
      setNotice('Bot created in the insurer-owned OpenMausBot runtime.');
      await loadStatus();
      if (createdId) setSelectedId(createdId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const selectBot = (bot: BotRecord) => {
    const id = botIdOf(bot);
    setSelectedId(id);
    setSelectedTaskId(String(bot.activeTaskId ?? bot.tasks?.find((task) => task.active)?.taskId ?? bot.tasks?.[0]?.taskId ?? ''));
    setRunState('');
  };

  const createConversation = async () => {
    if (!selectedId || creatingChat || busy) return;
    setCreatingChat(true); setError(''); setNotice('');
    try {
      const result = await api<{ task?: BotTask }>('/bots/' + encodeURIComponent(selectedId) + '/tasks', activeRole, {
        method: 'POST',
        body: JSON.stringify({ title: 'New conversation' }),
      });
      const createdTask = result.task;
      if (!createdTask?.taskId) throw new Error('OpenMausBot did not return a conversation reference.');
      setSelectedTaskId(createdTask.taskId);
      setMessages([]);
      setRunState('');
      setBots((current) => current.map((bot) => botIdOf(bot) === selectedId
        ? { ...bot, activeTaskId: createdTask.taskId, tasks: [createdTask, ...(bot.tasks ?? []).filter((task) => task.taskId !== createdTask.taskId)] }
        : bot));
      setNotice('New conversation created in the insurer workspace.');
      await loadMessages(createdTask.taskId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreatingChat(false);
    }
  };

  const selectConversation = async (taskId: string) => {
    if (!selectedId || !taskId || taskId === selectedTaskId || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/bots/${encodeURIComponent(selectedId)}/tasks/${encodeURIComponent(taskId)}/select`, activeRole, {
        method: 'POST', body: JSON.stringify({}),
      });
      setSelectedTaskId(taskId);
      setRunState('');
      await loadMessages(taskId);
      setBots((current) => current.map((bot) => botIdOf(bot) === selectedId ? { ...bot, activeTaskId: taskId } : bot));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const refreshConversation = async () => {
    if (!selectedId || busy) return;
    setBusy(true); setError('');
    try {
      if (selectedTaskId) {
        const waited = await api<{ result?: unknown }>(`/bots/${encodeURIComponent(selectedId)}/wait?task_id=${encodeURIComponent(selectedTaskId)}&timeout_seconds=15`, activeRole);
        const state = waited.result && typeof waited.result === 'object' ? waited.result as Record<string, unknown> : {};
        const currentState = String(state.state ?? state.status ?? 'running');
        setRunState(currentState);
        const labels: Record<string, string> = {
          completed: 'Bot task completed. Its latest messages have been refreshed.',
          'needs-input': 'The bot is waiting for a person. Continue in the insurer workspace.',
          'needs-user': 'The bot needs a person to provide input in the insurer workspace.',
          failed: 'The bot task failed. Check its run record before retrying.',
          stalled: 'The bot stopped responding. Check the insurer workspace before retrying.',
          'timed-out': 'The task is still running or waiting. It has not been assumed complete.',
          settled: 'The bot turn has settled. Review its latest response.',
          running: 'The task is still running.',
        };
        setNotice(labels[currentState] ?? `Task state: ${currentState}.`);
      }
      await loadMessages();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    const prompt = text.trim();
    if (!selectedId || !prompt || busy || !status?.tasks_enabled) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await api<{
        note?: string;
        redacted_field_count?: number;
        receipt?: { taskId?: string; queued?: boolean; messageId?: string };
      }>(`/bots/${encodeURIComponent(selectedId)}/messages`, activeRole, {
        method: 'POST',
        body: JSON.stringify({ text: prompt, start_run: true, ...(selectedTaskId ? { task_id: selectedTaskId } : {}) }),
      });
      setText('');
      const redacted = result.redacted_field_count ?? 0;
      const taskId = typeof result.receipt?.taskId === 'string' ? result.receipt.taskId : '';
      let summary = result.note ?? `Task sent to ${selected?.name ?? 'the selected bot'}.`;
      let taskState = 'unknown';
      if (redacted) summary += ` Masked ${redacted} identifier field(s) before dispatch.`;
      if (result.receipt?.queued) summary += ' It is queued behind the bot’s current task.';
      if (taskId) {
        try {
          const waited = await api<{ result?: unknown }>(`/bots/${encodeURIComponent(selectedId)}/wait?task_id=${encodeURIComponent(taskId)}&timeout_seconds=15`, activeRole);
          const state = waited.result && typeof waited.result === 'object' ? waited.result as Record<string, unknown> : {};
          taskState = String(state.state ?? state.status ?? (state.timedOut === true ? 'timed-out' : 'running'));
          setRunState(taskState);
          const labels: Record<string, string> = {
            completed: 'Bot task completed.',
            'needs-input': 'The bot needs a person to provide input or approve its next step in the insurer workspace.',
            'needs-user': 'The bot needs a person to provide input in the insurer workspace.',
            failed: 'The bot task failed. Check the insurer workspace for its detailed run record.',
            stalled: 'The bot stopped responding. Check the insurer workspace before retrying.',
            'timed-out': 'The task is still running or waiting. Its work has not been assumed complete.',
            running: 'The task is still running.',
            settled: 'The bot turn has settled. Review its latest response.',
          };
          summary += ` ${labels[taskState] ?? `Task state: ${taskState}.`}`;
        } catch {
          taskState = 'unknown';
          setRunState(taskState);
          summary += ' The task was dispatched, but its live status could not be refreshed. Open the insurer workspace to check it.';
        }
      } else {
        taskState = 'unknown';
        setRunState(taskState);
        summary += ' The bot did not return a task reference; check its live workspace for status.';
      }
      setNotice(summary);
      await loadMessages(taskId || selectedTaskId);
      const threadId = taskId || selectedTaskId;
      setBots((current) => current.map((bot) => botIdOf(bot) === selectedId ? {
        ...bot,
        busy: ['running', 'queued'].includes(taskState),
        activity: taskState,
        tasks: (bot.tasks ?? []).map((task) => task.taskId === threadId ? {
          ...task,
          busy: ['running', 'queued'].includes(taskState),
          activity: taskState,
          working: ['running', 'queued'].includes(taskState),
        } : task),
      } : bot));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const workspaceUrl = status?.workspace_url;
  return (
    <section className="omb-workspace" aria-label="ClaimTrace AI agents workspace" data-testid="openmausbot-workspace">
      <header className="omb-head">
        <div>
          <span className="ao-muted">CLAIMTRACE · AGENT WORKSPACE</span>
          <h1>AI Agents</h1>
          <p>Your insurer’s bot team, conversations, scheduled work and live computer workspace.</p>
        </div>
        <div className="omb-head-actions">
          <span className={status?.connected ? 'omb-state is-online' : 'omb-state'} data-testid="omb-connection-state">
            <span />{status?.connected ? 'Connected' : status?.configured ? 'Not reachable' : 'Not configured'}
          </span>
          <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void loadStatus()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
          {workspaceUrl && status?.connected && (
            <a className="ao-btn" href={workspaceUrl} target="_blank" rel="noopener noreferrer" data-testid="omb-open-workspace">
              Open live workspace <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </div>
      </header>

      {error && <p className="ao-alert" role="alert" data-testid="omb-error">{error}</p>}
      {notice && <p className="ao-note" role="status" data-testid="omb-notice">{notice}</p>}

      {!status?.configured ? (
        <section className="ao-card omb-setup" data-testid="omb-not-configured">
          <div className="omb-setup-icon"><Server size={22} aria-hidden="true" /></div>
          <div>
            <h2>Connect the insurer's OpenMausBot server</h2>
            <p>This screen does not simulate an agent runtime. It connects to the actual OpenMausBot MCP service on a separate, insurer-controlled worker.</p>
            <ol>
              <li>Deploy one OpenMausBot workspace for this insurer, with its own data volume, model connection and computer.</li>
              <li>Pair ClaimTrace as an MCP device with the permissions needed to list/create bots and start tasks.</li>
              <li>Set <code>CLAIMTRACE_OPENMAUSBOT_TENANT</code>, <code>CLAIMTRACE_OPENMAUSBOT_URL</code> and <code>CLAIMTRACE_OPENMAUSBOT_TOKEN</code> in this insurer's ClaimTrace server environment.</li>
              <li>Install the official <code>openmausbot</code> CLI on that same private worker, then refresh this page.</li>
            </ol>
            <p className="ao-muted">The pairing token is stored server-side. It is never returned to this page or placed in a browser URL.</p>
          </div>
        </section>
      ) : !status.connected ? (
        <section className="ao-card omb-setup" data-testid="omb-unreachable">
          <div className="omb-setup-icon"><Server size={22} aria-hidden="true" /></div>
          <div>
            <h2>OpenMausBot is configured but not connected</h2>
            <p>{status.error ?? 'The private agent runtime did not answer the MCP health check.'}</p>
            <p className="ao-muted">No simulated agents or browser actions are shown. Check the worker process, URL, paired token and outbound network path.</p>
          </div>
        </section>
      ) : (
        <>
          {!status.tasks_enabled && (
            <div className="omb-policy-lock" role="status" data-testid="omb-policy-lock">
              <ShieldCheck size={17} aria-hidden="true" />
              <p><strong>Agent execution is locked for this insurer.</strong> An administrator must approve the model provider, processing location and data-use path, then set the two task-approval server flags. Bot setup and ClaimTrace's deterministic claims processing remain available.</p>
            </div>
          )}
          <div className="omb-runtime-bar">
            <span><ShieldCheck size={16} aria-hidden="true" /> Separate insurer workspace</span>
            <span><Server size={15} aria-hidden="true" /> {status.workspace_host}</span>
            <span><Bot size={15} aria-hidden="true" /> {status.bots_count ?? bots.length} bots</span>
          </div>

          <div className="omb-layout">
            <aside className="omb-sidebar">
              <div className="omb-side-head">
                <h2>Your bots</h2>
                <button type="button" className="ao-btn ghost" onClick={() => setBuilding((v) => !v)}><Plus size={14} aria-hidden="true" /> New bot</button>
              </div>
              {building && (
                <form className="ao-card omb-builder" onSubmit={createBot}>
                  <h3>Build a bot</h3>
                  <label>Name<input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} required /></label>
                  <label>Role title<input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} maxLength={120} placeholder="Claims investigator" /></label>
                  <label>Instructions<textarea value={newDescription} onChange={(e) => setNewDescription(e.target.value)} rows={4} maxLength={4000} placeholder="Describe the bot's responsibilities and working style." /></label>
                  <div className="omb-model-builder">
                    <div>
                      <strong>Model provider</strong>
                      <p>Choose from the models already configured by this insurer in OpenMausBot.</p>
                    </div>
                    {availableModels.length === 0
                      ? <p className="ao-muted">No available model providers were reported. The bot will use the insurer workspace default. Add providers in OpenMausBot settings.</p>
                      : (
                        <>
                          <select aria-label="Model provider" value={newInstanceId} onChange={(e) => {
                            const chosen = availableModels.find((instance) => instance.instanceId === e.target.value);
                            setNewInstanceId(e.target.value);
                            setNewModel(chosen?.defaultModel ?? chosen?.models[0]?.id ?? '');
                            setNewEffort('');
                          }}>
                            <option value="">Use insurer workspace default</option>
                            {availableModels.map((instance) => <option key={instance.instanceId} value={instance.instanceId}>{instance.displayName}</option>)}
                          </select>
                          {selectedModelInstance && (
                            <>
                              <label>Model
                                <select aria-label="Model" value={newModel} onChange={(e) => setNewModel(e.target.value)}>
                                  {modelChoices.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
                                </select>
                              </label>
                              {((selectedModelChoice?.effortLevels ?? selectedModelInstance.effortLevels).length > 0) && (
                                <label>Reasoning effort
                                  <select aria-label="Reasoning effort" value={newEffort} onChange={(e) => setNewEffort(e.target.value)}>
                                    <option value="">Provider default</option>
                                    {(selectedModelChoice?.effortLevels ?? selectedModelInstance.effortLevels).map((effort) => <option key={effort} value={effort}>{effort}</option>)}
                                  </select>
                                </label>
                              )}
                            </>
                          )}
                        </>
                      )}
                  </div>
                  <div className="ao-actions">
                    <button type="submit" className="ao-btn" disabled={creating || !newName.trim()}>{creating ? 'Creating…' : 'Create bot'}</button>
                    <button type="button" className="ao-btn ghost" onClick={() => setBuilding(false)}>Cancel</button>
                  </div>
                </form>
              )}
              {bots.length === 0 ? <p className="ao-muted">No bots exist in this insurer workspace yet.</p> : (
                <ul className="omb-bot-list">
                  {bots.map((bot) => {
                    const id = botIdOf(bot);
                    return <li key={id}>
                      <button type="button" className="omb-bot-choice" aria-pressed={selectedId === id} onClick={() => selectBot(bot)}>
                        <span className="omb-bot-avatar"><Bot size={17} aria-hidden="true" /></span>
                        <span><strong>{bot.name ?? bot.title ?? 'Unnamed bot'}</strong><small>{bot.busy ? 'Working' : bot.activity ?? 'Ready'}</small></span>
                      </button>
                    </li>;
                  })}
                </ul>
              )}
              {selected && (
                <div className="omb-conversations" data-testid="omb-conversations">
                  <div className="omb-conversations-head">
                    <h3>Chats</h3>
                    <button type="button" className="omb-new-conversation" data-testid="omb-new-conversation" onClick={() => void createConversation()} disabled={creatingChat || busy || !status.tasks_enabled}>
                      <Plus size={13} aria-hidden="true" /> {creatingChat ? 'Creating…' : 'New chat'}
                    </button>
                  </div>
                  {(selected.tasks ?? []).length === 0 ? <p className="ao-muted">No conversations recorded yet.</p> : (
                    <ul>
                      {(selected.tasks ?? []).map((task) => (
                        <li key={task.taskId}>
                          <button type="button" className="omb-conversation-choice" aria-pressed={selectedTaskId === task.taskId}
                            onClick={() => void selectConversation(task.taskId)} disabled={busy}>
                            <span>{task.title ?? 'Untitled conversation'}</span>
                            <small>{task.busy || task.working ? 'Running' : task.active ? 'Active' : 'History'}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="omb-side-links">
                <p>Automation and computer setup</p>
                {workspaceUrl && <a href={workspaceUrl} target="_blank" rel="noopener noreferrer"><Workflow size={14} aria-hidden="true" /> Routines & scheduled work <ExternalLink size={12} aria-hidden="true" /></a>}
                {workspaceUrl && <a href={workspaceUrl} target="_blank" rel="noopener noreferrer"><Globe size={14} aria-hidden="true" /> Live browser & computer <ExternalLink size={12} aria-hidden="true" /></a>}
              </div>
            </aside>

            <main className="omb-chat">
              <div className="omb-chat-head">
                <div>
                  <h2>{selectedTask?.title ?? selected?.name ?? selected?.title ?? 'Select a bot'}</h2>
                  <p>{selected?.description ?? 'This conversation is managed by the insurer-owned OpenMausBot runtime.'}</p>
                  {runState && <span className="omb-run-state" data-testid="omb-run-state">Latest task: {runState}</span>}
                </div>
                <button type="button" className="ao-btn ghost" disabled={!selectedId || busy} onClick={() => void refreshConversation()}><RefreshCw size={13} aria-hidden="true" /> Refresh status</button>
              </div>
              <div className="omb-messages" data-testid="omb-messages" aria-live="polite">
                {!selectedId ? <p className="ao-muted">Create a bot or select one from the list.</p>
                  : messages.length === 0 ? <p className="ao-muted">No messages in this bot's conversation yet.</p>
                  : messages.map((message, i) => (
                    <article key={message.id ?? `${message.at ?? 'message'}-${i}`} className={messageRole(message) === 'you' ? 'omb-message is-you' : 'omb-message is-agent'}>
                      <span>{messageRole(message) === 'you' ? 'You' : (message.sender ?? selected?.name ?? 'Agent')}</span>
                      <p>{messageText(message)}</p>
                    </article>
                  ))}
              </div>
              <form className="omb-composer" onSubmit={send}>
                <label htmlFor="omb-message">Give this bot a task</label>
                <textarea id="omb-message" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} disabled={!status.tasks_enabled} placeholder={status.tasks_enabled ? 'Describe the work. The task starts only when you press Run.' : 'Agent execution is locked pending insurer model/data approval.'} />
                <div className="omb-compose-foot">
                  <span>Common ID, phone, email and bank-number patterns are masked before sending. Do not paste unnecessary personal data.</span>
                  <button type="submit" className="ao-btn" disabled={!selectedId || !text.trim() || busy || !status.tasks_enabled}><Send size={14} aria-hidden="true" />{busy ? 'Starting…' : 'Run task'}</button>
                </div>
              </form>
            </main>
          </div>

          <div className="omb-governance-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <p>ClaimTrace's claim rules, traffic lights, evidence records and insurer decisions do not depend on this runtime. OpenMausBot's computer, browser, connected-app grants and routines are governed in the insurer's own workspace. Do not give bots permission to pay, decline, send claimant messages or submit insurer forms. Keep all consequential steps under a named human's approval.</p>
          </div>
        </>
      )}
    </section>
  );
}

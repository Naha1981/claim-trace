import React from 'react';
import { Users, MessageSquare, Send, Loader2 } from 'lucide-react';
import { WORKFORCE_TEAM } from '../lib/agent/team';
import { buildRoomTurns, roomHistory, type RoomMessage } from '../lib/agent/groupRoom';
import { failedTurnText, fetchTeamIds, streamTeamChat } from '../lib/agent/teamChatApi';
import { replyProvenance } from '../lib/agent/provenance';
import { detectBrowserTask, type BrowserTaskIntent } from '../lib/agent/taskIntent';
import { runPortalFetch, type PortalFetchResult } from '../lib/agent/portalAgent';
import { planWebTask, runWebTask, sampleWebTaskResult, type WebTaskPlan, type WebTaskResult } from '../lib/agent/webTask';
import { memoryPayload } from '../lib/agent/botMemory';
import { CasePicker, effectiveCaseRef, useClaimsList } from './CasePicker';
import { recordTask, loadSkills, findSkill, saveSkill, markRun, deleteSkill, defaultSkillName, skillSteps, type SavedSkill } from '../lib/agent/savedSkills';
import { planFormFill, runFormFill, type FormFillPlan, type FormFillResult } from '../lib/agent/formTask';
import { safeErrorText } from '../lib/friendlyError';
import { detectPropertyLook, GOOGLE_NOTE, PROPERTY_LOOK_STEPS, type PropertyLookIntent } from '../lib/agent/propertyIntent';
import { PropertyResult, type PropertyData } from './PropertyLook';
import { addressApi } from './AddressReport';
import { useDataMode } from '../lib/uiSettings';

const CheckDot = () => <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 mt-1 mr-1 shrink-0" />;

/** Each bot's state in the current round, shown next to its name. */
export type BotProgress = 'waiting' | 'writing' | 'done' | 'failed';
export const PROGRESS_WORD: Record<BotProgress, string> = { waiting: 'Waiting', writing: 'Writing…', done: 'Done', failed: 'Failed' };
/** The room starts with two bots: two answers arrive quickly on a free server; add more if you need them. */
export const DEFAULT_ROOM_BOTS = [WORKFORCE_TEAM[0][0], WORKFORCE_TEAM[2][0]];
/** After the first bot, at most this many bots write at the same time (the server allows 3 drafts at once). */
const PARALLEL_AFTER_FIRST = 2;

async function apiReply(agentId: string, text: string, caseRef: string | undefined, history: RoomMessage[], onStart: (stub: boolean) => void, onDelta: (soFar: string) => void): Promise<{ text: string; provider?: string; model?: string }> {
  return streamTeamChat({ agent_id: agentId, text, synthetic_only: true, case_ref: caseRef, history: roomHistory(history), memory: memoryPayload(agentId) }, { onStart: (i) => onStart(i.stub), onDelta });
}

/** Run jobs with at most `limit` at a time, in order of start. */
async function inPool<T>(items: T[], limit: number, job: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; await job(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * One room, several bots, one manager question. The first bot's answer is shown as it is written;
 * the others then write at the same time (two at once), each seeing the first answer. Honestly labelled: an AI draft when the model ran, the server's
 * "Sample reply, no model run" only for its deliberate test stub, and the real reason
 * (signed out, provider error with its code, timeout) when no draft arrived. Never made-up text.
 */
export function BotGroupChat() {
  // F-31: on an insurer's own data the room works on real claims, so the copy says so; the check
  // box keeps its purpose (nothing personal typed into the question) in honest words.
  const insurer = useDataMode() === 'insurer';
  const confirmLine = insurer ? 'I have not typed names, ID numbers or bank details into the question.' : 'I am using fictional data only.';
  const [picked, setPicked] = React.useState<string[]>(DEFAULT_ROOM_BOTS);
  const [text, setText] = React.useState('');
  const [progress, setProgress] = React.useState<Array<{ name: string; state: BotProgress }>>([]);
  const [confirmed, setConfirmed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [messages, setMessages] = React.useState<RoomMessage[]>([]);
  const [task, setTask] = React.useState<null | { intent: BrowserTaskIntent; status: 'proposed' | 'running' | 'done' | 'failed'; result?: PortalFetchResult; error?: string; steps: string[] }>(null);
  const [webTask, setWebTask] = React.useState<null | { plan: WebTaskPlan; status: 'proposed' | 'running' | 'done' | 'failed'; result?: WebTaskResult; error?: string }>(null);
  const [formTask, setFormTask] = React.useState<null | { plan: FormFillPlan; status: 'proposed' | 'running' | 'filled' | 'submitting' | 'submitted' | 'failed'; result?: FormFillResult; error?: string; steps: string[] }>(null);
  const [lookTask, setLookTask] = React.useState<null | { intent: PropertyLookIntent; status: 'proposed' | 'running' | 'done' | 'failed'; checkId?: string; property?: PropertyData | null; error?: string }>(null);
  const [skills, setSkills] = React.useState<SavedSkill[]>(() => loadSkills());
  const [suggest, setSuggest] = React.useState<null | { question: string; agents: string[]; name: string }>(null);
  const [ranFrom, setRanFrom] = React.useState('');
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const teamIds = React.useRef<Record<string, string> | null>(null);
  const teamError = React.useRef<unknown>(null);
  const claims = useClaimsList();
  const [caseRef, setCaseRef] = React.useState('SYN-CLM-001');
  // Follow this organisation's own claims list: never keep a case it does not have.
  React.useEffect(() => { const ref = effectiveCaseRef(caseRef, claims); if (claims && ref && ref !== caseRef) setCaseRef(ref); }, [claims, caseRef]);

  React.useEffect(() => {
    fetchTeamIds()
      .then((m) => { teamIds.current = m; teamError.current = null; })
      .catch((e) => { teamIds.current = null; teamError.current = e; });
  }, []);

  const toggle = (name: string) =>
    setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));

  const send = (e: React.FormEvent) => { e.preventDefault(); return runRoom(picked, text, null); };

  const runSkill = (s: SavedSkill) => {
    markRun(s.id); setSkills(loadSkills());
    return runRoom(s.agents, s.question, s);
  };

  const runRoom = async (pickedNames: string[], questionText: string, fromSkill: SavedSkill | null) => {
    setError('');
    setRanFrom(fromSkill ? fromSkill.name : '');
    // "Go and look at this address": the property agent, proposed here and run only after Approve.
    const look = detectPropertyLook(questionText);
    if (look) {
      const at = new Date().toISOString();
      setMessages((m) => [...m, { author: 'manager', text: questionText, at, source: 'manager' },
        { author: 'agent', agentName: 'ClaimTrace Assistant', text: `I can send the property agent to look at ${look.address}. The steps are listed below; nothing runs until you tap Approve.${look.mentionsGoogle ? ` ${GOOGLE_NOTE}` : ''}`, at, source: 'rules', provider: 'ClaimTrace rules', model: 'property agent proposal' }]);
      setLookTask({ intent: look, status: 'proposed' });
      if (!fromSkill) setText('');
      return;
    }
    let turns;
    try {
      turns = buildRoomTurns(pickedNames, questionText);
    } catch (err) {
      setError(safeErrorText(err));
      return;
    }
    setBusy(true);
    const question = questionText;
    if (!fromSkill) {
      const repeat = recordTask(question, pickedNames);
      setSuggest(repeat && !findSkill(question, pickedNames) ? { question, agents: [...pickedNames], name: defaultSkillName(question) } : null);
    }
    const managerMsg: RoomMessage = { author: 'manager', text: question, at: new Date().toISOString(), source: 'manager' };
    // Room memory: each turn sees the earlier conversation and colleagues' answers from this round.
    const transcript: RoomMessage[] = [...messages, managerMsg];
    setMessages((m) => [...m, managerMsg]);
    if (!fromSkill) setText('');
    let formPlan: FormFillPlan | null = null;
    try { formPlan = planFormFill(question); } catch (err) {
      setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: err instanceof Error ? err.message.replace('FORM_FILL_REFUSED: ', 'I cannot do that: ') : String(err), at: new Date().toISOString(), source: 'sample' }]);
    }
    if (formPlan && !formTask && !task && !webTask) {
      setFormTask({ plan: formPlan, status: 'proposed', steps: [] });
      setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: 'I can fill that form with the sample values listed below. Approve and I fill it and show you a screenshot. I always stop before Submit; submitting needs its own separate approval and is refused for payment, login, banking or card forms.', at: new Date().toISOString(), source: 'sample' }]);
    }
    const webPlan = formPlan ? null : planWebTask(question);
    if (webPlan && !webTask && !task) {
      setWebTask({ plan: webPlan, status: 'proposed' });
      setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: 'I can do that as a read-only web task. Every step is listed below before anything runs; approve and watch me work. I only open and read public pages - I never log in, fill forms, send or buy anything.', at: new Date().toISOString(), source: 'sample' }]);
    }
    const intent = detectBrowserTask(question);
    if (intent && !task && !webPlan) {
      setTask({ intent, status: 'proposed', steps: [] });
      setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: 'I can do that as a browser task: ' + intent.summary + '. I sign in with the sample sign-in shown on the practice portal, fetch the data and screenshot each page as evidence. Approve below and watch me work.', at: new Date().toISOString(), source: 'sample' }]);
    }
    // The list may have failed at page load (for example before signing in): try once more before asking.
    if (!teamIds.current && turns.length) {
      try { teamIds.current = await fetchTeamIds(); teamError.current = null; } catch (e) { teamError.current = e; }
    }
    const caseForRound = effectiveCaseRef(caseRef, claims);
    setProgress(turns.map((t) => ({ name: t.agentName, state: 'waiting' as BotProgress })));
    const mark = (name: string, state: BotProgress) => setProgress((p) => p.map((x) => (x.name === name ? { ...x, state } : x)));
    const runTurn = async (turn: { agentName: string; question: string }, history: RoomMessage[], index: number): Promise<RoomMessage> => {
      const id = teamIds.current?.[turn.agentName];
      if (!id) {
        // The team list did not load (or this agent is not on it): say so, never sample text.
        const why = teamError.current ?? new Error(teamIds.current ? `${turn.agentName} is not on the team list.` : 'The team list did not load.');
        const msg: RoomMessage = { author: 'agent', agentName: turn.agentName, text: failedTurnText(why), at: new Date().toISOString(), source: 'error' };
        mark(turn.agentName, 'failed');
        setMessages((m) => [...m, msg]);
        return msg;
      }
      const turnKey = `${managerMsg.at}-${index}`;
      let shown = false;
      // The draft appears as it is written; the final, whole draft from the server replaces it when done.
      const show = (patch: Partial<RoomMessage>) => setMessages((m) => {
        const at = m.findIndex((x) => x.turnKey === turnKey);
        if (at < 0) return [...m, { author: 'agent', agentName: turn.agentName, text: '', at: new Date().toISOString(), source: 'writing', turnKey, ...patch }];
        const copy = m.slice(); copy[at] = { ...copy[at], ...patch }; return copy;
      });
      let msg: RoomMessage;
      try {
        const reply = await apiReply(id, turn.question, caseForRound, history,
          (stub) => { mark(turn.agentName, 'writing'); show({ stub }); shown = true; },
          (soFar) => { if (!shown) { mark(turn.agentName, 'writing'); shown = true; } show({ text: soFar }); });
        const kind = replyProvenance({ provider: reply.provider, model: reply.model }).kind;
        msg = { author: 'agent', agentName: turn.agentName, text: reply.text, at: new Date().toISOString(), source: kind === 'ai' ? 'api' : kind === 'rules' ? 'rules' : 'sample', provider: reply.provider, model: reply.model, turnKey };
        mark(turn.agentName, 'done');
      } catch (err) {
        // Never swap in a made-up reply when the AI call fails: the partial text is dropped and the reason shown.
        msg = { author: 'agent', agentName: turn.agentName, text: failedTurnText(err), at: new Date().toISOString(), source: 'error', turnKey };
        mark(turn.agentName, 'failed');
      }
      setMessages((m) => { const at = m.findIndex((x) => x.turnKey === turnKey); if (at < 0) return [...m, msg]; const copy = m.slice(); copy[at] = msg; return copy; });
      return msg;
    };
    // Room memory: the first bot sees the earlier conversation; the others also see the first bot's answer.
    if (turns.length) {
      const first = await runTurn(turns[0], transcript.filter((x) => x !== managerMsg), 0);
      transcript.push(first);
      const afterFirst = transcript.filter((x) => x !== managerMsg);
      await inPool(turns.slice(1).map((t, i) => ({ t, i: i + 1 })), PARALLEL_AFTER_FIRST, async ({ t, i }) => { transcript.push(await runTurn(t, afterFirst, i)); });
    }
    setBusy(false);
  };

  const chip = (on: boolean) =>
    `px-3 py-2 rounded-full text-xs font-semibold border ${on ? 'bg-emerald-800 border-emerald-600 text-white' : 'bg-slate-800 border-slate-600 text-slate-300'}`;

  return (
    <section className="rounded-xl border border-emerald-800 bg-slate-900 p-5 mb-6 text-slate-100" aria-label="Group room">
      <header>
        <p className="text-sm text-emerald-300 font-semibold">GROUP ROOM</p>
        <h2 className="text-2xl font-bold mt-1 flex items-center gap-2"><Users size={22} /> One question, several bots answer</h2>
        <p className="text-slate-300 mt-1">Pick the specialists and ask once. The first answer appears as it is written; the others follow. Two bots are picked to start, so answers come quickly. AI drafts for human review; no bot decides a claim.</p>
      </header>
      <CasePicker value={caseRef} onChange={setCaseRef} claims={claims} />
      {claims && claims.length > 0 && <p className="text-xs text-slate-400 mt-2">The room answers about {caseRef} only. Its fields come from this workspace's own claims queue.</p>}

      <div role="group" className="flex flex-wrap gap-2 mt-4" aria-label="Pick the specialists">
        {WORKFORCE_TEAM.map(([name]) => (
          <button key={name} className={chip(picked.includes(name))} disabled={busy} onClick={() => toggle(name)}>
            {name}
          </button>
        ))}
      </div>

      <form onSubmit={send} className="mt-4">
        <label className="block">
          {insurer ? 'Your question to the room' : 'Your fictional question to the room'}
          <textarea aria-label={insurer ? 'Your question to the room' : 'Your fictional question to the room'} className="block w-full rounded bg-slate-800 p-3 mt-2" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <label className="block mt-3 text-sm">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> {confirmLine}
        </label>
        <button className="bg-emerald-700 hover:bg-emerald-600 rounded px-6 py-3 mt-3 font-bold flex items-center gap-2 disabled:opacity-40" disabled={busy || !confirmed || !picked.length || text.trim().length < 3}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
          {busy ? 'Bots answering...' : 'Send to the room'}
        </button>
        {error && <p role="alert" className="text-amber-200 mt-3">{error}</p>}
      </form>

      {progress.length > 0 && (
        <ol className="flex flex-wrap gap-2 mt-4" aria-label="Bot progress" data-testid="bot-progress">
          {progress.map((p) => (
            <li key={p.name} data-testid="bot-progress-item" data-state={p.state} className={`rounded-full border px-3 py-1 text-xs flex items-center gap-1 ${p.state === 'failed' ? 'border-amber-400 text-amber-200' : p.state === 'done' ? 'border-emerald-500 text-emerald-200' : 'border-slate-600 text-slate-300'}`}>
              {p.state === 'writing' && <Loader2 size={12} className="animate-spin" />}
              <span>{p.name}: {PROGRESS_WORD[p.state]}</span>
            </li>
          ))}
        </ol>
      )}

      {suggest && (
        <div className="rounded-lg border border-emerald-500 bg-emerald-950 p-4 mt-5" aria-label="Save as skill" data-testid="skill-suggestion">
          <p className="font-semibold">You asked this twice. Save it as a reusable skill?</p>
          <label className="block text-sm mt-2">Skill name
            <input aria-label="Skill name" className="block w-full rounded bg-slate-800 p-2 mt-1" value={suggest.name} maxLength={60} onChange={(e) => setSuggest({ ...suggest, name: e.target.value })} />
          </label>
          <p className="text-xs text-slate-300 mt-3">Exact steps it will replay:</p>
          <ol className="text-sm mt-1 list-decimal pl-5">{skillSteps(suggest).map((st, i) => <li key={i}>{st.replace(/^\d+\. /, '')}</li>)}</ol>
          <div className="flex gap-2 mt-3">
            <button type="button" className="bg-emerald-700 hover:bg-emerald-600 rounded px-5 py-2 font-bold" disabled={!suggest.name.trim()} onClick={() => { saveSkill(suggest.name, suggest.question, suggest.agents); setSkills(loadSkills()); setSuggest(null); }}>Save as skill</button>
            <button type="button" className="bg-slate-700 rounded px-4 py-2" onClick={() => setSuggest(null)}>Not now</button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-700 bg-slate-950 p-4 mt-5" aria-label="Saved skills" data-testid="saved-skills">
        <p className="font-semibold">Saved skills</p>
        {skills.length === 0 && <p className="text-sm text-slate-300 mt-1">None yet. Ask the same question twice and ClaimTrace offers to save it.</p>}
        {skills.map((s) => (
          <div key={s.id} className="mt-3 border-t border-slate-700 pt-3" data-testid="saved-skill">
            <p className="font-semibold">{s.name} <span className="text-xs text-slate-400">· run {s.runs} time{s.runs === 1 ? '' : 's'}</span></p>
            <ol className="text-xs text-slate-300 mt-1 list-decimal pl-5">{skillSteps(s).map((st, i) => <li key={i}>{st.replace(/^\d+\. /, '')}</li>)}</ol>
            <div className="flex gap-2 mt-2">
              <button type="button" className="bg-emerald-700 hover:bg-emerald-600 rounded px-4 py-2 text-sm font-bold disabled:opacity-40" disabled={busy || !confirmed} onClick={() => runSkill(s)}>Run skill: {s.name}</button>
              <button type="button" className="bg-slate-700 rounded px-3 py-2 text-sm" onClick={() => { deleteSkill(s.id); setSkills(loadSkills()); }}>Delete</button>
            </div>
          </div>
        ))}
        {skills.length > 0 && !confirmed && <p className="text-xs text-amber-200 mt-2">Tick "{confirmLine}" above to run a skill.</p>}
        {ranFrom && <p role="status" className="text-sm text-emerald-300 mt-2">Ran from saved skill: {ranFrom}. Same steps, replies below.</p>}
      </div>

      {formTask && (
        <div className="rounded-lg border border-emerald-700 bg-emerald-950 p-4 mt-5" aria-label="Form fill proposal">
          <p className="font-semibold">Form fill: {formTask.plan.formName}</p>
          <p className="text-xs text-slate-300 mt-1">Proposed sample values. The agent fills only after Approve, and always stops before Submit.</p>
          <table className="w-full text-xs mt-3 bg-slate-900 rounded border border-slate-600">
            <thead><tr><th className="text-left p-2 border-b border-slate-600 text-slate-300">Field</th><th className="text-left p-2 border-b border-slate-600 text-slate-300">Value the agent will type</th></tr></thead>
            <tbody>{formTask.plan.fields.map((f, i) => <tr key={i}><td className="p-2 border-b border-slate-700">{f.label}</td><td className="p-2 border-b border-slate-700">{f.value}</td></tr>)}</tbody>
          </table>
          {formTask.status === 'proposed' && (
            <div className="flex flex-wrap gap-2 mt-3">
              <button className="bg-emerald-700 hover:bg-emerald-600 rounded px-5 py-2 font-bold" onClick={async () => {
                if (!frameRef.current) return;
                setFormTask((t) => t && { ...t, status: 'running', steps: [] });
                try {
                  const r = await runFormFill({ plan: formTask.plan, iframe: frameRef.current, width: 760, onStep: (st) => setFormTask((t) => t && { ...t, steps: [...t.steps, st] }) });
                  setFormTask((t) => t && { ...t, status: 'filled', result: r });
                  setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: 'Filled ' + r.filled + ' fields with the approved sample values and stopped before Submit. Screenshot sealed with SHA-256 below.', at: new Date().toISOString(), source: 'sample' }]);
                } catch (err) {
                  setFormTask((t) => t && { ...t, status: 'failed', error: safeErrorText(err) });
                }
              }}>Approve fill</button>
              <button className="bg-slate-700 rounded px-4 py-2" onClick={() => setFormTask(null)}>Decline</button>
            </div>
          )}
          {formTask.status === 'running' && (
            <ul className="text-xs space-y-1 mt-3">
              {formTask.steps.map((st, i) => <li key={i} className="flex items-start gap-1"><CheckDot />{st}</li>)}
              <li className="flex items-center gap-1"><Loader2 size={12} className="animate-spin" />Working...</li>
            </ul>
          )}
          {formTask.status === 'failed' && <p role="alert" className="text-amber-200 text-sm mt-3">Run stopped: {formTask.error}. Nothing was submitted or sent.</p>}
          {(formTask.status === 'filled' || formTask.status === 'submitting' || formTask.status === 'submitted') && formTask.result && (
            <div className="mt-3 space-y-3">
              <div className="rounded border border-slate-600 p-2 bg-slate-900">
                <img src={formTask.result.pngDataUrl} alt="Agent screenshot of the filled form" className="w-full rounded border border-slate-700" />
                <p className="text-xs break-all mt-1 font-mono text-slate-300">SHA-256 {formTask.result.sha256}</p>
              </div>
              {formTask.status === 'filled' && (
                <div className="rounded border border-amber-600 p-3">
                  <p className="text-xs text-amber-200 font-semibold">Stopped before Submit, as designed.</p>
                  <p className="text-xs text-slate-300 mt-1">Submitting is a separate explicit approval. It stays refused for payment, login, banking and card forms. This sample call-back form is the one harmless case where a separate approval is allowed.</p>
                  <button className="mt-2 bg-amber-700 hover:bg-amber-600 rounded px-4 py-2 text-sm font-bold" onClick={() => {
                    const frame = frameRef.current;
                    const d = frame?.contentDocument;
                    const btn = d?.querySelector('[data-agent="cb-submit"]') as HTMLElement | null;
                    if (!btn) return;
                    setFormTask((t) => t && { ...t, status: 'submitting' });
                    btn.click();
                    setTimeout(async () => {
                      try {
                        const cap = await import('../lib/agent/portalAgent').then((m) => m.captureDocument(d!, 760));
                        const sha = await import('../lib/agent/portalAgent').then((m) => m.sha256Hex(cap.bytes));
                        setFormTask((t) => t && { ...t, status: 'submitted', result: t.result && { ...t.result, pngDataUrl: cap.pngDataUrl, sha256: sha } });
                        setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: 'Submitted the sample call-back form after your separate approval. Confirmation screenshot sealed below. (The sample form sends nothing anywhere.)', at: new Date().toISOString(), source: 'sample' }]);
                      } catch { setFormTask((t) => t && { ...t, status: 'submitted' }); }
                    }, 600);
                  }}>Approve submit (sample form only)</button>
                </div>
              )}
              {formTask.status === 'submitting' && <p className="text-xs flex items-center gap-1"><Loader2 size={12} className="animate-spin" />Submitting the approved sample form...</p>}
              {formTask.status === 'submitted' && <p className="text-xs text-emerald-300">Sample form submitted after separate approval. Nothing was really sent anywhere.</p>}
              <p className="text-xs text-slate-400">Originals live only in this tab. Nothing sealed, no claim state changed.</p>
            </div>
          )}
        </div>
      )}
      {webTask && (
        <div className="rounded-lg border border-emerald-700 bg-emerald-950 p-4 mt-5" aria-label="Web task proposal">
          <p className="font-semibold">Read-only web task: {webTask.plan.goal}</p>
          <p className="text-xs text-slate-300 mt-1">Proposed from your chat message. Public pages only; nothing is logged in, filled, sent or bought.</p>
          <ol className="text-xs space-y-1 mt-3 list-decimal ml-5">
            {webTask.plan.steps.map((st, i) => <li key={i}>{st.detail}</li>)}
          </ol>
          {webTask.plan.blockedNote && <p className="text-xs text-amber-200 mt-2">{webTask.plan.blockedNote}</p>}
          {webTask.status === 'proposed' && (
            <div className="flex flex-wrap gap-2 mt-3">
              <button className="bg-emerald-700 hover:bg-emerald-600 rounded px-5 py-2 font-bold" onClick={async () => {
                setWebTask((t) => t && { ...t, status: 'running' });
                try {
                  const r = await runWebTask(webTask.plan);
                  setWebTask((t) => t && { ...t, status: 'done', result: r });
                  setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: 'Done. Read ' + r.finalUrl + ' ("' + r.title + '"). Excerpt and SHA-256 fingerprint below.', at: new Date().toISOString(), source: 'sample' }]);
                } catch (err) {
                  const reason = err instanceof Error ? err.message : String(err);
                  if (reason === 'PAGE_NOT_BROWSER_READABLE' || reason === 'PAGE_TIMEOUT') {
                    const r = await sampleWebTaskResult(webTask.plan);
                    setWebTask((t) => t && { ...t, status: 'done', result: r });
                    setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: 'This host could not read that page live from the browser. Showing the labelled sample evidence shape below; nothing was fetched.', at: new Date().toISOString(), source: 'sample' }]);
                  } else {
                    setWebTask((t) => t && { ...t, status: 'failed', error: safeErrorText(err) });
                  }
                }
              }}>Approve run</button>
              <button className="bg-slate-700 rounded px-4 py-2" onClick={() => setWebTask(null)}>Decline</button>
            </div>
          )}
          {webTask.status === 'running' && (
            <p className="text-xs mt-3 flex items-center gap-1"><Loader2 size={12} className="animate-spin" />Reading the page...</p>
          )}
          {webTask.status === 'failed' && <p role="alert" className="text-amber-200 text-sm mt-3">Run stopped: {webTask.error}. Nothing was sealed or sent.</p>}
          {webTask.status === 'done' && webTask.result && (
            <div className="mt-3 rounded border border-slate-600 p-3 bg-slate-900 space-y-2">
              {webTask.result.sample && <p className="text-xs text-amber-200 font-semibold">Sample evidence - SYNTHETIC / FICTIONAL TEST DATA, no live fetch happened.</p>}
              <p className="text-sm font-semibold break-all">{webTask.result.title}</p>
              <p className="text-xs text-slate-300 break-all">{webTask.result.finalUrl} · read {new Date(webTask.result.fetchedAt).toLocaleString()}</p>
              <p className="text-xs whitespace-pre-wrap">{webTask.result.excerpt}</p>
              <p className="text-xs break-all font-mono text-slate-300">SHA-256 {webTask.result.sha256}</p>
              <p className="text-xs text-slate-400">Read-only run. Nothing sealed, no claim state changed, nothing sent anywhere.</p>
            </div>
          )}
        </div>
      )}
      {lookTask && (
        <div className="rounded-lg border border-emerald-700 bg-emerald-950 p-4 mt-5" aria-label="Property look proposal" data-testid="property-look-proposal">
          <p className="font-semibold">Property agent: {lookTask.intent.summary}</p>
          <ol className="text-xs space-y-1 mt-2 list-decimal pl-5">{PROPERTY_LOOK_STEPS().map((st, i) => <li key={i}>{st}</li>)}</ol>
          <p className="text-xs text-slate-300 mt-2">Approved sites only (the open map). Read only: it never signs in, edits or submits anything. {lookTask.intent.claimRef ? `Saved on claim ${lookTask.intent.claimRef}.` : 'Saved as an address check with no claim reference.'}</p>
          {lookTask.status === 'proposed' && (
            <div className="flex flex-wrap gap-2 mt-3">
              <button className="bg-emerald-700 hover:bg-emerald-600 rounded px-5 py-2 font-bold" data-testid="property-look-approve" onClick={async () => {
                const intent = lookTask.intent;
                setLookTask((t) => t && { ...t, status: 'running' });
                try {
                  const c = await addressApi<{ check_id: string; property: PropertyData | null }>('/api/v1/address-checks', { method: 'POST', body: JSON.stringify({ address: intent.address, claim_ref: intent.claimRef, look: true }) });
                  setLookTask((t) => t && { ...t, status: 'done', checkId: c.check_id, property: c.property });
                } catch (err) {
                  setLookTask((t) => t && { ...t, status: 'failed', error: safeErrorText(err) });
                }
              }}>Approve</button>
              <button className="bg-slate-700 rounded px-4 py-2" onClick={() => setLookTask(null)}>Decline</button>
            </div>
          )}
          {lookTask.status === 'running' && <p className="flex items-center gap-2 text-sm mt-3" role="status"><Loader2 size={14} className="animate-spin" />The agent is looking at the map. This can take up to a minute.</p>}
          {lookTask.status === 'failed' && <p role="alert" className="text-amber-200 text-sm mt-3">The look did not run: {lookTask.error}</p>}
          {lookTask.status === 'done' && (
            <div className="mt-3 rounded-lg bg-white ns-light-surface p-3 space-y-2">
              {lookTask.property ? <PropertyResult property={lookTask.property} compact /> : <p className="text-sm">The address check ran, but no look was recorded.</p>}
              {lookTask.checkId && <a className="inline-block text-sm font-semibold text-blue-700 underline" href={`/address-verification?check=${encodeURIComponent(lookTask.checkId)}`}>Open the full result and record what you see</a>}
            </div>
          )}
        </div>
      )}
      {task && (
        <div className="rounded-lg border border-emerald-700 bg-emerald-950 p-4 mt-5" aria-label="Browser task proposal">
          <p className="font-semibold">Browser task: {task.intent.summary}</p>
          <p className="text-xs text-slate-300 mt-1">Proposed from your chat message. Sample portal only; sign-in used once, never stored.</p>
          {task.status === 'proposed' && (
            <div className="flex flex-wrap gap-2 mt-3">
              <button className="bg-emerald-700 hover:bg-emerald-600 rounded px-5 py-2 font-bold" onClick={async () => {
                if (!frameRef.current) return;
                setTask((t) => t && { ...t, status: 'running', steps: [] });
                try {
                  const r = await runPortalFetch({ portalId: task.intent.portalId, scopeIds: task.intent.scopeIds, username: 'agent@practice.example', password: 'Practice!234', iframe: frameRef.current, width: 760, cb: { onStep: (st) => setTask((t) => t && { ...t, steps: [...t.steps, st] }) } });
                  setTask((t) => t && { ...t, status: 'done', result: r });
                  setMessages((m) => [...m, { author: 'agent', agentName: 'ClaimTrace assistant', text: 'Done. Fetched ' + r.tables.map((x) => x.label + ' (' + x.rows.length + ' rows)').join(' and ') + '. Each page screenshot is sealed with its SHA-256 below. Run fingerprint: ' + r.runDigest.slice(0, 16) + '...', at: new Date().toISOString(), source: 'sample' }]);
                } catch (err) {
                  setTask((t) => t && { ...t, status: 'failed', error: safeErrorText(err) });
                }
              }}>Approve run</button>
              <button className="bg-slate-700 rounded px-4 py-2" onClick={() => setTask(null)}>Decline</button>
            </div>
          )}
          {task.status === 'running' && (
            <ul className="text-xs space-y-1 mt-3">
              {task.steps.map((st, i) => <li key={i} className="flex items-start gap-1"><CheckDot />{st}</li>)}
              <li className="flex items-center gap-1"><Loader2 size={12} className="animate-spin" />Working...</li>
            </ul>
          )}
          {task.status === 'failed' && <p role="alert" className="text-amber-200 text-sm mt-3">Run stopped: {task.error}. Nothing was sealed or sent.</p>}
          {task.status === 'done' && task.result && (
            <div className="mt-3 space-y-3">
              {task.result.tables.map((t) => (
                <div key={t.scope} className="overflow-x-auto rounded border border-slate-600">
                  <table className="w-full text-xs bg-slate-900">
                    <thead><tr>{t.columns.map((c, i) => <th key={i} className="text-left p-2 border-b border-slate-600 text-slate-300 whitespace-nowrap">{c}</th>)}</tr></thead>
                    <tbody>{t.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`p-2 border-b border-slate-700 ${/^[-−]?R[\s\u00A0]?\d/.test(c) ? 'text-right whitespace-nowrap tabular-nums font-semibold' : ''}`}>{c}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              ))}
              {task.result.captures.map((c) => (
                <div key={c.scope} className="rounded border border-slate-600 p-2 bg-slate-900">
                  <img src={c.pngDataUrl} alt={'Agent screenshot of ' + c.scope} className="w-full rounded border border-slate-700" />
                  <p className="text-xs break-all mt-1 font-mono text-slate-300">SHA-256 {c.sha256}</p>
                  <a className="inline-block mt-1 bg-emerald-800 rounded px-3 py-1 text-xs font-semibold" href={c.pngDataUrl} download={c.filename}>Download original</a>
                </div>
              ))}
              <p className="text-xs text-slate-400">Originals live only in this tab. Nothing sealed, no claim state changed.</p>
            </div>
          )}
        </div>
      )}
      <iframe ref={frameRef} title="Agent browser for chat task" className="hidden" />

      {messages.length > 0 && (
        <div className="space-y-3 mt-5" aria-live="polite">
          {messages.map((m, i) => (
            <article key={i} className={`rounded border p-4 ${m.author === 'manager' ? 'border-emerald-700 bg-emerald-950' : 'border-slate-700 bg-slate-800'}`}>
              <p className="font-semibold text-sm flex items-center gap-2">
                <MessageSquare size={14} />
                {m.author === 'manager' ? 'You, to the room' : m.agentName}
              </p>
              <p className="mt-2 text-sm whitespace-pre-wrap">{m.text || (m.source === 'writing' ? 'Writing…' : '')}</p>
              {m.source === 'writing' && <p data-testid="reply-writing" className="text-xs mt-2 text-slate-400 flex items-center gap-1"><Loader2 size={12} className="animate-spin" />{m.stub ? 'Sample reply, no model run' : 'AI draft for human review'} · still being written</p>}
              {m.source === 'error' && <p role="alert" data-testid="reply-error" className="text-xs mt-2 text-amber-200">No model answer. Nothing was decided.</p>}
              {m.source !== 'manager' && m.source !== 'error' && m.source !== 'writing' && (() => { const pv = replyProvenance(m); return <p data-testid="reply-provenance" data-kind={pv.kind} className={`text-xs mt-2 ${pv.kind === 'ai' ? 'text-slate-400' : 'text-amber-200'}`}>{pv.label} · no tools used</p>; })()}
            </article>
          ))}
        </div>
      )}

      <p className="text-xs text-slate-400 mt-5">This room runs inside ClaimTrace on the selected case. There is no separate chat app.</p>

      <p className="text-xs text-slate-400 mt-3">Prefer one bot? <a className="text-emerald-300 underline" href="#agent-chat">Chat 1:1 with a specialist</a> below. The room resets on reload; nothing is sealed or sent to another person.</p>
    </section>
  );
}

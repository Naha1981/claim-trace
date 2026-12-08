import {PublicMapPreview} from './PublicMapPreview';
import {GovernanceReadiness} from './GovernanceReadiness';
import {VoiceCommandPanel} from './VoiceCommandPanel';
import {WorkforceIntroduction} from './WorkforceIntroduction';
import{TelecomRiskPanel}from'./TelecomRiskPanel';
import React from 'react';
import {FileText, Mail, Globe, MapPin, Smartphone, Command, ChevronLeft, MessageCircle, ArrowRight, X} from 'lucide-react';
import { InfoNote } from './Note';
import{HostedExecutionPanel}from'./HostedExecutionPanel';
import{FetchDataPanel}from'./FetchDataPanel';
import { AgentChatHub } from './AgentChatHub';
import{ResearchPanel}from'./ResearchPanel';
import { WorkforceView } from './WorkforceView';
import { SynthMessagesPanel } from './SynthMessagesPanel';

type TaskId = 'docs' | 'messages' | 'browser' | 'maps' | 'telecom' | 'voice' | 'chat' | 'fetch' | 'research';

/** Plain-words router for the big "What should we check?" box. Opens a tool only; nothing runs or sends. */
export function routeTask(text: string): TaskId {
  const t = text.toLowerCase();
  if (/address|map|street|house|erf/.test(t)) return 'maps';
  if (/\bsim\b|rica|phone|cell|telecom/.test(t)) return 'telecom';
  if (/pdf|file|document|excel|spreadsheet|upload|read/.test(t)) return 'docs';
  if (/portal|fetch|screenshot|log ?in/.test(t)) return 'fetch';
  if (/research|public|news|source|search|look up/.test(t)) return 'research';
  if (/message|inbox|whatsapp|email|sms/.test(t)) return 'messages';
  if (/browser|website|web page/.test(t)) return 'browser';
  if (/command|open|go to/.test(t)) return 'voice';
  return 'chat';
}

const SUGGESTIONS = ['Check the address on SYN-CLM-003', 'Read the sample claim PDF', 'Look for a recent SIM swap', 'Who else used this certifier?'];

/** New task. Tools open in a side drawer; the Documents tool renders the existing WorkforceView unchanged (PDF/Excel flows untouched). */
export function WorkforceTabs({ onRecorded, activeRole, initialTab, focused }: { onRecorded: () => void; activeRole: string; initialTab?: 'docs' | 'messages' | 'browser' | 'maps' | 'telecom' | 'voice' | 'chat' | 'fetch' | 'research'; focused?: boolean }) {
  const [tab, setTab] = React.useState<'docs' | 'messages' | 'browser' | 'maps' | 'telecom' | 'voice' | 'home' | 'chat' | 'fetch' | 'research'>(()=>initialTab?initialTab:location.hash==='#agent-chat'?'chat':location.hash==='#workforce-tools'?'docs':location.hash==='#commands'?'voice':'home');
  React.useEffect(()=>{const change=()=>{if(location.hash==='#agent-chat')setTab('chat');if(location.hash==='#workforce-tools')setTab('docs');if(location.hash==='#commands')setTab('voice')};window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change)},[]);
  React.useLayoutEffect(()=>{document.querySelectorAll('[data-anchor-stub]').forEach(e=>e.remove())},[tab]);
  const tasks = [
    ['fetch','Fetch portal data','Signs in, fetches, takes screenshots',Globe],
    ['research','Research a question','Cited public sources, draft brief',FileText],
    ['docs','Read a file','Built-in fictional files',FileText],
    ['chat','Ask the team','Group room and 12 specialists',MessageCircle],
    ['maps','Check an address','Public maps and street photos',MapPin],
    ['messages','Review messages','Named reviewer inbox',Mail],
    ['browser','Run a browser task','Named reviewer tool',Globe],
    ['telecom','Check a SIM','Sample SIM and RICA signals',Smartphone],
    ['voice','Open a tool','Speak or type a command',Command],
  ] as const;
  const [ask,setAsk]=React.useState(''),[note,setNote]=React.useState('');
  const closeRef=React.useRef<HTMLButtonElement|null>(null);
  const open = tab !== 'home' && !focused;
  const current = tasks.find(([id])=>id===tab);
  const close = React.useCallback(()=>{setTab('home');if(location.hash)history.replaceState(history.state,'',location.pathname+location.search);},[]);
  React.useEffect(()=>{if(!open)return;closeRef.current?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close();};document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);},[open,close]);
  const start=(e:React.FormEvent)=>{e.preventDefault();if(!ask.trim())return;const id=routeTask(ask);const t=tasks.find(([x])=>x===id);setNote(`Opened “${t?.[1]}”. Nothing runs until you approve.`);setTab(id);};
  const tool = tab === 'research' ? <ResearchPanel/> : tab === 'fetch' ? <FetchDataPanel/> : tab === 'chat'? <AgentChatHub/> : tab === 'maps'?<PublicMapPreview embedded/>:tab === 'voice' ? <VoiceCommandPanel/> : tab === 'telecom' ? <TelecomRiskPanel activeRole={activeRole}/> : tab === 'browser' ? activeRole==='finance_cfo'?<p className="p-5">Browser actions are off in the CFO sample view.</p>:<HostedExecutionPanel key="browser"/> : tab === 'docs' ? <div id="workforce-tools"><WorkforceView onRecorded={onRecorded} /></div> : tab === 'messages' ? <div>{activeRole==='finance_cfo'?<p role="note" className="p-5 rounded border">Messages are off in the CFO sample view. The reviewer inbox belongs to a named owner account; the role selector is a sample filter, not a sign-in.</p>:<SynthMessagesPanel />}</div> : null;
  if (focused) return <div className="visual-workspace">{tool}</div>;
  return <div className="visual-workspace ct-newtask">
    {/* While a tool is open in the drawer, the page behind it is inert and its preview panels unmount. */}
    <div className="ct-newtask-page" inert={open} aria-hidden={open || undefined}>
    <section className="ct-ask" aria-label="Choose a task">
      <h2>What should we check?</h2>
      <form onSubmit={start} className="ct-ask-form">
        <label htmlFor="ct-ask-input" className="sr-only">Describe the task</label>
        <input id="ct-ask-input" value={ask} maxLength={300} onChange={e=>setAsk(e.target.value)} placeholder="Describe what to check" autoComplete="off"/>
        <button type="submit" className="ct-btn ct-btn-primary" disabled={!ask.trim()}>Start <ArrowRight size={16} aria-hidden="true"/></button>
      </form>
      <div className="ct-ask-chips" aria-label="Suggestions">{SUGGESTIONS.map(x=><button key={x} type="button" className="ct-ask-chip" onClick={()=>setAsk(x)}>{x}</button>)}</div>
      {note&&<p role="status" className="ct-sub">{note}</p>}
    </section>
    <ul className="ao-card-grid ct-task-grid">{tasks.map(([id,title,hint,Icon])=><li key={id}><button type="button" className="ao-agent-card ct-task-card" onClick={()=>{setNote('');setTab(id);}}><span className="ct-task-icon"><Icon size={20} strokeWidth={1.8} aria-hidden="true"/></span><strong>{title}</strong><p>{hint}</p><span className="ao-approve">You approve</span></button></li>)}</ul>
    {!open && <div className="ct-newtask-foot"><a href="/review">Try the guided sample</a><span className="ct-inline-note">How it works<InfoNote title="How it works & safeguards"><WorkforceIntroduction/><GovernanceReadiness/></InfoNote></span></div>}
    </div>
    {open && <div className="ct-drawer-backdrop" onClick={close} aria-hidden="true"/>}
    {open && <aside role="dialog" aria-modal="true" aria-label={current?.[1] ?? 'Task'} className="ct-task-drawer">
      <header className="ct-drawer-head">
        <button ref={closeRef} type="button" className="ct-drawer-back" onClick={close}><ChevronLeft size={18} aria-hidden="true"/> All tasks</button>
        <label className="ct-drawer-switch"><span className="sr-only">Switch task</span><select aria-label="Switch task" value={tab} onChange={e=>setTab(e.target.value as TaskId)}>{tasks.map(([id,title])=><option key={id} value={id}>{title}</option>)}</select></label>
        <button type="button" className="ct-drawer-x" aria-label="Close" onClick={close}><X size={18} aria-hidden="true"/></button>
      </header>
      <div className="ct-drawer-body">{tool}</div>
    </aside>}
  </div>;
}

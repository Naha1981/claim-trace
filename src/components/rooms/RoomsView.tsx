// Investigation rooms (/rooms, /rooms/:id): people and AI agents in one live
// channel. Messages stream from /api/rooms/:id/stream (SSE). Bots answer
// @mentions with short sample replies. Nobody and nothing here decides a claim.
import React from 'react';
import { Check, FileUp, Paperclip, Search, Send } from 'lucide-react';
import { authHeader, storedAuth } from '../../lib/auth/clientAuth';
import { friendlyMessage, safeErrorText } from '../../lib/friendlyError';
import { AgentIcon, PersonAvatar, personColor } from '../agents/AgentIcon';
import { agentById } from '../../lib/agent/agentIdentity';

type Msg = { seq: number; at: string; kind: 'person' | 'bot' | 'system'; name: string; role?: string; agent?: string; text: string; final?: boolean; chip?: string; label?: string; model?: string };
type Claim = { claim_id: string; deceased: string; policy_start: string; claim_date: string; claim_type: string; amount_zar: number; risk_pct: number; checklist: Array<{ label: string; done: boolean }> };
type Room = { id: string; title: string; topic: string; bots: string[]; claim?: Claim; people_online?: number };

const ROLES = ['Investigator', 'Claims manager', 'Assessor', 'Legal', 'Compliance', 'Guest'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => { const d = new Date(iso + (iso.length === 10 ? 'T00:00:00Z' : '')); return Number.isNaN(d.getTime()) ? iso : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const time = (iso: string) => { try { return new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const rand = (n: number) => 'R\u00a0' + Math.round(n).toLocaleString('en-ZA').replace(/,/g, '\u00a0');

/** Pure: parse a chunk of SSE text into events. Returns the events and the unparsed rest. */
export function parseSse(buffer: string): { events: Array<{ event: string; data: string }>; rest: string } {
  const events: Array<{ event: string; data: string }> = [];
  const blocks = buffer.split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const b of blocks) {
    let event = 'message'; const data: string[] = [];
    for (const line of b.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (data.length) events.push({ event, data: data.join('\n') });
  }
  return { events, rest };
}

export function RoomsView({ roomId, onNavigate }: { roomId?: string; onNavigate: (path: string) => void }) {
  const [rooms, setRooms] = React.useState<Room[]>([]);
  const [error, setError] = React.useState('');
  const signedIn = storedAuth();
  const [name, setName] = React.useState(signedIn?.name ?? '');
  const [role, setRole] = React.useState('Investigator');
  const [joined, setJoined] = React.useState(Boolean(signedIn));
  React.useEffect(() => {
    let live = true;
    fetch('/api/rooms', { headers: authHeader() })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(friendlyMessage(r.status, j)); return j; })
      .then((j) => { if (live) setRooms(j.rooms ?? []); })
      .catch((e) => { if (live) setError(safeErrorText(e, 'Rooms did not load. Try again.')); });
    return () => { live = false; };
  }, []);
  const room = rooms.find((r) => r.id === roomId) ?? rooms[0];

  return (
    <div className="ct-rooms" data-testid="rooms">
      <div className="ct-screen-head">
        <p className="ct-eyebrow">Team chat · Sample</p>
        <h1>Investigation rooms</h1>
        <p>People and AI agents in one live room. You always see who said what.</p>
      </div>
      {error && <p className="ct-note is-bad" role="alert">{error}</p>}
      {!room && !error && <div className="ct-loading" role="status"><span className="ct-skel" /><span className="ct-skel" /></div>}
      {room && (
        <div className={`ct-rooms-grid${room.claim ? ' has-side' : ''}`}>
          <nav className="ct-card ct-channels" aria-label="Channels">
            <h2>Channels</h2>
            <ul>
              {rooms.map((r) => (
                <li key={r.id}>
                  <a href={`/rooms/${r.id}`} aria-current={r.id === room.id ? 'page' : undefined}
                    onClick={(e) => { e.preventDefault(); onNavigate(`/rooms/${r.id}`); }}># {r.title}</a>
                </li>
              ))}
            </ul>
            <h2>In this room</h2>
            <div className="ct-room-strip">
              {room.bots.slice(0, 6).map((b) => <AgentIcon key={b} agent={b} size={32} label={agentById(b)?.name} />)}
            </div>
            <p className="ct-muted ct-small">Bots have colours and round icons. People have initials.</p>
          </nav>
          {joined
            ? <RoomChat key={room.id} room={room} name={name} role={role} onNavigate={onNavigate} />
            : (
              <form className="ct-card ct-join" onSubmit={(e) => { e.preventDefault(); if (name.trim()) setJoined(true); }}>
                <p className="ct-eyebrow">Join the room</p>
                <h2>Who are you?</h2>
                <p className="ct-muted">Your name shows next to your messages. Sample room: do not share real claimant details.</p>
                <label className="ct-field"><span>Your name</span>
                  <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="e.g. Thabiso M." autoComplete="name" data-testid="room-name" required />
                </label>
                <label className="ct-field"><span>Your role</span>
                  <select value={role} onChange={(e) => setRole(e.target.value)} data-testid="room-role">{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
                </label>
                <button type="submit" className="ct-btn ct-btn-primary ct-btn-block" disabled={!name.trim()} data-testid="room-join">Join the room</button>
              </form>
            )}
          {room.claim && <ClaimSide claim={room.claim} bots={room.bots} />}
        </div>
      )}
    </div>
  );
}

function RoomChat({ room, name, role, onNavigate }: { room: Room; name: string; role: string; onNavigate: (path: string) => void }) {
  const [messages, setMessages] = React.useState<Msg[]>([]);
  const [people, setPeople] = React.useState<string[]>([]);
  const [status, setStatus] = React.useState<'connecting' | 'live' | 'retrying'>('connecting');
  const [text, setText] = React.useState('');
  const [sendError, setSendError] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [confirmApprove, setConfirmApprove] = React.useState(false);
  const lastSeq = React.useRef(0);
  const listRef = React.useRef<HTMLOListElement | null>(null);

  const add = React.useCallback((m: Msg) => {
    if (m.seq <= lastSeq.current) return;
    lastSeq.current = m.seq;
    setMessages((xs) => [...xs, m].slice(-300));
  }, []);

  React.useEffect(() => {
    let stop = false; let ctrl: AbortController | null = null; let failures = 0;
    const poll = async () => {
      const r = await fetch(`/api/rooms/${room.id}/messages?after=${lastSeq.current}`, { headers: authHeader() });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { (j.messages as Msg[]).forEach(add); setPeople(j.people ?? []); }
    };
    const connect = async () => {
      while (!stop) {
        ctrl = new AbortController();
        try {
          const r = await fetch(`/api/rooms/${room.id}/stream?name=${encodeURIComponent(name)}&after=${lastSeq.current}`, { headers: authHeader(), signal: ctrl.signal });
          if (!r.ok || !r.body) throw new Error('stream');
          setStatus('live'); failures = 0;
          const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            const parsed = parseSse(buf + dec.decode(value, { stream: true }));
            buf = parsed.rest;
            for (const ev of parsed.events) {
              if (ev.event === 'message') add(JSON.parse(ev.data) as Msg);
              if (ev.event === 'presence') setPeople((JSON.parse(ev.data) as { people: string[] }).people);
            }
          }
        } catch { /* reconnect below */ }
        if (stop) break;
        failures++;
        setStatus('retrying');
        try { await poll(); } catch { /* offline: try again */ }
        await new Promise((res) => setTimeout(res, Math.min(15_000, 1000 * 2 ** Math.min(failures, 4))));
      }
    };
    void connect();
    return () => { stop = true; ctrl?.abort(); };
  }, [room.id, name, add]);

  React.useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages.length]);

  // Approving is a recorded decision: only signed-in roles that may request documents.
  const signedRole = storedAuth()?.role ?? '';
  const mayApprove = ['assessor', 'claims_manager', 'investigator', 'senior_investigator'].includes(signedRole);
  const send = async (body: string, approval = false) => {
    const msg = body.trim();
    if (!msg || sending) return;
    setSending(true); setSendError('');
    try {
      const r = await fetch(`/api/rooms/${room.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeader() }, body: JSON.stringify({ name, role, text: msg, ...(approval ? { approval: true } : {}) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(friendlyMessage(r.status, j));
      setText('');
    } catch (e) { setSendError(safeErrorText(e, 'Your message did not send. Try again.')); }
    finally { setSending(false); }
  };

  const botCount = room.bots.length;
  return (
    <section className="ct-card ct-chat" aria-label={`# ${room.title}`}>
      <div className="ct-chat-head">
        <div>
          <h2># {room.title}</h2>
          <span className="ct-muted">{people.length} {people.length === 1 ? 'person' : 'people'} online, {botCount} AI agents</span>
        </div>
        <span className={`ct-pill ${status === 'live' ? 'is-ok' : 'is-warn'}`} data-testid="room-status"><span className="ct-dot" aria-hidden />{status === 'live' ? 'Live' : status === 'retrying' ? 'Reconnecting' : 'Connecting'}</span>
      </div>
      <ol className="ct-chat-list" ref={listRef} aria-live="polite" aria-label="Messages" tabIndex={0}>
        {messages.map((m) => <ChatMessage key={m.seq} m={m} />)}
      </ol>
      {sendError && <p className="ct-note is-bad" role="alert">{sendError}</p>}
      {room.claim && (
        <div className="ct-quick" aria-label="Quick actions">
          <button type="button" className="ct-btn ct-btn-primary" onClick={() => void send(`@team please run the open checks on ${room.claim!.claim_id}.`)} disabled={sending}><Search size={16} aria-hidden />Request more checks</button>
          <button type="button" className="ct-btn ct-btn-outline" onClick={() => onNavigate('/vault')}><FileUp size={16} aria-hidden />Upload evidence</button>
          {confirmApprove ? (
            <span className="ct-confirm">
              <span>Record your approval in this room?</span>
              <button type="button" className="ct-btn ct-btn-primary" onClick={() => { setConfirmApprove(false); void send('I approve the recommendation: get the outstanding documents and verify the identity link. Human decision, recorded here.', true); }}>Yes, record it</button>
              <button type="button" className="ct-btn ct-btn-outline" onClick={() => setConfirmApprove(false)}>Not yet</button>
            </span>
          ) : (
            mayApprove
              ? <button type="button" className="ct-btn ct-btn-outline" onClick={() => setConfirmApprove(true)}><Check size={16} aria-hidden />Approve recommendation</button>
              : <span className="ct-muted" data-testid="room-approve-locked">Approvals need a signed-in claims manager, assessor or investigator.</span>
          )}
        </div>
      )}
      <form className="ct-composer" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <Paperclip size={16} aria-hidden className="ct-muted" />
        <label className="sr-only" htmlFor={`room-input-${room.id}`}>Message</label>
        <input id={`room-input-${room.id}`} value={text} onChange={(e) => setText(e.target.value.slice(0, 600))} placeholder="Message the team, or @ a bot…" data-testid="room-input" autoComplete="off" />
        <button type="submit" className="ct-send" aria-label="Send" disabled={!text.trim() || sending} data-testid="room-send"><Send size={16} aria-hidden /></button>
      </form>
    </section>
  );
}

function ChatMessage({ m }: { m: Msg }) {
  if (m.kind === 'system') return <li className="ct-msg-system">{m.text} {time(m.at)}</li>;
  const bot = m.kind === 'bot' ? agentById(m.agent ?? '') : undefined;
  const style = bot && !m.final ? { background: bot.tint, borderColor: bot.color + '55' } : undefined;
  return (
    <li className={`ct-msg${bot ? ' is-bot' : ''}${m.final ? ' is-final' : ''}`}>
      {bot ? <AgentIcon agent={bot} size={40} /> : <PersonAvatar name={m.name} size={40} color={personColor(m.name)} />}
      <div className="ct-msg-body" style={style}>
        <div className="ct-msg-top">
          <strong>{m.name}</strong>
          {bot ? (m.final ? <span className="ct-tag is-final">Final</span> : <span className="ct-tag" style={{ color: bot.ink }}>{bot.short}</span>) : m.role ? <span className="ct-tag is-person">{m.role}</span> : null}
          <time dateTime={m.at}>{time(m.at)}</time>
        </div>
        <p>{m.text}</p>
        {m.chip && <span className="ct-chip">{m.chip}</span>}
        {bot && m.label && <small className="ct-msg-label" data-testid="room-reply-label">{m.label}{m.model ? ` · ${m.model}` : ''}</small>}
      </div>
    </li>
  );
}

function ClaimSide({ claim, bots }: { claim: Claim; bots: string[] }) {
  const done = claim.checklist.filter((c) => c.done).length;
  const pct = Math.round((done / Math.max(claim.checklist.length, 1)) * 100);
  return (
    <aside className="ct-room-side" aria-label="Claim details">
      <section className="ct-card">
        <h2>Claim details</h2>
        <dl className="ct-dl">
          <div><dt>Claim</dt><dd>{claim.claim_id}</dd></div>
          <div><dt>Deceased</dt><dd>{claim.deceased}</dd></div>
          <div><dt>Policy start</dt><dd>{day(claim.policy_start)}</dd></div>
          <div><dt>Claim date</dt><dd>{day(claim.claim_date)}</dd></div>
          <div><dt>Claim type</dt><dd>{claim.claim_type}</dd></div>
          <div><dt>Amount</dt><dd>{rand(claim.amount_zar)}</dd></div>
        </dl>
      </section>
      <section className="ct-card">
        <div className="ct-card-head"><h2>Investigation progress</h2><strong className="is-green">{pct}%</strong></div>
        <div className="ct-progress" role="progressbar" aria-label="Investigation progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
        <ul className="ct-checklist">
          {claim.checklist.map((c) => <li key={c.label} className={c.done ? 'is-done' : ''}><span className="ct-check" aria-hidden>{c.done ? <Check size={12} /> : null}</span>{c.label}<span className="sr-only">{c.done ? ' (done)' : ' (open)'}</span></li>)}
        </ul>
      </section>
      <section className="ct-card">
        <h2>Participants ({bots.length})</h2>
        <ul className="ct-participants">
          {bots.slice(0, 6).map((b) => { const a = agentById(b)!; return <li key={b}><AgentIcon agent={a} size={28} /><span>{a.name}</span><span className="ct-pill is-ok">Active</span></li>; })}
        </ul>
      </section>
    </aside>
  );
}

// Live team rooms: people and AI agents in one channel, streamed over SSE on
// the existing server (no third-party service). Free and open source only.
//
// Scope: a signed-in person shares rooms with their own organisation; signed-out
// visitors share one public sample space with fictional data only.
// Bots answer @mentions with short, rules-only sample replies (no model run).
// No bot decides a claim, pays, or messages anyone outside the room.
// Messages live in memory (last 300 per room) and reset when the server restarts.

import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { can, type SpecRole } from './rbacMatrix';
import { AGENTS, agentById } from '../src/lib/agent/agentIdentity';
import { AI_DRAFT_LABEL, aiDraftReady, draftForSignedIn, type ModelReply } from './aiDraft';
import { personKey } from './userRateLimit';

export type RoomMessage = {
  seq: number;
  at: string;
  kind: 'person' | 'bot' | 'system';
  name: string;
  role?: string;
  agent?: string;
  text: string;
  final?: boolean;
  chip?: string;
  /** How the bot text was made: "AI draft for human review" (a model ran) or "Rules reply, no model run". */
  label?: string;
  model?: string;
};

export type RoomSummary = { id: string; title: string; topic: string; claim?: RoomClaim; bots: string[] };
export type RoomClaim = {
  claim_id: string; deceased: string; policy_start: string; claim_date: string; claim_type: string; amount_zar: number; risk_pct: number;
  checklist: Array<{ label: string; done: boolean }>;
};

const MAX_MESSAGES = 300;
const MAX_TEXT = 600;
const MAX_NAME = 40;
const MAX_SUBSCRIBERS = 200;

export const ROOMS: RoomSummary[] = [
  {
    id: 'ct-10482', title: 'CT-10482 team room', topic: 'Funeral claim, under investigation. Sample data.',
    bots: ['investigator', 'policy', 'identity', 'fraud', 'document', 'financial', 'evidence', 'critic', 'chief'],
    claim: {
      claim_id: 'CT-10482', deceased: 'M. Dlamini (sample)', policy_start: '2021-01-12', claim_date: '2025-05-14', claim_type: 'Funeral', amount_zar: 420000, risk_pct: 72,
      checklist: [
        { label: 'Policy terms review', done: true }, { label: 'Identity verification', done: true }, { label: 'Fraud pattern analysis', done: true },
        { label: 'Evidence validation', done: false }, { label: 'Final recommendation', done: false },
      ],
    },
  },
  { id: 'funeral-desk', title: 'Funeral claims desk', topic: 'Day-to-day funeral claims questions.', bots: ['investigator', 'policy', 'document', 'evidence'] },
  { id: 'recoveries', title: 'Recoveries', topic: 'Recovery plans, legal steps and costs.', bots: ['recovery', 'financial', 'critic', 'chief'] },
  { id: 'compliance', title: 'Compliance and POPIA', topic: 'Consent, audit trail and POPIA questions.', bots: ['identity', 'evidence', 'critic'] },
];

const SEED: Record<string, Array<Omit<RoomMessage, 'seq' | 'at'> & { minutes: number }>> = {
  'ct-10482': [
    { minutes: 0, kind: 'person', name: 'Sipho M.', role: 'Claims manager', text: 'Team, CT-10482 is ready for a view. Where do we stand on the identity link?' },
    { minutes: 1, kind: 'bot', name: 'Identity Bot', agent: 'identity', text: 'Home Affairs result is still pending. I will post here the moment it lands.' },
    { minutes: 3, kind: 'person', name: 'Lerato N.', role: 'Legal', text: 'If the link is not confirmed we should not delay payout on the waiting-period point alone.' },
    { minutes: 4, kind: 'bot', name: 'Policy Bot', agent: 'policy', text: 'Policy terms: the waiting period is 6 months. Cover started 12 Jan 2021, so the waiting period has passed.' },
    { minutes: 6, kind: 'bot', name: 'Financial Bot', agent: 'financial', text: 'Bank account name matches the beneficiary. Payout would be R 420 000, held for sign-off.' },
    { minutes: 9, kind: 'bot', name: 'Evidence Bot', agent: 'evidence', text: 'Done. 6 items are hashed (SHA-256) in the vault. The chain is valid.', chip: 'Evidence chain: valid' },
    { minutes: 12, kind: 'bot', name: 'Critic Bot', agent: 'critic', text: 'One more challenge: the 2024 claim used a different certifier. Let us compare both before we sign off.' },
    { minutes: 14, kind: 'bot', name: 'Chief Investigator Bot', agent: 'chief', final: true, text: 'Recommendation: obtain the outstanding policy documents and verify the identity relationship. No fraud finding is currently substantiated.' },
  ],
  'funeral-desk': [
    { minutes: 0, kind: 'person', name: 'Thandi K.', role: 'Assessor', text: 'Morning. Three new funeral claims came in overnight. All sample data.' },
    { minutes: 2, kind: 'bot', name: 'Document Bot', agent: 'document', text: 'I read all three death certificates. One field is unreadable on SYN-CLM-003. I flagged it for a person.' },
  ],
  recoveries: [
    { minutes: 0, kind: 'bot', name: 'Recovery Bot', agent: 'recovery', text: 'Draft recovery plan for SYN-CLM-014 is ready for review. Nothing is sent until a person approves.' },
  ],
  compliance: [
    { minutes: 0, kind: 'bot', name: 'Evidence Bot', agent: 'evidence', text: 'Audit trail check: every action this week has a named person and a time. Chain valid.' },
  ],
};

// Short rules-only replies. Leads, not verdicts. A person decides.
const REPLY: Record<string, (q: string, room: RoomSummary) => string> = {
  investigator: () => 'I will rebuild the timeline from the claim file and list what is missing.',
  policy: (_q, r) => r.claim ? `Cover started ${fmtDate(r.claim.policy_start)}. I will quote the waiting-period clause for a person to confirm.` : 'I will check the policy terms and waiting period and quote the clause.',
  identity: () => 'The ID number format is valid. Home Affairs confirmation is still pending, so I cannot confirm the link yet.',
  fraud: () => 'I can look for the same beneficiary, bank account or certifier on other claims. I do not label anyone. A person decides.',
  document: () => 'I can re-read the documents at higher quality and list any field I cannot read.',
  financial: () => 'Payout stays held for sign-off. I can match the bank account name to the beneficiary.',
  evidence: () => 'Anything you upload is hashed (SHA-256) into the vault. Originals are never changed.',
  critic: () => 'Challenge: what is the innocent explanation, and what source would prove it either way?',
  chief: () => 'Summary: finish the open checks, then a person signs off. No fraud finding is substantiated at this stage.',
  address: () => 'I can check the address against free open map data and look for a nearby street photo.',
  sim: () => 'I can look for a recent SIM swap signal on the claimant number. Signals only, no labels.',
  recovery: () => 'I can draft recovery steps and costs for review. Nothing is sent without approval.',
  browser: () => 'I can fetch the policy page from the practice portal. I stop before Submit and you approve each step.',
  messages: () => 'I can draft a reply for a person to review. I never send it myself.',
};

const fmtDate = (iso: string) => {
  const d = new Date(iso + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) ? iso : `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** Pure: which bots a message @mentions, in the room's bot list. "@team" asks the Chief. */
export function mentionedBots(text: string, room: RoomSummary): string[] {
  const out = new Set<string>();
  const lower = text.toLowerCase();
  if (/@(team|all|everyone)\b/.test(lower)) out.add(room.bots.includes('chief') ? 'chief' : room.bots[0]);
  // Any agent can be @mentioned, also one not yet listed in this room.
  const ids = [...room.bots, ...AGENTS.map((x) => x.id).filter((id) => !room.bots.includes(id))];
  for (const id of ids) {
    const a = agentById(id)!;
    const words = [id, a.short.toLowerCase().replace(/\s+/g, ''), a.short.toLowerCase().split(' ')[0]];
    if (words.some((w) => lower.includes('@' + w))) out.add(id);
  }
  return [...out].slice(0, 3);
}

export const RULES_LABEL = 'Rules reply, no model run';

export function botReply(agentId: string, text: string, room: RoomSummary): Omit<RoomMessage, 'seq' | 'at'> {
  const a = agentById(agentId)!;
  return { kind: 'bot', name: a.name, agent: a.id, text: (REPLY[agentId] ?? REPLY.investigator)(text, room), final: agentId === 'chief', label: RULES_LABEL };
}

type Sub = { res: express.Response; name: string; key: string };

export function teamRoomsRoutes(opts: { now?: () => number; botDelayMs?: number; modelReply?: ModelReply; env?: NodeJS.ProcessEnv } = {}) {
  const now = opts.now ?? Date.now;
  const botDelay = opts.botDelayMs ?? 900;
  const r = express.Router();
  const spaces = new Map<string, Map<string, { seq: number; messages: RoomMessage[] }>>();
  const subs = new Map<string, Set<Sub>>(); // key = scope|room
  const hits = new Map<string, number[]>();
  const lastJoin = new Map<string, number>();

  const scopeOf = (req: express.Request) => {
    const u = authUserOf(req);
    return u ? `tenant:${u.user.tenant_id}` : 'public-sample';
  };
  const roomOf = (id: string) => ROOMS.find((x) => x.id === id);
  const stateOf = (scope: string, room: RoomSummary) => {
    let space = spaces.get(scope);
    if (!space) { space = new Map(); spaces.set(scope, space); }
    let st = space.get(room.id);
    if (!st) {
      st = { seq: 0, messages: [] };
      const start = now() - 60 * 60_000;
      for (const m of SEED[room.id] ?? []) {
        const { minutes, ...rest } = m;
        st.messages.push({ ...rest, seq: ++st.seq, at: new Date(start + minutes * 60_000).toISOString() });
      }
      space.set(room.id, st);
    }
    return st;
  };
  const send = (res: express.Response, event: string, data: unknown) => { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  const presence = (key: string) => [...new Set([...(subs.get(key) ?? [])].map((s) => s.name).filter(Boolean))].slice(0, 50);
  const broadcast = (key: string, event: string, data: unknown) => { for (const s of subs.get(key) ?? []) send(s.res, event, data); };
  const append = (scope: string, room: RoomSummary, m: Omit<RoomMessage, 'seq' | 'at'>) => {
    const st = stateOf(scope, room);
    const msg: RoomMessage = { ...m, seq: ++st.seq, at: new Date(now()).toISOString() };
    st.messages.push(msg);
    if (st.messages.length > MAX_MESSAGES) st.messages.splice(0, st.messages.length - MAX_MESSAGES);
    broadcast(`${scope}|${room.id}`, 'message', msg);
    return msg;
  };
  const cleanName = (raw: unknown, req: express.Request) => {
    const u = authUserOf(req);
    if (u) return (u.user.email?.split('@')[0] || u.user.user_id).slice(0, MAX_NAME);
    return String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MAX_NAME);
  };
  const roleOf = (req: express.Request, raw: unknown) => {
    const u = authUserOf(req);
    if (u) return String(u.user.role).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
    // Visitors may pick a role to try the sample room, but it is always marked
    // as a visitor so nobody can pass as signed-in staff.
    const v = String(raw ?? '').replace(/[\u0000-\u001f<>()]/g, '').trim().slice(0, 30);
    return v ? `${v} (visitor)` : 'Visitor';
  };

  r.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  r.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many requests. Wait a minute and try again.' } }));

  r.get('/', (req, res) => {
    const scope = scopeOf(req);
    res.json({
      rooms: ROOMS.map((room) => ({ ...room, people_online: presence(`${scope}|${room.id}`).length, last_seq: stateOf(scope, room).seq })),
      agents: AGENTS,
      scope: scope === 'public-sample' ? 'public-sample' : 'organisation',
      note: scope !== 'public-sample' && aiDraftReady(opts.env).ready ? 'Bots answer with AI drafts for human review. A person decides.' : 'Sample data. Bots give short rules-only replies. A person decides.',
    });
  });

  r.get('/:id/messages', (req, res) => {
    const room = roomOf(req.params.id);
    if (!room) return res.status(404).json({ error: 'That room does not exist.' });
    const after = Number(req.query.after ?? 0) || 0;
    const st = stateOf(scopeOf(req), room);
    res.json({ room, messages: st.messages.filter((m) => m.seq > after), people: presence(`${scopeOf(req)}|${room.id}`) });
  });

  r.get('/:id/stream', (req, res) => {
    const room = roomOf(req.params.id);
    if (!room) return res.status(404).json({ error: 'That room does not exist.' });
    const scope = scopeOf(req);
    const key = `${scope}|${room.id}`;
    const set = subs.get(key) ?? new Set<Sub>();
    if (set.size >= MAX_SUBSCRIBERS) return res.status(503).json({ error: 'This room is full right now. Try again in a minute.' });
    const name = cleanName(req.query.name, req);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    const after = Number(req.query.after ?? 0) || 0;
    for (const m of stateOf(scope, room).messages.filter((x) => x.seq > after)) send(res, 'message', m);
    const sub: Sub = { res, name, key };
    const wasHere = presence(key).includes(name);
    set.add(sub);
    subs.set(key, set);
    if (name && !wasHere && now() - (lastJoin.get(`${key}|${name}`) ?? 0) > 10 * 60_000) {
      lastJoin.set(`${key}|${name}`, now());
      append(scope, room, { kind: 'system', name: '', text: `${name} joined the room.` });
    }
    broadcast(key, 'presence', { people: presence(key) });
    const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.on('close', () => {
      clearInterval(ping);
      set.delete(sub);
      broadcast(key, 'presence', { people: presence(key) });
    });
  });

  r.post('/:id/messages', (req, res) => {
    const host = `${req.protocol}://${req.get('host')}`;
    if (req.headers.origin && req.headers.origin !== host) return res.status(403).json({ error: 'Send messages from the ClaimTrace page itself.' });
    const room = roomOf(req.params.id);
    if (!room) return res.status(404).json({ error: 'That room does not exist.' });
    const name = cleanName(req.body?.name, req);
    if (!name) return res.status(400).json({ error: 'Add your name first, so the team knows who said what.' });
    const text = String(req.body?.text ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim();
    if (!text) return res.status(400).json({ error: 'Type a message first.' });
    if (text.length > MAX_TEXT) return res.status(400).json({ error: `Keep messages under ${MAX_TEXT} characters.` });
    if (req.body?.approval === true) {
      const u = authUserOf(req);
      if (!u) return res.status(401).json({ error: 'Sign in to record an approval. Visitors can chat but cannot approve.' });
      if (!can(String(u.user.role) as SpecRole, 'request_documents')) return res.status(403).json({ error: 'Your role cannot approve this recommendation. A claims manager, assessor or investigator can.' });
    }
    const ipKey = `${scopeOf(req)}|${req.ip || 'unknown'}`;
    const t = now();
    const recent = (hits.get(ipKey) ?? []).filter((x) => t - x < 60_000);
    if (recent.length >= 20) return res.status(429).json({ error: 'You are sending messages very fast. Wait a moment.' });
    recent.push(t); hits.set(ipKey, recent);
    if (hits.size > 5000) hits.clear();
    const scope = scopeOf(req);
    const msg = append(scope, room, { kind: 'person', name, role: roleOf(req, req.body?.role), text });
    const bots = mentionedBots(text, room);
    // Signed in with an AI connection: each @mentioned bot writes an AI draft for human review through the
    // gated path (this organisation's room only). Otherwise, or when the draft fails, a labelled rules reply.
    const ai = scope !== 'public-sample' && aiDraftReady(opts.env).ready;
    bots.forEach((id, i) => {
      if (!ai) { setTimeout(() => append(scope, room, botReply(id, text, room)), botDelay * (i + 1)); return; }
      const a = agentById(id)!;
      const recent = stateOf(scope, room).messages.slice(-8).map((m) => `${m.name}: ${m.text}`).join('\n').slice(0, 3000);
      const prompt = [`You are ${a.name} in a South African funeral-claims team room. Synthetic data only.`,
        'Reply in at most 3 short sentences, in your lane. Leads, not verdicts: do not decide the claim, accuse anyone, or claim a check ran when it did not.',
        room.claim ? `Room claim: ${JSON.stringify(room.claim)}` : `Room topic: ${room.topic}`,
        `Recent messages:\n${recent}`, `Message to answer: ${text}`].join('\n');
      void draftForSignedIn(req, prompt, opts.modelReply, opts.env).then(
        (d) => append(scope, room, { kind: 'bot', name: a.name, agent: a.id, text: d.text, final: id === 'chief', label: AI_DRAFT_LABEL, model: d.model }),
        (e: Error) => append(scope, room, { ...botReply(id, text, room), text: `${botReply(id, text, room).text} (No AI draft: ${e.message})` }),
      );
    });
    res.status(201).json({ message: msg, bots_answering: bots });
  });

  return r;
}

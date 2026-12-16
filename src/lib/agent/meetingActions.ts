/**
 * Meeting transcript to action points. Rule-based on purpose: it only picks up
 * what people explicitly said (a commitment, a decision, a question), quotes the
 * exact line, and never invents an owner, a date or a task. Runs in the browser;
 * the transcript is not sent anywhere. English only. A person must check it.
 */
import { REAL_ID_PATTERN } from './botMemory';
import { csvCell } from '../csvCell';

export const MAX_TRANSCRIPT = 12000;

export interface TranscriptLine { n: number; speaker?: string; text: string }
export interface ActionPoint { owner: string; task: string; due?: string; quote: string; line: number; ownerSource: 'speaker' | 'named' | 'not stated' }
export interface MeetingResult { lines: number; speakers: string[]; actions: ActionPoint[]; decisions: { text: string; quote: string; line: number }[]; questions: { text: string; line: number }[] }

const VERB = '(send|check|review|prepare|share|follow up|follow-up|update|call|draft|confirm|schedule|collect|upload|run|write|book|ask|verify|fix|get back|look into|look at|set up|finish|complete|submit|file|chase|contact|email|test|build|add|escalate|raise|arrange|compile|summari[sz]e|pull)';
const DUE = /\b(by (?:end of (?:the )?(?:day|week|month)|eod|eow|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|\d{1,2}(?:st|nd|rd|th)?(?:\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*)?)|before (?:monday|tuesday|wednesday|thursday|friday|the meeting|next week)|(?:today|tomorrow|tonight)|next (?:week|month|monday|tuesday|wednesday|thursday|friday)|this (?:week|afternoon|morning)|on (?:monday|tuesday|wednesday|thursday|friday)|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*(?:\s+\d{4})?|end of (?:the )?(?:day|week|month))\b/i;
const FIRST = new RegExp(`\\b(?:i will|i'll|i am going to|i'm going to|i can|let me|i shall|we will|we'll)\\b[^.?!]*?\\b${VERB}\\b`, 'i');
const NAMED = new RegExp(`^(?:@)?([A-Z][a-z]+(?:\\s[A-Z][a-z]+)?)(?:,)?\\s+(?:will|to|should|can you|could you|please|needs to|must)\\s+[^.?!]*?\\b${VERB}\\b`);
const LABELLED = /^(?:action|todo|to-do|action point|next step)s?\s*[:\-]\s*(.+)$/i;
const DECISION = /(?:\bwe (?:have )?(?:agreed|decided)\b|\bit was (?:agreed|decided)\b|\bdecision\s*:|\blet's go with\b|\bagreed\s*:|\bthe decision is\b)/i;
const NOT_NAMES = new Set(['We', 'I', 'You', 'They', 'He', 'She', 'It', 'Please', 'This', 'That', 'There', 'Someone', 'Everyone', 'Nobody']);

export function checkTranscript(text: string): string | null {
  const t = text.trim();
  if (t.length < 20) return 'Paste a longer transcript, at least a few lines.';
  if (t.length > MAX_TRANSCRIPT) return `Keep the transcript under ${MAX_TRANSCRIPT.toLocaleString('en-ZA')} characters.`;
  if (REAL_ID_PATTERN.test(t)) return 'Remove emails, phone numbers and ID or account numbers first. Use fictional labels like SYN-CASE-01.';
  return null;
}

export function parseTranscript(text: string): TranscriptLine[] {
  const out: TranscriptLine[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*[-–]?\s*)/, '').trim();
    if (!line) return;
    const m = line.match(/^([A-Z][A-Za-z.'-]*(?:\s[A-Z][A-Za-z.'-]*){0,2})\s*:\s+(.+)$/);
    if (m && !/^(action|todo|to-do|decision|agreed|next step|note)s?$/i.test(m[1])) out.push({ n: i + 1, speaker: m[1], text: m[2].trim() });
    else out.push({ n: i + 1, text: line });
  });
  return out;
}

const sentences = (s: string) => s.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\-–•*\s]+/, '').trim().slice(0, 240);

export function extractMeeting(text: string): MeetingResult {
  const lines = parseTranscript(text);
  const actions: ActionPoint[] = []; const decisions: MeetingResult['decisions'] = []; const questions: MeetingResult['questions'] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    for (const s of sentences(l.text)) {
      const key = l.n + '|' + s.toLowerCase();
      if (seen.has(key)) continue;
      const asked = s.match(NAMED);
      if (s.endsWith('?') && !(asked && !NOT_NAMES.has(asked[1]))) { if (s.length > 12) { questions.push({ text: clean(s), line: l.n }); seen.add(key); } continue; }
      if (DECISION.test(s)) { decisions.push({ text: clean(s), quote: clean(l.speaker ? `${l.speaker}: ${s}` : s), line: l.n }); seen.add(key); }
      const lab = s.match(LABELLED);
      const nm = s.match(NAMED); const named = nm && !NOT_NAMES.has(nm[1]) ? nm : null;
      const first = FIRST.test(s) && l.speaker;
      if (!lab && !named && !first) continue;
      let owner = 'not stated'; let ownerSource: ActionPoint['ownerSource'] = 'not stated'; let task = s;
      if (lab) { task = lab[1]; const o = task.match(/^([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s*(?::|-|to|will)\s+(.+)$/); if (o) { owner = o[1]; ownerSource = 'named'; task = o[2]; } else if (l.speaker && /\b(i|i'll|my)\b/i.test(task)) { owner = l.speaker; ownerSource = 'speaker'; } }
      else if (named) { owner = named[1]; ownerSource = 'named'; }
      else if (/\bwe(?:'ll| will)\b/i.test(s) && !/\b(?:i will|i'll|i am going to|i'm going to|i can|let me|i shall)\b/i.test(s)) { owner = `team (said by ${l.speaker})`; ownerSource = 'not stated'; }
      else { owner = l.speaker!; ownerSource = 'speaker'; }
      const due = s.match(DUE)?.[0];
      actions.push({ owner, task: clean(task), due, quote: clean(l.speaker ? `${l.speaker}: ${s}` : s), line: l.n, ownerSource });
      seen.add(key);
    }
  }
  return { lines: lines.length, speakers: [...new Set(lines.map((l) => l.speaker).filter(Boolean) as string[])], actions, decisions, questions };
}

const q = (v: string) => '"' + v.replace(/"/g, '""') + '"';
export function actionsToCsv(r: MeetingResult): string {
  const rows = [['type', 'owner', 'item', 'due as written', 'transcript line', 'exact quote']];
  for (const a of r.actions) rows.push(['action', a.owner, a.task, a.due ?? 'not stated', String(a.line), a.quote]);
  for (const d of r.decisions) rows.push(['decision', '', d.text, '', String(d.line), d.quote]);
  for (const x of r.questions) rows.push(['open question', '', x.text, '', String(x.line), x.text]);
  // Pasted transcript text goes through csvCell (Phase 2 F-23): also a leading tab, line break,
  // spaces before a formula sign, or a full-width sign. Every cell stays quoted, as before.
  return rows.map((r2) => r2.map((c) => { const cell = csvCell(c); return cell.startsWith('"') ? cell : q(cell); }).join(',')).join('\n');
}

export function actionsToText(r: MeetingResult): string {
  const out = ['Action points (from explicit statements only, check against the transcript)'];
  r.actions.forEach((a, i) => out.push(`${i + 1}. ${a.owner}: ${a.task}${a.due ? ` (due as said: ${a.due})` : ' (no due date stated)'} [line ${a.line}]`));
  if (!r.actions.length) out.push('None found.');
  if (r.decisions.length) { out.push('', 'Decisions'); r.decisions.forEach((d) => out.push(`- ${d.text} [line ${d.line}]`)); }
  if (r.questions.length) { out.push('', 'Open questions (not checked whether they were answered)'); r.questions.forEach((x) => out.push(`- ${x.text} [line ${x.line}]`)); }
  return out.join('\n');
}

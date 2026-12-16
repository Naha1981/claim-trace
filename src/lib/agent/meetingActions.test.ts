import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMeeting, checkTranscript, actionsToCsv, actionsToText, parseTranscript, MAX_TRANSCRIPT } from './meetingActions.ts';

const T = `Thandi: Let's review SYN-CASE-01. The form is unsigned and there is no issuer confirmation.
Sipho: I will send the request to the issuer by Friday.
Thandi: Good. Who is checking the parlour count?
Lerato: I'll run the parlour count on the fictional batch tomorrow.
Thandi: We agreed to hold the claim until the form is confirmed.
Thandi: Sipho to confirm the beneficiary history before the meeting on Monday.
Action: Lerato to share the findings summary.
Sipho: The weather was fine.
Thandi: Please can everyone read the notes.`;

test('picks up first-person commitments with the speaker as owner and the due text as written', () => {
  const r = extractMeeting(T);
  const a = r.actions.find((x) => x.owner === 'Sipho' && /send the request/.test(x.task))!;
  assert.ok(a); assert.equal(a.ownerSource, 'speaker'); assert.match(a.due!, /by friday/i); assert.equal(a.line, 2);
  assert.match(a.quote, /^Sipho: I will send/);
  const b = r.actions.find((x) => /parlour count/.test(x.task))!;
  assert.equal(b.owner, 'Lerato'); assert.match(b.due!, /tomorrow/i);
});

test('named and labelled actions get the named owner, otherwise the owner is "not stated"', () => {
  const r = extractMeeting(T);
  const n = r.actions.find((x) => /beneficiary history/.test(x.task))!; assert.equal(n.owner, 'Sipho'); assert.equal(n.ownerSource, 'named');
  const l = r.actions.find((x) => /findings summary/.test(x.task))!; assert.equal(l.owner, 'Lerato');
  const u = extractMeeting('Action: confirm the issuer reply for SYN-CASE-02.').actions[0]; assert.equal(u.owner, 'not stated'); assert.equal(u.ownerSource, 'not stated'); assert.equal(u.due, undefined);
});

test('does not invent actions from chatter, requests without a clear task, or questions', () => {
  const r = extractMeeting(T);
  assert.ok(!r.actions.some((x) => /weather|read the notes/.test(x.task)));
  assert.equal(r.actions.length, 4);
  assert.ok(r.questions.some((x) => /parlour count/.test(x.text)));
  assert.ok(!r.actions.some((x) => x.task.endsWith('?')));
});

test('decisions are listed with the quote and line', () => {
  const r = extractMeeting(T); assert.equal(r.decisions.length, 1); assert.match(r.decisions[0].text, /agreed to hold the claim/); assert.equal(r.decisions[0].line, 5);
});

test('no due date is never filled in, empty or chatty text gives none', () => {
  const r = extractMeeting('Sipho: I will check the register.\nThandi: Thanks everyone, good meeting today.');
  assert.equal(r.actions.length, 1); assert.equal(r.actions[0].due, undefined);
  assert.equal(extractMeeting('Thandi: Good morning everyone. Lovely weather today.').actions.length, 0);
});

test('timestamps are ignored, speakers are found, line numbers follow the paste', () => {
  const lines = parseTranscript('[10:02] Sipho: I will update the log.\n\n10:03 Thandi: ok');
  assert.equal(lines[0].speaker, 'Sipho'); assert.equal(lines[0].n, 1); assert.equal(lines[1].n, 3);
});

test('real identifiers and bad sizes are refused before anything is read', () => {
  assert.match(checkTranscript('Sipho: email me at bob@example.com about the claim')!, /Remove emails/);
  assert.match(checkTranscript('Sipho: call 0821234567 please about the form')!, /Remove emails/);
  assert.match(checkTranscript('short')!, /longer/);
  assert.match(checkTranscript('x'.repeat(MAX_TRANSCRIPT + 1))!, /under/);
  assert.equal(checkTranscript(T), null);
});

test('csv and text exports keep quotes, escape formulas, and say what is not stated', () => {
  const r = extractMeeting('Sipho: I will send the "issuer" request.\nAction: =cmd to share the notes.');
  const csv = actionsToCsv(r); assert.match(csv, /^"type","owner"/); assert.match(csv, /""issuer""/); assert.doesNotMatch(csv, /,"=cmd/);
  assert.match(actionsToText(extractMeeting(T)), /no due date stated/);
  assert.match(actionsToText(extractMeeting('Thandi: Good morning everyone, welcome.')), /None found/);
});

test('"we will" is a team commitment, not owned by the speaker; "I can see" is not an action', () => {
  const r = extractMeeting('Thandi: We will review the register together next week.\nSipho: I can see the form is unsigned.');
  assert.equal(r.actions.length, 1); assert.equal(r.actions[0].owner, 'team (said by Thandi)'); assert.equal(r.actions[0].ownerSource, 'not stated'); assert.match(r.actions[0].due!, /next week/i);
});

test('a polite request to a named person is an action even as a question; "Decision:" lines are decisions; real questions stay questions', () => {
  const r = extractMeeting('Naledi: Zanele, please can you draft the message to the claimant?\nNaledi: Decision: yes, escalate to the investigator lead.\nZanele: Should we also escalate to the investigator?');
  assert.equal(r.actions.length, 1); assert.equal(r.actions[0].owner, 'Zanele'); assert.equal(r.actions[0].ownerSource, 'named');
  assert.equal(r.decisions.length, 1); assert.match(r.decisions[0].text, /escalate to the investigator lead/);
  assert.equal(r.questions.length, 1); assert.match(r.questions[0].text, /Should we also escalate/);
});

test('Phase 2 F-23: pasted lines that a spreadsheet would run as a formula are exported as text', () => {
  const r = { lines: 1, speakers: [], decisions: [], questions: [], actions: [
    { owner: '\t=cmd', task: '  =HYPERLINK("http://x")', due: '＋1', line: 1, quote: '\r@SUM(A1)' },
  ] } as unknown as Parameters<typeof actionsToCsv>[0];
  const row = actionsToCsv(r).split('\n')[1];
  assert.equal(row, '"action","\'\t=cmd","\'  =HYPERLINK(""http://x"")","\'＋1","1","\'\r@SUM(A1)"');
});

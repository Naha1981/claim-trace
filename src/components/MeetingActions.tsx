import React from 'react';
import { loadWebhook, saveWebhook, forgetWebhook, slackMessage, postToSlack } from '../lib/agent/slackPost';
import { checkTranscript, extractMeeting, actionsToCsv, actionsToText, MAX_TRANSCRIPT, type MeetingResult } from '../lib/agent/meetingActions';

const SAMPLE = `Naledi: Morning all. We are looking at SYN-CLM-021, a fictional duplicate payment.
Bongani: I'll pull the payment register and check the two amounts by 15 December.
Naledi: Zanele, please can you draft the message to the claimant?
Zanele: Sure, I'll draft it today. Should we also escalate to the investigator?
Naledi: Decision: yes, escalate to the investigator lead.
Bongani: Action: Naledi to share the findings summary.`;

/** Meeting transcript to action points. Runs in the browser; nothing is uploaded. */
export function MeetingActions() {
  const [text, setText] = React.useState('');
  const [result, setResult] = React.useState<MeetingResult | null>(null);
  const [error, setError] = React.useState('');
  const [copied, setCopied] = React.useState('');
  const [hook, setHook] = React.useState(() => loadWebhook());
  const [remember, setRemember] = React.useState(() => !!loadWebhook());
  const [approve, setApprove] = React.useState(false);
  const [slackBusy, setSlackBusy] = React.useState(false);
  const [slackMsg, setSlackMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  async function toSlack() {
    if (!result) return; setSlackBusy(true); setSlackMsg(null);
    const r = await postToSlack(hook, slackMessage(result), approve);
    if (r.ok && remember) saveWebhook(hook);
    setSlackMsg({ ok: r.ok, text: r.message }); setSlackBusy(false); if (r.ok) setApprove(false);
  }
  function run() {
    const err = checkTranscript(text); setCopied('');
    if (err) { setError(err); setResult(null); return; }
    setError(''); setResult(extractMeeting(text));
  }
  function download() {
    if (!result) return;
    const blob = new Blob([actionsToCsv(result)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = `claimtrace-meeting-actions-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    setCopied('Downloaded the CSV.');
  }
  async function copy() {
    if (!result) return;
    try { await navigator.clipboard.writeText(actionsToText(result)); setCopied('Copied the action points as text.'); } catch { setCopied('Copy was blocked by the browser. Use the CSV download instead.'); }
  }
  return (
    <div className="rounded-lg border border-emerald-800 bg-slate-950 p-4 mt-6" aria-label="Meeting to action points" data-testid="meeting-actions">
      <h3 className="font-semibold">Meeting transcript to action points</h3>
      <p className="text-xs text-slate-300 mt-1">Paste a fictional transcript with lines like "Name: text". It lists what people explicitly said they would do, decisions and open questions, each with the exact quote and line number. It never invents an owner or a date: when none was said it says "not stated". It reads English only, runs in this browser and uploads nothing. A person must check the result.</p>
      <label className="block mt-3 text-sm">Fictional transcript
        <textarea className="block w-full rounded bg-slate-800 p-3 mt-1 text-sm" rows={7} maxLength={MAX_TRANSCRIPT + 500} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Name: what they said\nName: ...'} />
      </label>
      <div className="flex flex-wrap gap-2 mt-2">
        <button type="button" className="bg-emerald-800 hover:bg-emerald-700 rounded px-3 py-1.5 text-sm" onClick={run}>Find action points</button>
        <button type="button" className="bg-slate-700 rounded px-3 py-1.5 text-sm" onClick={() => { setText(SAMPLE); setResult(null); setError(''); }}>Use a fictional example</button>
      </div>
      {error && <p role="alert" className="text-amber-200 text-sm mt-2" data-testid="meeting-error">{error}</p>}
      {result && (
        <div className="mt-3 text-sm" data-testid="meeting-result" aria-live="polite">
          <p className="text-xs text-slate-400">{result.lines} lines read, {result.speakers.length} speaker{result.speakers.length === 1 ? '' : 's'} found.</p>
          <h4 className="font-semibold mt-2">Action points ({result.actions.length})</h4>
          {result.actions.length === 0 ? <p className="text-slate-300">None found. Only explicit statements like "I will send..." or "Name to confirm..." are picked up.</p> : (
            <ol className="list-decimal pl-5 space-y-2">{result.actions.map((a, i) => (
              <li key={i} data-testid="meeting-action">
                <span className="font-semibold">{a.owner}</span>{a.ownerSource === 'not stated' && <span className="text-xs text-amber-200"> (owner not stated)</span>}: {a.task}
                <span className="block text-xs text-slate-300">Due as said: {a.due ?? 'not stated'}. Line {a.line}. Quote: "{a.quote}"</span>
              </li>))}</ol>
          )}
          {result.decisions.length > 0 && <><h4 className="font-semibold mt-3">Decisions ({result.decisions.length})</h4><ul className="list-disc pl-5" data-testid="meeting-decisions">{result.decisions.map((d, i) => <li key={i}>{d.text} <span className="text-xs text-slate-300">Line {d.line}.</span></li>)}</ul></>}
          {result.questions.length > 0 && <><h4 className="font-semibold mt-3">Open questions ({result.questions.length})</h4><p className="text-xs text-slate-400">Not checked whether they were answered later.</p><ul className="list-disc pl-5" data-testid="meeting-questions">{result.questions.map((x, i) => <li key={i}>{x.text} <span className="text-xs text-slate-300">Line {x.line}.</span></li>)}</ul></>}
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" className="bg-slate-700 rounded px-3 py-1.5 text-sm" onClick={copy}>Copy as text</button>
            <button type="button" className="bg-slate-700 rounded px-3 py-1.5 text-sm" onClick={download}>Download CSV</button>
          </div>
          <div className="mt-4 rounded border border-slate-700 bg-slate-900 p-3" data-testid="slack-post">
            <p className="font-semibold">Post to Slack (incoming webhook)</p>
            <p className="text-xs text-amber-200 mt-1">Tested against a stand-in Slack receiver, not a live Slack workspace. It posts once, only when you tick the approval and press the button. You paste your own Slack incoming-webhook address. It is a secret: it goes to our page only to make this one post, is not stored on our server, and is kept in this browser only if you tick Remember.</p>
            <label className="block mt-2 text-xs">Slack incoming-webhook address
              <input type="password" autoComplete="off" spellCheck={false} aria-label="Slack incoming-webhook address" className="block w-full rounded bg-slate-800 p-2 mt-1 text-sm" value={hook} placeholder="https://hooks.slack.com/services/..." onChange={(e) => { setHook(e.target.value); setSlackMsg(null); }} />
            </label>
            <label className="block mt-2 text-xs"><input type="checkbox" checked={remember} onChange={(e) => { setRemember(e.target.checked); if (!e.target.checked) forgetWebhook(); }} /> Remember this address in this browser</label>
            <label className="block mt-1 text-xs"><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} /> I approve posting these action points to that Slack channel (fictional data only)</label>
            <div className="flex gap-2 mt-2">
              <button type="button" className="bg-emerald-800 hover:bg-emerald-700 rounded px-3 py-1.5 text-sm disabled:opacity-40" disabled={slackBusy || !approve || hook.trim().length < 10} onClick={toSlack}>{slackBusy ? 'Posting...' : 'Post to Slack'}</button>
              <button type="button" className="bg-slate-700 rounded px-3 py-1.5 text-sm" onClick={() => { forgetWebhook(); setHook(''); setRemember(false); setSlackMsg(null); }}>Forget the address</button>
            </div>
            {slackMsg && <p role={slackMsg.ok ? 'status' : 'alert'} className={'text-sm mt-2 ' + (slackMsg.ok ? 'text-emerald-200' : 'text-amber-200')} data-testid="slack-result">{slackMsg.text}</p>}
          </div>
          {copied && <p role="status" className="text-emerald-200 text-xs mt-2" data-testid="meeting-copied">{copied}</p>}
        </div>
      )}
    </div>
  );
}

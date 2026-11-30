import React from 'react';
import { startLocalTranscription, VoiceSetupError, type TranscriberHandle } from '../lib/voice/voskTranscriber';
import { redactPii } from '../lib/voice/piiRedact';
import { resolveVoiceCommand, VOICE_COMMANDS, EXTRA_VOICE_COMMANDS, type ResolvedVoiceCommand } from '../lib/voice/voiceCommands';

export { resolveVoiceCommand };

// Voice commands with local, on-device transcription (Vosk). PII is redacted
// before the editable preview; a person checks the text and confirms before
// anything happens. Voice can never approve, reject, pay, send, hold or
// delete. Raw audio never leaves the tab and is never stored.
export function voiceFailureMessage(e: unknown): string {
  const kind = e instanceof VoiceSetupError ? e.kind : 'engine';
  if (kind === 'no_mic') return 'Microphone not available on this device or browser. Type the command below instead.';
  if (kind === 'denied') return 'Microphone access is blocked. Allow the microphone for this site in your browser settings, or type the command below.';
  if (kind === 'timeout') return 'The speech model took too long to load. Type the command below instead, or try again on a faster connection.';
  return 'The local speech engine could not start here. Type the command below instead.';
}

export function VoiceCommandPanel() {
  const [text, setText] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [preview, setPreview] = React.useState<ResolvedVoiceCommand | null>(null);
  const [listening, setListening] = React.useState(false);
  const [piiNote, setPiiNote] = React.useState('');
  const handleRef = React.useRef<TranscriberHandle | null>(null);

  React.useEffect(() => () => handleRef.current?.stop(), []);

  async function startListening() {
    setMessage('Checking the microphone, then loading the local speech model (about 40 MB the first time, up to a minute)...');
    try {
      const handle = await startLocalTranscription({
        onFinal: (said) => {
          // Redact before the text ever reaches the editable preview.
          const red = redactPii(said);
          setText(red.redacted);
          setPiiNote(red.pii_found.length ? `Hidden before preview: ${red.pii_found.map((p) => p.placeholder).join(', ')}.` : '');
          setPreview(null);
          setListening(false);
          setMessage('Heard it. Check the command, then open.');
          handleRef.current?.stop();
          handleRef.current = null;
        },
        onError: (m) => { setListening(false); setMessage(m); },
      });
      handleRef.current = handle;
      setListening(true);
      setMessage('Listening locally. Say for example: open documents.');
    } catch (e) {
      setListening(false);
      setMessage(voiceFailureMessage(e));
    }
  }

  function stopListening() {
    handleRef.current?.stop();
    handleRef.current = null;
    setListening(false);
    setMessage('Stopped. Type the command below instead if you like.');
  }

  function onEdit(v: string) {
    // Redaction applies to typed text too: the preview never shows raw PII.
    const red = redactPii(v);
    setText(red.redacted);
    setPiiNote(red.pii_found.length ? `Hidden before preview: ${red.pii_found.map((p) => p.placeholder).join(', ')}.` : '');
    setPreview(null);
    setMessage('');
  }

  return (
    <section className="command-tool rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
      <h2 className="text-xl font-semibold">Open a tool</h2>
      <p className="mt-2 text-slate-300">Speak or type a command. Check it, then open.</p>
      <label className="block mt-5">
        Your command
        <input aria-label="Your command" className="block w-full rounded-xl border border-slate-600 bg-slate-800 p-3 mt-2" value={text} onChange={(e) => onEdit(e.target.value)} placeholder="open documents" autoComplete="off" />
      </label>
      {piiNote && <p role="status" className="mt-2 text-sm text-amber-300">{piiNote}</p>}
      <div className="flex flex-wrap gap-2 mt-3">
        <button type="button" className="rounded-xl bg-emerald-800 px-4 py-2 text-sm disabled:opacity-40" onClick={listening ? stopListening : startListening}>
          {listening ? 'Stop listening' : 'Speak the command'}
        </button>
        {VOICE_COMMANDS.filter((c) => c.kind === 'navigate').map((c) => (
          <button type="button" className="rounded-xl border border-slate-600 px-3 py-2 text-sm" key={c.command_id} onClick={() => { setText(c.example); setPreview(null); setMessage(''); }}>
            {c.command_id === 'open_agents' ? 'AI team' : c.name.replace('Open ', '')}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 mt-3" aria-label="More commands" data-testid="more-commands">
        {EXTRA_VOICE_COMMANDS.map((c) => (
          <button type="button" className="rounded-xl border border-slate-600 px-3 py-2 text-xs" key={c.command_id} onClick={() => { setText(c.example); setPreview(null); setMessage(''); }}>{c.example}</button>
        ))}
      </div>
      <button className="bg-emerald-800 rounded-xl px-5 py-3 mt-5 disabled:opacity-40" disabled={!text.trim()} onClick={() => { const v = resolveVoiceCommand(text); setPreview(v); setMessage(v ? '' : 'Try "open documents". No action taken.'); }}>
        Check command
      </button>
      {preview && (
        <div className="mt-4 rounded-xl border border-emerald-700 p-4">
          <p>{preview.preview}</p>
          <button type="button" className="underline inline-block mb-3 py-1" onClick={() => { try { if ('speechSynthesis' in window) { window.speechSynthesis.speak(new SpeechSynthesisUtterance(preview.preview)); setMessage('Reading aloud.'); } else setMessage('Spoken answers are not available in this browser. The text above is the answer.'); } catch { setMessage('Spoken answers are not available in this browser. The text above is the answer.'); } }}>Read aloud</button>
          {preview.href && <a className="inline-block bg-emerald-800 rounded-xl px-5 py-3 mt-3" href={preview.href}>Open {preview.command.name.replace('Open ', '')}</a>}
        </div>
      )}
      {message && <p role="status" className="mt-3">{message}</p>}
      <details className="mt-5 text-sm">
        <summary>Speech & safeguards</summary>
        <p className="mt-3">Speech-to-text runs on this device with the open-source Vosk engine. Your audio never leaves this tab and is never stored. ID numbers, phone numbers, bank accounts and emails are hidden before the preview.</p>
        <p className="mt-2">This tool opens pages and prepares reads or drafts. It cannot approve, reject, pay, send, hold or delete. Nothing runs until you confirm.</p>
      </details>
    </section>
  );
}

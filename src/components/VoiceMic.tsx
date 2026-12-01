import React from 'react';
import { Mic } from 'lucide-react';
import { startLocalTranscription, type TranscriberHandle } from '../lib/voice/voskTranscriber';
import { redactPii } from '../lib/voice/piiRedact';
import { resolveSpoken, type VoicePage } from '../lib/voice/voiceCommands';
import { voiceFailureMessage } from './VoiceCommandPanel';

// One tap, speak, the app opens the page. Same on-device Vosk flow as the Voice page. Voice can only open pages:
// the blocked-word rule still stops approve, reject, pay, send, hold and delete. Raw audio never leaves the tab.
export function VoiceMic({ pages, onGo }: { pages: VoicePage[]; onGo: (href: string) => void }) {
  const [open, setOpen] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const [msg, setMsg] = React.useState('');
  const [text, setText] = React.useState('');
  const handle = React.useRef<TranscriberHandle | null>(null);
  React.useEffect(() => () => handle.current?.stop(), []);

  function act(said: string) {
    const red = redactPii(said).redacted;
    const r = resolveSpoken(red, pages);
    if (r?.href) { setMsg(`Opening ${r.label}.`); setOpen(false); setText(''); onGo(r.href); return; }
    if (r) { setMsg(`${r.label}: ${r.note} Open the Voice page to run it.`); return; }
    setMsg(`No page matched "${red}". Nothing was done. Try "open claims".`);
  }
  async function start() {
    setOpen(true);
    if (listening) { handle.current?.stop(); handle.current = null; setListening(false); setMsg('Stopped.'); return; }
    setMsg('Loading the local speech model (about 40 MB the first time)...');
    try {
      const h = await startLocalTranscription({
        onFinal: (said) => { setListening(false); handle.current?.stop(); handle.current = null; act(said); },
        onError: (m) => { setListening(false); setMsg(m); },
      });
      handle.current = h; setListening(true); setMsg('Listening. Say for example: open documents.');
    } catch (e) { setListening(false); setMsg(voiceFailureMessage(e)); }
  }
  return (
    <div className="voice-mic">
      <button type="button" className={`voice-mic-btn${listening ? ' is-listening' : ''}`} aria-label="Speak a command" aria-pressed={listening} title="Speak a command, for example: open documents" onClick={start}><Mic size={20} aria-hidden="true" /></button>
      {open && (
        <div className="voice-mic-pop" role="region" aria-label="Voice command">
          <p role="status">{msg}</p>
          <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) act(text); }}>
            <input aria-label="Type a command" value={text} onChange={(e) => setText(e.target.value)} placeholder="open documents" autoComplete="off" />
          </form>
          <button type="button" className="voice-mic-close" onClick={() => { handle.current?.stop(); handle.current = null; setListening(false); setOpen(false); }}>Close</button>
        </div>
      )}
    </div>
  );
}

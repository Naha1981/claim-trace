// Local, on-device speech-to-text with the vendored Vosk browser build
// (public/vendor/vosk/vosk.js + public/voice-models). Replaces the browser
// Web Speech API, which sends audio to a cloud service in Chrome. Nothing
// leaves the device: audio stays in the tab, only confirmed redacted text
// goes to the API. If the engine or model cannot load, the panel says so
// and typed input remains; a transcript is never invented.

export interface TranscriberHandle {
  stop: () => void;
}

interface VoskResultMessage { result?: { text?: string } }
interface VoskGlobal {
  // The vendored build is the async worker-based vosk-browser: results are
  // EVENTS ('result' / 'partialresult'), never return values.
  createModel: (url: string) => Promise<{
    KaldiRecognizer: new (sampleRate: number) => {
      acceptWaveform: (audio: AudioBuffer) => void;
      on: (event: 'result' | 'partialresult', listener: (message: VoskResultMessage) => void) => void;
      retrieveFinalResult: () => void;
      remove?: () => void;
    };
    setLogLevel?: (n: number) => void;
  }>;
}

declare global {
  interface Window { Vosk?: VoskGlobal }
}

let modelPromise: Promise<NonNullable<Window['Vosk']> extends never ? never : Awaited<ReturnType<VoskGlobal['createModel']>>> | null = null;

async function loadVoskScript(): Promise<void> {
  if (window.Vosk) return;
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/vosk/vosk.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('The local speech engine file could not be loaded.'));
    document.head.appendChild(s);
  });
}

export const MODEL_LOAD_TIMEOUT_MS = 60_000;

export class VoiceSetupError extends Error {
  constructor(public readonly kind: 'no_mic' | 'denied' | 'timeout' | 'engine', message: string) { super(message); }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new VoiceSetupError('timeout', 'The local speech model did not finish loading.')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function loadModel(timeoutMs = MODEL_LOAD_TIMEOUT_MS) {
  modelPromise ??= withTimeout((async () => {
    await loadVoskScript();
    const model = await window.Vosk!.createModel('/voice-models/vosk-model-small-en-us-0.15.tar.gz');
    model.setLogLevel?.(-1);
    return model;
  })(), timeoutMs);
  // A failed or timed-out load must not be cached, so a later try starts fresh.
  modelPromise.catch(() => { modelPromise = null; });
  return modelPromise;
}

/** Opens the microphone first, so a missing or blocked mic is reported at once, before any large download. */
async function openMic(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new VoiceSetupError('no_mic', 'No microphone is available in this browser.');
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    const name = (e as { name?: string })?.name ?? '';
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new VoiceSetupError('denied', 'Microphone access is blocked.');
    throw new VoiceSetupError('no_mic', 'No microphone was found.');
  }
}

export interface TranscribeCallbacks {
  onFinal: (text: string) => void;
  onError: (message: string) => void;
}

// Start local transcription. Resolves to a handle once the mic is live.
export async function startLocalTranscription(cb: TranscribeCallbacks): Promise<TranscriberHandle> {
  const stream = await openMic();
  let model: Awaited<ReturnType<typeof loadModel>>;
  try {
    model = await loadModel();
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e instanceof VoiceSetupError ? e : new VoiceSetupError('engine', 'The local speech engine could not start.');
  }
  const ctx = new AudioContext({ sampleRate: 16000 });
  const source = ctx.createMediaStreamSource(stream);
  const recognizer = new model.KaldiRecognizer(ctx.sampleRate);
  // Results arrive asynchronously as 'result' events (endpointed utterances).
  recognizer.on('result', (message) => {
    const text = message?.result?.text;
    if (text?.trim()) cb.onFinal(text.trim());
  });
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  processor.onaudioprocess = (e) => {
    try {
      recognizer.acceptWaveform(e.inputBuffer);
    } catch { /* keep listening; a bad frame is not a failure */ }
  };
  source.connect(processor);
  processor.connect(ctx.destination);
  return {
    stop: () => {
      try { recognizer.retrieveFinalResult(); recognizer.remove?.(); } catch { /* already gone */ }
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
    },
  };
}

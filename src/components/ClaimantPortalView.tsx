import React from 'react';
import { CheckCircle2, Circle, CircleDot, Copy, FileUp, MessageCircle, Monitor, ShieldCheck, Video } from 'lucide-react';
import { sha256Hex } from '../lib/engine/lawrenceChecks';
import { safeErrorText } from '../lib/friendlyError';
import {
  CONSENT_SCOPES, issueOtp, verifyOtp, withdrawConsent,
  type ConsentReceipt, type ConsentScope, type OtpChallenge,
} from '../lib/engine/otpConsent';
import {
  LIVENESS_NOTE, PATH_LABEL, livenessChallenge, missingDocumentsDraft, packProgress, statusSteps, whatsappTranscript,
  type CapturedDocument, type DeathPath, type LivenessChallenge, type LivenessStatus,
} from '../lib/engine/claimantPortal';

// Claimant portal (SAMPLE). One step at a time, on the web or WhatsApp.
// Nothing leaves this browser: no SMS, no WhatsApp message, no upload.

const STEPS = ['Start', 'Consent', 'Documents', 'Selfie video', 'Status'] as const;
type Step = 0 | 1 | 2 | 3 | 4;

const SAMPLE_REF = 'SYN-CL-20461';

async function seal(file: File, id: string): Promise<CapturedDocument> {
  return { id, file_name: file.name, bytes: file.size, sha256: await sha256Hex(await file.arrayBuffer()), captured_at: new Date().toISOString() };
}

function sampleFile(name: string, type: string): File {
  return new File([`SAMPLE ${name} ${Date.now()} (fictional, for the demo only)`], name, { type });
}

async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch { return false; }
}

export function ClaimantPortalView() {
  const [step, setStep] = React.useState<Step>(0);
  const [channel, setChannel] = React.useState<'web' | 'whatsapp'>('web');
  const [path, setPath] = React.useState<DeathPath>('natural');
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [startError, setStartError] = React.useState('');
  const scopesFor = (p: DeathPath): ConsentScope[] => (p === 'unnatural' ? ['home_affairs', 'bank', 'doctor', 'police'] : ['home_affairs', 'bank', 'doctor']);
  const [scopes, setScopes] = React.useState<ConsentScope[]>(scopesFor('natural'));
  const [challenge, setChallenge] = React.useState<OtpChallenge | null>(null);
  const [sampleCode, setSampleCode] = React.useState('');
  const [typed, setTyped] = React.useState('');
  const [otpMsg, setOtpMsg] = React.useState('');
  const [receipt, setReceipt] = React.useState<ConsentReceipt | null>(null);
  const [docs, setDocs] = React.useState<Record<string, CapturedDocument>>({});
  const [live, setLive] = React.useState<LivenessStatus>('not_started');
  const [liveDoc, setLiveDoc] = React.useState<CapturedDocument | null>(null);
  const [liveChallenge, setLiveChallenge] = React.useState<LivenessChallenge | null>(null);
  const [completeAt, setCompleteAt] = React.useState<string | undefined>();
  const [note, setNote] = React.useState('');
  const chatRef = React.useRef<HTMLOListElement>(null);

  const consentOk = !!receipt && !receipt.withdrawn_at;
  const progress = packProgress(path, docs);
  const status = statusSteps({ consent: consentOk, pack_complete: progress.complete, liveness: live, documents_complete_at: completeAt, now: new Date() });
  const draft = missingDocumentsDraft({ first_name: name, claim_ref: SAMPLE_REF, missing: progress.missing, liveness_done: live === 'captured_for_review' });
  const chat = whatsappTranscript({ first_name: name, claim_ref: SAMPLE_REF, path, consent_scopes: scopes.map((s) => CONSENT_SCOPES[s]), consent: consentOk, progress, liveness: live, challenge: liveChallenge });

  React.useEffect(() => {
    if (!completeAt && consentOk && progress.complete && live === 'captured_for_review') setCompleteAt(new Date().toISOString());
  }, [completeAt, consentOk, progress.complete, live]);
  React.useEffect(() => { const el = chatRef.current; if (el) el.scrollTop = el.scrollHeight; }, [chat.length]);
  React.useEffect(() => { if (step === 3 && !liveChallenge) setLiveChallenge(livenessChallenge(new Date())); }, [step, liveChallenge]);

  const fillSample = () => { setName('Thandi'); setPhone('082 000 1234'); setStartError(''); };
  const start = () => {
    if (!name.trim()) return setStartError('Enter your first name.');
    if (phone.replace(/\D/g, '').length < 9) return setStartError('Enter a phone number that can receive a code.');
    setStartError(''); setScopes(scopesFor(path)); setStep(1);
  };
  const sendCode = () => {
    try {
      const r = issueOtp({ claim_ref: SAMPLE_REF, phone, scopes, now: new Date() });
      setChallenge(r.challenge); setSampleCode(r.code); setTyped(''); setOtpMsg('');
    } catch (e) { setOtpMsg(safeErrorText(e, 'Could not send a code.')); }
  };
  const agree = () => {
    if (!challenge) return;
    const r = verifyOtp(challenge, typed, new Date());
    if (r.ok) { setReceipt(r.receipt); setChallenge(null); setSampleCode(''); setOtpMsg(''); }
    else { setChallenge(r.challenge); setOtpMsg(r.message); if (r.reason === 'locked' || r.reason === 'expired') setSampleCode(''); }
  };
  const onDoc = async (id: string, f?: File | null) => { if (f) { const d = await seal(f, id); setDocs((x) => ({ ...x, [id]: d })); } };
  const sampleDocs = async () => {
    const out: Record<string, CapturedDocument> = { ...docs };
    for (const d of progress.documents.filter((x) => x.required)) out[d.id] = await seal(sampleFile(`${d.id}.jpg`, 'image/jpeg'), d.id);
    setDocs(out);
  };
  const onVideo = async (f?: File | null) => { if (f) { setLiveDoc(await seal(f, 'selfie_video')); setLive('captured_for_review'); } };
  const reset = () => {
    setStep(0); setName(''); setPhone(''); setChallenge(null); setSampleCode(''); setReceipt(null); setDocs({});
    setLive('not_started'); setLiveDoc(null); setLiveChallenge(null); setCompleteAt(undefined); setNote(''); setTyped(''); setOtpMsg('');
  };
  const canOpen = (i: number) => i === 0 || (i === 1 && !!name) || (i >= 2 && consentOk);

  return (
    <section className="cp" aria-label="Claimant portal">
      <div className="cp-bar">
        <span className="sm-badge sm-syn">SAMPLE · nothing is sent</span>
        <div className="cp-channel" role="tablist" aria-label="Channel">
          <button type="button" role="tab" aria-selected={channel === 'web'} onClick={() => setChannel('web')}><Monitor size={16} aria-hidden /> Web</button>
          <button type="button" role="tab" aria-selected={channel === 'whatsapp'} onClick={() => setChannel('whatsapp')}><MessageCircle size={16} aria-hidden /> WhatsApp</button>
        </div>
        <button type="button" className="ct-btn ct-btn-secondary" onClick={reset}>Start again</button>
      </div>

      <div className={`cp-layout cp-show-${channel}`}>
        <div className="cp-phone" data-testid="cp-web">
          <ol className="cp-steps" aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s}>
                <button type="button" aria-current={step === i ? 'step' : undefined} disabled={!canOpen(i)} onClick={() => setStep(i as Step)}>
                  <span className="cp-num">{i + 1}</span>{s}
                </button>
              </li>
            ))}
          </ol>

          {step === 0 && (
            <div className="cp-card">
              <h2>Claim for a funeral policy</h2>
              <p>We are sorry for your loss. This takes about 10 minutes. You can stop and come back.</p>
              <fieldset className="cp-paths">
                <legend>What happened?</legend>
                {(Object.keys(PATH_LABEL) as DeathPath[]).map((p) => (
                  <label key={p} className={path === p ? 'on' : ''}><input type="radio" name="cp-path" checked={path === p} onChange={() => setPath(p)} />{PATH_LABEL[p]}</label>
                ))}
              </fieldset>
              <label className="cp-field">Your first name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" /></label>
              <label className="cp-field">Your cellphone number<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" /></label>
              {startError && <p role="alert" className="cp-bad">{startError}</p>}
              <div className="cp-actions">
                <button type="button" className="ct-btn ct-btn-primary" onClick={start} data-testid="cp-start">Start my claim</button>
                <button type="button" className="ct-btn ct-btn-secondary" onClick={fillSample}>Fill with sample</button>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="cp-card" data-testid="cp-consent">
              <h2>Your OK to check</h2>
              <p>To pay quickly, we check these things. We only check what you tick.</p>
              <ul className="cp-scopes">
                {scopesFor(path).map((s) => (
                  <li key={s}><label><input type="checkbox" checked={scopes.includes(s)} disabled={consentOk} onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))} />{CONSENT_SCOPES[s]}</label></li>
                ))}
              </ul>
              {!consentOk && !challenge && <button type="button" className="ct-btn ct-btn-primary" onClick={sendCode} data-testid="cp-send-code">Send me a code</button>}
              {challenge && (
                <div className="cp-otp">
                  <p>We sent a 6-digit code to {challenge.phone_masked}. It works for 5 minutes.</p>
                  {sampleCode && <p className="cp-sample-code" data-testid="cp-sample-code">Sample code: <b>{sampleCode}</b> (no SMS is sent in the sample)</p>}
                  <label className="cp-field">Code<input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} aria-label="6-digit code" /></label>
                  <div className="cp-actions">
                    <button type="button" className="ct-btn ct-btn-primary" onClick={agree} data-testid="cp-agree">I agree</button>
                    <button type="button" className="ct-btn ct-btn-secondary" onClick={sendCode}>Send a new code</button>
                  </div>
                </div>
              )}
              {otpMsg && <p role="alert" className="cp-bad" data-testid="cp-otp-msg">{otpMsg}</p>}
              {receipt && (
                <div className={`cp-receipt ${receipt.withdrawn_at ? 'off' : ''}`} data-testid="cp-receipt">
                  <ShieldCheck size={20} aria-hidden />
                  <div>
                    <b>{receipt.withdrawn_at ? 'Consent withdrawn' : 'Consent recorded'}</b>
                    <p>{receipt.withdrawn_at ? `Withdrawn ${new Date(receipt.withdrawn_at).toLocaleString('en-ZA')}. No further checks will run.` : `Valid until ${new Date(receipt.valid_until).toLocaleDateString('en-ZA')}. Receipt ${receipt.receipt_hash.slice(0, 12)}`}</p>
                  </div>
                  {!receipt.withdrawn_at && <button type="button" className="ct-btn ct-btn-secondary" onClick={() => setReceipt(withdrawConsent(receipt, new Date()))}>Withdraw</button>}
                </div>
              )}
              {consentOk && <div className="cp-actions"><button type="button" className="ct-btn ct-btn-primary" onClick={() => setStep(2)}>Next: documents</button></div>}
            </div>
          )}

          {step === 2 && (
            <div className="cp-card" data-testid="cp-docs">
              <h2>Documents</h2>
              <p>{progress.required_done} of {progress.required_total} needed. Each one is sealed the moment it arrives, so nobody can change it later.</p>
              <div className="cp-meter" aria-hidden><span style={{ width: `${(progress.required_done / progress.required_total) * 100}%` }} /></div>
              <ul className="cp-docs">
                {progress.documents.map((d) => (
                  <li key={d.id} className={d.captured ? 'done' : ''} data-testid={`cp-doc-${d.id}`}>
                    <div><b>{d.label}{!d.required && <small> · if you have it</small>}</b><span>{d.captured ? `Sealed · ${d.captured.sha256.slice(0, 8)}` : d.hint}</span></div>
                    <label className="ct-btn ct-btn-secondary cp-file">
                      {d.captured ? <CheckCircle2 size={16} aria-hidden /> : <FileUp size={16} aria-hidden />} {d.captured ? 'Replace' : 'Add photo'}
                      <input type="file" accept="image/*,application/pdf" capture="environment" aria-label={`Add ${d.label}`} onChange={(e) => void onDoc(d.id, e.target.files?.[0])} />
                    </label>
                  </li>
                ))}
              </ul>
              <div className="cp-actions">
                {progress.complete
                  ? <button type="button" className="ct-btn ct-btn-primary" onClick={() => setStep(3)}>Next: selfie video</button>
                  : <button type="button" className="ct-btn ct-btn-secondary" onClick={() => void sampleDocs()} data-testid="cp-sample-docs">Use sample photos</button>}
              </div>
              {!progress.complete && (
                <details className="network-info">
                  <summary>Staff view: message asking for what is missing</summary>
                  <pre className="cp-draft" data-testid="cp-draft">{draft}</pre>
                  <button type="button" className="ct-btn ct-btn-secondary" onClick={async () => setNote((await copyText(draft)) ? 'Copied. A person sends it.' : 'Copy failed: select the text instead.')}><Copy size={14} aria-hidden /> Copy message</button>
                  {note && <span className="cp-note" role="status">{note}</span>}
                </details>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="cp-card" data-testid="cp-live">
              <h2>A short selfie video</h2>
              <p>This shows us it is really you, so nobody can claim in your name.</p>
              {liveChallenge && <p className="cp-challenge" data-testid="cp-challenge">{liveChallenge.text}</p>}
              <div className="cp-actions">
                <label className="ct-btn ct-btn-primary cp-file"><Video size={16} aria-hidden /> {liveDoc ? 'Record again' : 'Record video'}
                  <input type="file" accept="video/*" capture="user" aria-label="Record selfie video" onChange={(e) => void onVideo(e.target.files?.[0])} />
                </label>
                {!liveDoc && <button type="button" className="ct-btn ct-btn-secondary" onClick={() => void onVideo(sampleFile('selfie.mp4', 'video/mp4'))} data-testid="cp-sample-video">Use sample video</button>}
              </div>
              {liveDoc && (
                <div className="cp-receipt" data-testid="cp-live-done">
                  <ShieldCheck size={20} aria-hidden />
                  <div><b>Video in · sealed {liveDoc.sha256.slice(0, 8)}</b><p>{LIVENESS_NOTE}</p></div>
                </div>
              )}
              {liveDoc && <div className="cp-actions"><button type="button" className="ct-btn ct-btn-primary" onClick={() => setStep(4)}>See my claim status</button></div>}
            </div>
          )}

          {step === 4 && (
            <div className="cp-card" data-testid="cp-status">
              <h2>Claim {SAMPLE_REF}</h2>
              {status.clock_text && <p className="cp-clock">{status.clock_text}</p>}
              <ol className="cp-track">
                {status.steps.map((s) => (
                  <li key={s.id} className={`cp-t-${s.state}`}>
                    {s.state === 'done' ? <CheckCircle2 size={18} aria-hidden /> : s.state === 'current' ? <CircleDot size={18} aria-hidden /> : <Circle size={18} aria-hidden />}
                    <span>{s.label}</span>
                  </li>
                ))}
              </ol>
              <p className="cp-small">A person decides every claim. You will get a message the moment anything changes. Reply HELP to talk to someone.</p>
            </div>
          )}
        </div>

        <aside className="cp-wa" aria-label="WhatsApp view" data-testid="cp-whatsapp">
          <div className="cp-wa-head"><MessageCircle size={16} aria-hidden /> Funeral claims · WhatsApp</div>
          <ol className="cp-chat" ref={chatRef}>
            {chat.map((m, i) => <li key={i} className={`cp-msg cp-${m.from}`}>{m.text}</li>)}
          </ol>
          <p className="cp-small">The same steps on WhatsApp. Needs a WhatsApp Business account once contracted; nothing is sent from this sample.</p>
        </aside>
      </div>
    </section>
  );
}

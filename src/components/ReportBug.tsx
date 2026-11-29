// In-app "Report a bug": summary, steps, severity, optional screenshot.
// Reports go to this server only and are triaged by a person.
import * as React from 'react';
import { Bug } from 'lucide-react';
import { submitBugReport, trackEvent } from '../lib/observability';

const SEVERITIES = [
  { id: 'cosmetic', label: 'Cosmetic - looks wrong, works fine' },
  { id: 'annoying', label: 'Annoying - works, but gets in the way' },
  { id: 'blocking', label: 'Blocking - I cannot continue' },
  { id: 'data_concern', label: 'Data concern - wrong or exposed information' },
] as const;

export function ReportBugButton() {
  const [open, setOpen] = React.useState(false);
  const [summary, setSummary] = React.useState('');
  const [steps, setSteps] = React.useState('');
  const [severity, setSeverity] = React.useState<(typeof SEVERITIES)[number]['id']>('annoying');
  const [shot, setShot] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);

  async function submit() {
    setBusy(true); setProblem(null);
    const r = await submitBugReport({ summary, steps, severity, screenshot: shot });
    setBusy(false);
    if (r.ok) { setDone(r.message); setSummary(''); setSteps(''); setShot(null); }
    else setProblem(r.message);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setOpen(true); setDone(null); trackEvent('bug_report_opened', { screen: window.location.pathname }); }}
        aria-label="Report a bug"
        title="Report a bug"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '4px 10px', borderRadius: 6, border: '1px solid #ccc', background: 'transparent', cursor: 'pointer' }}
      >
        <Bug size={14} aria-hidden /> Report a bug
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="Report a bug" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 }}>
          <div style={{ background: '#fff', color: '#111', borderRadius: 10, padding: 20, width: 440, maxWidth: '92vw', maxHeight: '86vh', overflowY: 'auto' }}>
            <h2 style={{ fontSize: 16, fontWeight: 700, marginTop: 0 }}>Report a bug</h2>
            <p style={{ fontSize: 12, color: '#555' }}>
              Goes to this server only and a person triages every report. Leave out ID numbers,
              phone numbers and emails - anything that looks like one is masked before it is saved.
            </p>
            {done ? (
              <>
                <p role="status" style={{ color: '#166534' }}>{done}</p>
                <button type="button" onClick={() => setOpen(false)}>Close</button>
              </>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                <label style={{ display: 'block', fontSize: 13, marginBottom: 8 }}>
                  What went wrong?
                  <input required value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={300}
                    placeholder="Save button does nothing" style={{ display: 'block', width: '100%', marginTop: 4, padding: 6 }} />
                </label>
                <label style={{ display: 'block', fontSize: 13, marginBottom: 8 }}>
                  Steps - what you clicked, what you expected, what happened
                  <textarea required value={steps} onChange={(e) => setSteps(e.target.value)} rows={4}
                    placeholder={'1. Open a claim\n2. Click Save\n3. Nothing happens'} style={{ display: 'block', width: '100%', marginTop: 4, padding: 6 }} />
                </label>
                <label style={{ display: 'block', fontSize: 13, marginBottom: 8 }}>
                  Severity
                  <select value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)} style={{ display: 'block', width: '100%', marginTop: 4, padding: 6 }}>
                    {SEVERITIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
                <label style={{ display: 'block', fontSize: 13, marginBottom: 12 }}>
                  Screenshot (optional, PNG/JPEG under 2 MB)
                  <input type="file" accept="image/png,image/jpeg" onChange={(e) => setShot(e.target.files?.[0] ?? null)} style={{ display: 'block', marginTop: 4 }} />
                </label>
                {problem && <p role="alert" style={{ color: '#b91c1c', fontSize: 13 }}>{problem}</p>}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
                  <button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}

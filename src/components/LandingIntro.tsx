import React from 'react';

// Public first-visit panel: what this is, how it works in three steps, and one
// worked AI agent run. Sample data only. Hiding it is per browser tab.
export function LandingIntro({ onOpenWorkedCase, onOpenMap }: { onOpenWorkedCase: () => void; onOpenMap: () => void }) {
  const [hidden, setHidden] = React.useState(() => {
    try { return sessionStorage.getItem('ct-intro-hidden') === '1'; } catch { return false; }
  });
  if (hidden) return null;
  const hide = () => { try { sessionStorage.setItem('ct-intro-hidden', '1'); } catch { /* ignore */ } setHidden(true); };
  return (
    <section data-testid="landing-intro" aria-label="What ClaimTrace does" style={{ background: 'white', border: '1px solid #c9d6cd', borderRadius: 12, padding: 20, margin: '0 0 16px' }}>
      <p style={{ color: '#355241', fontWeight: 700, letterSpacing: '.08em', fontSize: 12, margin: 0 }}>SAMPLE WORKSPACE · FICTIONAL DATA</p>
      <h2 style={{ margin: '6px 0 4px', fontSize: 22 }}>ClaimTrace shows an insurer the rands leaking out of its claims, and keeps the proof.</h2>
      <p style={{ margin: '0 0 12px' }}>People make every decision. The software checks the records and AI assists. Nothing below is real insurer data.</p>
      <ol style={{ margin: '0 0 12px', paddingLeft: 24, listStyle: 'decimal' }}>
        <li><strong>Bring claims in.</strong> Upload a file or connect an insurer feed.</li>
        <li><strong>Spot what looks wrong.</strong> Checks and AI agents flag claims for a person to review.</li>
        <li><strong>Prove what was saved.</strong> Two people sign off, and cash is matched to the bank.</li>
      </ol>
      <div data-testid="landing-agent-run" style={{ background: '#f5f2ea', border: '1px solid #e0d6bd', borderRadius: 8, padding: 12, margin: '0 0 12px' }}>
        <strong>A worked AI agent run (27 Nov 2026, fictional case SYN-RC-004)</strong>
        <ol style={{ margin: '6px 0 0', paddingLeft: 24, listStyle: 'decimal' }}>
          <li>A person approved one task: capture public map views of the Constitution Hill landmark.</li>
          <li>The agent captured a wide view and a close view and hashed both original screenshots.</li>
          <li>It handed them back for a person to review. Result: address match UNKNOWN. The agent did not decide anything about fraud.</li>
        </ol>
        <button type="button" onClick={onOpenMap} style={{ marginTop: 8, background: 'none', border: 0, color: '#355241', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>See the captures and their hashes</button>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={hide} style={{ background: '#355241', color: 'white', border: 0, borderRadius: 8, padding: '10px 16px', cursor: 'pointer' }}>Open the sample</button>
        <button type="button" onClick={onOpenWorkedCase} style={{ background: 'white', color: '#355241', border: '1px solid #355241', borderRadius: 8, padding: '10px 16px', cursor: 'pointer' }}>See a worked claim example</button>
      </div>
    </section>
  );
}

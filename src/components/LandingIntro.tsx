import React from 'react';
import { X } from 'lucide-react';
import { ShownIf } from '../lib/practiceScreens';

// First visit, signed out: one sentence on what ClaimTrace does and one way in.
// Hiding it is per browser tab.
export function LandingIntro({ onOpenWorkedCase }: { onOpenWorkedCase: () => void; onOpenMap?: () => void }) {
  const [hidden, setHidden] = React.useState(() => {
    try { return sessionStorage.getItem('ct-intro-hidden') === '1'; } catch { return false; }
  });
  if (hidden) return null;
  const hide = () => { try { sessionStorage.setItem('ct-intro-hidden', '1'); } catch { /* ignore */ } setHidden(true); };
  return (
    <section data-testid="landing-intro" aria-label="What ClaimTrace does" className="ct-welcome">
      <div>
        <strong>ClaimTrace finds the Rands leaking out of claims, and keeps the evidence.</strong>
        <p>Bring claims in. Checks flag what looks wrong. Two people sign off what was saved.</p>
      </div>
      <ShownIf route="/see-worked-case-example"><button type="button" className="ct-btn ct-btn-secondary" onClick={onOpenWorkedCase}>See a worked example</button></ShownIf>
      <button type="button" className="ct-icon-btn" aria-label="Hide introduction" onClick={hide}><X size={16} aria-hidden="true" /></button>
    </section>
  );
}

import React from 'react';
import { LogoLockup } from './v2/Logo';
import { ShownIf } from '../lib/practiceScreens';

export function PublicLandingPage({
  onOpenWorkedCase,
  onOpenWorkspace,
}: {
  onOpenWorkedCase: () => void;
  onOpenWorkspace: () => void;
}) {
  return (
    <main className="ct-app min-h-screen px-4 py-8 sm:px-6" data-testid="public-landing">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 py-8">
        <header className="v2">
          <LogoLockup />
        </header>
        <section className="ct-card" aria-labelledby="public-landing-title">
          <h1 id="public-landing-title">Welcome to ClaimTrace</h1>
          <p className="ct-muted mt-3">
            ClaimTrace finds leads for a person to review. It never decides a claim.
          </p>
        </section>
        <section className="ct-card" aria-labelledby="public-landing-choice">
          <h2 id="public-landing-choice">Choose how to continue</h2>
          <p className="ct-muted mt-2">Sign in to your workspace or create one.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <ShownIf route="/see-worked-case-example">
              <button type="button" className="ct-btn ct-btn-secondary" onClick={onOpenWorkedCase}>
                Explore a worked example (no sign-in)
              </button>
            </ShownIf>
            <button type="button" className="ct-btn ct-btn-primary" onClick={onOpenWorkspace}>
              Sign in or create an insurer workspace
            </button>
          </div>
          <ShownIf route="/see-worked-case-example">
            <p className="ct-muted mt-3">The worked example uses fictional sample data.</p>
          </ShownIf>
        </section>
      </div>
    </main>
  );
}

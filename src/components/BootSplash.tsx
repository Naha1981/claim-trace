import React from 'react';

// Branded first paint: index.html shows the same splash in plain HTML before
// the bundle loads, and App reuses this while workspace data loads, so a
// visitor sees one continuous loading state, then the dashboard.
// After a quiet spell the host can take up to about 30 seconds to wake, so the
// message changes over time and the page retries by itself.
export function BootSplash({ attempt = 0 }: { attempt?: number }) {
  const [seconds, setSeconds] = React.useState(0);
  React.useEffect(() => {
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const waking = seconds >= 5 || attempt > 0;
  const slow = seconds >= 45;
  return (
    <div className="ct-boot" role="status" aria-live="polite" aria-label="Loading ClaimTrace" data-testid="boot-splash">
      <img className="ct-boot-logo" src="/brand/claimtrace-icon.svg" alt="" width={56} height={56} />
      <div className="ct-boot-name">ClaimTrace</div>
      <div className="ct-boot-bar" aria-hidden="true"><span /></div>
      <div className="ct-boot-msg">
        {slow ? 'Still waking up. You can wait or try again.' : waking ? 'Waking the server. This can take up to 30 seconds.' : 'Loading your workspace…'}
      </div>
      {slow && (
        <button type="button" className="ct-boot-retry" onClick={() => location.reload()}>Try again</button>
      )}
      <noscript>
        <p className="ct-boot-msg">
          JavaScript is off. <a href="/review">Open the readable public review</a>.
        </p>
      </noscript>
    </div>
  );
}

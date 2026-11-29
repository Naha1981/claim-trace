import { useEffect, useState } from 'react';

/** Keep visible SLA readouts current without requiring a route change. */
export function useCurrentTime(intervalMs = 30_000): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const update = () => setNow(new Date().toISOString());
    const timer = window.setInterval(update, intervalMs);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, [intervalMs]);
  return now;
}

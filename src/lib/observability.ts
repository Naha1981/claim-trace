// Client wiring for self-hosted error logging and privacy-safe usage
// analytics. Everything posts to this server only; no external service.
// Analytics events are allowlisted server-side and never carry claim refs,
// names or free text.
import { authHeader } from './auth/clientAuth';
// Both calls carry the person's sign-in when there is one: on an insurer service the server refuses
// unsigned calls, so without it every insurer error report and usage step was silently dropped.

let sessionId: string | null = null;
export function analyticsSessionId(): string {
  if (!sessionId) {
    sessionId = sessionStorage.getItem('ct_analytics_session');
    if (!sessionId) {
      sessionId = `s-${crypto.randomUUID()}`;
      sessionStorage.setItem('ct_analytics_session', sessionId);
    }
  }
  return sessionId;
}

let idem = 0;
function key() { return `web-${Date.now()}-${++idem}`; }

export type TrackEvent =
  | 'screen_view' | 'claim_created' | 'claim_viewed' | 'checks_run' | 'decision_proposed'
  | 'decision_approved' | 'report_exported' | 'bug_report_opened' | 'login_succeeded' | 'login_failed';

export function trackEvent(event: TrackEvent, props: Record<string, string> = {}): void {
  fetch('/api/v1/analytics/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': key(), ...authHeader() },
    body: JSON.stringify({ event, props, session_id: analyticsSessionId() }),
  }).catch(() => { /* analytics never breaks the app */ });
}

export function reportClientError(message: string, route: string, stack?: string): void {
  fetch('/api/v1/errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': key(), ...authHeader() },
    body: JSON.stringify({ message: String(message).slice(0, 500), route, stack: stack ? String(stack).slice(0, 2000) : undefined, app_version: 'web-sample' }),
  }).catch(() => { /* logging never breaks the app */ });
}

let installed = false;
export function installErrorReporting(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (e) => {
    reportClientError(e.message || 'Unhandled error', window.location.pathname, e.error instanceof Error ? e.error.stack : undefined);
  });
  window.addEventListener('unhandledrejection', (e) => {
    reportClientError(`Unhandled promise rejection: ${String(e.reason).slice(0, 300)}`, window.location.pathname);
  });
}

export async function submitBugReport(input: {
  summary: string; steps: string; severity: 'cosmetic' | 'annoying' | 'blocking' | 'data_concern';
  screenshot?: File | null;
}): Promise<{ ok: boolean; message: string }> {
  let screenshot_base64: string | undefined;
  if (input.screenshot) {
    if (input.screenshot.size > 2 * 1024 * 1024) return { ok: false, message: 'Screenshot must be under 2 MB.' };
    const buf = await input.screenshot.arrayBuffer();
    let bin = '';
    new Uint8Array(buf).forEach((b) => { bin += String.fromCharCode(b); });
    screenshot_base64 = btoa(bin);
  }
  const res = await fetch('/api/v1/bug-reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': key(), ...authHeader() },
    body: JSON.stringify({
      summary: input.summary, steps: input.steps, severity: input.severity,
      route: window.location.pathname, app_version: 'web-sample', screenshot_base64,
    }),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, message: j?.error?.message ?? 'Could not send the report. Try again.' };
  return { ok: true, message: j?.note ?? 'Report sent. Thank you.' };
}

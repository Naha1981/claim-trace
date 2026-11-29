// First-party visit beacon. Anonymous: a random id in localStorage, no
// fingerprinting, no third-party calls. A shared link label (?ref=...) sticks
// for the session so the owner can see a labelled visit (e.g. a pilot link).
const ID_KEY = 'claimtrace-anon-id';
const TAG_KEY = 'claimtrace-visit-tag';

function anonId(): string {
  let id = localStorage.getItem(ID_KEY);
  if (!id) {
    id = (crypto.randomUUID?.() ?? `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 18)}`).replace(/[^a-f0-9-]/g, '');
    localStorage.setItem(ID_KEY, id);
  }
  return id;
}

export function visitTag(): string | undefined {
  const url = new URL(window.location.href);
  const fromUrl = url.searchParams.get('ref');
  if (fromUrl && /^[a-z0-9][a-z0-9-]{0,40}$/.test(fromUrl)) {
    sessionStorage.setItem(TAG_KEY, fromUrl);
    url.searchParams.delete('ref');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    return fromUrl;
  }
  return sessionStorage.getItem(TAG_KEY) ?? undefined;
}

async function beacon(type: 'page_view' | 'feature' | 'heartbeat', extra: Record<string, unknown> = {}): Promise<void> {
  try {
    await fetch('/api/v1/analytics/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': `an-${Date.now()}-${Math.random().toString(16).slice(2, 10)}` },
      body: JSON.stringify({ type, page: window.location.pathname, visitor: anonId(), tag: visitTag(), ...extra }),
      keepalive: true,
    });
  } catch { /* analytics never breaks the app */ }
}

let startedAt = 0;

export function installVisitAnalytics(): void {
  visitTag(); // capture a shared-link label on arrival
  startedAt = Date.now();
  const pageView = () => { startedAt = Date.now(); void beacon('page_view'); };
  pageView();
  window.addEventListener('popstate', pageView);
  // SPA route changes without popstate: poll the path lightly.
  let lastPath = window.location.pathname;
  window.setInterval(() => {
    if (window.location.pathname !== lastPath) { lastPath = window.location.pathname; pageView(); }
  }, 2000);
  // Time-on-site heartbeat every 30s while visible.
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void beacon('heartbeat', { duration_ms: Date.now() - startedAt });
  }, 30000);
}

export function trackFeature(feature: string): void {
  void beacon('feature', { feature });
}

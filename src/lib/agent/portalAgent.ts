/**
 * Portal fetch agent: a manager picks a portal and the data to fetch, approves
 * once, and the agent signs in, fetches the data and returns it with original
 * screenshots and SHA-256 proof.
 *
 * The practice portal runs fully inside this browser tab (same-origin static
 * pages). Credentials are used once and held only in memory; nothing is saved
 * or sent anywhere. Real insurer portals plug into the hosted worker after the
 * owner names the portal; never with credentials stored in the app or its DB.
 *
 * Everything here is SAMPLE ONLY on synthetic data.
 */

export interface DataScope {
  id: string;
  label: string;
  page: string;
  table: string;
}

export interface PortalConnector {
  id: string;
  name: string;
  kind: 'embedded' | 'hosted';
  status: 'ready' | 'awaiting_portal_name';
  basePath: string;
  loginUser: string;
  loginPass: string;
  loginSubmit: string;
  sessionCheck: string;
  scopes: DataScope[];
  note: string;
}

export const PORTAL_CONNECTORS: PortalConnector[] = [
  {
    id: 'practice-valley-mutual',
    name: 'Valley Mutual practice portal',
    kind: 'embedded',
    status: 'ready',
    basePath: 'practice-portal/',
    loginUser: '[data-agent="login-user"]',
    loginPass: '[data-agent="login-pass"]',
    loginSubmit: '[data-agent="login-submit"]',
    sessionCheck: '[data-agent="session-note"]',
    scopes: [
      { id: 'claims', label: 'Claims register', page: 'claims.html', table: '[data-agent="claims-table"]' },
      { id: 'payments', label: 'Payment history', page: 'payments.html', table: '[data-agent="payments-table"]' },
    ],
    note: 'Built-in practice portal. Sample sign-in only, fictional data.',
  },
  {
    id: 'real-insurer-slot',
    name: 'Real insurer portal',
    kind: 'hosted',
    status: 'awaiting_portal_name',
    basePath: '',
    loginUser: '',
    loginPass: '',
    loginSubmit: '',
    sessionCheck: '',
    scopes: [],
    note: 'Owner names the portal next. Runs on the Claims-Agents engine (OpenMausBot Apache-2.0 core) on the private hosted worker; sign-in held in worker secrets, never in this app.',
  },
];

export function getPortal(id: string): PortalConnector {
  const p = PORTAL_CONNECTORS.find((x) => x.id === id);
  if (!p) throw Error('PORTAL_NOT_FOUND');
  return p;
}

export function runnableScopes(portal: PortalConnector, scopeIds: string[]): DataScope[] {
  if (portal.status !== 'ready') throw Error('PORTAL_NOT_READY');
  if (!scopeIds.length) throw Error('PICK_AT_LEAST_ONE_DATA_SET');
  const scopes = portal.scopes.filter((s) => scopeIds.includes(s.id));
  if (scopes.length !== scopeIds.length) throw Error('UNKNOWN_DATA_SET');
  return scopes;
}

export interface TableData {
  scope: string;
  label: string;
  columns: string[];
  rows: string[][];
}

export interface Capture {
  scope: string;
  filename: string;
  pngDataUrl: string;
  sha256: string;
  byteSize: number;
}

export interface PortalFetchResult {
  runId: string;
  portalId: string;
  portalName: string;
  startedAt: string;
  finishedAt: string;
  steps: string[];
  tables: TableData[];
  captures: Capture[];
  runDigest: string;
  syntheticOnly: true;
  sealedToVault: false;
}

/** Pure: extract a header + body rows from a table element. */
export function extractTable(table: {
  querySelectorAll(s: string): ArrayLike<unknown>;
}, scope: string, label: string): TableData {
  const headCells = Array.from(table.querySelectorAll('thead th') as ArrayLike<{ textContent: string | null }>);
  const bodyRows = Array.from(table.querySelectorAll('tbody tr') as ArrayLike<{ querySelectorAll(s: string): ArrayLike<{ textContent: string | null }> }>);
  const columns = headCells.map((c) => (c.textContent || '').trim());
  const rows = bodyRows.map((r) =>
    Array.from(r.querySelectorAll('td')).map((c) => (c.textContent || '').trim().replace(/\s+/g, ' ')),
  );
  if (!columns.length || !rows.length) throw Error('DATA_TABLE_EMPTY');
  return { scope, label, columns, rows };
}

/** Pure: stable digest input for a finished run (hex filled in by caller). */
export function runDigestInput(r: Omit<PortalFetchResult, 'runDigest'>): string {
  return JSON.stringify({
    runId: r.runId,
    portalId: r.portalId,
    finishedAt: r.finishedAt,
    tables: r.tables,
    captureHashes: r.captures.map((c) => c.sha256),
  });
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function waitFor(fn: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (fn()) return;
    await sleep(120);
  }
  throw Error('TIMEOUT_WAITING_FOR_' + what.toUpperCase().replace(/\W+/g, '_'));
}

/** Capture a same-origin iframe document as a PNG data URL via SVG foreignObject. */
export async function captureDocument(doc: Document, width: number): Promise<{ pngDataUrl: string; bytes: ArrayBuffer }> {
  const height = Math.min(Math.max(doc.documentElement.scrollHeight, 400), 4000);
  const clone = doc.documentElement.cloneNode(true) as HTMLElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  clone.querySelectorAll('script').forEach((s) => s.remove());
  const xhtml = new XMLSerializer().serializeToString(clone);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<foreignObject width="100%" height="100%">' + xhtml + '</foreignObject></svg>';
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(Error('CAPTURE_RENDER_FAILED'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('CAPTURE_CONTEXT_FAILED');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0);
  const pngDataUrl = canvas.toDataURL('image/png');
  const bytes = await (await fetch(pngDataUrl)).arrayBuffer();
  return { pngDataUrl, bytes };
}

export interface RunCallbacks {
  onStep?: (step: string) => void;
}

/**
 * Drive one approved run against the embedded practice portal. The iframe is
 * supplied by the caller (shown live to the manager). Credentials are used in
 * memory only and never returned or persisted.
 */
export async function runPortalFetch(opts: {
  portalId: string;
  scopeIds: string[];
  username: string;
  password: string;
  iframe: HTMLIFrameElement;
  width?: number;
  cb?: RunCallbacks;
}): Promise<PortalFetchResult> {
  const portal = getPortal(opts.portalId);
  if (portal.kind !== 'embedded') throw Error('PORTAL_NEEDS_HOSTED_WORKER');
  const scopes = runnableScopes(portal, opts.scopeIds);
  const steps: string[] = [];
  const step = (s: string) => {
    steps.push(s);
    opts.cb?.onStep?.(s);
  };
  const runId = 'run-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const frame = opts.iframe;
  const basePath = (import.meta.env?.BASE_URL as string | undefined) || '/';
  const base = window.location.origin + basePath.replace(/\/?$/, '/') + portal.basePath;

  const load = (url: string) =>
    new Promise<void>((resolve) => {
      const done = () => resolve();
      frame.addEventListener('load', done, { once: true });
      frame.src = url;
    });

  step('Run approved by manager. Agent starting for ' + portal.name + '.');
  await load(base + 'index.html');
  const doc = () => frame.contentDocument;
  if (!doc()) throw Error('PORTAL_FRAME_BLOCKED');
  step('Portal sign-in page open.');

  await waitFor(() => Boolean(doc()?.querySelector(portal.loginUser)), 8000, 'sign-in form');
  const d0 = doc()!;
  (d0.querySelector(portal.loginUser) as HTMLInputElement).value = opts.username;
  (d0.querySelector(portal.loginPass) as HTMLInputElement).value = opts.password;
  step('Sample sign-in filled by agent.');
  (d0.querySelector(portal.loginSubmit) as HTMLElement).click();
  await waitFor(() => {
    const d = doc();
    if (!d) return false;
    if (d.querySelector(portal.sessionCheck)) return true;
    const err = d.querySelector('[data-agent="login-error"]') as HTMLElement | null;
    if (err && err.style.display === 'block') throw Error('SIGN_IN_REJECTED');
    return false;
  }, 8000, 'signed-in session');
  step('Signed in. Fetching approved data sets.');

  const tables: TableData[] = [];
  const captures: Capture[] = [];
  for (const s of scopes) {
    await load(base + s.page);
    await waitFor(() => Boolean(doc()?.querySelector(s.table)), 8000, s.label);
    const t = extractTable(doc()!.querySelector(s.table) as unknown as Parameters<typeof extractTable>[0], s.id, s.label);
    tables.push(t);
    step('Fetched ' + s.label + ': ' + t.rows.length + ' rows.');
    const cap = await captureDocument(doc()!, opts.width || 760);
    const sha = await sha256Hex(cap.bytes);
    captures.push({ scope: s.id, filename: s.id + '-capture.png', pngDataUrl: cap.pngDataUrl, sha256: sha, byteSize: cap.bytes.byteLength });
    step('Screenshot sealed with SHA-256 ' + sha.slice(0, 12) + '...');
  }

  const resultNoDigest = {
    runId,
    portalId: portal.id,
    portalName: portal.name,
    startedAt: steps.length ? new Date().toISOString() : new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    steps,
    tables,
    captures,
    syntheticOnly: true as const,
    sealedToVault: false as const,
  };
  const runDigest = await sha256Hex(new TextEncoder().encode(runDigestInput(resultNoDigest)).buffer as ArrayBuffer);
  step('Run complete. Originals handed to the manager; nothing sealed or sent.');
  return { ...resultNoDigest, runDigest };
}

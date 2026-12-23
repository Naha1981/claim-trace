import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// The inline watchdog is deliberately tested as browser code: it runs before React and must
// recover a stale deploy shell without depending on the application bundle.
type Node = {
  tag: string;
  attrs: Record<string, string>;
  children: Node[];
  text: string;
  parentNode?: Node;
  listeners: Record<string, (e: { preventDefault?: () => void }) => void>;
  querySelector?: (sel: string) => Node | null;
  [k: string]: unknown;
};
type Clock = {
  store?: Map<string, string>;
  now?: () => number;
  href?: string;
  entrySrc?: string | null;
  fetch?: (url: string, init: { cache?: string }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;
};

function el(tag: string, attrs: Record<string, string> = {}, children: Node[] = [], text = ''): Node {
  const n: Node = { tag, attrs, children, text, listeners: {} };
  for (const c of children) c.parentNode = n;
  const matches = (x: Node, sel: string) => sel.startsWith('.')
    ? (x.attrs.class ?? '').split(' ').includes(sel.slice(1))
    : sel.startsWith('[') ? sel.slice(1, -1) in x.attrs : false;
  const walk = (x: Node, sel: string): Node | null => {
    for (const c of x.children) { if (matches(c, sel)) return c; const f = walk(c, sel); if (f) return f; }
    return null;
  };
  Object.assign(n, {
    querySelector: (sel: string) => walk(n, sel),
    getAttribute: (k: string) => n.attrs[k] ?? null,
    setAttribute: (k: string, v: string) => { n.attrs[k] = v; },
    removeChild: (c: Node) => { n.children = n.children.filter((x) => x !== c); },
    appendChild: (c: Node) => { n.children.push(c); c.parentNode = n; },
    addEventListener: (t: string, fn: (e: { preventDefault?: () => void }) => void) => { n.listeners[t] = fn; },
  });
  Object.defineProperty(n, 'textContent', {
    get: () => n.text + n.children.map((c) => c.textContent).join(''),
    set: (v: string) => { n.text = v; n.children = []; },
  });
  return n;
}

function page(kind: 'static' | 'server', reactMounted = false, entrySrc: string | null = '/assets/index-CxSqUfzP.js') {
  const msg = el('div', kind === 'static' ? { class: 'ct-boot-msg', id: 'ct-boot-msg' } : { class: 'ct-boot-msg' }, [], 'Loading your workspace…');
  const bar = el('div', { class: 'ct-boot-bar' });
  const box = el('div', kind === 'static' ? { class: 'ct-boot', 'data-ct-static-boot': '' } : { class: 'ct-boot', 'data-testid': 'boot-splash' }, [bar, msg]);
  const root = el('div', { id: 'root' }, [box]);
  if (reactMounted) root['__reactContainer$abc'] = {};
  const script = entrySrc ? { src: entrySrc, getAttribute: (k: string) => k === 'src' ? entrySrc : null } : null;
  const document = {
    readyState: 'complete',
    getElementById: (id: string) => (id === 'root' ? root : id === 'ct-boot-msg' && kind === 'static' ? msg : null),
    querySelector: (sel: string) => sel.startsWith('script[type="module"]') ? script : sel.startsWith('#root ') ? root.querySelector!(sel.slice(6)) : null,
    createElement: (tag: string) => el(tag),
    addEventListener: () => {},
  };
  return { document, box, msg, root };
}

function watchdog(document: unknown = page('static').document, clock: Clock = {}) {
  const html = fs.readFileSync('index.html', 'utf8');
  const src = html.match(/<script>\s*(\/\* Wake watchdog[\s\S]*?)<\/script>/)?.[1];
  assert.ok(src, 'wake watchdog script present in index.html');
  const listeners: Record<string, (e: { target?: Record<string, string> }) => void> = {};
  const timers: { fn: () => void; ms: number }[] = [];
  const navigations: string[] = [];
  const store = clock.store ?? new Map<string, string>();
  let href = clock.href ?? 'https://claimtrace.example/executive?from=qa#evidence';
  const location = {
    get href() { return href; },
    set href(v: string) { href = v; },
    origin: 'https://claimtrace.example',
    replace: (url: string) => { navigations.push(url); href = url; },
  };
  const window = { addEventListener: (type: string, fn: (e: { target?: Record<string, string> }) => void) => { listeners[type] = fn; } };
  const sandbox = {
    window,
    location,
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    document,
    fetch: clock.fetch ?? (async () => ({ ok: false, json: async () => ({}) })),
    setTimeout: (fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    Date: clock.now ? { now: clock.now } : Date,
    JSON,
    URL,
  };
  vm.runInNewContext(src, sandbox);
  return {
    fire: (target: Record<string, string>) => listeners.error({ target }),
    timers,
    navigations,
    location,
    store,
  };
}

test('blocked third-party scripts and stylesheets never navigate or call the health endpoint', () => {
  let healthCalls = 0;
  const w = watchdog(undefined, { fetch: async () => { healthCalls++; return { ok: true, json: async () => ({ build_id: 'new' }) }; } });
  w.fire({ tagName: 'SCRIPT', src: 'https://apis.google.com/js/api.js' });
  w.fire({ tagName: 'SCRIPT', src: 'https://www.gstatic.com/firebasejs/x.js' });
  w.fire({ tagName: 'LINK', rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=x' });
  assert.equal(w.navigations.length, 0);
  assert.equal(w.timers.length, 0);
  assert.equal(healthCalls, 0);
});

test('an own app-resource failure starts one bounded retry and a 20-second fatal deadline', () => {
  const p = page('static');
  const w = watchdog(p.document, { now: () => 1000 });
  w.fire({ tagName: 'SCRIPT', src: '/assets/index-oldhash.js' });
  assert.deepEqual(w.timers.map((t) => t.ms), [1500, 20000]);
  assert.equal(w.navigations.length, 0, 'navigation waits for the retry timer or health response');
  // A preload and its script can both fail on one page; only one attempt is recorded.
  w.fire({ tagName: 'LINK', rel: 'modulepreload', href: '/assets/index-oldhash.js' });
  assert.equal(w.timers.length, 2);
  assert.deepEqual(JSON.parse(w.store.get('claimtrace-boot-retries')!), [1000]);
});

test('the first failure checks health without cache and immediately refreshes a stale entry build', async () => {
  const p = page('static', false, '/assets/index-oldhash.js');
  const requests: Array<{ url: string; cache?: string }> = [];
  const w = watchdog(p.document, {
    href: 'https://claimtrace.example/executive?from=qa#evidence',
    now: () => 4242,
    fetch: async (url, init) => { requests.push({ url, cache: init.cache }); return { ok: true, json: async () => ({ build_id: 'CxSqUfzP' }) }; },
  });
  w.fire({ tagName: 'SCRIPT', src: '/assets/index-oldhash.js' });
  await new Promise((resolve) => setImmediate(resolve)); // drain the full fetch → json → navigate microtask chain
  assert.deepEqual(requests, [{ url: '/api/health', cache: 'no-store' }]);
  assert.equal(w.navigations.length, 1);
  const target = new URL(w.navigations[0]);
  assert.equal(target.pathname, '/executive');
  assert.equal(target.searchParams.get('from'), 'qa');
  assert.equal(target.searchParams.get('v'), 'CxSqUfzP');
  assert.equal(target.hash, '#evidence');
});

test('same build does not force a build refresh; automatic retry adds a fresh v query', async () => {
  const p = page('static', false, '/assets/index-CxSqUfzP.js');
  const w = watchdog(p.document, {
    href: 'https://claimtrace.example/?campaign=demo#top',
    now: () => 8888,
    fetch: async () => ({ ok: true, json: async () => ({ build_id: 'CxSqUfzP' }) }),
  });
  w.fire({ tagName: 'SCRIPT', src: '/assets/clientAuth-W21mySzf.js' });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(w.navigations.length, 0);
  assert.equal(w.timers[0].ms, 1500);
  w.timers[0].fn();
  assert.equal(w.navigations.length, 1);
  const target = new URL(w.navigations[0]);
  assert.equal(target.pathname, '/');
  assert.equal(target.searchParams.get('campaign'), 'demo');
  assert.equal(target.searchParams.get('v'), '8888');
  assert.equal(target.hash, '#top');
});

test('the fatal message appears at 20 seconds, not at the old 10-second threshold', () => {
  let now = 1000;
  const p = page('server');
  const w = watchdog(p.document, { now: () => now });
  w.fire({ tagName: 'SCRIPT', src: '/assets/index-oldhash.js' });
  const retry = w.timers.find((t) => t.ms === 1500);
  const fatal = w.timers.find((t) => t.ms === 20000);
  assert.ok(retry && fatal, 'retry and 20-second deadline are both scheduled');
  now = 10999;
  fatal!.fn();
  assert.equal(p.msg.textContent, 'Waking the server. Trying again in 2 seconds.');
  now = 21000;
  fatal!.fn();
  assert.equal(p.msg.textContent, 'ClaimTrace did not finish loading. Reload');
  assert.equal(p.box.querySelector!('.ct-boot-bar'), null);
  retry!.fn();
  assert.equal(w.navigations.length, 0, 'a queued retry cannot hide the fatal message');

  const p2 = page('static');
  const w2 = watchdog(p2.document, { now: () => now, store: w.store });
  w2.fire({ tagName: 'SCRIPT', src: '/assets/index-oldhash.js' });
  assert.equal(p2.msg.textContent, 'ClaimTrace did not finish loading. Reload', 'the 20-second clock survives a page reload');
});

test('once React has mounted, the watchdog never fetches health, retries or rewrites the page', () => {
  const p = page('server', true);
  const w = watchdog(p.document);
  w.fire({ tagName: 'SCRIPT', src: '/assets/index-oldhash.js' });
  assert.equal(w.timers.length, 0);
  assert.equal(w.navigations.length, 0);
  assert.equal(p.msg.textContent, 'Loading your workspace…');
});

test('when the retry ladder is spent, the Reload link uses a fresh cache-busting query', () => {
  const p = page('static');
  const store = new Map<string, string>([
    ['claimtrace-boot-retries', JSON.stringify([1000, 2000, 3000, 4000, 5000])],
    ['claimtrace-boot-started', '1000'],
  ]);
  const w = watchdog(p.document, { now: () => 6000, store });
  w.fire({ tagName: 'SCRIPT', src: '/assets/index-oldhash.js' });
  assert.equal(p.msg.textContent, 'ClaimTrace did not finish loading. Reload');
  const link = p.msg.children[0];
  assert.equal(link.tag, 'a');
  let prevented = false;
  link.listeners.click({ preventDefault: () => { prevented = true; } });
  assert.ok(prevented);
  assert.equal(w.navigations.length, 1);
  assert.equal(new URL(w.navigations[0]).searchParams.get('v'), '6000');
});

test('server returns a plain 404, never the SPA shell, for missing built assets', () => {
  const source = fs.readFileSync('server.ts', 'utf8');
  const staticAt = source.indexOf('app.use(express.static(distDir');
  const guardAt = source.indexOf("if (!req.path.startsWith('/assets/')");
  const fallbackAt = source.indexOf("app.get('*', (_req, res) => {");
  assert.ok(staticAt >= 0 && guardAt > staticAt && fallbackAt > guardAt, 'the reserved-path guard sits after static files and before the SPA fallback');
  const guard = source.slice(guardAt, fallbackAt);
  for (const prefix of ["'/assets/'", "'/voice-models/'", "'/vendor/'"]) assert.ok(guard.includes(`req.path.startsWith(${prefix})`), prefix);
  assert.match(guard, /res\.status\(404\)/);
  assert.match(guard, /text\/plain; charset=utf-8/);
  assert.match(guard, /Cache-Control', 'no-store'/);
  assert.match(guard, /res\.send\('Not found'\)/);
});

test('workspace warm-up aborts after 10 seconds and cannot block the React mount forever', () => {
  const source = fs.readFileSync('src/main.tsx', 'utf8');
  assert.match(source, /new AbortController\(\)/);
  assert.match(source, /setTimeout\(\(\) => warmup\.abort\(\), 10_000\)/);
  assert.match(source, /signal: warmup\.signal/);
  assert.match(source, /clearTimeout\(warmupTimer\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// The wake watchdog in index.html reloads the page when one of the app's own
// files fails to load while the host wakes up. A third-party script that fails
// (Google sign-in blocked by a firewall, an ad blocker, offline maps) must
// never reload the page: that would throw away the user's unsaved work.

type Clock = { store?: Map<string, string>; now?: () => number; setTimeout?: (fn: () => void, ms: number) => void; onReload?: () => void };
function watchdog(document: unknown = { getElementById: () => null, querySelector: () => null }, clock: Clock = {}) {
  const html = fs.readFileSync('index.html', 'utf8');
  const src = html.match(/<script>\s*(\/\* Wake watchdog[\s\S]*?)<\/script>/)?.[1];
  assert.ok(src, 'wake watchdog script present in index.html');
  const listeners: Record<string, (e: unknown) => void> = {};
  const reloads: number[] = [];
  const store = clock.store ?? new Map<string, string>();
  const window = { addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; } };
  const sandbox = {
    window,
    location: { href: 'https://claimtrace.example/executive', origin: 'https://claimtrace.example', reload: () => { reloads.push(1); clock.onReload?.(); } },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    document,
    setTimeout: clock.setTimeout ?? ((fn: () => void) => fn()),
    Date: clock.now ? { now: clock.now } : Date, JSON, URL,
  };
  vm.runInNewContext(src, sandbox);
  return { fire: (target: Record<string, string>) => listeners.error({ target }), reloads };
}

test('a blocked third-party script never reloads the page', () => {
  const w = watchdog();
  w.fire({ tagName: 'SCRIPT', src: 'https://apis.google.com/js/api.js' });
  w.fire({ tagName: 'SCRIPT', src: 'https://www.gstatic.com/firebasejs/x.js' });
  w.fire({ tagName: 'LINK', rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=x' });
  assert.equal(w.reloads.length, 0);
});

test("one of the app's own files failing while the host wakes still reloads, bounded", () => {
  const w = watchdog();
  w.fire({ tagName: 'SCRIPT', src: '/assets/index-abc.js' });
  assert.equal(w.reloads.length, 1);
  w.fire({ tagName: 'LINK', rel: 'modulepreload', href: 'https://claimtrace.example/assets/react-vendor.js' });
  w.fire({ tagName: 'LINK', rel: 'stylesheet', href: '/assets/index.css' });
  assert.equal(w.reloads.length, 3);
  for (let i = 0; i < 10; i++) w.fire({ tagName: 'SCRIPT', src: '/assets/index-abc.js' });
  assert.equal(w.reloads.length, 5, 'never more than five tries in three minutes');
});

// Dead splash (17 Dec 2026): when one of the app's own files keeps failing, React never mounts.
// After the last automatic retry the splash must say so and offer a plain reload link, never stay frozen.
type Node = { tag: string; attrs: Record<string, string>; children: Node[]; text: string; parentNode?: Node; listeners: Record<string, (e: unknown) => void>; querySelector?: (sel: string) => Node | null; [k: string]: unknown };
function el(tag: string, attrs: Record<string, string> = {}, children: Node[] = [], text = ''): Node {
  const n: Node = { tag, attrs, children, text, listeners: {} };
  for (const c of children) c.parentNode = n;
  const matches = (x: Node, sel: string) => sel.startsWith('.') ? (x.attrs.class ?? '').split(' ').includes(sel.slice(1)) : sel.startsWith('[') ? sel.slice(1, -1) in x.attrs : false;
  const walk = (x: Node, sel: string): Node | null => { for (const c of x.children) { if (matches(c, sel)) return c; const f = walk(c, sel); if (f) return f; } return null; };
  Object.assign(n, {
    querySelector: (sel: string) => walk(n, sel),
    getAttribute: (k: string) => n.attrs[k] ?? null,
    setAttribute: (k: string, v: string) => { n.attrs[k] = v; },
    removeChild: (c: Node) => { n.children = n.children.filter((x) => x !== c); },
    appendChild: (c: Node) => { n.children.push(c); c.parentNode = n; },
    addEventListener: (t: string, fn: (e: unknown) => void) => { n.listeners[t] = fn; },
  });
  Object.defineProperty(n, 'textContent', { get: () => n.text + n.children.map((c) => c.textContent).join(''), set: (v: string) => { n.text = v; n.children = []; } });
  return n;
}
function page(kind: 'static' | 'server', reactMounted = false) {
  const msg = el('div', kind === 'static' ? { class: 'ct-boot-msg', id: 'ct-boot-msg' } : { class: 'ct-boot-msg' }, [], 'Loading your workspace…');
  const box = el('div', kind === 'static' ? { class: 'ct-boot', 'data-ct-static-boot': '' } : { class: 'ct-boot', 'data-testid': 'boot-splash' }, [el('div', { class: 'ct-boot-bar' }), msg]);
  const root = el('div', { id: 'root' }, [box]);
  if (reactMounted) root['__reactContainer$abc'] = {};
  const document = {
    readyState: 'complete',
    getElementById: (id: string) => (id === 'root' ? root : id === 'ct-boot-msg' && kind === 'static' ? msg : null),
    querySelector: (sel: string) => (sel.startsWith('#root ') ? root.querySelector!(sel.slice(6)) : null),
    createElement: (tag: string) => el(tag),
    addEventListener: () => {},
  };
  return { document, box, msg };
}
const failForGood = (w: ReturnType<typeof watchdog>) => { for (let i = 0; i < 6; i++) w.fire({ tagName: 'SCRIPT', src: '/assets/clientAuth-W21mySzf.js' }); };

for (const kind of ['static', 'server'] as const) {
  test(`after the last retry the ${kind} splash says it did not finish loading, with a working reload link`, () => {
    const p = page(kind);
    const w = watchdog(p.document);
    failForGood(w);
    assert.equal(w.reloads.length, 5, 'the retry ladder is unchanged');
    assert.equal(p.msg.textContent, 'ClaimTrace did not finish loading. Reload');
    assert.equal(p.box.querySelector!('.ct-boot-bar'), null, 'no loading bar left spinning');
    const link = p.msg.children[0];
    assert.equal(link.tag, 'a');
    let prevented = false;
    link.listeners.click({ preventDefault: () => { prevented = true; } });
    assert.ok(prevented && (w.reloads.length as number) === 6, 'the link reloads the page');
  });
}

test('once React has mounted, the watchdog never rewrites its screen', () => {
  const p = page('server', true);
  const w = watchdog(p.document);
  failForGood(w);
  assert.equal(p.msg.textContent, 'Loading your workspace…');
});

// The owner's call (17 Dec 2026): an honest message at about 10 seconds beats a frozen screen for the
// whole ladder (about 40 s), with the reloads still going on underneath.
function replay(errorsPerLoad: number, until = 60_000, recoverAt = Infinity) {
  let t = 0;
  const store = new Map<string, string>();
  const timers: { at: number; fn: () => void }[] = [];
  let shownAt: number | null = null;
  let loads = 0;
  let current: ReturnType<typeof page>;
  const load = () => {
    loads++;
    timers.length = 0; // a reload drops the old page's timers
    current = page('static');
    const w = watchdog(current.document, { store, now: () => t, setTimeout: (fn, ms) => { timers.push({ at: t + ms, fn }); }, onReload: () => { timers.length = 0; timers.push({ at: t, fn: load }); } });
    if (t < recoverAt) for (let i = 0; i < errorsPerLoad; i++) w.fire({ tagName: 'SCRIPT', src: '/assets/clientAuth-W21mySzf.js' });
    else current.document.getElementById('root')!['__reactContainer$x'] = {};
  };
  load();
  while (t <= until) {
    if (shownAt === null && String(current!.msg.textContent).startsWith('ClaimTrace did not finish loading.')) shownAt = t;
    const next = timers.sort((a, b) => a.at - b.at).shift();
    if (!next) break;
    t = next.at; next.fn();
  }
  return { shownAt, loads, finalText: current!.msg.textContent, link: current!.msg.children[0]?.tag };
}

for (const n of [1, 2]) {
  test(`${n} failing file(s) per load: the message shows at about 10 s, and the reloads keep going underneath`, () => {
    const r = replay(n);
    assert.ok(r.shownAt !== null && r.shownAt >= 9_000 && r.shownAt <= 11_000, `shown at ${r.shownAt} ms`);
    assert.ok(r.loads >= 3, `still reloading after the message (${r.loads} loads)`);
    assert.ok(r.loads <= 6, 'still bounded: never more than five reloads');
    assert.equal(r.finalText, 'ClaimTrace did not finish loading. Reload', 'the message stays once the tries are used up');
    assert.equal(r.link, 'a');
  });
}

test('a reload underneath that works brings the app up; nothing is written over it', () => {
  const r = replay(1, 60_000, 20_000);
  assert.ok(r.shownAt !== null && r.shownAt <= 11_000);
  assert.equal(r.finalText, 'Loading your workspace…', 'the loaded page is left alone');
});

test("a later error's countdown never hides the message on the same page", () => {
  const p = page('static');
  const store = new Map<string, string>([['claimtrace-boot-retries', JSON.stringify([Date.now() - 12_000])]]);
  const w = watchdog(p.document, { store, setTimeout: () => {} });
  w.fire({ tagName: 'LINK', rel: 'modulepreload', href: '/assets/clientAuth-W21mySzf.js' });
  w.fire({ tagName: 'SCRIPT', src: '/assets/index-abc.js' });
  assert.equal(p.msg.textContent, 'ClaimTrace did not finish loading. Reload');
});

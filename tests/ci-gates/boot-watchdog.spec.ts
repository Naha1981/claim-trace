import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// The wake watchdog in index.html reloads the page when one of the app's own
// files fails to load while the host wakes up. A third-party script that fails
// (Google sign-in blocked by a firewall, an ad blocker, offline maps) must
// never reload the page: that would throw away the user's unsaved work.

function watchdog() {
  const html = fs.readFileSync('index.html', 'utf8');
  const src = html.match(/<script>\s*(\/\* Wake watchdog[\s\S]*?)<\/script>/)?.[1];
  assert.ok(src, 'wake watchdog script present in index.html');
  const listeners: Record<string, (e: unknown) => void> = {};
  const reloads: number[] = [];
  const store = new Map<string, string>();
  const window = { addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; } };
  const sandbox = {
    window,
    location: { href: 'https://claimtrace.example/executive', origin: 'https://claimtrace.example', reload: () => reloads.push(1) },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    document: { getElementById: () => null, querySelector: () => null },
    setTimeout: (fn: () => void) => fn(),
    Date, JSON, URL,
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

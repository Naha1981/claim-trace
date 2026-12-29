/* Opt-in production app shell for ClaimTrace field capture. Never cache API,
 * credentials, reports, originals, map tiles, external requests or model data. */
const CACHE = 'claimtrace-field-shell-__FIELD_BUILD_ID__';
self.addEventListener('install', event => event.waitUntil((async () => {
  const manifest = await fetch('/field-assets.json', { cache: 'no-store', credentials: 'omit' });
  if (!manifest.ok) throw Error('Production field shell manifest required');
  const assets = await manifest.json();
  if (!Array.isArray(assets) || assets.length > 200 || assets.some(p => !/^\/assets\/[A-Za-z0-9_.-]+\.(?:js|css|woff2?)$/.test(p))) throw Error('Invalid shell assets');
  const cache = await caches.open(CACHE); let total = 0;
  try { for (const url of ['/index.html', ...assets]) {
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'error' });
    if (!response.ok) throw Error('Incomplete offline shell');
    const bytes = await response.clone().arrayBuffer(); total += bytes.byteLength;
    if (total > 30 * 1024 * 1024) throw Error('Offline shell size limit');
    await cache.put(url, response);
  }
  } catch (e) { await caches.delete(CACHE); throw e; }
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => { for (const key of await caches.keys()) if (key.startsWith('claimtrace-field-shell-') && key !== CACHE) await caches.delete(key); await self.clients.claim(); })()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET' || url.search) return;
  if (event.request.mode === 'navigate' && url.pathname === '/forensic-desk') {
    event.respondWith(fetch(event.request).catch(async () => (await caches.open(CACHE)).match('/index.html')));
  } else if (/^\/assets\/[A-Za-z0-9_.-]+\.(?:js|css|woff2?)$/.test(url.pathname)) {
    // Network-first while online: a cache-first shell serves the PREVIOUS deploy's hashed
    // chunks after a release, and a stale index chunk then imports chunk files that no
    // longer exist (the Evidence Vault "reading 'EvidenceVaultView'" crash). Fresh responses
    // refresh the cache, so the offline shell stays current; offline falls back to cache.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(event.request);
        if (response.ok) await cache.put(url.pathname, response.clone());
        return response;
      } catch {
        const cached = await cache.match(url.pathname);
        if (cached) return cached;
        throw Error('Offline and asset not in field shell cache');
      }
    })());
  }
});

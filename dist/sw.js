/* ScoreVault service worker — installability + icon caching only.
   NEVER caches the app shell: index.html and versioned js/css always
   come from the network, so a new deploy can never serve stale code. */
const CACHE = 'scorevault-pwa-v1';
const PRECACHE = ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Live API data must never be cached or SW-handled: balances, dashboards
  // and panels would go stale (and test/dev stubs would be bypassed).
  if (url.pathname.startsWith('/api/')) return;
  // App shell: network only, never cached (fresh deploy wins every time).
  if (url.pathname === '/' || url.pathname.endsWith('.html') || url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    // Network failure must not surface as an unhandled rejection: answer
    // with a plain 503 so the page can show "offline, reload" instead of
    // dying silently in the console.
    e.respondWith(fetch(e.request).catch(() => new Response('Offline — please check your connection and reload.', {status: 503, headers: {'Content-Type': 'text/plain'}})));
    return;
  }
  // Icons and other static assets: cache-first, network fallback.
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  })));
});

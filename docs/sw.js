/* AEGIS service worker.
   Its only job is to make the app installable and to give a cold-start shell.
   It must never hand back a stale page: navigations always go to the network
   first with the HTTP cache bypassed, and the cache is used only when the
   network is genuinely unavailable. */
const CACHE = 'aegis-v2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== location.origin) return;

  const isNav = req.mode === 'navigate';

  e.respondWith(
    fetch(req, isNav ? { cache: 'no-store' } : undefined)
      .then((r) => {
        if (r && r.ok && !isNav) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return r;
      })
      .catch(() => caches.match(req).then((m) => m || caches.match('./index.html')))
  );
});

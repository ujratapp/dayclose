// DayClose service worker — keeps the app opening fast and always up to date.
// App files: the phone's copy first (fast), refreshed in the background on every open.
// Library from esm.sh: cache first (its URL contains the version).
// Supabase data is never cached here.
const CACHE = 'dayclose-v50';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'wrapstick-logo.webp?v=2', 'stockparse.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('supabase.co')) return;
  if (url.origin === location.origin) {
    // Open instantly from the phone's copy, and fetch the newest files in the background
    // (a new version is used from the next time the app opens).
    const fresh = fetch(req, { cache: 'no-cache' })
      .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; });
    e.respondWith(
      caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((hit) => {
        if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
        return fresh.catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html')));
      })
    );
    return;
  }
  if (url.hostname === 'esm.sh' || url.hostname === 'cdn.jsdelivr.net' || url.hostname.endsWith('fonts.gstatic.com') || url.hostname.endsWith('fonts.googleapis.com')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
  }
});
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'DayClose', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'dayclose-' + Date.now(), data: { url: d.url || './' },
    vibrate: /auto-match|problem/i.test(d.body || '') ? [400, 150, 400, 150, 400] : [150, 80, 150],
    requireInteraction: /short|excess|auto-match|problem/i.test(d.body || ''),
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('./'))));
});

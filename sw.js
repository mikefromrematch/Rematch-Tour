/* Offline support: serve the app shell from cache, refresh it in the background. */
const CACHE = 'rematch-tour-v46';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css', 'css/print.css',
  'js/util.js', 'js/store.js', 'js/share.js', 'js/firebase-config.js', 'js/live.js', 'js/flyer.js', 'js/advance.js', 'js/cloud.js', 'js/docs.js', 'js/setlist.js', 'js/printshare.js', 'js/slprint.js', 'js/songs.js', 'js/savedsets.js', 'js/viewers.js', 'js/profiles.js', 'js/memories.js', 'js/showflyer.js', 'js/liveviews.js', 'js/maps.js', 'js/showday.js', 'js/daysheet.js', 'js/upnext.js', 'js/advboard.js', 'js/rider.js', 'js/inputlist.js', 'js/stageplot.js', 'js/settlesheet.js', 'js/tourbook.js', 'js/venues.js', 'js/food.js', 'js/views.js', 'js/app.js',
  'assets/logo-white.png', 'assets/logo-black.png', 'assets/logo-rider.png', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/icon-180.png',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's own copies: GitHub Pages lets it keep files for 10 minutes,
  // and saving those here would put the old version back. Our own files are all or nothing, so a
  // half-finished download never replaces a working version.
  const own = SHELL.filter((u) => !u.startsWith('http'));
  const other = SHELL.filter((u) => u.startsWith('http'));
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all([c.addAll(own.map((u) => new Request(u, { cache: 'reload' }))), Promise.allSettled(other.map((u) => c.add(u)))]))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const cacheable = url.origin === location.origin || url.host === 'unpkg.com' || url.host.endsWith('fonts.googleapis.com') || url.host.endsWith('fonts.gstatic.com') || (url.host === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'));
  if (!cacheable) return; // map tiles, geocoding and routing always go to the network
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(e.request, { ignoreSearch: url.origin === location.origin });
      // 'no-cache' asks the server whether our file changed instead of trusting a 10-minute-old copy.
      const net = fetch(e.request, url.origin === location.origin ? { cache: 'no-cache' } : {}).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })
  );
});

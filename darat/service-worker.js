/* CUMIE Darat service worker (scope darat/): network first, cached page as offline fallback. Map tiles, search and routes
 * always come from the network. The CUMIE start page has its own service worker (../service-worker.js, caches 'meiko-*'). */
var CACHE_VERSION = 'cd-v2.16.0';
var SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/account.js', 'js/core/geo.js', 'js/core/drive.js', 'js/core/voice.js', 'js/core/traffic.js', 'js/core/recent.js', 'js/core/trips.js', 'js/core/learned.js', 'js/core/along.js', 'js/core/share.js', 'js/core/sos.js', 'js/core/limits.js', 'js/core/rain.js', 'js/core/summary.js', 'js/road.js', 'ikuti.html', 'js/ikuti.js', 'js/core/lang.js', 'js/core/uilang-dict.js', 'js/core/uilang.js', 'js/core/reports.js', 'js/core/multimodal.js', 'assets/keep-awake.mp4',
  'vendor/maplibre/maplibre-gl-csp.js', 'vendor/maplibre/maplibre-gl-csp-worker.js', 'vendor/maplibre/maplibre-gl.css',
  '../js/vendor/nostr-crypto.js', '../js/core/fleet.js', '../js/core/avatar.js', '../js/data/ports-data.js', '../js/data/distance-tables.js', '../js/core/seadist.js', '../assets/icons/favicon-64.png', '../assets/icons/cumi-darat.webp', '../assets/icons/logo.webp', '../assets/icons/apple-touch-icon.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE_VERSION).then(function (c) { return Promise.all(SHELL.map(function (u) { return c.add(new Request(u, { cache: 'reload' })); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('cd-') === 0 && k !== CACHE_VERSION; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(function () { return caches.open(CACHE_VERSION).then(function (c) { return c.match(/\/ikuti\.html$/.test(u.pathname) ? 'ikuti.html' : 'index.html'); }); }));
    return;
  }
  // Network first, so a new release never mixes with old cached files; the cache is only the offline fallback.
  e.respondWith(fetch(e.request).then(function (r) {
    if (r && r.ok && r.type === 'basic') { var copy = r.clone(); caches.open(CACHE_VERSION).then(function (c) { c.put(e.request, copy); }); }
    return r;
  }).catch(function () { return caches.open(CACHE_VERSION).then(function (c) { return c.match(e.request, { ignoreSearch: true }); }); }));
});

/*
 * CUMIE (formerly MEIKO) service worker — offline support.
 * Strategy: precache the whole app shell on install (it is small and fully static), then serve
 * cache-first with a background refresh ("stale-while-revalidate") for same-origin GET requests.
 * Bump CACHE_VERSION whenever any file changes so clients pick up the new version.
 */
var CACHE_VERSION = 'meiko-v2.18.1'; // the 'meiko-' prefix is kept so old caches are cleaned up
var ASSETS = [
  './', 'index.html', 'js/theme-boot.js', 'manifest.json', 'css/style.css',
  'assets/icons/logo.webp', 'assets/icons/cumi-darat.webp', 'assets/icons/cumi-laut.webp', 'assets/icons/cumi-ibadah.webp', 'assets/icons/cumi-chat.webp', 'assets/icons/favicon-64.png', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/icon-maskable-512.png', 'assets/icons/apple-touch-icon.png', 'assets/icons/apple-touch-icon-152.png', 'assets/icons/apple-touch-icon-167.png', 'assets/bg-compass.svg',
  'js/firebase-config.js', 'js/vendor/firebase-auth.js', 'js/auth.js', 'js/onboarding.js', 'js/modules/account.js', 'js/modules/legal.js', 'privacy.html', 'terms.html', 'hapus-akun.html', 'css/legal.css', 'js/core/geo.js', 'js/core/coords.js', 'js/core/units.js', 'js/core/navcalc.js', 'js/core/solar.js', 'js/core/prayer.js', 'js/core/qibla.js', 'js/core/calc.js', 'js/core/nmea.js', 'js/core/track.js', 'js/core/wmm.js', 'js/core/livenav.js', 'js/core/seadist.js', 'js/core/fleet.js', 'js/core/avatar.js', 'js/core/online.js', 'js/core/greet.js', 'js/core/device.js', 'js/core/weather.js', 'js/guest.js', 'js/vendor/nostr-crypto.js',
  'js/data/ports-data.js', 'js/data/distance-tables.js',
  'js/i18n.js', 'js/region.js', 'js/lang/strings.js', 'js/lang/id.js', 'js/lang/ms.js', 'js/lang/tl.js', 'js/lang/vi.js', 'js/lang/th.js', 'js/lang/zh.js', 'js/storage.js', 'js/settings.js', 'js/features.js', 'js/ui.js', 'js/gps.js',
  'js/modules/navigation.js', 'js/modules/calculator.js', 'js/modules/converter.js', 'js/modules/astronomy.js',
  'js/modules/prayer.js', 'js/modules/qibla.js', 'js/core/lunar.js', 'js/data/holidays.js', 'js/modules/worship.js', 'js/modules/ibadah.js', 'js/modules/position.js', 'js/modules/settings.js', 'js/modules/vessel.js', 'js/modules/track.js', 'js/modules/livenav.js', 'js/modules/map.js', 'js/modules/fleet.js',
  'js/hero3d.js', 'js/app.js', // js/scene3d.js is large and optional: cached when a phone first shows the 3D scene
  'assets/vendor/leaflet/leaflet.js', 'assets/vendor/leaflet/leaflet.css', 'assets/vendor/topojson/topojson-client.min.js',
  'assets/data/countries-50m.json'
];

/* Map tiles (third-party hosts). Cache-first so viewed and saved areas work offline.
 * 'tiles-saved-v1' was filled by "Save area for offline" before v1.16; the app now deletes it.
 * 'tiles-seen-v1' keeps tiles as they are viewed, trimmed to the newest SEEN_MAX entries. */
var TILE_HOSTS = ['tile.openstreetmap.org', 'tiles.maps.eox.at', 'tiles.openseamap.org'];
var SEEN_CACHE = 'tiles-seen-v1', SAVED_CACHE = 'tiles-saved-v1', SEEN_MAX = 2000;
var trimPending = false;
function trimSeen() {
  if (trimPending) return; trimPending = true;
  setTimeout(function () {
    caches.open(SEEN_CACHE).then(function (c) {
      return c.keys().then(function (keys) {
        var extra = keys.length - SEEN_MAX;
        return extra > 0 ? Promise.all(keys.slice(0, extra).map(function (k) { return c.delete(k); })) : null;
      });
    }).then(function () { trimPending = false; }, function () { trimPending = false; });
  }, 5000);
}
function tileResponse(req) {
  return caches.match(req.url).then(function (hit) {
    if (hit) return hit;
    // Try CORS so the stored copy has its real size; fall back to the browser's own (opaque) request.
    return fetch(req.url, { mode: 'cors', credentials: 'omit' }).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(SEEN_CACHE).then(function (c) { return c.put(req.url, copy); }).then(trimSeen, function () {}); }
      return res;
    }, function () { return fetch(req); });
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE_VERSION).then(function (cache) { return cache.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});

/** v1.16: drop tiles of hosts CUMIE no longer uses (Esri imagery) from the viewed-tiles cache. */
function purgeOldHosts() {
  return caches.open(SEEN_CACHE).then(function (c) {
    return c.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return TILE_HOSTS.indexOf(new URL(k.url).hostname) === -1; }).map(function (k) { return c.delete(k); }));
    });
  }).catch(function () {});
}

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('meiko-') === 0 && k !== CACHE_VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(purgeOldHosts).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (TILE_HOSTS.indexOf(url.hostname) !== -1) { event.respondWith(tileResponse(req)); return; }
  if (url.origin !== self.location.origin) return; // never cache other third-party requests
  var scopePath = new URL(self.registration.scope).pathname;
  // CUMIE Darat (darat/) has its own service worker and cache ('cd-*'); leave its pages and files to it.
  if (url.pathname.indexOf(scopePath + 'darat/') === 0) return;

  if (req.mode === 'navigate') {
    // App shell: network first (fresh when online), fall back to cached index.html offline.
    // Only a good copy of the app page itself replaces the offline copy: never an error page, a
    // redirect, or another page such as privacy.html (that would show the wrong page offline).
    var shell = url.pathname === scopePath || url.pathname === scopePath + 'index.html';
    var stored = function () { return caches.open(CACHE_VERSION).then(function (c) { return c.match(shell ? 'index.html' : req, { ignoreSearch: true }).then(function (r) { return r || c.match('index.html'); }); }); };
    var net = fetch(req).then(function (res) {
      if (shell && res.ok && res.type === 'basic' && !res.redirected) { var copy = res.clone(); caches.open(CACHE_VERSION).then(function (c) { c.put('index.html', copy); }); }
      return res;
    }).catch(stored);
    // On a weak signal CUMIE opens from the phone after 4 s instead of staying white (2.18.1).
    event.respondWith(!shell ? net : Promise.race([net, new Promise(function (ok) { setTimeout(function () { stored().then(function (r) { if (r) ok(r); }); }, 4000); })]));
    return;
  }

  // Look only in this release's own cache: caches.match() searches every cache of the site, including
  // CUMIE Darat's 'cd-*' cache, whose older copy of a shared file (js/core/fleet.js) could win (bug in 2.3.0).
  event.respondWith(caches.open(CACHE_VERSION).then(function (c) { return c.match(req, { ignoreSearch: true }); }).then(function (cached) {
    var network = fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') { var copy = res.clone(); caches.open(CACHE_VERSION).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () { return cached; });
    return cached || network;
  }));
});

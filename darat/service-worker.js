/* CUMIE Darat service worker (scope darat/): the files of this version from the phone at once, the page itself from the
 * network with 4 s at most (2.18.1: on a weak signal the screen stayed white until all 40 files had answered). Search and routes always
 * come from the network. Map tiles saved for a trip (js/core/offline.js, cache 'cdmap-v1') are used first (2.17.0). The CUMIE start page has its own service worker (../service-worker.js, caches 'meiko-*'). */
importScripts('js/core/offline.js');
var MAPS = self.CD.offline;
var CACHE_VERSION = 'cd-v2.18.1';
var SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/account.js', 'js/core/geo.js', 'js/core/drive.js', 'js/core/voice.js', 'js/core/traffic.js', 'js/core/recent.js', 'js/core/trips.js', 'js/core/learned.js', 'js/core/along.js', 'js/core/share.js', 'js/core/sos.js', 'js/core/limits.js', 'js/core/rain.js', 'js/core/summary.js', 'js/core/servers.js', 'js/core/offline.js', 'js/road.js', 'ikuti.html', 'js/ikuti.js', 'js/core/lang.js', 'js/core/uilang-dict.js', 'js/core/uilang.js', 'js/core/reports.js', 'js/core/multimodal.js', 'assets/keep-awake.mp4',
  'vendor/maplibre/maplibre-gl-csp.js', 'vendor/maplibre/maplibre-gl-csp-worker.js', 'vendor/maplibre/maplibre-gl.css',
  '../js/vendor/nostr-crypto.js', '../js/core/fleet.js', '../js/core/avatar.js', '../js/core/online.js', '../js/core/greet.js', '../js/core/device.js', '../js/core/weather.js', '../js/data/ports-data.js', '../js/data/distance-tables.js', '../js/core/seadist.js', '../assets/icons/favicon-64.png', '../assets/icons/cumi-darat.webp', '../assets/icons/logo.webp', '../assets/icons/apple-touch-icon.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE_VERSION).then(function (c) { return Promise.all(SHELL.map(function (u) { return c.add(new Request(u, { cache: 'reload' })); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('cd-') === 0 && k !== CACHE_VERSION; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === 'https://tiles.openfreemap.org') { if (u.search.indexOf('probe') < 0) e.respondWith(mapFile(e.request)); return; }
  if (u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(soon(fetch(e.request), function (c) { return c.match(/\/ikuti\.html$/.test(u.pathname) ? 'ikuti.html' : 'index.html'); }));
    return;
  }
  var net = function () {
    return fetch(e.request).then(function (r) {
      if (r && r.ok && r.type === 'basic') { var copy = r.clone(); caches.open(CACHE_VERSION).then(function (c) { c.put(e.request, copy); }); }
      return r;
    });
  };
  var stored = function (c) { return c.match(e.request).then(function (r) { return r || c.match(e.request, { ignoreSearch: true }); }); };
  // A file asked for by its version (?v=) that is this worker's version, a library or a picture: from the phone, and looked at again behind it.
  // Anything else network first, so a new release never mixes with old files.
  if (u.searchParams.get('v') === CACHE_VERSION.replace('cd-v', '') || (!u.search && /\/(vendor|assets)\//.test(u.pathname))) {
    e.respondWith(caches.open(CACHE_VERSION).then(stored).then(function (hit) { var n = net(); if (!hit) return n; n.catch(function () {}); return hit; }));
    return;
  }
  e.respondWith(soon(net(), stored));
});
/** The network's answer, or the stored copy when the network fails or takes more than 4 s. Without a copy: wait for the network. */
function soon(net, find) {
  var old = function () { return caches.open(CACHE_VERSION).then(find); };
  return Promise.race([
    net.catch(function () { return old().then(function (r) { return r || Response.error(); }); }),
    new Promise(function (ok) { setTimeout(function () { old().then(function (r) { if (r) ok(r); }); }, 4000); })
  ]);
}
/**
 * The normal map (OpenFreeMap). Tiles, letters and symbols: the saved copy first, it is younger than 30 days or there is no
 * better one. The style and its table of contents: the network first (4 s), so a new version of the map is noticed; these
 * two small files are kept for the next time without signal. Other tiles are not stored here (the browser keeps its own copies).
 */
function mapFile(req) {
  var key = MAPS.key(req.url), index = !/\.(pbf|png|json)$/.test(key);
  function keep(c, r) { if (r && r.ok && r.type !== 'opaque') c.put(key, r.clone()).catch(function () {}); return r; }
  return caches.open(MAPS.CACHE).then(function (c) {
    return c.match(key).then(function (hit) {
      if (index) {
        var net = fetch(req).then(function (r) { return keep(c, r); });
        if (!hit) return net;
        return Promise.race([net.then(function (r) { return r.ok ? r : hit; }, function () { return hit; }), new Promise(function (ok) { setTimeout(function () { ok(hit); }, 4000); })]);
      }
      if (!hit) return fetch(req).then(function (r) { return /\/(fonts|sprites)\//.test(key) ? keep(c, r) : r; });
      if (Date.now() - (+hit.headers.get('x-saved') || Date.now()) < 30 * 86400000) return hit;
      return fetch(req).then(function (r) { return r.ok ? r : hit; }, function () { return hit; });
    });
  }, function () { return fetch(req); });
}

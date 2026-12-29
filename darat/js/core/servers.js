/*
 * CUMIE Darat core: spare servers (2.17.0). CUMIE uses free public servers for the map, routes and search. When one of
 * them is down, the next one answers; after two misses in a row it is skipped for a while, so nobody waits for a dead
 * server on every tap. A miss only counts when another server did answer: without internet all of them fail, and that
 * says nothing about the servers. Works in Node for the tests.
 *  breaker()                 : remembers which servers are resting
 *  chain(breaker, list)      : list = [{ name, run }], run() returns a Promise; the first good answer wins
 *  rasterStyle, nominatim... : the spare map and the spare search
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.servers = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MISSES = 2, REST_MS = 3 * 60000, REST_MAX_MS = 30 * 60000;
  function breaker(now) {
    now = now || Date.now; var st = {};
    function of(n) { return st[n] || (st[n] = { miss: 0, until: 0, rest: 0 }); }
    return {
      resting: function (n) { return of(n).until > now(); },
      ok: function (n) { st[n] = { miss: 0, until: 0, rest: 0 }; },
      miss: function (n) {
        var s = of(n); s.miss++; if (s.miss < MISSES) return;
        s.rest = Math.min(REST_MAX_MS, s.rest ? s.rest * 2 : REST_MS); s.until = now() + s.rest; s.miss = MISSES - 1; // after the rest one more miss is enough
      }
    };
  }
  /** "HTTP 400" and "noroute" are answers (no road there), not a server that is down. 429 = too busy counts as down. */
  function isAnswer(e) { var m = String(e && e.message || ''); return m === 'noroute' || (/^HTTP 4\d\d$/.test(m) && m !== 'HTTP 429' && m !== 'HTTP 403' && m !== 'HTTP 408'); }
  function chain(br, list) {
    var awake = list.filter(function (x) { return !br.resting(x.name); }), order = awake.concat(list.filter(function (x) { return awake.indexOf(x) < 0; })), missed = [], first = null;
    function step(i) {
      if (i >= order.length) return Promise.reject(first || new Error('no server'));
      return Promise.resolve().then(order[i].run).then(function (v) {
        br.ok(order[i].name); missed.forEach(br.miss); return v;
      }, function (e) {
        if (!first || isAnswer(e)) first = e; // "no road there" says more than "server busy"
        if (isAnswer(e)) br.ok(order[i].name); else missed.push(order[i].name);
        return step(i + 1);
      });
    }
    return step(0).catch(function (e) { if (isAnswer(e)) missed.forEach(br.miss); throw e; });
  }

  /** The spare map: plain picture tiles of OpenStreetMap. Only what is on screen is loaded, never saved ahead (their rule). */
  function rasterStyle(url) {
    return { version: 8, name: 'cumie-spare', sources: { osm: { type: 'raster', tiles: [url], tileSize: 256, maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' } },
      layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e8e4da' } }, { id: 'osm-spare', type: 'raster', source: 'osm' }] };
  }
  function tileAt(lat, lon, z) {
    var n = Math.pow(2, z), la = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
    return { z: z, x: Math.min(n - 1, Math.max(0, Math.floor((lon + 180) / 360 * n))), y: Math.min(n - 1, Math.max(0, Math.floor((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n))) };
  }
  function tileUrl(tpl, t) { return tpl.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y); }

  /*
   * The spare search: Nominatim. Its rules: at most one request per second, never while typing, remember the answers.
   * So it is asked only when the person presses Enter or taps "Cari di server cadangan".
   */
  function searchUrl(base, q, c, lang) {
    var d = 1.5, box = c ? '&viewbox=' + [c.lon - d, c.lat + d, c.lon + d, c.lat - d].map(function (x) { return x.toFixed(2); }).join(',') : '';
    return base + '/search?format=jsonv2&limit=8&q=' + encodeURIComponent(q) + box + (lang ? '&accept-language=' + lang : '');
  }
  function reverseUrl(base, p, lang) { return base + '/reverse?format=jsonv2&zoom=18&lat=' + p.lat.toFixed(5) + '&lon=' + p.lon.toFixed(5) + (lang ? '&accept-language=' + lang : ''); }
  function place(x) {
    var lat = +(x && x.lat), lon = +(x && x.lon); if (!x || !isFinite(lat) || !isFinite(lon) || !x.display_name) return null;
    var parts = String(x.display_name).split(', '), name = x.name || parts[0];
    return { lat: lat, lon: lon, name: String(name).slice(0, 120), addr: parts.filter(function (p) { return p !== name; }).slice(0, 5).join(', ').slice(0, 200) };
  }
  function places(j) { return (Array.isArray(j) ? j : [j]).map(place).filter(Boolean); }
  /** One request per second, and the same question is asked once (the last 60 answers are kept). */
  function polite(get, now, wait) {
    now = now || Date.now; wait = wait || function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
    var next = 0, seen = {}, keys = [];
    return function (url) {
      if (seen[url]) return seen[url];
      var at = Math.max(now(), next); next = at + 1100;
      var p = seen[url] = wait(at - now()).then(function () { return get(url); });
      keys.push(url); if (keys.length > 60) delete seen[keys.shift()];
      p.catch(function () { delete seen[url]; });
      return p;
    };
  }
  return { breaker: breaker, chain: chain, isAnswer: isAnswer, rasterStyle: rasterStyle, tileAt: tileAt, tileUrl: tileUrl, searchUrl: searchUrl, reverseUrl: reverseUrl, places: places, polite: polite, REST_MS: REST_MS };
});

/*
 * CUMIE Darat core: keep the route and the map around it when the signal is lost (2.17.0). When navigation starts, the
 * route and the map tiles along it are saved on this phone. OpenFreeMap allows this for a person's own trip: at most
 * 3,000 tiles and 50 MB per download, 4 requests at a time. The limits here are lower, to save mobile data.
 * Only a narrow strip along the route: about what the map would load anyway while driving there. Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.offline = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var CACHE = 'cdmap-v1', HOST = 'https://tiles.openfreemap.org', MAX_TILES = 900, TOP_Z = 14, KEEP_ROUTES = 3, MAX_AGE = 12 * 3600000;
  function xy(lat, lon, z) {
    var n = Math.pow(2, z), la = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
    return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n];
  }
  /**
   * Tiles along a line of [lon, lat] points, most useful first: the overview (zoom 5 to 12) of the whole route, then
   * the street level from the start on. A tile next to the road is taken when the road runs within a quarter tile of it.
   */
  function tilesAlong(coords, max) {
    max = max || MAX_TILES; var out = [], seen = {};
    function add(z, x, y) { var n = Math.pow(2, z); if (y < 0 || y >= n || out.length >= max) return; x = (x + n) % n; var k = z + '/' + x + '/' + y; if (!seen[k]) { seen[k] = 1; out.push(k); } }
    function walk(z, edge) {
      var prev = null;
      for (var i = 0; i < coords.length; i++) {
        var p = xy(coords[i][1], coords[i][0], z), n = prev ? Math.max(1, Math.ceil(Math.max(Math.abs(p[0] - prev[0]), Math.abs(p[1] - prev[1])) / 0.2)) : 1;
        for (var j = prev ? 1 : n; j <= n; j++) {
          var x = prev ? prev[0] + (p[0] - prev[0]) * j / n : p[0], y = prev ? prev[1] + (p[1] - prev[1]) * j / n : p[1];
          var tx = Math.floor(x), ty = Math.floor(y), fx = x - tx, fy = y - ty, dx = fx < edge ? -1 : fx > 1 - edge ? 1 : 0, dy = fy < edge ? -1 : fy > 1 - edge ? 1 : 0;
          add(z, tx, ty); if (dx) add(z, tx + dx, ty); if (dy) add(z, tx, ty + dy); if (dx && dy) add(z, tx + dx, ty + dy);
        }
        prev = p;
      }
    }
    if (!coords || !coords.length) return out;
    for (var z = 5; z <= 12; z++) walk(z, 0.25);
    walk(TOP_Z, 0.25);
    return out;
  }
  /** Bytes one trip may take: less on mobile data, nothing with the phone's data saver on. */
  function budget(net) {
    if (net && net.saveData) return 0;
    var type = net && net.type; return type === 'wifi' || type === 'ethernet' ? 45e6 : 20e6;
  }
  /** The key in the saved map: without the version of the map data in the address, so it is found again after an update. */
  function key(url) {
    var u = String(url).split(/[?#]/)[0]; if (u.indexOf(HOST + '/') !== 0) return null;
    var m = /^\/[a-z_]+\/(?:[^/]+\/)?(\d+\/\d+\/\d+\.pbf)$/.exec(u.slice(HOST.length));
    return m && u.indexOf('/fonts/') < 0 ? HOST + '/t/' + m[1] : u;
  }
  function tileKey(k) { return HOST + '/t/' + k + '.pbf'; }
  /** Fonts of a style (the letters of the street names) and its other files. */
  function styleFiles(style, dpr) {
    var out = [], fonts = {};
    Object.keys(style.sources || {}).forEach(function (k) { var s = style.sources[k]; if (s.url) out.push(s.url); });
    (Array.isArray(style.sprite) ? style.sprite.map(function (s) { return s.url; }) : style.sprite ? [style.sprite] : []).forEach(function (s) { var r = dpr > 1 ? '@2x' : ''; out.push(s + r + '.json', s + r + '.png'); });
    (style.layers || []).forEach(function (l) { var f = l.layout && l.layout['text-font']; if (Array.isArray(f) && f.every(function (x) { return typeof x === 'string' && x !== 'literal'; })) fonts[f.join(',')] = 1; });
    if (style.glyphs) Object.keys(fonts).forEach(function (f) { ['0-255', '256-511', '8192-8447'].forEach(function (r) { out.push(style.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r)); }); });
    return out.filter(function (u) { return u.indexOf(HOST + '/') === 0; });
  }
  /** The route without what is worked out again (other choices, traffic) and with the points rounded to about 1 m. */
  function pack(r, extra, now) {
    var o = {}; Object.keys(r).forEach(function (k) { if (k !== 'options' && k !== 'traffic' && k !== 'rain' && k !== 'rainAsk' && k.charAt(0) !== '_') o[k] = r[k]; });
    o.geometry = { type: 'LineString', coordinates: r.geometry.coordinates.map(function (c) { return [+c[0].toFixed(5), +c[1].toFixed(5)]; }) };
    o.steps = r.steps.map(function (s) { var x = {}; Object.keys(s).forEach(function (k) { if (k !== 'intersections' && k !== 'geometry') x[k] = s[k]; }); return x; });
    return Object.assign({ v: 1, at: now || Date.now(), active: true, route: o }, extra);
  }
  function unpack(s) {
    var r = s && s.v === 1 && s.route; if (!r || !r.geometry || !Array.isArray(r.geometry.coordinates) || r.geometry.coordinates.length < 2 || !Array.isArray(r.steps) || !r.steps.length || !r.dest || !isFinite(r.dest.lat) || !isFinite(r.dest.lon)) return null;
    r = Object.assign({}, r); r.options = [r]; r.traffic = null; return r;
  }
  /** Can the trip go on after CUMIE was closed on the way? Yes for 12 hours, until arrival or Selesai. */
  function resumable(s, now) { return !!(s && s.active && (now || Date.now()) - s.at < MAX_AGE && unpack(s)); }

  /* ---- browser part: Cache Storage of this site, also read by darat/service-worker.js ---- */
  function open() { return typeof caches === 'undefined' ? Promise.reject(new Error('no cache')) : caches.open(CACHE); }
  function jput(name, v) { return open().then(function (c) { return c.put(HOST + '/cumie/' + name, new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } })); }); }
  function jget(name) { return open().then(function (c) { return c.match(HOST + '/cumie/' + name); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; }); }
  function copy(r) { return r.blob().then(function (b) { return { size: b.size, res: new Response(b, { headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream', 'x-saved': String(Date.now()) } }) }; }); }
  /**
   * Save the map along a route. o = { coords, styleUrl, dpr, bytes, stopped(), done tiles kept from the last trips }.
   * Resolves { tiles, bytes, all }; all = every tile fits and is saved.
   */
  function saveMap(o) {
    var list = tilesAlong(o.coords), used = 0, got = 0, failed = 0, tpl = null, cache;
    function get(u) { return fetch(u, { credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r; }); }
    function file(u) { return cache.match(key(u)).then(function (hit) { return hit || get(u).then(copy).then(function (x) { used += x.size; return cache.put(key(u), x.res); }); }); }
    function tile(k) {
      return cache.match(tileKey(k)).then(function (hit) {
        if (hit) { got++; return; }
        return get(tpl.replace('{z}/{x}/{y}', k)).then(copy).then(function (x) { used += x.size; return cache.put(tileKey(k), x.res); }).then(function () { got++; });
      }).catch(function () { failed++; });
    }
    function pool(items, fn) { // 4 at a time
      var i = 0; function next() { if (i >= items.length || o.stopped() || used > o.bytes || failed > 12) return Promise.resolve(); return fn(items[i++]).then(next); }
      return Promise.all([next(), next(), next(), next()]);
    }
    return open().then(function (c) { cache = c; return get(o.styleUrl); }).then(function (r) { var c2 = r.clone(); return copy(r).then(function (x) { return cache.put(key(o.styleUrl), x.res); }).then(function () { return c2.json(); }); }).then(function (style) {
      var src = Object.keys(style.sources).map(function (k) { return style.sources[k]; }).filter(function (s) { return s.type === 'vector' && s.url; })[0]; if (!src) throw new Error('style');
      return get(src.url).then(function (r) { return r.json(); }).then(function (tj) { tpl = tj.tiles[0]; return pool(styleFiles(style, o.dpr), function (u) { return file(u).catch(function () {}); }); });
    }).then(function () { return pool(list, tile); }).then(function () {
      return jget('trips').then(function (tr) {
        tr = [{ at: Date.now(), tiles: list }].concat(Array.isArray(tr) ? tr : []).slice(0, KEEP_ROUTES);
        var keep = {}; tr.forEach(function (t) { t.tiles.forEach(function (k) { keep[tileKey(k)] = 1; }); });
        return jput('trips', tr).then(function () { return cache.keys(); }).then(function (ks) { return Promise.all(ks.filter(function (q) { return q.url.indexOf(HOST + '/t/') === 0 && !keep[q.url]; }).map(function (q) { return cache.delete(q); })); });
      });
    }).then(function () { return { tiles: got, bytes: used, all: got === list.length }; });
  }
  function clear() { return typeof caches === 'undefined' ? Promise.resolve() : caches.delete(CACHE); }
  return { CACHE: CACHE, tilesAlong: tilesAlong, budget: budget, key: key, tileKey: tileKey, styleFiles: styleFiles, pack: pack, unpack: unpack, resumable: resumable,
    saveMap: saveMap, saveTrip: function (v) { return jput('trip', v); }, loadTrip: function () { return jget('trip'); }, clear: clear };
});

/*
 * CUMIE Darat: places along the route (2.16.0). OpenStreetMap places near the road still ahead (Overpass, Photon as
 * fallback), and the extra time a stop costs, measured by the route server: from 3 km before the place to the place and
 * on to 3 km after it, minus the same stretch without the stop. So a petrol station on the other side of a toll road
 * shows its real detour. Works in Node for the tests.
 */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var mod = factory(node ? require('./traffic.js') : root.CD.traffic, node ? require('./geo.js') : root.CD.geo);
  if (node) module.exports = mod; else root.CD.along = mod;
})(typeof self !== 'undefined' ? self : this, function (TR, G) {
  'use strict';
  var MAX = 400, SHOW = 8;
  /* win = how many km ahead one search looks. sel = Overpass filters; ph = Photon tags; keep = name check for Photon. */
  var CATS = {
    fuel: { icon: '⛽', label: 'SPBU', win: 40, sel: ['["amenity"="fuel"]'], ph: ['amenity:fuel'] },
    rest: { icon: '🅿️', label: 'Rest area', win: 100, sel: ['["highway"~"^(services|rest_area)$"]'], ph: ['highway:services', 'highway:rest_area'] },
    tire: { icon: '🔧', label: 'Tambal ban', win: 30, sel: ['["shop"="tyres"]', '["name"~"tambal ban|tubles",i]', '["service:tyres"="yes"]'], ph: ['shop:tyres'] },
    mosque: { icon: '🕌', label: 'Masjid', win: 20, sel: ['["amenity"="place_of_worship"]["religion"="muslim"]'], ph: ['amenity:place_of_worship'], keep: /masjid|mesjid|mus[h]?all?a|mus[h]?olah?|surau|langgar|mosque|jami/i },
    food: { icon: '🍽️', label: 'Tempat makan', win: 15, sel: ['["amenity"~"^(restaurant|fast_food|food_court|cafe)$"]'], ph: ['amenity:restaurant', 'amenity:fast_food'] }
  };
  var ORDER = ['fuel', 'rest', 'tire', 'mosque', 'food'], RADIUS = 500;
  /** Fewer points, at most tol metres off the line (Douglas-Peucker without recursion). */
  function simplify(coords, tol) {
    if (coords.length < 3) return coords.slice();
    var keep = [], st = [[0, coords.length - 1]], ky = 110540, kx = Math.cos(coords[0][1] * Math.PI / 180) * 111320; keep[0] = keep[coords.length - 1] = true;
    while (st.length) {
      var x = st.pop(), a = coords[x[0]], b = coords[x[1]], dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, l2 = dx * dx + dy * dy, best = tol, at = -1;
      for (var i = x[0] + 1; i < x[1]; i++) {
        var px = (coords[i][0] - a[0]) * kx, py = (coords[i][1] - a[1]) * ky, u = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
        var d = Math.sqrt(Math.pow(px - u * dx, 2) + Math.pow(py - u * dy, 2)); if (d > best) { best = d; at = i; }
      }
      if (at > 0) { keep[at] = true; st.push([x[0], at], [at, x[1]]); }
    }
    return coords.filter(function (c, i) { return keep[i]; });
  }
  /** Overpass QL for one kind of place along a line. */
  function query(cat, line) {
    var tol = 60, pts = simplify(line, tol); while (pts.length > 250) { tol *= 1.6; pts = simplify(line, tol); }
    var around = '(around:' + Math.round(RADIUS + tol) + ',' + pts.map(function (c) { return c[1].toFixed(5) + ',' + c[0].toFixed(5); }).join(',') + ')';
    return '[out:json][timeout:25];(' + CATS[cat].sel.map(function (s) { return 'nwr' + s + around + ';'; }).join('') + ');out center tags ' + MAX + ';';
  }
  function text(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, ' ').trim().slice(0, n); }
  function phone(tg) { var v = text(tg.phone || tg['contact:phone'] || tg['contact:mobile'], 60).split(/[;,/]/)[0].replace(/[^\d+]/g, ''); return /^\+?\d{3,15}$/.test(v) ? v : ''; }
  /** Overpass answer → [{ id, name, lat, lon, open, phone, tags }]. */
  function parse(j) {
    var seen = {}, out = [];
    (j && j.elements || []).forEach(function (e) {
      var lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon, tg = e.tags || {}, id = String(e.type).charAt(0) + e.id;
      if (typeof lat !== 'number' || typeof lon !== 'number' || !isFinite(lat) || !isFinite(lon) || seen[id]) return;
      seen[id] = 1;
      out.push({ id: id, name: text(tg.name || tg['name:id'] || tg.brand || tg.operator, 80), lat: lat, lon: lon, open: tg.opening_hours === '24/7', phone: phone(tg), tags: tg });
    });
    return out;
  }
  /** Photon answer → the same shape. */
  function parsePhoton(j, keep) {
    return (j && j.features || []).map(function (f) {
      var p = f.properties || {}, c = f.geometry && f.geometry.coordinates || [], tg = {}; tg[p.osm_key] = p.osm_value;
      return { id: String(p.osm_type || 'x').toLowerCase() + p.osm_id, name: text(p.name, 80), lat: c[1], lon: c[0], open: false, phone: '', tags: tg };
    }).filter(function (x) { return typeof x.lat === 'number' && typeof x.lon === 'number' && (!keep || keep.test(x.name)); });
  }
  /** Points to ask Photon about: the middle of up to 6 equal parts of the stretch. r = radius in km. */
  function samples(coords, cum, from, to) {
    var n = Math.min(6, Math.max(1, Math.ceil((to - from) / 4000))), out = [];
    for (var i = 0; i < n; i++) { var c = at(coords, cum, from + (i + 0.5) * (to - from) / n); out.push({ lat: c[1], lon: c[0] }); }
    return { pts: out, r: Math.max(1, Math.min(8, (to - from) / n / 2000)) };
  }
  function at(coords, cum, s) { return TR.slice(coords, cum, Math.max(0, Math.min(cum[cum.length - 1], s)), cum[cum.length - 1])[0]; }
  /**
   * Places within RADIUS of the road between from and to (metres along), in driving order. When there are more than
   * SHOW, the stretch is divided and each part gives its best one (named first, then nearest to the road).
   */
  function pick(places, coords, cum, from, to) {
    var hit = [];
    places.forEach(function (p) {
      var pr = TR.project(p, coords, cum); if (pr.d > RADIUS || pr.s < from || pr.s > to) return;
      if (hit.some(function (h) { return h.name === p.name && G.dist(h, p) < 120; })) return; // the same place drawn twice
      hit.push(Object.assign({}, p, { s: pr.s, d: pr.d }));
    });
    hit.sort(function (a, b) { return a.s - b.s; });
    if (hit.length <= SHOW) return hit;
    function score(h) { return h.d + (h.name ? 0 : 400); }
    var bins = []; hit.forEach(function (h) { var b = Math.min(SHOW - 1, Math.floor((h.s - from) / (to - from) * SHOW)); if (!bins[b] || score(h) < score(bins[b])) bins[b] = h; });
    var out = bins.filter(Boolean), rest = hit.filter(function (h) { return out.indexOf(h) < 0; }).sort(function (a, b) { return score(a) - score(b); });
    return out.concat(rest.slice(0, SHOW - out.length)).sort(function (a, b) { return a.s - b.s; });
  }
  /** Valhalla matrix request for the extra time of each place. */
  function matrixUrl(base, mode, noToll, list, coords, cum, from) {
    var total = cum[cum.length - 1], vc = G.valhallaCost(mode, noToll);
    function pt(s) {
      s = Math.max(from, Math.min(total, s)); var a = at(coords, cum, Math.min(s, total - 20)), b = at(coords, cum, Math.min(total, s + 20)), c = at(coords, cum, s);
      return { lat: +c[1].toFixed(6), lon: +c[0].toFixed(6), heading: Math.round(G.bearing({ lat: a[1], lon: a[0] }, { lat: b[1], lon: b[0] })) % 360, heading_tolerance: 60 };
    }
    var A = list.map(function (p) { return pt(p.s - 3000); }), B = list.map(function (p) { return pt(p.s + 3000); });
    var P = list.map(function (p) { return { lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) }; });
    return base + '/sources_to_targets?json=' + encodeURIComponent(JSON.stringify({ sources: A.concat(P), targets: P.concat(B), costing: vc.costing, costing_options: vc.costing_options }));
  }
  /** Seconds added by each of the n places, null when unknown. */
  function extras(j, n) {
    var m = j && j.sources_to_targets; if (!Array.isArray(m) || m.length < 2 * n) return [];
    function tm(i, k) { var c = m[i] && m[i][k]; return c && typeof c.time === 'number' ? c.time : null; }
    var out = [];
    for (var i = 0; i < n; i++) { var a = tm(i, i), b = tm(n + i, n + i), c = tm(i, n + i); out.push(a == null || b == null || c == null ? null : Math.max(0, a + b - c)); }
    return out;
  }
  return { CATS: CATS, ORDER: ORDER, RADIUS: RADIUS, MAX: MAX, SHOW: SHOW, simplify: simplify, query: query, parse: parse, parsePhoton: parsePhoton, samples: samples, at: at, pick: pick, matrixUrl: matrixUrl, extras: extras };
});

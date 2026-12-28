/*
 * CUMIE Darat congestion colours on the route (2.8.0). There is no free live traffic feed without a key, so this is an
 * ESTIMATE made only from what CUMIE already has, with no new outside service:
 *  1. CUMIE users online on the same road, going the same way, much slower than the road allows (or with the status
 *     "Terjebak macet"): red when crawling, orange when slow. Your own speed counts the same way while navigating.
 *  2. Weekday rush hours (06.30–09.30 and 16.00–19.30, phone's local time) on town main roads: orange.
 *     A CUMIE user moving freely on such a stretch removes the orange there.
 *  3. Road reports from CUMIE users (accident, jam, flood, police, roadworks) colour the road before them and add minutes.
 * Levels: 0 = lancar, 1 = padat (orange), 2 = macet (red). Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.traffic = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var BIN = 50; // metres
  var FACTOR = { 1: 1.8, 2: 3.2 }, RUSH_FACTOR = 1.35;
  var NOT_DRIVING = [23, 24, 25, 26]; // parkir, istirahat, isi bensin, jalan kaki
  function rad(d) { return d * Math.PI / 180; }
  function flat(lat) { return { kx: Math.cos(rad(lat)) * 111320, ky: 110540 }; }
  function cumulative(coords) {
    var cum = [0];
    for (var i = 1; i < coords.length; i++) {
      var f = flat(coords[i][1]), dx = (coords[i][0] - coords[i - 1][0]) * f.kx, dy = (coords[i][1] - coords[i - 1][1]) * f.ky;
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    return cum;
  }
  /** Nearest point of the line to p: { d: metres away, s: metres along, brg: direction of the line there }. */
  function project(p, coords, cum) {
    var f = flat(p.lat), best = { d: Infinity, s: 0, brg: 0 };
    for (var i = 0; i < coords.length - 1; i++) {
      var ax = (coords[i][0] - p.lon) * f.kx, ay = (coords[i][1] - p.lat) * f.ky, bx = (coords[i + 1][0] - p.lon) * f.kx, by = (coords[i + 1][1] - p.lat) * f.ky;
      var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      var x = ax + t * dx, y = ay + t * dy, d = Math.sqrt(x * x + y * y);
      if (d < best.d) best = { d: d, s: cum[i] + t * (cum[i + 1] - cum[i]), brg: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360 };
    }
    return best;
  }
  /**
   * Metres along the line for somebody who already drove `from` metres, or null when more than 40 m away from the
   * road ahead. Unlike project() it takes the first pass, so a route that comes back over the same road does not
   * jump to the way back (2.14.0).
   */
  function progress(p, coords, cum, from) {
    var f = flat(p.lat), best = null;
    for (var i = 0; i < coords.length - 1; i++) {
      if (cum[i + 1] < from - 60) continue;
      var ax = (coords[i][0] - p.lon) * f.kx, ay = (coords[i][1] - p.lat) * f.ky, dx = (coords[i + 1][0] - p.lon) * f.kx - ax, dy = (coords[i + 1][1] - p.lat) * f.ky - ay;
      var l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, x = ax + t * dx, y = ay + t * dy, d = Math.sqrt(x * x + y * y);
      if (d <= 40) { if (!best || d < best.d - 0.5) best = { d: d, s: cum[i] + t * (cum[i + 1] - cum[i]) }; }
      else if (best) break;
    }
    return best && best.s;
  }
  function angDiff(a, b) { var x = Math.abs(a - b) % 360; return x > 180 ? 360 - x : x; }
  /** Expected speed (km/h) along the route, per step, scaled to the geometry length. Returns fn(s). */
  function speedAlong(route, total) {
    var steps = route.steps || [], sum = 0;
    steps.forEach(function (s) { sum += s.distance || 0; });
    var k = sum > 0 ? total / sum : 1, edges = [], acc = 0;
    steps.forEach(function (s) { if (!s.distance) return; acc += s.distance * k; edges.push({ end: acc, kmh: s.duration > 0 ? s.distance / s.duration * 3.6 : null, len: s.distance * k }); });
    return function (s) { for (var i = 0; i < edges.length; i++) if (s <= edges[i].end) return edges[i]; return edges[edges.length - 1] || { kmh: null }; };
  }
  /** Weekday rush hour by the phone's local time. */
  function isRush(date) {
    var d = date || new Date(), wd = d.getDay(), m = d.getHours() * 60 + d.getMinutes();
    return wd >= 1 && wd <= 5 && ((m >= 390 && m <= 570) || (m >= 960 && m <= 1170));
  }
  /**
   * route = { geometry: { coordinates }, steps: [{ distance, duration }] }
   * input = { probes: [{ lat, lon, spd (km/h), hdg, ns, self }], now: Date, rush: bool (default isRush(now)) }
   * Returns { bins, cum, total, jamM, extraSec, sources: { crowd, rush } }.
   */
  function estimate(route, input) {
    input = input || {};
    var coords = route && route.geometry && route.geometry.coordinates || [];
    if (coords.length < 2) return { bins: [], cum: [0], total: 0, jamM: 0, extraSec: 0, sources: {} };
    var cum = cumulative(coords), total = cum[cum.length - 1], n = Math.max(1, Math.ceil(total / BIN));
    var lvl = new Array(n), src = new Array(n), sp = speedAlong(route, total), i;
    for (i = 0; i < n; i++) { lvl[i] = 0; src[i] = ''; }
    var rush = input.rush != null ? input.rush : isRush(input.now);
    var sources = { crowd: 0, rush: false };
    // 1. rush hours: town main roads (expected 25–60 km/h, stretches of 300 m or more)
    if (rush) for (i = 0; i < n; i++) {
      var e = sp((i + 0.5) * BIN);
      if (e && e.kmh >= 25 && e.kmh <= 60 && e.len >= 300) { lvl[i] = 1; src[i] = 'rush'; sources.rush = true; }
    }
    function mark(s, back, ahead, L, S) {
      var a = Math.max(0, Math.floor((s - back) / BIN)), b = Math.min(n - 1, Math.floor((s + ahead) / BIN));
      for (var j = a; j <= b; j++) {
        if (S === 'clear') { if (src[j] === 'rush') { lvl[j] = 0; src[j] = 'clear'; } }
        else if (src[j] !== 'crowd' || L > lvl[j]) { lvl[j] = L; src[j] = S; }
      }
    }
    // 2. CUMIE users (and you) on the route, same direction
    (input.probes || []).forEach(function (p) {
      if (!p || typeof p.lat !== 'number' || p.spd == null || NOT_DRIVING.indexOf(p.ns) >= 0) return;
      var pr = project(p, coords, cum); if (pr.d > 30) return;
      if (p.hdg != null && p.spd > 3 && angDiff(p.hdg, pr.brg) > 50) return; // other side of the road
      var e = sp(pr.s), exp = e && e.kmh;
      if (!exp) return;
      var L = 0;
      if (p.ns === 22) L = 2;
      else if (p.spd < 2) return; // stopped: could be parked or a red light
      else if (exp >= 20 && p.spd < Math.min(10, exp * 0.3)) L = 2;
      else if (exp >= 30 && p.spd < Math.min(25, exp * 0.5)) L = 1;
      if (L) { mark(pr.s, 250, 150, L, 'crowd'); sources.crowd++; }
      else if (p.spd >= exp * 0.7) mark(pr.s, 300, 300, 0, 'clear');
    });
    // 3. road reports from CUMIE users (2.9.0): { lat, lon, hdg, lvl, back, ahead, add (minutes) }
    var addMin = 0; sources.reports = 0;
    (input.reports || []).forEach(function (r) {
      if (!r || typeof r.lat !== 'number') return;
      var pr = project(r, coords, cum); if (pr.d > 40) return;
      if (r.hdg != null && angDiff(r.hdg, pr.brg) > 60) return;
      if (input.fromS != null && pr.s < input.fromS - 30) return; // already passed
      if (r.lvl) mark(pr.s, r.back || 0, r.ahead || 0, r.lvl, 'crowd');
      addMin += r.add || 0; sources.reports++;
    });
    var jam = 0, extra = addMin * 60;
    for (i = 0; i < n; i++) if (lvl[i]) {
      var len = Math.min(BIN, total - i * BIN), e2 = sp((i + 0.5) * BIN), kmh = e2 && e2.kmh || 30;
      jam += len; extra += len / (kmh / 3.6) * ((src[i] === 'rush' ? RUSH_FACTOR : FACTOR[lvl[i]]) - 1);
    }
    return { bins: lvl, src: src, cum: cum, total: total, jamM: jam, extraSec: extra, sources: sources };
  }
  /** Part of the line between a and b metres along. */
  function slice(coords, cum, a, b) {
    var out = [];
    function at(s) {
      for (var i = 1; i < cum.length; i++) if (cum[i] >= s) {
        var t = cum[i] > cum[i - 1] ? (s - cum[i - 1]) / (cum[i] - cum[i - 1]) : 0;
        return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t];
      }
      return coords[coords.length - 1];
    }
    out.push(at(a));
    for (var i = 0; i < cum.length; i++) if (cum[i] > a && cum[i] < b) out.push(coords[i]);
    out.push(at(b));
    return out;
  }
  /** GeoJSON: the coloured stretches only (lvl 1 and 2); the normal blue line is drawn underneath. */
  function features(route, est, fromS) {
    var coords = route.geometry.coordinates, fs = [], i = 0, n = est.bins.length;
    fromS = fromS || 0; // 2.13.0: nothing is drawn on the road already driven
    while (i < n) {
      var L = est.bins[i]; if (!L) { i++; continue; }
      var j = i; while (j + 1 < n && est.bins[j + 1] === L) j++;
      var a = Math.max(i * BIN, fromS), b = Math.min(est.total, (j + 1) * BIN);
      if (b > a) fs.push({ type: 'Feature', properties: { lvl: L }, geometry: { type: 'LineString', coordinates: slice(coords, est.cum, a, b) } });
      i = j + 1;
    }
    return { type: 'FeatureCollection', features: fs };
  }
  return { estimate: estimate, features: features, isRush: isRush, cumulative: cumulative, project: project, progress: progress, slice: slice, BIN: BIN };
});

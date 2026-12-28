/*
 * CUMIE Darat: roads learned from users' trips (2.15.0). The route server (Valhalla, OpenStreetMap data) cannot be
 * changed by CUMIE, so these roads are a layer of CUMIE's own on top of it: a short stretch, in the direction and with
 * the vehicle it was driven, joined to normal routes at both ends. tools/roads makes the list; the CUMIE start page keeps
 * it in meiko:v1:roads = { rev, list: [{ i, m (mode), l (polyline 5), d (metres), w (why it is not on the map) }] }.
 * Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory(typeof module === 'object' && module.exports ? require('./trips.js') : root.CD.trips);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.CD.learned = mod;
})(typeof self !== 'undefined' ? self : this, function (TP) {
  'use strict';
  var KEY = 'meiko:v1:roads', KMH = { car: 25, moto: 25, bike: 12, foot: 4.5 }; // on the learned road: its speed is not known
  var AIR = { car: 90, moto: 60, bike: 18, foot: 5 }; // faster than anyone gets there in a straight line: only to skip hopeless ones
  function dist(a, b) {
    var k = Math.cos((a.lat + b.lat) / 2 * Math.PI / 180) * 111320, dx = (a.lon - b.lon) * k, dy = (a.lat - b.lat) * 110540;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function read(ls) {
    try { var o = JSON.parse(ls.getItem(KEY)); return o && Array.isArray(o.list) ? o.list : []; } catch (e) { return []; }
  }
  /**
   * The (at most 2) learned roads most likely to shorten the trip, best first, as { i, d, w, pts, a, b }.
   * opt = { duration: seconds of the best normal route, closed: [{ lat, lon }] reported closures }.
   */
  function pick(list, mode, from, to, opt) {
    var out = [];
    (list || []).forEach(function (r) {
      if (!r || r.m !== mode || typeof r.l !== 'string' || !(r.d > 0)) return;
      var pts = TP.decode(r.l); if (pts.length < 2) return;
      var a = pts[0], b = pts[pts.length - 1], air = dist(from, a) + dist(b, to);
      if (air / (AIR[mode] / 3.6) + r.d / (KMH[mode] / 3.6) >= opt.duration) return;
      if (air + r.d > 2 * dist(from, to) + 1000) return; // far out of the way
      if ((opt.closed || []).some(function (c) { return pts.some(function (p) { return dist(p, c) < 60; }); })) return;
      out.push({ i: r.i, d: r.d, w: r.w, pts: pts, a: a, b: b, air: air + r.d });
    });
    return out.sort(function (x, y) { return x.air - y.air; }).slice(0, 2);
  }
  /** Route to the learned road + the learned road + route from it, in the shape geo.js makes. A leg may be null (nothing to drive). */
  function join(r1, road, r2, mode) {
    var g = road.pts.map(function (p) { return [p.lon, p.lat]; }), sec = road.d / ((KMH[mode] || 25) / 3.6);
    var s1 = r1 ? r1.steps.slice() : [], s2 = r2 ? r2.steps.slice() : [];
    if (s1.length && /^arrive/.test(s1[s1.length - 1].code)) s1.pop();
    var on = { distance: road.d, duration: sec, name: '', toll: false, ferry: false, code: 'cont', exit: 0, maneuver: { location: g[0] }, text: 'Lanjutkan', learned: true };
    if (s2.length && s2[0].code === 'depart') s2[0] = Object.assign({}, s2[0], { code: 'cont', text: 'Lanjutkan' + (s2[0].name ? ' ke ' + s2[0].name : '') });
    if (!s2.length) s2 = [{ distance: 0, duration: 0, name: '', code: 'arrive', exit: 0, maneuver: { location: g[g.length - 1] }, text: 'Tiba di tujuan' }];
    function sum(f) { return (r1 ? f(r1) : 0) + (r2 ? f(r2) : 0); }
    return {
      geometry: { type: 'LineString', coordinates: [].concat(r1 ? r1.geometry.coordinates : [], g, r2 ? r2.geometry.coordinates : []) },
      distance: sum(function (r) { return r.distance; }) + road.d, duration: sum(function (r) { return r.duration; }) + sec,
      steps: s1.concat([on], s2), toll: { m: sum(function (r) { return r.toll.m; }), stretches: sum(function (r) { return r.toll.stretches; }) },
      hasFerry: !!(r1 && r1.hasFerry || r2 && r2.hasFerry), engine: 'valhalla', alt: true, learned: { i: road.i, m: mode, d: road.d, w: road.w }
    };
  }
  return { read: read, pick: pick, join: join, KEY: KEY };
});

/*
 * CUMIE Darat: the speed limit of the road being driven (2.16.0), from OpenStreetMap `maxspeed` through the route
 * server (Valhalla trace_attributes) for the route ahead. Many Indonesian roads have no limit in the map: then nothing
 * is shown and the person's own warning speed counts, as before. Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.limits = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var CHUNK = 60000, TOLERANCE = 5, COSTING = { car: 'auto', moto: 'motorcycle' };
  function encode6(coords) {
    var out = '', pa = 0, po = 0;
    function e(v) { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } out += String.fromCharCode(v + 63); }
    coords.forEach(function (c) { var a = Math.round(c[1] * 1e6), o = Math.round(c[0] * 1e6); e(a - pa); e(o - po); pa = a; po = o; });
    return out;
  }
  function body(coords, mode) {
    return JSON.stringify({ encoded_polyline: encode6(coords), costing: COSTING[mode] || 'auto', shape_match: 'walk_or_snap', filters: { action: 'include', attributes: ['edge.speed_limit', 'edge.length'] } });
  }
  /**
   * Answer for the stretch a…b (metres along the route) → [{ a, b, v }] with v in km/h or null. Empty when the matched
   * road is not about as long as the stretch: then the limits would land on the wrong road.
   */
  function parse(j, a, b) {
    var out = [], sum = 0, s = a, es = j && j.edges || [];
    es.forEach(function (e) { sum += (e.length || 0) * 1000; });
    if (!(sum > 0) || Math.abs(sum - (b - a)) > Math.max(100, 0.03 * (b - a))) return out;
    es.forEach(function (e) {
      var l = (e.length || 0) * 1000 * (b - a) / sum, v = typeof e.speed_limit === 'number' && e.speed_limit >= 10 && e.speed_limit <= 130 ? e.speed_limit : null, last = out[out.length - 1];
      if (last && last.v === v) last.b += l; else out.push({ a: s, b: s + l, v: v });
      s += l;
    });
    return out;
  }
  function at(list, s) { for (var i = 0; i < list.length; i++) if (s >= list[i].a && s < list[i].b) return list[i].v; return null; }
  /**
   * What to warn at: { lim: shown limit, warn: speed that starts the warning, road: the road's own limit or null }.
   * own = the person's setting (0 = warnings off). The lower of the two counts. The road's limit has a 5 km/h margin
   * because GPS speed wobbles.
   */
  function effective(own, road) {
    if (!own) return { lim: 0, warn: 0, road: road };
    return road != null && road < own ? { lim: road, warn: Math.min(own, road + TOLERANCE), road: road } : { lim: own, warn: own, road: road };
  }
  return { CHUNK: CHUNK, encode6: encode6, body: body, parse: parse, at: at, effective: effective };
});

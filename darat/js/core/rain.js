/*
 * CUMIE Darat: rain on the road ahead (2.16.0). Forecast of MET Norway (api.met.no, CC BY 4.0) for a point every 15 km,
 * at the hour you get there. Only positions rounded to about 1 km are sent. It is a forecast on a coarse grid, not a
 * rain radar: a local shower can be missed. Works in Node for the tests.
 */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var mod = factory(node ? require('./along.js') : root.CD.along);
  if (node) module.exports = mod; else root.CD.rain = mod;
})(typeof self !== 'undefined' ? self : this, function (AL) {
  'use strict';
  var STEP = 15000, AHEAD = 150000, WET = 0.3, HEAVY = 4; // mm in an hour
  /** Points to ask about: { s (metres from here), lat, lon, t (ms when you get there) }. sec = driving time left. */
  function points(coords, cum, from, sec, now) {
    var total = cum[cum.length - 1], left = total - from, out = []; if (!(left > 0)) return out;
    for (var s = 0; s <= Math.min(left, AHEAD); s += STEP) out.push(pt(s));
    if (left <= AHEAD && left - (out.length - 1) * STEP > 5000) out.push(pt(left)); // the destination too
    function pt(s) { var c = AL.at(coords, cum, from + s); return { s: s, lat: Math.round(c[1] * 100) / 100, lon: Math.round(c[0] * 100) / 100, t: now + sec * 1000 * s / left }; }
    return out;
  }
  function url(base, p) { return base + '/weatherapi/locationforecast/2.0/compact?lat=' + p.lat.toFixed(2) + '&lon=' + p.lon.toFixed(2); }
  /** Rain in mm/h at time t, or null when the forecast does not cover it. */
  function mmAt(j, t) {
    var ts = j && j.properties && j.properties.timeseries; if (!Array.isArray(ts)) return null;
    var hit = null; ts.forEach(function (x) { var a = Date.parse(x.time); if (a <= t + 60000 && t - a < 6 * 3600000 && (!hit || a > hit.a)) hit = { a: a, d: x.data || {} }; });
    if (!hit && ts[0] && Date.parse(ts[0].time) - t < 3600000 && Date.parse(ts[0].time) > t) hit = { a: t, d: ts[0].data || {} };
    if (!hit) return null;
    var h1 = hit.d.next_1_hours, h6 = hit.d.next_6_hours, v;
    if (h1 && t - hit.a < 3600000) v = h1.details && h1.details.precipitation_amount;
    else if (h6) { v = h6.details && h6.details.precipitation_amount; if (typeof v === 'number') v /= 6; }
    return typeof v === 'number' && isFinite(v) ? v : null;
  }
  /** First rain on the way: { s, t, heavy } or null. mm[i] belongs to pts[i]. */
  function first(pts, mm) {
    for (var i = 0; i < pts.length; i++) if (mm[i] != null && mm[i] >= WET) return { s: pts[i].s, t: pts[i].t, heavy: mm.slice(i, i + 3).some(function (v) { return v >= HEAVY; }) };
    return null;
  }
  return { points: points, url: url, mmAt: mmAt, first: first, STEP: STEP };
});

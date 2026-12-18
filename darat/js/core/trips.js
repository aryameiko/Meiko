/*
 * CUMIE Darat — trips shared to enrich CUMIE road data (2.13.0, asked by Meiko 2026-12-18). Only when the person
 * said Ya (cd:tripShare = true). While navigating, a point is kept every 40 m (GPS accuracy 50 m or better).
 * When the trip ends, the first and last 300 m are cut (they would show where the person lives or works),
 * trips under 1 km after the cut are dropped, and the line is rounded to ~1 m and encoded (polyline, 5 digits).
 * No name, account, device ID or time of day goes with it: only the line, the travel mode, the length and the date.
 * The trip waits in this browser (meiko:v1:tripQueue, at most 20, 30 days) until the CUMIE start page sends it
 * to Firestore trips/ (js/auth.js uploadTrips), which only the owner can read.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.trips = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var STEP = 40, CUT = 300, MIN_LEFT = 1000, MAX_PTS = 5000, QKEY = 'meiko:v1:tripQueue', QMAX = 20, QDAYS = 30;
  var MODES = ['car', 'moto', 'bike', 'foot'];
  function rad(d) { return d * Math.PI / 180; }
  function dist(a, b) {
    var R = 6371008.8, dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /** Collects points while navigating. */
  function recorder() {
    var pts = [];
    return {
      add: function (p) {
        if (!p || !isFinite(p.lat) || !isFinite(p.lon) || (p.acc != null && p.acc > 50) || pts.length >= MAX_PTS) return;
        var last = pts[pts.length - 1];
        if (!last || dist(last, p) >= STEP) pts.push({ lat: p.lat, lon: p.lon });
      },
      points: function () { return pts.slice(); }
    };
  }
  /** The part of the line between `a` and `total - b` metres along it, or null when less than MIN_LEFT remains. */
  function trim(pts, a, b) {
    if (!pts || pts.length < 2) return null;
    var cum = [0];
    for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
    var total = cum[cum.length - 1], s0 = a, s1 = total - b;
    if (s1 - s0 < MIN_LEFT) return null;
    function at(s) {
      for (var k = 1; k < cum.length; k++) if (cum[k] >= s) {
        var t = cum[k] > cum[k - 1] ? (s - cum[k - 1]) / (cum[k] - cum[k - 1]) : 0;
        return { lat: pts[k - 1].lat + (pts[k].lat - pts[k - 1].lat) * t, lon: pts[k - 1].lon + (pts[k].lon - pts[k - 1].lon) * t };
      }
      return pts[pts.length - 1];
    }
    var out = [at(s0)];
    for (var j = 0; j < pts.length; j++) if (cum[j] > s0 && cum[j] < s1) out.push(pts[j]);
    out.push(at(s1));
    return { pts: out, m: s1 - s0 };
  }
  function encode(pts) {
    var out = '', pl = 0, po = 0;
    function e(v) { v = v < 0 ? ~(v << 1) : v << 1; var s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); }
    pts.forEach(function (p) { var a = Math.round(p.lat * 1e5), o = Math.round(p.lon * 1e5); out += e(a - pl) + e(o - po); pl = a; po = o; });
    return out;
  }
  function day(d) { d = d || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  /** Trip ready to keep, or null when it is too short after the cut. */
  function finish(pts, mode, now) {
    var tr = trim(pts, CUT, CUT); if (!tr) return null;
    return { line: encode(tr.pts).slice(0, 20000), mode: MODES.indexOf(mode) >= 0 ? mode : 'car', km: Math.round(tr.m / 100) / 10, day: day(now), at: (now || new Date()).getTime() };
  }
  function readQ(ls) { try { var q = JSON.parse(ls.getItem(QKEY)); return Array.isArray(q) ? q : []; } catch (e) { return []; } }
  function fresh(q, now) { var lim = (now || Date.now()) - QDAYS * 86400000; return q.filter(function (x) { return x && typeof x.line === 'string' && x.at > lim; }); }
  function enqueue(ls, trip, now) { if (!trip) return; var q = fresh(readQ(ls), now); q.push(trip); try { ls.setItem(QKEY, JSON.stringify(q.slice(-QMAX))); } catch (e) {} }
  function clear(ls) { try { ls.removeItem(QKEY); } catch (e) {} }
  return { recorder: recorder, trim: trim, encode: encode, finish: finish, enqueue: enqueue, readQ: readQ, fresh: fresh, clear: clear, QKEY: QKEY, MODES: MODES };
});

/*
 * CUMIE Darat — trips shared to enrich CUMIE road data (2.13.0, asked by Meiko 2026-12-18). Only when the person
 * said Ya (cd:tripShare = true). While navigating, a point is kept every 40 m (GPS accuracy 50 m or better).
 * When the trip ends, the first and last 300 m are cut (they would show where the person lives or works),
 * trips under 1 km after the cut are dropped, and the line is rounded to ~1 m and encoded (polyline, 5 digits).
 * No name, account, device ID or time of day goes with it: only the line, the travel mode, the length and the date.
 * The trip waits in this browser (meiko:v1:tripQueue, at most 20, 30 days) until the CUMIE start page sends it
 * to Firestore trips/ (js/auth.js uploadTrips), which only the owner can read.
 * 2.15.0: `fresh` marks the parts of the line this phone did not send in the last 90 days ("0-35,80-120", point numbers).
 * The server (tools/roads) can so count how many different phones drove a road without ever getting an ID. What was sent
 * is remembered only on this phone (meiko:v1:tripSeen, squares of about 100 m) and wiped when sharing is turned off.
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
  function decode(str) {
    var i = 0, la = 0, lo = 0, out = [];
    function n() { var r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return (r & 1) ? ~(r >> 1) : (r >> 1); }
    while (i < str.length) { la += n(); lo += n(); out.push({ lat: la / 1e5, lon: lo / 1e5 }); }
    return out;
  }
  /* The squares a line was sent for: "mode lat lon direction(0-7)" -> day number. */
  var SKEY = 'meiko:v1:tripSeen', SMAX = 6000, SDAYS = 90;
  function oct(pts, i) {
    var a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    return ((Math.round(Math.atan2((b.lon - a.lon) * Math.cos(rad(a.lat)), b.lat - a.lat) / (Math.PI / 4)) % 8) + 8) % 8;
  }
  function readSeen(ls) { try { var s = JSON.parse(ls.getItem(SKEY)); return s && typeof s === 'object' && !Array.isArray(s) ? s : {}; } catch (e) { return {}; } }
  /** Marks the parts not sent before and remembers them. Neighbouring squares and directions count as the same road. */
  function markFresh(ls, line, mode, now) {
    var pts = decode(line), d = Math.floor((now || Date.now()) / 86400000), seen = readSeen(ls), m = mode.charAt(0), out = [], run = -1;
    Object.keys(seen).forEach(function (k) { if (!(d - seen[k] < SDAYS)) delete seen[k]; });
    function known(i) {
      var y = Math.floor(pts[i].lat * 1000), x = Math.floor(pts[i].lon * 1000), o = oct(pts, i);
      for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) for (var c = 7; c <= 9; c++) if (seen[m + (y + a) + ' ' + (x + b) + ' ' + ((o + c) % 8)] != null) return true;
      return false;
    }
    for (var i = 0; i <= pts.length; i++) {
      var f = i < pts.length && !known(i);
      if (f && run < 0) run = i;
      if (!f && run >= 0) { out.push(run + '-' + (i - 1)); run = -1; }
    }
    pts.forEach(function (p, i) { var k = m + Math.floor(p.lat * 1000) + ' ' + Math.floor(p.lon * 1000) + ' ' + oct(pts, i); if (seen[k] == null) seen[k] = d; });
    var ks = Object.keys(seen);
    if (ks.length > SMAX) { ks.sort(function (a, b) { return seen[a] - seen[b]; }); ks.slice(0, ks.length - SMAX).forEach(function (k) { delete seen[k]; }); }
    // Without this memory a phone would be counted again for the same road, so then nothing is marked.
    try { ls.setItem(SKEY, JSON.stringify(seen)); } catch (e) { return ''; }
    return out.join(',').slice(0, 2000);
  }
  function day(d) { d = d || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  /** Trip ready to keep, or null when it is too short after the cut. */
  function finish(pts, mode, now) {
    var tr = trim(pts, CUT, CUT); if (!tr) return null;
    var line = encode(tr.pts); while (line.length > 20000) { tr.pts.pop(); line = encode(tr.pts); }
    return { line: line, mode: MODES.indexOf(mode) >= 0 ? mode : 'car', km: Math.round(tr.m / 100) / 10, day: day(now), at: (now || new Date()).getTime() };
  }
  function readQ(ls) { try { var q = JSON.parse(ls.getItem(QKEY)); return Array.isArray(q) ? q : []; } catch (e) { return []; } }
  function fresh(q, now) { var lim = (now || Date.now()) - QDAYS * 86400000; return q.filter(function (x) { return x && typeof x.line === 'string' && x.at > lim; }); }
  function enqueue(ls, trip, now) { if (!trip) return; trip.fresh = markFresh(ls, trip.line, trip.mode, now); var q = fresh(readQ(ls), now); q.push(trip); try { ls.setItem(QKEY, JSON.stringify(q.slice(-QMAX))); } catch (e) {} }
  function clear(ls) { try { ls.removeItem(QKEY); ls.removeItem(SKEY); } catch (e) {} }
  return { recorder: recorder, trim: trim, encode: encode, decode: decode, markFresh: markFresh, finish: finish, enqueue: enqueue, readQ: readQ, fresh: fresh, clear: clear, QKEY: QKEY, SKEY: SKEY, MODES: MODES };
});

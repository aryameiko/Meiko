/*
 * Cumie Darat core — speed and driving-time monitor (no sound, messages only).
 * update({ spd km/h | null, t ms }) returns a list of events:
 *   { type: 'speed', spd }  when speed goes above the limit (again every 5 minutes while it stays above; after slowing
 *                           down below limit - 5 it can warn again, at least a minute after the last warning);
 *   { type: 'speedok' }     when speed is back at or under the limit;
 *   { type: 'rest', min }   when driving without a real stop reaches restAfterMin, then every 30 min until a stop.
 * A stop = speed under 5 km/h for at least stopMin minutes (default 15). Driving = 10 km/h or more.
 * Works in the browser (window.CD.drive) and in Node (tests).
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.drive = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function create(o, saved) {
    o = o || {};
    var st = saved && typeof saved === 'object' ? saved : {}; // { start, slowSince, lastRestWarn, last (time of the last speed), at [lat, lon] }
    var over = false, armed = true, lastSpeedWarn = null;
    function cfg(k, d) { return o[k] == null ? d : o[k]; }
    function update(p) {
      var ev = [], t = p.t, v = p.spd, limit = cfg('speedLimit', 100), restMin = cfg('restAfterMin', 240), stopMs = cfg('stopMin', 15) * 60000;
      if (v == null || !isFinite(v)) return ev;
      // CUMIE was closed or had no GPS for a while (2.18.1): that was a stop, unless the way made since then says you drove on.
      // Without this, yesterday's trip went on counting ("24 jam") and gave a false rest warning.
      if (st.start && (!st.last || t - st.last >= stopMs)) {
        var h = st.last ? (t - st.last) / 3600000 : 99, km = st.at && p.lat != null ? kmBetween(st.at, [p.lat, p.lon]) : null;
        if (h > 6 || (km == null ? h > 1 : km / h < 10)) { st.start = null; st.slowSince = null; st.lastRestWarn = null; ev.push({ type: 'rested' }); }
      }
      st.last = t; if (p.lat != null) st.at = [+p.lat.toFixed(3), +p.lon.toFixed(3)];
      // speed message with hysteresis (limit, then below limit - 5 to re-arm)
      if (limit > 0) {
        if (v > limit) {
          over = true;
          if (lastSpeedWarn == null || t - lastSpeedWarn >= (armed ? 60000 : 300000)) { ev.push({ type: 'speed', spd: Math.round(v), limit: limit }); lastSpeedWarn = t; armed = false; }
        } else {
          if (over) { over = false; ev.push({ type: 'speedok' }); }
          if (v < limit - 5) armed = true;
        }
      }
      // continuous driving
      if (v >= 10) {
        st.slowSince = null;
        if (!st.start) st.start = t;
      } else if (v < 5 && st.start) {
        if (!st.slowSince) st.slowSince = t;
        if (t - st.slowSince >= stopMs) { st.start = null; st.slowSince = null; st.lastRestWarn = null; ev.push({ type: 'rested' }); }
      }
      if (restMin > 0 && st.start) {
        var drove = (st.slowSince || t) - st.start, min = Math.floor(drove / 60000);
        if (drove >= restMin * 60000 && (!st.lastRestWarn || t - st.lastRestWarn >= 30 * 60000) && v >= 10) { st.lastRestWarn = t; ev.push({ type: 'rest', min: min }); }
      }
      return ev;
    }
    function drivingMin(t) { return st.start ? Math.floor(((st.slowSince || t) - st.start) / 60000) : 0; }
    return { update: update, state: function () { return st; }, drivingMin: drivingMin, set: function (k, v) { o[k] = v; } };
  }
  function kmBetween(a, b) { var k = Math.cos((a[0] + b[0]) / 2 * Math.PI / 180) * 111.32, x = (a[1] - b[1]) * k, y = (a[0] - b[0]) * 110.54; return Math.sqrt(x * x + y * y); }
  /** Speed from two fixes when the device gives none (km/h), or null. */
  function speedFrom(a, b, distM) {
    var dt = (b.t - a.t) / 1000; if (!(dt >= 1) || dt > 30) return null;
    return +(distM / dt * 3.6).toFixed(1);
  }
  function fmtHM(min) { var h = Math.floor(min / 60), m = min % 60; return (h ? h + ' jam' : '') + (h && m ? ' ' : '') + (m || !h ? m + ' menit' : ''); }
  return { create: create, speedFrom: speedFrom, fmtHM: fmtHM };
});

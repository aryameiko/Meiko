/*
 * CUMIE core: is it raining here now (2.18.0)? Forecast of MET Norway (api.met.no, CC BY 4.0) for this hour, so the 3D scenes
 * show rain when it rains outside. It is a forecast on a coarse grid, not a rain radar: a local shower can be missed.
 * Only a position rounded to 0.1 degree (about 11 km) is sent, at most once in 30 minutes, and only a position the app already
 * has. Nothing is asked for a position that is unknown or old. Works in the browser (MeikoCore.weather) and in Node (tests).
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.MeikoCore = root.MeikoCore || {}; root.MeikoCore.weather = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var WET = 0.3, KEEP = 30 * 60000, OLD = 3 * 3600000; // mm in an hour; ms; ms
  function round(v) { return Math.round(v * 10) / 10; }
  function url(base, lat, lon) { return base + '/weatherapi/locationforecast/2.0/compact?lat=' + round(lat).toFixed(1) + '&lon=' + round(lon).toFixed(1); }
  /** { mm, wind (m/s) } of the hour that contains t, or null when the answer does not cover it. */
  function read(j, t) {
    var ts = j && j.properties && j.properties.timeseries, hit = null; if (!Array.isArray(ts)) return null;
    ts.forEach(function (x) { var a = Date.parse(x && x.time); if (a <= t && t - a < 3600000) hit = x; });
    var h = hit && hit.data && hit.data.next_1_hours, mm = h && h.details && h.details.precipitation_amount;
    if (typeof mm !== 'number' || !isFinite(mm)) return null;
    var w = hit.data.instant && hit.data.instant.details && hit.data.instant.details.wind_speed;
    return { mm: Math.max(0, mm), wind: typeof w === 'number' && isFinite(w) ? w : 0 };
  }
  /** Strength of the rain picture 0..1 for mm in an hour: 0 below 0.3 mm, 1 from about 8 mm. */
  function strength(mm) { return !(mm >= WET) ? 0 : Math.min(1, 0.4 + 0.6 * Math.sqrt((mm - WET) / 7.7)); }
  /** A position good enough to ask about: known and less than 3 hours old. */
  function usable(p, now) { return !!p && isFinite(p.lat) && isFinite(p.lon) && p.lat != null && p.lon != null && Math.abs(p.lat) <= 90 && now - (p.timestamp || 0) < OLD; }

  var kept = null; // { key, at, j }: one place at a time, in memory only
  /** Promise of { k (0..1), mm, wind } or null. fetchJSON(url) -> Promise. */
  function here(p, base, fetchJSON, now) {
    now = now || Date.now(); if (!usable(p, now)) return Promise.resolve(null);
    var u = url(base, p.lat, p.lon);
    if (!kept || kept.key !== u || now - kept.at > KEEP) {
      var mine = kept = { key: u, at: now, j: null };
      mine.j = fetchJSON(u).catch(function () { mine.at = now - KEEP + 5 * 60000; return null; }); // no answer: again after 5 minutes
    }
    return kept.j.then(function (j) { var r = read(j, now); return r && { k: strength(r.mm), mm: r.mm, wind: r.wind }; });
  }
  return { url: url, read: read, strength: strength, usable: usable, here: here };
});

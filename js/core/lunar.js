/*
 * CUMIE core — calendar helpers for the Ibadah pages (no network):
 *  - Moon phases (new, first quarter, full, last quarter) after Meeus, "Astronomical Algorithms" ch. 49
 *    (main periodic terms only: accurate to a few minutes, enough for choosing a calendar DAY).
 *  - Western Easter (Gregorian computus) and the days that follow from it.
 *  - Balinese Galungan / Kuningan (210-day pawukon cycle).
 * Religious calendars are set by the religious authorities; everything here is an ESTIMATE ("perkiraan").
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.MeikoCore = root.MeikoCore || {}; root.MeikoCore.lunar = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var D2R = Math.PI / 180, DAY = 86400000;
  function s(x) { return Math.sin(x * D2R); }
  function c(x) { return Math.cos(x * D2R); }

  /** Instant (UTC ms) of moon phase k (k integer = new moon, +0.25 first quarter, +0.5 full, +0.75 last quarter). */
  function phaseAt(k) {
    var T = k / 1236.85, T2 = T * T;
    var jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2;
    var E = 1 - 0.002516 * T - 0.0000074 * T2;
    var M = 2.5534 + 29.10535670 * k - 0.0000014 * T2;
    var Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T2;
    var F = 160.7108 + 390.67050284 * k - 0.0016118 * T2;
    var O = 124.7746 - 1.56375588 * k + 0.0020672 * T2;
    var f = Math.round((k - Math.floor(k)) * 4) % 4, d;
    if (f === 0 || f === 2) {
      var a = f === 0 ? [-0.40720, 0.17241, 0.01608, 0.01039, 0.00739, -0.00514, 0.00208] : [-0.40614, 0.17302, 0.01614, 0.01043, 0.00734, -0.00515, 0.00209];
      d = a[0] * s(Mp) + a[1] * E * s(M) + a[2] * s(2 * Mp) + a[3] * s(2 * F) + a[4] * E * s(Mp - M) + a[5] * E * s(Mp + M) + a[6] * E * E * s(2 * M) -
        0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M) - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F) +
        0.00038 * E * s(M - 2 * F) - 0.00024 * E * s(2 * Mp - M) - (f === 0 ? 0.00017 : 0.00017) * s(O);
    } else {
      d = -0.62801 * s(Mp) + 0.17172 * E * s(M) - 0.01183 * E * s(Mp + M) + 0.00862 * s(2 * Mp) + 0.00804 * s(2 * F) + 0.00454 * E * s(Mp - M) +
        0.00204 * E * E * s(2 * M) - 0.00180 * s(Mp - 2 * F) - 0.00070 * s(Mp + 2 * F) - 0.00040 * s(3 * Mp) - 0.00034 * E * s(2 * Mp - M) - 0.00017 * s(O);
      var W = 0.00306 - 0.00038 * E * c(M) + 0.00026 * c(Mp) - 0.00002 * c(Mp - M) + 0.00002 * c(Mp + M) + 0.00002 * c(2 * F);
      d += f === 1 ? W : -W;
    }
    return Math.round((jde + d - 2440587.5) * DAY - 69000); // TT → UT (ΔT ≈ 69 s)
  }
  /** All phases between two instants: [{type:'new'|'first'|'full'|'last', at: utcMs}], in time order. */
  function phases(fromMs, toMs) {
    var types = ['new', 'first', 'full', 'last'], out = [];
    var k0 = Math.floor(((fromMs / DAY + 2440587.5) - 2451550.09766) / 29.530588861) - 1;
    for (var k = k0; ; k++) {
      for (var q = 0; q < 4; q++) {
        var t = phaseAt(k + q / 4);
        if (t > toMs) return out;
        if (t >= fromMs) out.push({ type: types[q], at: t });
      }
    }
  }
  /** Calendar date {y,m,d} of an instant in a time zone offset (hours). */
  function ymd(utcMs, tz) { var d = new Date(utcMs + tz * 3600000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; }
  function key(o) { return o.y + '-' + (o.m < 10 ? '0' : '') + o.m + '-' + (o.d < 10 ? '0' : '') + o.d; }
  function addDays(k, n) { var p = k.split('-'), t = Date.UTC(+p[0], +p[1] - 1, +p[2]) + n * DAY; return key(ymd(t, 0)); }
  /** Western (Gregorian) Easter Sunday, 'YYYY-MM-DD'. */
  function easter(y) {
    var a = y % 19, b = Math.floor(y / 100), cc = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(cc / 4), k = cc % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    var mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return key({ y: y, m: mo, d: da });
  }
  /** Galungan dates (Wednesday Kliwon Dungulan) from a known one, every 210 days, between two 'YYYY-MM-DD' keys. */
  var GALUNGAN_REF = '2025-11-19';
  function galungan(fromKey, toKey) {
    var p = function (k) { var a = k.split('-'); return Date.UTC(+a[0], +a[1] - 1, +a[2]); };
    var ref = p(GALUNGAN_REF), n = Math.ceil((p(fromKey) - ref) / (210 * DAY)), out = [];
    for (var t = ref + n * 210 * DAY; t <= p(toKey); t += 210 * DAY) out.push(key(ymd(t, 0)));
    return out;
  }
  return { phaseAt: phaseAt, phases: phases, ymd: ymd, key: key, addDays: addDays, easter: easter, galungan: galungan, GALUNGAN_REF: GALUNGAN_REF };
});

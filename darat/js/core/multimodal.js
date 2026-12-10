/*
 * CUMIE Darat — land + sea trips (2.11.0). When a destination cannot sensibly be reached by road (Blitar → Papua),
 * the trip becomes: road to a departure port, ship between ports, road from the arrival port.
 * The sea leg uses the CUMIE Laut port list (js/data/ports-data.js) and its computed sea distances
 * (js/data/distance-tables.js via js/core/seadist.js). It is a planning estimate, NOT a ship schedule. Meiko, 2026-12-10.
 * Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.multi = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var R = 6371000, NM = 1852;
  var SHIP_KN = 14;           // typical passenger ship (Pelni) cruising speed, knots
  var MIN_KM = 150;           // shorter trips are never split
  var PORT_KM = 450;          // ports considered on each side (straight line from the point)
  /*
   * Main passenger ports (regular Pelni / long-distance ship calls). Other ports in the CUMIE Laut list are mostly
   * cargo or local ports, so they get a penalty and are picked only when clearly better. Dili (another country) is never used.
   */
  var HUBS = ['id-tpriok', 'id-tperak', 'id-temas', 'id-belawan', 'id-makassar', 'id-bitung', 'id-bpn', 'id-batam', 'id-sorong', 'id-kupang',
    'id-ambon', 'id-jayapura', 'id-manokwari', 'id-biak', 'id-ternate', 'id-banjarmasin', 'id-pontianak', 'id-tbayur', 'id-kendari', 'id-nabire',
    'id-timika', 'id-merauke', 'id-tarakan', 'id-benoa', 'id-lembar', 'id-maumere', 'id-tual', 'id-dobo', 'id-palu', 'id-nunukan', 'id-tpinang', 'id-sibolga', 'id-pkbalam'];
  // Biggest passenger hubs with many ship calls a week: no penalty. Other HUBS: 6 h. Other ports: 12 h.
  var MAIN = ['id-tpriok', 'id-tperak', 'id-temas', 'id-belawan', 'id-makassar', 'id-bitung', 'id-bpn', 'id-batam', 'id-sorong', 'id-kupang', 'id-ambon', 'id-jayapura'];
  var EXCLUDE = ['tl-dili'], SMALL_PORT_SEC = 12 * 3600, HUB_SEC = 6 * 3600;
  function penalty(id) { return MAIN.indexOf(id) >= 0 ? 0 : HUBS.indexOf(id) >= 0 ? HUB_SEC : SMALL_PORT_SEC; }
  function rad(d) { return d * Math.PI / 180; }
  function dist(a, b) {
    var dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /** Metres of the road route that are on a ferry. */
  function ferryMetres(r) { return !r ? 0 : (r.steps || []).reduce(function (s, x) { return s + (x.ferry ? x.distance || 0 : 0); }, 0); }
  /**
   * Is a land + sea trip worth offering? Yes when the points are far apart and the road route is missing,
   * uses long ferry stretches, or is much longer than the straight line (a detour around the sea).
   */
  function worth(from, to, land) {
    var gc = dist(from, to);
    if (gc < MIN_KM * 1000) return false;
    if (!land) return true;
    return ferryMetres(land) > 60000 || land.distance > 2.2 * gc;
  }
  /**
   * Port pairs ranked by an estimated door-to-door time. ports: [{id,name,lat,lon}], seaNM(idA,idB) → NM or null.
   * landKmh: average road speed for the estimate. Returns up to `max` [{a, b, nm, estSec}], best first.
   */
  function candidates(from, to, ports, seaNM, opts) {
    opts = opts || {};
    var kmh = opts.landKmh || 45, kn = opts.shipKn || SHIP_KN, k = opts.perSide || 4, max = opts.max || 3;
    function near(p) {
      return ports.filter(function (x) { return EXCLUDE.indexOf(x.id) < 0; }).map(function (x) { return { p: x, d: dist(p, x) }; }).filter(function (o) { return o.d <= PORT_KM * 1000; })
        .sort(function (x, y) { return x.d - y.d; }).slice(0, k);
    }
    var A = near(from), B = near(to), out = [];
    A.forEach(function (a) {
      B.forEach(function (b) {
        if (a.p.id === b.p.id) return;
        var nm = seaNM(a.p.id, b.p.id); if (nm == null || !isFinite(nm)) return;
        var land = (a.d + b.d) * 1.35; // roads are longer than the straight line
        if (land >= dist(from, to) * 0.8) return; // the ship would not save any road
        var pen = penalty(a.p.id) + penalty(b.p.id);
        out.push({ a: a.p, b: b.p, nm: nm, hubs: !pen, pen: pen, estSec: land / 1000 / kmh * 3600 + nm / kn * 3600 + pen });
      });
    });
    out.sort(function (x, y) { return x.estSec - y.estSec; });
    // keep different departure or arrival ports as alternatives
    var seen = {}, res = [];
    out.forEach(function (c) { var key = c.a.id + '>' + c.b.id; if (!seen[key] && res.length < max) { seen[key] = 1; res.push(c); } });
    return res;
  }
  /** Points along the great circle a → b (for drawing the sea leg; the real ship track is unknown). */
  function arc(a, b, n) {
    n = n || 48;
    var f1 = rad(a.lat), l1 = rad(a.lon), f2 = rad(b.lat), l2 = rad(b.lon), d = dist(a, b) / R, out = [];
    if (d < 1e-9) return [[a.lon, a.lat], [b.lon, b.lat]];
    for (var i = 0; i <= n; i++) {
      var f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
      var x = A * Math.cos(f1) * Math.cos(l1) + B * Math.cos(f2) * Math.cos(l2), y = A * Math.cos(f1) * Math.sin(l1) + B * Math.cos(f2) * Math.sin(l2), z = A * Math.sin(f1) + B * Math.sin(f2);
      out.push([Math.atan2(y, x) * 180 / Math.PI, Math.atan2(z, Math.sqrt(x * x + y * y)) * 180 / Math.PI]);
    }
    return out;
  }
  /**
   * One trip from two road legs and a sea leg. leg1/leg2: road routes ({geometry, distance, duration, steps}),
   * c: a candidate. The sea step carries code 'ship' and sea: true; the road steps keep their own codes.
   */
  function combine(leg1, leg2, c, opts) {
    var kn = (opts && opts.shipKn) || SHIP_KN, seaM = c.nm * NM, seaSec = c.nm / kn * 3600;
    var g1 = leg1.geometry.coordinates, g2 = leg2.geometry.coordinates, sea = arc({ lat: g1[g1.length - 1][1], lon: g1[g1.length - 1][0] }, { lat: g2[0][1], lon: g2[0][0] });
    var s1 = leg1.steps.slice(), s2 = leg2.steps.slice();
    if (s1.length > 1 && s1[s1.length - 1].code === 'arrive') s1.pop();
    var ship = { distance: seaM, duration: seaSec, sea: true, ferry: true, code: 'ship', name: c.a.name + ' → ' + c.b.name, from: c.a.name, to: c.b.name,
      maneuver: { location: g1[g1.length - 1] }, text: '⛴️ Naik kapal dari ' + c.a.name + ' ke ' + c.b.name };
    return {
      multi: true, port: { a: c.a, b: c.b, nm: c.nm }, legs: [leg1, leg2], sea: { type: 'LineString', coordinates: sea }, seaSec: seaSec, seaM: seaM,
      geometry: { type: 'LineString', coordinates: g1.concat(sea, g2) },
      distance: leg1.distance + seaM + leg2.distance, duration: leg1.duration + seaSec + leg2.duration,
      landM: leg1.distance + leg2.distance, steps: s1.concat([ship], s2),
      toll: { m: ((leg1.toll && leg1.toll.m) || 0) + ((leg2.toll && leg2.toll.m) || 0), stretches: ((leg1.toll && leg1.toll.stretches) || 0) + ((leg2.toll && leg2.toll.stretches) || 0) },
      hasFerry: true, engine: leg1.engine
    };
  }
  return { HUBS: HUBS, worth: worth, candidates: candidates, combine: combine, arc: arc, ferryMetres: ferryMetres, dist: dist, SHIP_KN: SHIP_KN };
});

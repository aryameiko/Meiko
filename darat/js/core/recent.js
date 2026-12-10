/*
 * CUMIE Darat recent places (2.8.0): the last places picked in search, kept only on this phone
 * (localStorage 'cd:recent'), newest first, at most 12. Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.recent = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX = 12;
  function near(a, b) { return Math.abs(a.lat - b.lat) < 0.0003 && Math.abs(a.lon - b.lon) < 0.0003; }
  function valid(x) { return x && typeof x.lat === 'number' && typeof x.lon === 'number' && isFinite(x.lat) && isFinite(x.lon) && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180 && typeof x.name === 'string' && x.name; }
  /** New list with the place on top (same name at about the same spot replaces the old entry). */
  function add(list, p, now) {
    if (!valid(p)) return list || [];
    var item = { name: String(p.name).slice(0, 120), addr: String(p.addr || '').slice(0, 200), lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), t: now || Date.now() };
    return [item].concat((list || []).filter(function (x) { return valid(x) && !(x.name === item.name && near(x, item)); })).slice(0, MAX);
  }
  function remove(list, i) { return (list || []).filter(function (x, j) { return j !== i; }); }
  /** Entries whose name or address contains every typed word (case and accents ignored). */
  function match(list, text) {
    var words = fold(text).split(/\s+/).filter(Boolean);
    return (list || []).map(function (x, i) { return { x: x, i: i }; }).filter(function (o) {
      if (!valid(o.x)) return false;
      var h = fold(o.x.name + ' ' + (o.x.addr || ''));
      return words.every(function (w) { return h.indexOf(w) >= 0; });
    });
  }
  function fold(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  /** Read a stored list safely. */
  function clean(list) { return Array.isArray(list) ? list.filter(valid).slice(0, MAX) : []; }
  return { add: add, remove: remove, match: match, clean: clean, MAX: MAX };
});

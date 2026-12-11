/*
 * CUMIE Darat road reports (2.9.0), Waze-style: a person taps a report type and it is placed at their position.
 * Reports and "still there?" votes travel on the CUMIE network (encrypted, ../../js/core/fleet.js kinds 'rpt' / 'rvote',
 * relays drop them at expiry). This module keeps the list on the phone: merging, votes, expiry, and what lies on a route.
 * Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.reports = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var H = 3600 * 1000, MIN = 60 * 1000;
  /*
   * ttl: how long a report lives without a new "masih ada"; lvl: congestion colour it puts on the route (2 red, 1 orange);
   * back/ahead: metres of road coloured before/after the spot; add: extra minutes of delay added to the travel time.
   */
  var TYPES = {
    accident: { icon: '💥', label: 'Kecelakaan', ttl: 2 * H, lvl: 2, back: 500, ahead: 100, add: 5 },
    police: { icon: '👮', label: 'Polisi', ttl: 1 * H, lvl: 1, back: 200, ahead: 50, add: 2 },
    jam: { icon: '🚦', label: 'Macet', ttl: 1 * H, lvl: 2, back: 700, ahead: 100, add: 0 },
    flood: { icon: '🌊', label: 'Banjir', ttl: 6 * H, lvl: 2, back: 300, ahead: 200, add: 5 },
    closed: { icon: '⛔', label: 'Jalan ditutup', ttl: 12 * H, lvl: 2, back: 200, ahead: 0, add: 0, closed: true },
    works: { icon: '🚧', label: 'Perbaikan jalan', ttl: 24 * H, lvl: 1, back: 300, ahead: 200, add: 3 },
    hazard: { icon: '⚠️', label: 'Bahaya', ttl: 2 * H, lvl: 0, back: 0, ahead: 0, add: 0 }
  };
  var ORDER = ['accident', 'police', 'jam', 'flood', 'closed', 'works', 'hazard'];
  var MERGE_M = 150, PER_SENDER = 5, GONE_VOTES = 2, MAX_PENDING = 300;
  function rad(d) { return d * Math.PI / 180; }
  function dist(a, b) {
    var k = Math.cos(rad((a.lat + b.lat) / 2)) * 111320, dx = (a.lon - b.lon) * k, dy = (a.lat - b.lat) * 110540;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function validId(id) { return typeof id === 'string' && /^[0-9a-f]{16}$/.test(id); }

  /** A store of reports. Everything takes the time explicitly so it can be tested. */
  function create() {
    var byId = {}, pending = {}; // pending: votes that came before their report
    function expiry(r) {
      var ttl = TYPES[r.t].ttl, last = r.at;
      Object.keys(r.yes).forEach(function (k) { if (r.yes[k] > last) last = r.yes[k]; });
      return last + ttl;
    }
    function lastYes(r) { var l = r.at; Object.keys(r.yes).forEach(function (k) { if (r.yes[k] > l) l = r.yes[k]; }); return l; }
    function isGone(r) {
      if (r.no[r.from] != null) return true; // the reporter said it is gone
      var ly = lastYes(r), n = 0;
      Object.keys(r.no).forEach(function (k) { if (r.no[k] >= ly) n++; });
      return n >= GONE_VOTES;
    }
    function applyVote(r, v) {
      if (v.v === 1) { r.yes[v.from] = Math.max(r.yes[v.from] || 0, v.at); delete r.no[v.from]; }
      else { r.no[v.from] = Math.max(r.no[v.from] || 0, v.at); if (v.from !== r.from) delete r.yes[v.from]; }
    }
    var api = {
      /** Add a report { id, t, lat, lon, hdg?, from, name, at }. A report of the same type within 150 m counts as "masih ada" on that one. Returns the report kept. */
      add: function (p, now) {
        if (!p || !validId(p.id) || !TYPES[p.t] || typeof p.lat !== 'number' || typeof p.lon !== 'number' || !p.from) return null;
        if (byId[p.id]) return byId[p.id];
        now = now || Date.now();
        if (p.at + TYPES[p.t].ttl < now) return null;
        var same = api.active(now).filter(function (r) { return r.t === p.t && dist(r, p) < MERGE_M; })[0];
        if (same) { applyVote(same, { from: p.from, v: 1, at: p.at }); byId[p.id] = same; return same; }
        var r = { id: p.id, t: p.t, lat: p.lat, lon: p.lon, hdg: typeof p.hdg === 'number' ? p.hdg : null, from: p.from, name: p.name || '', at: p.at, yes: {}, no: {} };
        byId[p.id] = r;
        (pending[p.id] || []).forEach(function (v) { applyVote(r, v); }); delete pending[p.id];
        // at most 5 live reports per sender: the oldest goes
        var mine = api.active(now).filter(function (x) { return x.from === p.from; }).sort(function (a, b) { return a.at - b.at; });
        while (mine.length > PER_SENDER) { var old = mine.shift(); old.removed = true; }
        return r;
      },
      /** A vote { id, v: 1 | -1, from, at }. */
      vote: function (v) {
        if (!v || !validId(v.id) || (v.v !== 1 && v.v !== -1) || !v.from) return null;
        var r = byId[v.id];
        if (!r) {
          // keep a bounded buffer so a flood of votes for unknown ids cannot grow memory without end
          var keys = Object.keys(pending);
          if (!pending[v.id] && keys.length >= MAX_PENDING) delete pending[keys[0]];
          var q = pending[v.id] = pending[v.id] || [];
          if (q.length < 20) q.push(v);
          return null;
        }
        applyVote(r, v); return r;
      },
      get: function (id) { return byId[id] || null; },
      /** Reports still standing at time now, newest first (each once). */
      active: function (now) {
        now = now || Date.now();
        var seen = {}, out = [];
        Object.keys(byId).forEach(function (k) {
          var r = byId[k];
          // Forget reports whose own time is over (2.12.1): add() refuses them anyway, so memory does not grow all day.
          if (r.at + TYPES[r.t].ttl < now && expiry(r) < now) { delete byId[k]; return; }
          if (seen[r.id]) return; seen[r.id] = 1;
          if (r.removed || isGone(r) || expiry(r) < now) return;
          out.push(r);
        });
        return out.sort(function (a, b) { return b.at - a.at; });
      },
      /** "Masih ada" count (reporter included) and the newest time anyone confirmed. */
      confirms: function (r) { return 1 + Object.keys(r.yes).filter(function (k) { return k !== r.from; }).length; },
      lastSeen: lastYes,
      expiresAt: expiry
    };
    return api;
  }

  /**
   * Reports on a route: within 40 m of the line and, when the reporter was moving, going the same way.
   * proj(p) must return { d, s, brg } (js/core/traffic.js project). Returns [{ r, s, d }] sorted by s.
   */
  function onRoute(list, proj) {
    var out = [];
    (list || []).forEach(function (r) {
      var pr = proj(r); if (!pr || pr.d > 40) return;
      if (r.hdg != null) { var x = Math.abs(r.hdg - pr.brg) % 360; if ((x > 180 ? 360 - x : x) > 60) return; }
      out.push({ r: r, s: pr.s, d: pr.d });
    });
    return out.sort(function (a, b) { return a.s - b.s; });
  }
  /** New random report id (16 hex). */
  function newId(rand) {
    var b = rand ? rand(8) : null, s = '';
    for (var i = 0; i < 8; i++) s += ('0' + ((b ? b[i] : Math.floor(Math.random() * 256)) & 255).toString(16)).slice(-2);
    return s;
  }
  return { TYPES: TYPES, ORDER: ORDER, create: create, onRoute: onRoute, newId: newId, dist: dist };
});

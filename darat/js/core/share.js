/*
 * CUMIE Darat: share one trip by link (2.16.0). No server and no account for the family: the phone puts its latest
 * position, encrypted, on the public Nostr relays CUMIE Chat already uses, and darat/ikuti.html reads it.
 *  - The link ends in #<32 hex: secret><16 hex: start of the trip's public key>. The part after # is never sent to a web
 *    server. Relays see only a tag and ciphertext. Whoever has the link can read the position.
 *  - Each trip has a new secret and a new signing key, so it cannot be tied to the CUMIE user or to another trip.
 *  - Addressable event (kind 30078): a new position replaces the one before, so relays keep no track. It expires after
 *    3 hours without news (NIP-40), and the page stops at 12 hours at the latest.
 *  - Arriving, "Selesai" or "Berhenti berbagi" replaces the position with "ended". When that did not reach a relay it is
 *    sent again the next time CUMIE Darat opens.
 * Works in Node for the tests.
 */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var mod = factory(node ? require('../../../js/core/fleet.js') : root.MeikoCore.fleet);
  if (node) module.exports = mod; else { root.CD = root.CD || {}; root.CD.share = mod; }
})(typeof self !== 'undefined' ? self : this, function (FL) {
  'use strict';
  var KIND = 30078, MAX_MS = 12 * 3600000, TTL_S = 3 * 3600;
  function utf8(s) { return new TextEncoder().encode(s); }
  function newTrip(nc, now) { return { secret: nc.bytesToHex(nc.randomBytes(16)), sk: nc.bytesToHex(nc.randomBytes(32)), t0: now || Date.now() }; }
  function okTrip(x) { return !!x && /^[0-9a-f]{32}$/.test(x.secret) && /^[0-9a-f]{64}$/.test(x.sk) && typeof x.t0 === 'number'; }
  function frag(nc, trip) { return trip.secret + nc.bytesToHex(nc.schnorr.getPublicKey(nc.hexToBytes(trip.sk))).slice(0, 16); }
  function parseFrag(h) { var m = /^#?([0-9a-f]{32})([0-9a-f]{16})$/.exec(String(h || '').trim().toLowerCase()); return m && { secret: m[1], pub: m[2] }; }
  function derive(nc, subtle, secret) {
    var raw = nc.sha256(utf8('cumie-trip-key-v1:' + secret)), tag = 'cumie-trip-' + nc.bytesToHex(nc.sha256(utf8('cumie-trip-tag-v1:' + secret))).slice(0, 32);
    return subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']).then(function (key) { return { key: key, tag: tag }; });
  }
  function num(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : null; }
  function str(v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').trim().slice(0, n) : ''; }
  /** What the page may show; everything received is checked. */
  function sanitize(p) {
    if (!p || typeof p !== 'object') return null;
    if (p.s === 'end') return { s: 'end', why: p.why === 'arrived' ? 'arrived' : 'stopped', n: str(p.n, 40), t: num(p.t, 0, 1e14) };
    if (p.s !== 'go') return null;
    var out = { s: 'go', n: str(p.n, 40), t0: num(p.t0, 0, 1e14), eta: num(p.eta, 0, 1e14), left: num(p.left, 0, 2e7), pos: null, dest: null };
    var q = p.pos, d = p.dest;
    if (q && num(q.lat, -90, 90) != null && num(q.lon, -180, 180) != null) out.pos = { lat: q.lat, lon: q.lon, hdg: num(q.hdg, 0, 360), spd: num(q.spd, 0, 400), t: num(q.t, 0, 1e14) };
    if (d && num(d.lat, -90, 90) != null && num(d.lon, -180, 180) != null) out.dest = { lat: d.lat, lon: d.lon, name: str(d.name, 80) };
    return out.pos ? out : null;
  }
  /** Keeps a socket open to every relay. onOpen(ws), onMsg(array). */
  function pool(o, onOpen, onMsg) {
    var socks = {}, stopped = false;
    function connect(u) {
      if (stopped) return;
      var s = socks[u] || (socks[u] = { n: 0 }), ws; clearTimeout(s.tm);
      try { ws = new o.WebSocket(u); } catch (e) { again(u); return; }
      s.ws = ws;
      ws.onopen = function () { s.n = 0; onOpen(ws); };
      ws.onmessage = function (m) { var d; try { d = JSON.parse(typeof m.data === 'string' ? m.data : String(m.data)); } catch (e) { return; } if (Array.isArray(d)) onMsg(d); };
      ws.onclose = function () { if (s.ws === ws) { s.ws = null; again(u); } };
      ws.onerror = function () { try { ws.close(); } catch (e) {} };
    }
    function again(u) { if (stopped) return; var s = socks[u]; s.n++; s.tm = setTimeout(function () { connect(u); }, Math.min(60000, 2000 * Math.pow(2, Math.min(5, s.n - 1)))); }
    o.relays.forEach(connect);
    return {
      send: function (msg) { var n = 0; Object.keys(socks).forEach(function (u) { var w = socks[u].ws; if (w && w.readyState === 1) { try { w.send(msg); n++; } catch (e) {} } }); return n; },
      wake: function () { Object.keys(socks).forEach(function (u) { var s = socks[u]; if (!s.ws || s.ws.readyState > 1) { s.n = 0; connect(u); } }); },
      stop: function () { stopped = true; Object.keys(socks).forEach(function (u) { var s = socks[u]; clearTimeout(s.tm); if (s.ws) try { s.ws.close(); } catch (e) {} }); }
    };
  }
  /** The driver's side. o = { nc, subtle, WebSocket, relays, trip, now }. */
  function publisher(o) {
    var nc = o.nc, now = o.now || Date.now, sk = nc.hexToBytes(o.trip.sk), room = null, lastMsg = null, lastAt = 0, lastId = '', ended = false, done = null, jobs = Promise.resolve();
    var net = pool(o, function (ws) { if (lastMsg) try { ws.send(lastMsg); } catch (e) {} }, function (d) { if (d[0] === 'OK' && d[2] === true && d[1] === lastId && ended && done) { var f = done; done = null; f(true); } });
    var ready = derive(nc, o.subtle, o.trip.secret).then(function (r) { room = r; });
    function put(payload) {
      jobs = jobs.then(function () { return ready; }).then(function () { return FL.encrypt(o.subtle, room.key, payload, function (n) { return nc.randomBytes(n); }); }).then(function (c) {
        var t = Math.max(Math.floor(now() / 1000), lastAt + 1); lastAt = t; // a replacement must be newer than what it replaces
        var ev = FL.signEvent(nc, sk, { created_at: t, kind: KIND, tags: [['d', room.tag], ['expiration', String(t + TTL_S)]], content: c });
        lastId = ev.id; lastMsg = JSON.stringify(['EVENT', ev]); return net.send(lastMsg);
      });
      return jobs;
    }
    return {
      update: function (p) { if (ended || now() - o.trip.t0 > MAX_MS) return Promise.resolve(0); return put(Object.assign({ s: 'go', t0: o.trip.t0 }, p)); },
      /** Replace the position by "ended". Resolves true when a relay confirmed it, false after waitMs. */
      end: function (why, name, waitMs) {
        if (ended) return Promise.resolve(true);
        ended = true;
        return new Promise(function (res) {
          var tm = setTimeout(function () { done = null; res(false); }, waitMs || 15000);
          done = function () { clearTimeout(tm); res(true); };
          put({ s: 'end', why: why, n: name || '', t: now() }).catch(function () {});
        }).then(function (ok) { net.stop(); return ok; });
      },
      wake: net.wake
    };
  }
  /** The family's side. onState({ s, …, at }) for each newer event. */
  function watcher(o, link, onState) {
    var nc = o.nc, room = null, best = null, net = null, stopped = false;
    derive(nc, o.subtle, link.secret).then(function (r) {
      if (stopped) return; room = r;
      net = pool(o, function (ws) { ws.send(JSON.stringify(['REQ', 'trip', { kinds: [KIND], '#d': [room.tag] }])); }, function (d) {
        var ev = d[0] === 'EVENT' && d[2]; if (!ev || ev.kind !== KIND || typeof ev.pubkey !== 'string' || ev.pubkey.slice(0, 16) !== link.pub) return;
        if (!Array.isArray(ev.tags) || !ev.tags.some(function (t) { return Array.isArray(t) && t[0] === 'd' && t[1] === room.tag; })) return;
        if (typeof ev.created_at !== 'number' || (best && ev.created_at <= best) || !FL.verifyEvent(nc, ev)) return;
        FL.decrypt(o.subtle, room.key, ev.content).then(function (raw) {
          var p = sanitize(raw); if (!p || stopped || (best && ev.created_at <= best)) return;
          best = ev.created_at; p.at = ev.created_at * 1000; onState(p);
        });
      });
    });
    return { stop: function () { stopped = true; if (net) net.stop(); }, wake: function () { if (net) net.wake(); } };
  }
  return { KIND: KIND, MAX_MS: MAX_MS, newTrip: newTrip, okTrip: okTrip, frag: frag, parseFrag: parseFrag, derive: derive, sanitize: sanitize, publisher: publisher, watcher: watcher };
});

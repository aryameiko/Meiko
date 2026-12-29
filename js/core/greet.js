/*
 * CUMIE core: signed-in users can greet a guest (2.17.0). A guest is never let into the public network: its key would
 * show everyone's position to people without an account. So greetings have their own channel on the same relays:
 *  - a guest who switches on "Let members greet me" sends a small public note once a minute: "a guest is here". No name,
 *    no position, only the guest number ("Guest 12", js/guest.js), signed with a random key that is renewed every day;
 *  - a member answers with one of a few ready greetings and their nickname, encrypted for that guest only.
 * There is no free text, so nobody can send insults, links or offers to a guest. Relays do not store these notes.
 * Works in the browser (MeikoCore.greet) and in Node (tests).
 */
(function (root, factory) {
  var mod = factory(typeof module === 'object' && module.exports ? require('./fleet.js') : root.MeikoCore.fleet);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.MeikoCore.greet = mod;
})(typeof self !== 'undefined' ? self : this, function (F) {
  'use strict';
  var KIND = 20778, TAG = 'cumie-guest-v1', EVERY_MS = 60000, FRESH_S = 180, KEY_MS = 24 * 3600000, GAP_MS = 10 * 60000, KEEP = 30, HEX = /^[0-9a-f]{64}$/;
  var WORDS = ['Hello! 👋', 'Good to see you on CUMIE!', 'Have a safe trip!', 'Have a nice day!', 'Let’s chat! An account is free.'];
  var WORDS_ID = ['Halo! 👋', 'Senang ada Anda di CUMIE!', 'Selamat jalan, hati-hati!', 'Semoga hari Anda menyenangkan!', 'Ayo chat! Akunnya gratis.'];
  /** The guest number in a note, or 0: then only "Guest" is shown. */
  function number(s) { return /^[1-9]\d{0,7}$/.test(s) ? +s : 0; }
  function fresh(ev, now) { var t = Math.floor(now / 1000); return !!ev && ev.kind === KIND && Array.isArray(ev.tags) && HEX.test(ev.pubkey) && typeof ev.content === 'string' && ev.created_at > t - FRESH_S && ev.created_at < t + 120; }
  function tagged(ev, k, v) { return ev.tags.some(function (x) { return Array.isArray(x) && x[0] === k && x[1] === v; }); }
  /** The guest's note. */
  function here(nc, sk, no, now) { return F.signEvent(nc, sk, { created_at: Math.floor((now || Date.now()) / 1000), kind: KIND, tags: [['t', TAG]], content: number(String(no || '')) ? String(no) : '' }); }
  /** { id, num, at } of a guest who can be greeted, else null. */
  function readHere(nc, ev, now) {
    now = now || Date.now();
    return fresh(ev, now) && tagged(ev, 't', TAG) && F.verifyEvent(nc, ev) ? { id: ev.pubkey, num: number(ev.content), at: Math.min(now, ev.created_at * 1000) } : null;
  }
  /** Greeting number g for one guest, signed with the member's own device key (so the guest can answer after signing up). */
  function hello(nc, subtle, sk, guest, g, name, now) {
    return F.pairKey(nc, subtle, sk, guest).then(function (key) { return F.encrypt(subtle, key, { g: g, name: name }, function (n) { return nc.randomBytes(n); }); }).then(function (c) {
      return F.signEvent(nc, sk, { created_at: Math.floor((now || Date.now()) / 1000), kind: KIND, tags: [['p', guest]], content: c });
    });
  }
  /** Names are the only text a member chooses: the usual word filter, and no web addresses, e-mail or phone numbers. */
  function safeName(n) { var s = F.sanitize({ k: 'live', name: String(n || '').slice(0, 24) }).name; return s === 'Unnamed vessel' || /https?:|www\.|\S\.[a-z]{2,}|@|(\d[\s-]?){5,}/i.test(s) ? '' : s; }
  function readHello(nc, subtle, sk, ev, now) {
    now = now || Date.now(); var me = nc.bytesToHex(nc.schnorr.getPublicKey(sk));
    if (!fresh(ev, now) || ev.content.length > 1000 || !tagged(ev, 'p', me) || ev.pubkey === me || !F.verifyEvent(nc, ev)) return Promise.resolve(null);
    return F.pairKey(nc, subtle, sk, ev.pubkey).then(function (key) { return F.decrypt(subtle, key, ev.content); }).then(function (x) {
      return x && typeof x.g === 'number' && WORDS[x.g] ? { id: ev.pubkey, name: safeName(x.name), g: x.g, at: Math.min(now, ev.created_at * 1000) } : null;
    }, function () { return null; });
  }
  /** Add a greeting to the guest's list: one per member per 10 minutes, at most 10 in 10 minutes, the last 30 are kept. */
  function add(list, h, blocked) {
    list = Array.isArray(list) ? list : []; if ((blocked || []).indexOf(h.id) >= 0) return null;
    var near = list.filter(function (x) { return h.at - x.at < GAP_MS; }); if (near.length >= 10 || near.some(function (x) { return x.id === h.id; })) return null;
    return [h].concat(list).slice(0, KEEP);
  }
  /** The guest's key: { sk (hex), made }, new after a day. */
  function key(nc, old, now) { now = now || Date.now(); return old && HEX.test(old.sk || '') && now - old.made < KEY_MS && now >= old.made ? old : { sk: nc.bytesToHex(nc.randomBytes(32)), made: now }; }
  /**
   * Guest side: be greetable while the page is visible. o = { relays, WebSocket, nc, subtle, sk (Uint8Array), no (guest number), onHello(h), hidden() }.
   * Returns stop().
   */
  function listen(o) {
    var stopped = false, socks = {}, seen = {}, me = o.nc.bytesToHex(o.nc.schnorr.getPublicKey(o.sk));
    function say(ws) { try { ws.send(JSON.stringify(['EVENT', here(o.nc, o.sk, o.no)])); } catch (e) {} }
    function open(url) {
      var ws; try { ws = new o.WebSocket(url); } catch (e) { return; } socks[url] = ws;
      ws.onopen = function () { if (stopped) return ws.close(); ws.send(JSON.stringify(['REQ', 'cumie-g', { kinds: [KIND], '#p': [me], since: Math.floor(Date.now() / 1000) - FRESH_S }])); say(ws); };
      ws.onmessage = function (m) {
        var d; try { d = JSON.parse(m.data); } catch (e) { return; } if (stopped || !Array.isArray(d) || d[0] !== 'EVENT' || !d[2] || seen[d[2].id]) return;
        if (Object.keys(seen).length > 500) seen = {}; seen[d[2].id] = 1;
        readHello(o.nc, o.subtle, o.sk, d[2]).then(function (h) { if (h && !stopped) o.onHello(h); });
      };
      ws.onerror = function () {};
      ws.onclose = function () { if (socks[url] === ws) delete socks[url]; };
    }
    function round() { if (stopped || (o.hidden && o.hidden())) return; o.relays.slice(0, 4).forEach(function (u) { var w = socks[u]; if (w && w.readyState === 1) say(w); else if (!w || w.readyState > 1) open(u); }); }
    round(); var timer = setInterval(round, o.every || EVERY_MS);
    return function () { stopped = true; clearInterval(timer); Object.keys(socks).forEach(function (u) { try { socks[u].close(); } catch (e) {} }); };
  }
  /** Member side: guests seen in the last 3 minutes, at most 30. list = { id: { id, num, at } } */
  function present(list, now) { now = now || Date.now(); Object.keys(list).forEach(function (k) { if (now - list[k].at > FRESH_S * 1000) delete list[k]; }); return Object.keys(list).map(function (k) { return list[k]; }).sort(function (a, b) { return a.num - b.num || (a.id < b.id ? -1 : 1); }).slice(0, 30); }
  return { KIND: KIND, TAG: TAG, GAP_MS: GAP_MS, WORDS: WORDS, WORDS_ID: WORDS_ID, number: number, here: here, readHere: readHere, hello: hello, readHello: readHello, safeName: safeName, add: add, key: key, listen: listen, present: present };
});

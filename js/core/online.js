/*
 * CUMIE core: how many people are online, for guests (2.17.0). Guests have no account and no key of the public network,
 * so they cannot see anyone. Now and then an app of a signed-in user puts one public note on the same relays:
 * "N CUMIE users online". Nothing else is in it: no name, no position, and it is signed with a key made for that one
 * session, not with the device ID. Guests take the middle value of the newest notes, so one wrong note does not matter.
 * Works in the browser (MeikoCore.online) and in Node (tests).
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.MeikoCore = root.MeikoCore || {}; root.MeikoCore.online = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KIND = 30078, TAG = 'cumie-online-v1', TTL_S = 600, EVERY_MS = 120000, MAX = 99999;
  /** Unsigned note. */
  function note(n, now) { var t = Math.floor((now || Date.now()) / 1000); return { created_at: t, kind: KIND, tags: [['d', TAG], ['expiration', String(t + TTL_S)]], content: JSON.stringify({ n: Math.max(1, Math.min(MAX, Math.round(n))) }) }; }
  /** With many users online only some of them send, so the relays get about 2 notes per round however many there are. */
  function myTurn(n, rnd) { return (rnd == null ? Math.random() : rnd) < Math.min(1, 2 / Math.max(1, n)); }
  /** { n, at } of a note that is well formed and fresh, else null. The signature is checked by the caller. */
  function read(ev, now) {
    var t = Math.floor((now || Date.now()) / 1000), n;
    if (!ev || ev.kind !== KIND || !Array.isArray(ev.tags) || typeof ev.content !== 'string' || ev.content.length > 100 || typeof ev.created_at !== 'number') return null;
    if (!ev.tags.some(function (x) { return Array.isArray(x) && x[0] === 'd' && x[1] === TAG; }) || ev.created_at < t - TTL_S || ev.created_at > t + 120) return null;
    try { n = JSON.parse(ev.content).n; } catch (e) { return null; }
    return typeof n === 'number' && n % 1 === 0 && n >= 1 && n <= MAX ? { n: n, at: ev.created_at } : null;
  }
  /** Middle value of the 9 newest notes, one per sender. notes = { pubkey: { n, at } } */
  function middle(notes) {
    var l = Object.keys(notes).map(function (k) { return notes[k]; }).sort(function (a, b) { return b.at - a.at; }).slice(0, 9).map(function (x) { return x.n; }).sort(function (a, b) { return a - b; });
    return l.length ? l[Math.floor((l.length - 1) / 2)] : 0;
  }
  /**
   * Ask the relays every 3 minutes while the page is visible; the connection is closed after each answer.
   * o = { relays, WebSocket, verify(ev), onCount(n | null), hidden() }. null = no relay answered. Returns stop().
   */
  function watch(o) {
    var stopped = false, timer = null, socks = [];
    function round() {
      if (stopped) return; clearTimeout(timer); timer = setTimeout(round, o.every || 180000);
      if (o.hidden && o.hidden()) return;
      var notes = {}, answered = 0, left = 0, done = false, end;
      function finish() { if (done || stopped) return; done = true; clearTimeout(end); close(); o.onCount(answered ? middle(notes) : null); }
      function close() { socks.forEach(function (w) { try { w.close(); } catch (e) {} }); socks = []; }
      close();
      o.relays.slice(0, 4).forEach(function (url) {
        var ws, over = false; left++;
        function out(ok) { if (over) return; over = true; if (ok) answered++; if (!--left) finish(); }
        try { ws = new o.WebSocket(url); } catch (e) { setTimeout(out, 0); return; }
        socks.push(ws);
        ws.onopen = function () { ws.send(JSON.stringify(['REQ', 'cumie-n', { kinds: [KIND], '#d': [TAG], since: Math.floor(Date.now() / 1000) - TTL_S, limit: 20 }])); };
        ws.onmessage = function (m) {
          var d; try { d = JSON.parse(m.data); } catch (e) { return; } if (!Array.isArray(d)) return;
          if (d[0] === 'EVENT' && d[2]) { var x = read(d[2]), k = d[2].pubkey; if (x && (!notes[k] || notes[k].at < x.at) && o.verify(d[2])) notes[k] = x; }
          else if (d[0] === 'EOSE') out(true); else if (d[0] === 'CLOSED') out(false);
        };
        ws.onclose = ws.onerror = function () { out(false); };
      });
      end = setTimeout(finish, 10000);
    }
    round();
    return function () { stopped = true; clearTimeout(timer); socks.forEach(function (w) { try { w.close(); } catch (e) {} }); };
  }
  return { KIND: KIND, TAG: TAG, EVERY_MS: EVERY_MS, note: note, myTurn: myTurn, read: read, middle: middle, watch: watch };
});

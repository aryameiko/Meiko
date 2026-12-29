/*
 * CUMIE — guests (2.17.0): the maps, routes, prayer times and all tools without signing up. Greeting people, Chat, showing
 * your position and road reports need an account. A guest agrees to the Privacy Policy and Terms with the button on the
 * welcome page. Storage: 'guest' = { v, at, age18, id, no, made, day }.
 * Counting: each guest has a random number made on this phone (no name, email or device ID). Firestore guests/{id} =
 * { no, language, app, createdAt, seenAt }, written at most once a day; only the owner can read it. It is deleted when the
 * guest signs up or clears CUMIE's data. Until the owner publishes the rules for guests/ the write is refused and nothing happens.
 */
(function () {
  'use strict';
  var ui = MEIKO.ui, icon = ui.icon, esc = ui.esc, KEY = 'guest', count = null, subs = [], off = null;
  function rec() { var g = MEIKO.storage.get(KEY, null); return g && typeof g === 'object' ? g : null; }
  function save(p) { var g = Object.assign({}, rec(), p); MEIKO.storage.set(KEY, g); return g; }
  /** Using CUMIE as a guest now: agreed to the current documents and no account on this phone. */
  function active() { var g = rec(); return !!(g && g.v === MEIKO.legal.VERSION && g.age18 && !MEIKO.auth.profile()); }
  function start() {
    var id = (rec() || {}).id;
    if (!/^[0-9a-f]{32}$/.test(id || '')) { var a = new Uint8Array(16); crypto.getRandomValues(a); id = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
    save({ v: MEIKO.legal.VERSION, at: Date.now(), age18: true, id: id }); setTimeout(sync, 1500); watch();
  }

  /* ---- the guest count for the owner ---- */
  /** App Check token, or '' when it does not come within 6 s (Google's check can hang on some networks); then not waited for again for 10 min. */
  var noToken = 0;
  function token(pv) {
    if (Date.now() < noToken) return Promise.resolve('');
    return Promise.race([pv.appCheckToken(), new Promise(function (ok) { setTimeout(function () { ok(null); }, 6000); })]).then(function (t) { if (t === null) noToken = Date.now() + 6e5; return t || ''; });
  }
  function call(path, opts) {
    var cfg = MEIKO.FIREBASE_CONFIG, pv = MEIKO.auth.provider();
    if (!cfg || !cfg.projectId || !pv.appCheckToken) return Promise.reject(new Error('no-firebase'));
    return token(pv).then(function (t) {
      var h = { 'Content-Type': 'application/json' }; if (t) h['X-Firebase-AppCheck'] = t;
      return fetch('https://firestore.googleapis.com/v1/' + path, { method: 'POST', headers: h, body: JSON.stringify(opts), cache: 'no-store', credentials: 'omit' });
    });
  }
  function root() { return 'projects/' + encodeURIComponent(MEIKO.FIREBASE_CONFIG.projectId) + '/databases/(default)/documents'; }
  function commit(w) { return call(root() + ':commit', { writes: w }); }
  function now(f) { return { fieldPath: f, setToServerValue: 'REQUEST_TIME' }; }
  var busy = false;
  function sync() {
    var g = rec(); if (!g || busy || navigator.onLine === false) return;
    if (!active()) { if (MEIKO.auth.isComplete()) { ['guestGreet', 'guestHello', 'guestBlocked'].forEach(function (k) { MEIKO.storage.remove(k); }); greet(); forget(); } return; } // signed up: no longer a guest
    var day = new Date().toISOString().slice(0, 10); if (g.day === day) return; busy = true;
    var name = root() + '/guests/' + g.id, base = { language: { stringValue: MEIKO.i18n.lang() }, app: { stringValue: MEIKO.VERSION } };
    if (!g.made) { register(name, base, g, day, 0); return; }
    commit([{ update: { name: name, fields: base }, updateMask: { fieldPaths: ['language', 'app'] }, updateTransforms: [now('seenAt')], currentDocument: { exists: true } }]).then(function (r) {
      busy = false; if (!same(g)) return;
      if (r.ok) save({ day: day }); else if (r.status === 404) save({ made: false });
      else save({ day: day, made: false }); // refused (the number was deleted as unused, or rules not published): tomorrow as a new one
    }, function () { busy = false; });
  }
  function same(g) { return (rec() || {}).id === g.id; }
  /**
   * A new guest gets the next number (Tamu 1, Tamu 2, ...; asked by Meiko 2026-12-29) and keeps it on this phone.
   * guestNo/counter = { n, last }. Counter and guest are written together, and only if the counter did not change since
   * it was read, so two guests never get the same number: the later one reads again and takes the next.
   */
  function register(name, base, g, day, tries) {
    var cn = root() + '/guestNo/counter';
    function end(p) { busy = false; if (p && same(g)) { save(p); greet(true); subs = subs.filter(function (f) { return f(count) !== false; }); } }
    call(root() + ':batchGet', { documents: [cn] }).then(function (r) { return r.ok ? r.json() : Promise.reject(r); }).then(function (l) {
      if (!same(g)) { busy = false; return; }
      var f = l.map(function (x) { return x.found; }).filter(Boolean)[0], n = f ? +f.fields.n.integerValue + 1 : 1;
      return commit([
        { update: { name: cn, fields: { n: { integerValue: String(n) }, last: { stringValue: g.id } } }, currentDocument: f ? { updateTime: f.updateTime } : { exists: false } },
        { update: { name: name, fields: Object.assign({ no: { integerValue: String(n) } }, base) }, updateTransforms: [now('createdAt'), now('seenAt')], currentDocument: { exists: false } }
      ]).then(function (r) {
        if (r.ok) return end({ made: true, day: day, no: n });
        // (without the rules the read above is already refused, so a 403 here is a race too: rules are checked before the precondition)
        // somebody else took this number, or this guest is already registered: look, then try again
        return call(root() + ':batchGet', { documents: [name] }).then(function (q) { return q.ok ? q.json() : []; }).then(function (l2) {
          var me = l2.map(function (x) { return x.found; }).filter(Boolean)[0];
          if (me) return end({ made: true, no: me.fields.no ? +me.fields.no.integerValue : undefined });
          if (tries >= 7) return end(r.status === 403 ? { day: day } : null); // refused every time: tomorrow; busy: an hour later
          setTimeout(function () { register(name, base, g, day, tries + 1); }, 200 + Math.random() * 600 * (tries + 1));
        });
      });
    }).catch(function (r) { end(r && r.status === 403 ? { day: day } : null); });
  }
  /** Remove the guest's number here and on the server. */
  function forget() {
    var g = rec(); if (!g) return Promise.resolve();
    if (!g.made && !g.day) { MEIKO.storage.remove(KEY); return Promise.resolve(); }
    return commit([{ delete: root() + '/guests/' + g.id }]).then(function (r) { if (r.ok || r.status === 404 || r.status === 403) MEIKO.storage.remove(KEY); }, function () {});
  }

  /* ---- how many people are online ---- */
  function watch() {
    var nc = window.MeikoNostrCrypto, O = window.MeikoCore.online, FL = window.MeikoCore.fleet;
    if (off || !active() || !nc || !window.WebSocket) return;
    off = O.watch({ relays: FL.DEFAULT_RELAYS, WebSocket: window.WebSocket, verify: function (ev) { return FL.verifyEvent(nc, ev); }, hidden: function () { return document.hidden; }, onCount: function (n) {
      if (!active()) { off(); off = null; return; }
      count = n; subs = subs.filter(function (f) { return f(n) !== false; });
    } });
  }
  /** Every guest has the same plain grey squid; choosing an avatar comes with an account (Meiko, 2026-12-29). */
  function avHTML() { return '<span class="guest-av" aria-hidden="true" translate="no"><i>🦑</i></span>'; }
  /** "Your guest name: Guest 12", once the number is known. */
  function nameHTML() { var n = (rec() || {}).no; return '<div class="guest-online guest-me">' + avHTML() + '<span data-guest-name><span>Your guest name:</span> <b><span>Guest</span> <span data-no translate="no">' + (n || '') + '</span></b></span></div>'; }
  function onlineHTML() { return nameHTML() + '<div class="guest-online" data-guest-online' + (count ? '' : ' hidden') + '><span class="dot"></span><b data-n translate="no">' + (count == null ? '' : count) + '</b> <span>people online now</span></div>'; }
  function wireOnline(box) {
    subs.push(function (n) { var e = box.isConnected && box.querySelector('[data-guest-name]'), o = e && box.querySelector('[data-guest-online]'); if (!e) return false;
      if (o) { o.hidden = !n; o.querySelector('[data-n]').textContent = n == null ? '' : n; }
      var m = box.querySelector('[data-guest-name]'), no = (rec() || {}).no; if (m) { m.querySelector('[data-no]').textContent = no || ''; } });
    watch();
  }
  /** Chat for a guest: what an account adds, and the button to make one. */
  function page(view) {
    view.innerHTML = '<div class="page-head"><h1>Chat</h1><p>Meet the other CUMIE users, on land and at sea.</p></div><div class="card card-pad form-gap guest-card">' + onlineHTML() +
      '<b>Create a free account to join them</b><ul class="guest-list"><li>Chat with everyone or send private messages</li><li>See the others on the land and sea maps, and show yourself if you want to</li><li>Report traffic jams, floods and closed roads, and see the reports of others</li></ul>' +
      '<label class="fleet-switch"><input type="checkbox" data-greetable> <span><b>Let members greet me</b><small>They see your guest name such as “Guest 12”, never your position. You receive short ready greetings only; to reply, create an account.</small></span></label><div class="fleet-peers" data-hellos hidden></div>' +
      '<div class="actions"><button class="btn btn-primary" data-join>' + icon('i-user') + 'Create an account</button><a class="btn btn-ghost" href="#/">Keep using CUMIE as a guest</a></div></div>';
    view.querySelector('[data-join]').addEventListener('click', function () { MEIKO.onboarding.open(); }); wireOnline(view); wireGreet(view);
  }
  /** "My Avatar" for a guest. */
  function avatarPage(view) {
    view.innerHTML = '<div class="page-head"><h1>My Avatar</h1></div><div class="card card-pad form-gap guest-card">' + nameHTML() + '<p>All guests have this grey squid. With a free account you choose your own sea animal or vessel and its colour.</p><div class="actions"><button class="btn btn-primary" data-join>' + icon('i-user') + 'Create an account</button></div></div>';
    view.querySelector('[data-join]').addEventListener('click', function () { MEIKO.onboarding.open(); }); wireOnline(view);
  }
  /** The line under the start page. */
  function homeHTML() { return '<a class="card card-pad guest-card guest-home" href="#/welcome"><span class="tx"><b>You are using CUMIE as a guest</b><small>Create a free account to greet people, chat and show yourself on the map.</small>' + onlineHTML() + '</span>' + icon('i-chev', 'chev') + '</a>'; }

  /** Owner only: guests in all, and seen in the last day, week and month (Firestore counts them; no list is loaded). */
  function stats() {
    var ago = function (d) { return new Date(Date.now() - d * 86400000).toISOString(); };
    function one(days) {
      var q = { from: [{ collectionId: 'guests' }] };
      if (days) q.where = { fieldFilter: { field: { fieldPath: 'seenAt' }, op: 'GREATER_THAN', value: { timestampValue: ago(days) } } };
      return MEIKO.auth.ownerFetch(':runAggregationQuery', { structuredAggregationQuery: { structuredQuery: q, aggregations: [{ alias: 'n', count: {} }] } }).then(function (j) { return +j[0].result.aggregateFields.n.integerValue || 0; });
    }
    return Promise.all([one(0), one(1), one(7), one(30)]).then(function (a) { sweep(); return { all: a[0], day: a[1], week: a[2], month: a[3] }; });
  }
  /** The privacy policy promises that numbers not used for 13 months are deleted: done when the owner opens the count. */
  function sweep() {
    var q = { from: [{ collectionId: 'guests' }], select: { fields: [{ fieldPath: '__name__' }] }, limit: 300, where: { fieldFilter: { field: { fieldPath: 'seenAt' }, op: 'LESS_THAN', value: { timestampValue: new Date(Date.now() - 395 * 86400000).toISOString() } } } };
    return MEIKO.auth.ownerFetch(':runQuery', { structuredQuery: q }).then(function (l) {
      var w = l.filter(function (x) { return x.document; }).map(function (x) { return { delete: x.document.name }; }); return w.length ? MEIKO.auth.ownerFetch(':commit', { writes: w }) : null;
    }).catch(function () {});
  }

  /* ---- "Let members greet me" (js/core/greet.js): off until the guest switches it on ----
     storage: 'guestGreet' = { on, sk, made }, 'guestHello' = greetings received, 'guestBlocked' = members blocked here */
  var GR = window.MeikoCore.greet, stopGreet = null, greetKey = '';
  function greetOn() { return !!(MEIKO.storage.get('guestGreet', null) || {}).on; }
  function setGreet(on) { var o = on ? GR.key(window.MeikoNostrCrypto, null) : {}; o.on = !!on; MEIKO.storage.set('guestGreet', o); greet(); }
  function greet(again) {
    if (again && stopGreet) { stopGreet(); stopGreet = null; }
    var nc = window.MeikoNostrCrypto, want = active() && greetOn() && !!nc && !!window.WebSocket && !!(window.crypto && crypto.subtle), k = null;
    if (want) { k = GR.key(nc, MEIKO.storage.get('guestGreet', null)); k.on = true; }
    if (stopGreet && (!want || k.sk !== greetKey)) { stopGreet(); stopGreet = null; }
    if (!want || stopGreet) return;
    MEIKO.storage.set('guestGreet', k); greetKey = k.sk;
    stopGreet = GR.listen({ relays: window.MeikoCore.fleet.DEFAULT_RELAYS, WebSocket: window.WebSocket, nc: nc, subtle: crypto.subtle, sk: nc.hexToBytes(k.sk), no: (rec() || {}).no, hidden: function () { return document.hidden; }, onHello: function (h) {
      var l = GR.add(MEIKO.storage.get('guestHello', []), h, (MEIKO.storage.get('guestBlocked', []) || []).concat((MEIKO.storage.get('fleet', null) || {}).blocked || [])); if (!l) return;
      MEIKO.storage.set('guestHello', l); ui.toast('👋 ' + (h.name || 'CUMIE') + ': ' + MEIKO.i18n.tr(GR.WORDS[h.g])); paintHello();
    } });
  }
  function helloHTML() {
    return (MEIKO.storage.get('guestHello', []) || []).map(function (h, i) {
      return '<div class="fleet-peer guest-hello"><span class="fp-main"><b translate="no">' + esc(h.name || 'CUMIE') + '</b><span>' + esc(GR.WORDS[h.g] || '') + '</span><small translate="no">' + ui.date(h.at) + '</small></span>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-reply="' + i + '">Reply</button><button type="button" class="btn btn-ghost btn-sm" data-more="' + i + '" aria-label="Block or report">⋯</button></div>';
    }).join('');
  }
  function paintHello() { var e = document.querySelector('[data-hellos]'); if (e) { e.innerHTML = helloHTML(); e.hidden = !e.innerHTML; } }
  function wireGreet(view) {
    var sw = view.querySelector('[data-greetable]'); sw.checked = greetOn(); sw.addEventListener('change', function () { setGreet(sw.checked); });
    paintHello();
    view.querySelector('[data-hellos]').addEventListener('click', function (e) {
      var r = e.target.closest('[data-reply]'), m = e.target.closest('[data-more]'), l = MEIKO.storage.get('guestHello', []) || [], h = l[+(r || m || { dataset: {} }).dataset[r ? 'reply' : 'more']]; if (!h) return;
      if (r) { // after signing up, Chat opens with this member (js/onboarding.js, js/modules/fleet.js)
        try { sessionStorage.setItem('cumie:chat', JSON.stringify({ to: h.id, name: h.name || 'CUMIE', text: '' })); } catch (x) {}
        ui.toast('Create a free account to reply'); MEIKO.onboarding.open(); return;
      }
      ui.sheet({ title: h.name || 'CUMIE', html: '<div class="actions"><button class="btn btn-primary" data-gb>Block</button><button class="btn btn-ghost" data-gr>Report</button></div>', onMount: function (body, close) {
        body.querySelector('[data-gb]').addEventListener('click', function () {
          MEIKO.storage.set('guestBlocked', (MEIKO.storage.get('guestBlocked', []) || []).filter(function (x) { return x !== h.id; }).concat(h.id).slice(-200));
          MEIKO.storage.set('guestHello', l.filter(function (x) { return x.id !== h.id; })); close(); paintHello(); ui.toast('Blocked');
        });
        body.querySelector('[data-gr]').addEventListener('click', function () { close(); setTimeout(function () { MEIKO.fleet.report(h.id, h.name || 'CUMIE'); }, 350); });
      } });
    });
  }

  MEIKO.guest = { active: active, start: start, sync: sync, forget: forget, page: page, avHTML: avHTML, avatarPage: avatarPage, homeHTML: homeHTML, wireOnline: wireOnline, stats: stats };
  window.addEventListener('online', sync);
  setTimeout(function () { greet(); }, 3000); setInterval(function () { greet(); }, 60000);
  setTimeout(sync, 5000); setInterval(sync, 3600000);
})();

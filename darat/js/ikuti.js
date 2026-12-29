/* CUMIE: the page behind a shared trip link (2.16.0, js/core/share.js). Shows the last position and arrival time until the trip ends. */
(function () {
  'use strict';
  var CFG = Object.assign({ style: 'https://tiles.openfreemap.org/styles/liberty', relays: null }, window.CD_CONFIG || {});
  var G = CD.geo, SH = CD.share, $ = function (id) { return document.getElementById(id); };
  var LANGS = { id: 'id', en: 'en', ms: 'ms', tl: 'tl', fil: 'tl', vi: 'vi', th: 'th', zh: 'zh' };
  var LANG = (function () {
    try { var s = JSON.parse(localStorage.getItem('meiko:v1:settings')); if (s && LANGS[s.lang]) return s.lang; } catch (e) {}
    var l = navigator.languages || [navigator.language || 'id']; for (var i = 0; i < l.length; i++) { var k = LANGS[String(l[i]).toLowerCase().split('-')[0]]; if (k) return k; } return 'en';
  })();
  CD.ui.setLang(LANG); CD.ui.localize(G); var t = CD.ui.t;
  document.documentElement.lang = LANG === 'tl' ? 'fil' : LANG; CD.ui.dom(document.body); document.title = t('Ikuti perjalanan') + ' · CUMIE';
  function clock(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + (LANG === 'id' ? '.' : ':') + ('0' + d.getMinutes()).slice(-2); }
  function show(title, big, sub) { $('fTitle').textContent = title; $('fBig').hidden = !big; $('fBig').textContent = big || ''; $('fSub').textContent = sub || ''; $('fUpd').textContent = ''; $('fUpd').className = 'st'; }

  var link = SH.parseFrag(location.hash), last = null, over = false, first = true, me = null, pin = null, map = null, w = null, t0 = Date.now();
  // A new link pasted over the old one in the same tab
  window.addEventListener('hashchange', function () { location.reload(); });
  if (!link) { show(t('Tautan tidak lengkap'), '', t('Minta pengirim mengirim ulang tautannya.')); return; }
  if (!window.crypto || !crypto.subtle) { show(t('Browser ini tidak mendukung enkripsi (butuh HTTPS).')); return; }
  try {
    maplibregl.setWorkerUrl('vendor/maplibre/maplibre-gl-csp-worker.js');
    map = new maplibregl.Map({ container: 'map', style: CFG.style, center: [113.9, -2.5], zoom: 3.6, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  } catch (e) { map = null; } // no WebGL: the text still works
  function draw(p) {
    if (!map) return;
    if (!me) { var el = document.createElement('div'); el.className = 'me-mk'; el.innerHTML = '<span class="hd"></span><span class="av" style="background:#1a73e8"><span class="em">🚗</span></span><span class="lb" translate="no"></span>'; me = new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -22] }); }
    var e2 = me.getElement(); e2.querySelector('.lb').textContent = p.n || 'CUMIE'; var h = e2.querySelector('.hd'); h.hidden = p.pos.hdg == null || !(p.pos.spd > 2); if (p.pos.hdg != null) h.style.transform = 'rotate(' + p.pos.hdg + 'deg)';
    me.setLngLat([p.pos.lon, p.pos.lat]).addTo(map);
    if (p.dest) { if (!pin) { var d = document.createElement('div'); d.className = 'pin'; d.textContent = '📍'; pin = new maplibregl.Marker({ element: d, anchor: 'bottom' }); } pin.setLngLat([p.dest.lon, p.dest.lat]).addTo(map); }
    var ll = [p.pos.lon, p.pos.lat];
    if (first) {
      first = false; var b = new maplibregl.LngLatBounds(ll, ll); if (p.dest) b.extend([p.dest.lon, p.dest.lat]);
      map.fitBounds(b, { padding: { top: 90, bottom: 250, left: 60, right: 60 }, maxZoom: 15, duration: 0 });
    } else if (!map.getBounds().contains(ll)) map.easeTo({ center: ll });
  }
  function render() {
    if (over) return;
    if (!last) { if (Date.now() - t0 > 12000) show(t('Perjalanan tidak ditemukan'), '', t('Tautan ini sudah berakhir, atau pengirim belum tersambung ke internet. Halaman ini terus mencoba.')); return; }
    if (last.s === 'end' || Date.now() - (last.t0 || last.at) > SH.MAX_MS) {
      over = true; if (w) w.stop(); if (me) me.remove(); if (pin) pin.remove();
      show(last.why === 'arrived' ? '🏁 ' + t('{name} sudah tiba', { name: last.n || 'CUMIE' }) : t('Berbagi perjalanan sudah berakhir'), '', last.t ? t('Pukul {c}', { c: clock(last.t) }) : ''); return;
    }
    var old = Date.now() - last.at, d = last.dest;
    show(d && d.name ? t('{name} menuju {x}', { name: last.n || 'CUMIE', x: d.name }) : t('{name} sedang dalam perjalanan', { name: last.n || 'CUMIE' }), last.eta ? t('Tiba sekitar {c}', { c: clock(last.eta) }) : '',
      [last.left != null ? t('sisa {d}', { d: G.fmtDist(last.left) }) : '', last.pos.spd != null ? Math.round(last.pos.spd) + ' ' + t('km/j') : ''].filter(Boolean).join(' · '));
    $('fUpd').textContent = old > 5 * 60000 ? t('Posisi terakhir {ago}. HP pengirim mungkin tidak ada sinyal atau CUMIE sedang ditutup.', { ago: G.ago(last.at) }) : t('Diperbarui {ago}', { ago: G.ago(last.at) });
    $('fUpd').classList.toggle('old', old > 5 * 60000);
  }
  w = SH.watcher({ nc: window.MeikoNostrCrypto, subtle: crypto.subtle, WebSocket: window.WebSocket, relays: CFG.relays || window.MeikoCore.fleet.DEFAULT_RELAYS }, link, function (p) { if (over) return; last = p; if (p.s === 'go') draw(p); render(); });
  setInterval(render, 5000); setTimeout(render, 12100);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && !over) { w.wake(); render(); } });
})();

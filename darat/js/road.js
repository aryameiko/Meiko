/*
 * CUMIE Darat: features for on the road (2.16.0, asked by Meiko 2026-12-29): search along the route and stops, share
 * this trip, emergency screen, limit of the road, rain ahead, trip summary. The calculations are in js/core/ (along,
 * share, sos, limits, rain, summary); this file is the screens. app.js calls CD.road(ctx) once and tells it what happens.
 * While driving nothing here covers the road ahead: buttons at the edge, one small line, or a sheet the driver opened.
 */
(function () {
  'use strict';
  window.CD = window.CD || {};
  window.CD.road = function (X) {
    var G = CD.geo, TR = CD.traffic, AL = CD.along, SH = CD.share, SO = CD.sos, LM = CD.limits, RN = CD.rain, SM = CD.summary, LG = CD.lang;
    var $ = X.$, t = CD.ui.t, esc = X.esc, CFG = X.cfg, map = X.map, LANG = CD.ui.lang();
    function no(v) { return '<span translate="no">' + v + '</span>'; }
    function clock(ms) { var d = new Date(ms), s = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); return LANG === 'id' ? s.replace(':', '.') : s; }
    function road() { var r = X.route(); return r && !r.multi ? r : null; }
    function cumOf(r) { return r._cum || (r._cum = TR.cumulative(r.geometry.coordinates)); }
    function drivingNow() { var p = X.pos(); return !!(X.nav() && p && p.spd != null && p.spd >= 10); }

    /* ---------- places from OpenStreetMap: Overpass, with Photon when it is busy ---------- */
    function overpass(q, i) {
      i = i || 0;
      var ctl = typeof AbortController === 'function' ? new AbortController() : null, tm = setTimeout(function () { if (ctl) ctl.abort(); }, 14000);
      return fetch(CFG.overpass[i], { method: 'POST', body: new URLSearchParams({ data: q }), signal: ctl ? ctl.signal : undefined, credentials: 'omit' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (j) { clearTimeout(tm); if (!j || !Array.isArray(j.elements) || j.remark && !j.elements.length) throw new Error('overpass'); return j; })
        .catch(function (e) { clearTimeout(tm); if (i + 1 < CFG.overpass.length) return overpass(q, i + 1); throw e; });
    }
    function photonNear(pts, radius, tags, keep, limit) {
      var asks = [].concat.apply([], pts.map(function (p) { return tags.map(function (tag) {
        return X.fetchJSON(CFG.photon + '/reverse?lat=' + p.lat.toFixed(4) + '&lon=' + p.lon.toFixed(4) + '&radius=' + radius.toFixed(1) + '&limit=' + (limit || 30) + '&osm_tag=' + encodeURIComponent(tag), 10000).then(function (j) { return AL.parsePhoton(j, keep); }, function () { return null; });
      }); }));
      return Promise.all(asks).then(function (rs) {
        if (rs.every(function (x) { return !x; })) throw new Error('photon');
        var seen = {}; return [].concat.apply([], rs.filter(Boolean)).filter(function (x) { if (seen[x.id]) return false; seen[x.id] = 1; return true; });
      });
    }

    /* ---------- 1. search along the route ---------- */
    var al = null, alMarks = [], alNo = 0, alTimer = null;
    function clearMarks() { alMarks.forEach(function (m) { m.remove(); }); alMarks = []; }
    function chips(on) { return '<div class="chips">' + AL.ORDER.map(function (k) { var c = AL.CATS[k]; return '<button data-c="' + k + '" class="' + (k === on ? 'on' : '') + '">' + c.icon + ' ' + t(c.label) + '</button>'; }).join('') + '</div>'; }
    function openAlong() {
      if (!road()) return;
      al = null; alSheet('<div class="sub">' + t('Pilih yang Anda cari. Hanya tempat di depan, dekat rute Anda.') + '</div>');
    }
    function alSheet(body, cat) {
      X.openSheet('<h2>' + t('Cari di sepanjang rute') + '</h2>' + (X.nav() ? X.stopsLine() : '') + chips(cat) + '<div id="alBody">' + body + '</div>', 'along', { min: true });
      Array.prototype.forEach.call(document.querySelectorAll('#sheetBody .chips button'), function (b) { b.onclick = function () { al = null; search(b.dataset.c, null); }; });
      X.wireStops();
      autoClose();
    }
    /** While driving the sheet goes away by itself after 25 s without a touch, so the map comes back. */
    function autoClose() { clearTimeout(alTimer); if (X.nav()) alTimer = setTimeout(function () { if (X.nav() && X.sheetKind() === 'along') X.closeSheet(); }, 25000); }
    $('sheet').addEventListener('pointerdown', function () { if (X.sheetKind() === 'along') autoClose(); });
    function search(cat, from) {
      var r = road(); if (!r) return;
      var no1 = ++alNo, c = AL.CATS[cat], coords = r.geometry.coordinates, cum = cumOf(r), total = cum[cum.length - 1], here = X.nav() ? X.along() : 0;
      var a = from != null ? Math.max(from, here) : here + (X.nav() ? 200 : 0), b = Math.min(total, a + c.win * 1000);
      if (a >= total - 50) { alSheet('<div class="sub">' + t('Tidak ada lagi di depan pada rute ini.') + '</div>', cat); return; }
      alSheet('<div class="sub">' + t('Mencari {x} di depan…', { x: t(c.label) }) + '</div>', cat);
      function ask(to) {
        return overpass(AL.query(cat, TR.slice(coords, cum, a, to))).then(function (j) {
          // the server cut the answer off: look less far, so nothing nearby is missing
          if (j.elements.length >= AL.MAX && to - a > 4000) return ask(a + (to - a) / 2);
          b = to; return AL.parse(j);
        });
      }
      ask(b).catch(function () { var s = AL.samples(coords, cum, a, b); return photonNear(s.pts, s.r, c.ph, c.keep); }).then(function (places) {
        if (no1 !== alNo || road() !== r || X.sheetKind() !== 'along') return;
        al = { cat: cat, r: r, from: a, to: b, total: total, list: AL.pick(places, coords, cum, a, b), extra: null };
        renderAlong(); if (!al.list.length) return;
        var cur = al, at0 = X.nav() ? X.along() : 0;
        X.fetchJSON(AL.matrixUrl(CFG.valhalla, X.mode(), X.mode() === 'moto' || r.noToll, cur.list, coords, cum, at0), 20000).then(function (j) { cur.extra = AL.extras(j, cur.list.length); }, function () { cur.extra = []; })
          .then(function () { if (al === cur && X.sheetKind() === 'along') renderAlong(); });
      }).catch(function () {
        if (no1 !== alNo || X.sheetKind() !== 'along') return;
        alSheet('<div class="sub">' + t('Pencarian gagal. Server peta sedang sibuk atau internet terputus.') + '</div><div class="row"><button class="btn" id="alAgain">' + t('Coba lagi') + '</button></div>', cat);
        $('alAgain').onclick = function () { search(cat, from); };
      });
    }
    function extraText(i) {
      if (!al.extra) return t('menghitung…');
      var v = al.extra[i]; if (v == null) return t('tambahan waktu tidak diketahui');
      return v < 45 ? t('tanpa memutar') : '+' + G.fmtDur(v);
    }
    function renderAlong() {
      var c = AL.CATS[al.cat], here = X.nav() ? X.along() : 0, list = al.list, scroll = $('sheet').scrollTop;
      var more = al.to < al.total - 50 ? '<div class="row"><button class="btn" id="alMore">' + t('Cari lebih jauh') + '</button></div>' : '';
      alSheet((list.length ? '<ul class="along">' + list.map(function (p, i) {
        return '<li><button data-i="' + i + '"><span class="ic">' + c.icon + '</span><span class="tx"><b>' + (p.name ? no(esc(p.name)) : t(c.label)) + '</b><small>' + t('{d} lagi', { d: G.fmtDist(Math.max(0, p.s - here)) }) + (p.open ? ' · ' + t('buka 24 jam') : '') + '</small></span>' +
          '<span class="ex' + (al.extra && al.extra[i] > 600 ? ' far' : '') + '">' + extraText(i) + '</span><span class="add">' + t('Singgah') + '</span></button></li>';
      }).join('') + '</ul>' : '<div class="sub">' + t('Tidak ditemukan {x} dalam {d} ke depan.', { x: t(c.label), d: G.fmtDist(al.to - al.from) }) + '</div>') + more +
        '<p class="note">' + t('Data OpenStreetMap. Jam buka dan nama bisa berbeda di lapangan. Tambahan waktu belum termasuk waktu berhenti.') + '</p>', al.cat);
      $('sheet').scrollTop = scroll;
      Array.prototype.forEach.call(document.querySelectorAll('#alBody [data-i]'), function (b) { b.onclick = function () { var p = al.list[+b.dataset.i]; if (p) addStop(p, c); }; });
      if ($('alMore')) $('alMore').onclick = function () { search(al.cat, al.to); };
      clearMarks();
      list.forEach(function (p) {
        var el = document.createElement('button'); el.type = 'button'; el.className = 'rpt-mk'; el.textContent = c.icon; el.setAttribute('aria-label', p.name || t(c.label));
        el.addEventListener('click', function (e) { e.stopPropagation(); addStop(p, c); });
        alMarks.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([p.lon, p.lat]).addTo(map));
      });
    }
    function addStop(p, c) {
      if (X.stops().length >= 3) { X.toast(t('Paling banyak 3 tempat singgah.')); return; }
      clearMarks(); al = null; alNo++;
      X.addStop({ lat: p.lat, lon: p.lon, name: p.name || t(c.label), icon: c.icon });
    }
    if ($('btnAlong')) $('btnAlong').onclick = openAlong;

    /* ---------- 2. share this trip ---------- */
    var pub = null, shareInfo = null, shareAt = 0, finishing = null;
    function relays() { return CFG.relays || window.MeikoCore.fleet.DEFAULT_RELAYS; }
    function shareLink() { return location.href.replace(/[^/]*([?#].*)?$/, '') + 'ikuti.html#' + SH.frag(window.MeikoNostrCrypto, shareInfo); }
    function mkPub(trip) { return SH.publisher({ nc: window.MeikoNostrCrypto, subtle: crypto.subtle, WebSocket: window.WebSocket, relays: relays(), trip: trip }); }
    function shareUI() { var b = $('btnTrip'); b.classList.toggle('live', !!pub); b.setAttribute('aria-pressed', pub ? 'true' : 'false'); }
    $('btnTrip').onclick = shareSheet;
    function shareSheet() {
      if (!X.nav()) return;
      if (pub) {
        X.openSheet('<h2>' + t('Perjalanan sedang dibagikan') + '</h2><div class="sub">' + t('Siapa pun yang punya tautan melihat posisi dan perkiraan tiba Anda. Berhenti sendiri saat Anda tiba atau menekan Selesai.') + '</div>' +
          '<div class="row"><button class="btn primary" id="shSend">📤 ' + t('Kirim tautan lagi') + '</button><button class="btn danger" id="shStop">' + t('Berhenti berbagi') + '</button></div>', 'share', { min: true });
        $('shSend').onclick = sendLink;
        $('shStop').onclick = function () { shareEnd('stopped'); X.closeSheet(); X.toast(t('Berbagi perjalanan dihentikan. Tautan tidak menampilkan posisi Anda lagi.'), 4000); };
        return;
      }
      if (!window.crypto || !crypto.subtle) { X.toast(t('Browser ini tidak mendukung enkripsi (butuh HTTPS).')); return; }
      X.openSheet('<h2>' + t('Bagikan perjalanan ini') + '</h2><div class="sub">' + t('Keluarga membuka tautan di browser, tanpa aplikasi dan tanpa akun. Mereka melihat nama panggilan, posisi, kecepatan, tujuan, dan perkiraan tiba Anda.') + '</div>' +
        '<div class="warn">' + t('<b>Siapa pun yang mendapat tautan ini bisa melihat posisi Anda</b> sampai Anda tiba atau menekan Selesai (paling lama 12 jam). Kirim hanya ke orang yang Anda percaya. Posisi terkirim selama CUMIE terbuka di layar.') + '</div>' +
        '<div class="row"><button class="btn primary" id="shGo">📤 ' + t('Mulai bagikan') + '</button><button class="btn" id="shNo">' + t('Batal') + '</button></div>', 'share', { min: true });
      $('shNo').onclick = function () { X.closeSheet(); };
      $('shGo').onclick = function () {
        if (!X.nav()) return;
        shareInfo = SH.newTrip(window.MeikoNostrCrypto); X.set('trip', shareInfo); pub = mkPub(shareInfo); shareAt = 0; shareTick(); shareUI(); sendLink();
      };
    }
    function sendLink() {
      var url = shareLink(), e = X.eta(), dest = X.destName(), text = '🚗 ' + t('{name} sedang dalam perjalanan ke {x}. Perkiraan tiba {c}. Ikuti posisinya:', { name: X.name(), x: dest, c: e ? clock(e.at) : '–' });
      X.closeSheet();
      if (navigator.share) { navigator.share({ text: text, url: url }).catch(function (err) { if (!err || err.name !== 'AbortError') linkSheet(text, url); }); return; }
      linkSheet(text, url);
    }
    function linkSheet(text, url) {
      X.openSheet('<h2>' + t('Kirim tautan') + '</h2><div class="field"><input type="text" id="shUrl" readonly value="' + esc(url) + '" aria-label="' + t('Tautan perjalanan') + '"></div><div class="row"><a class="btn primary" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(text + ' ' + url) + '">WhatsApp</a><button class="btn" id="shCopy">' + t('Salin') + '</button></div>', 'share', { min: true });
      $('shCopy').onclick = function () { copy(text + ' ' + url); };
    }
    function copy(s) { (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(function () { X.toast(t('Tautan disalin')); }, function () { var i = $('shUrl'); if (i) { i.focus(); i.select(); } }); }
    function shareTick() {
      if (!pub) return; var now = Date.now(); if (now - shareInfo.t0 > SH.MAX_MS) { shareEnd('stopped'); X.toast(t('Berbagi perjalanan berhenti setelah 12 jam.'), 5000); return; }
      if (now - shareAt < 15000) return;
      var p = X.pos(), e = X.eta(), r = X.route(); if (!p || !r) return; shareAt = now;
      var d = r.dest || {};
      pub.update({ n: X.name(), eta: e ? Math.round(e.at) : null, left: e ? Math.round(e.left) : null, dest: { lat: d.lat, lon: d.lon, name: X.destName() },
        pos: { lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5), hdg: p.hdg != null ? p.hdg : null, spd: p.spd != null ? Math.round(p.spd) : null, t: p.t } }).catch(function () {});
    }
    /** Turns the link off. The trip key is forgotten only when a relay confirmed it; else it is tried again at the next start. */
    function shareEnd(why) {
      if (!pub) return finishing || Promise.resolve();
      var p = pub; pub = null; shareUI();
      var id = shareInfo.secret; finishing = p.end(why, X.name()).then(function (ok) { var s = X.get('trip', null); if (ok && s && s.secret === id) X.set('trip', null); });
      return finishing;
    }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && pub) { pub.wake(); shareAt = 0; shareTick(); } });
    (function () { // a trip left open (phone restarted, page closed while driving): switch its link off now
      var s = X.get('trip', null); if (!SH.okTrip(s) || !window.crypto || !crypto.subtle) return;
      if (Date.now() - s.t0 > SH.MAX_MS + 3 * 3600000) { X.set('trip', null); return; } // the relays dropped it long ago
      mkPub(s).end('stopped', X.name(), 60000).then(function (ok) { var c = X.get('trip', null); if (ok && c && c.secret === s.secret) X.set('trip', null); });
    })();

    /* ---------- 3. emergency ---------- */
    var sosNo = 0;
    $('btnSos').onclick = function () { sosSheet(); };
    function country() { var a = X.mget('profile', null) || {}; return a.country || 'ID'; }
    function sosText() {
      var p = X.pos(); if (!p) return '🆘 ' + t('Saya {name}. Saya butuh bantuan. Lokasi saya belum diketahui, tolong telepon saya.', { name: X.name() });
      return '🆘 ' + t('Saya {name}. Saya butuh bantuan. Lokasi saya: {link} (pukul {c})', { name: X.name(), link: SO.mapLink(p), c: clock(p.t || Date.now()) });
    }
    function sosSheet() {
      var no1 = ++sosNo, p = X.pos(), nums = SO.numbers(country()), cs = SO.contacts(X.get('sos', []));
      if (!p) X.startGPS();
      X.openSheet('<h2>🆘 ' + t('Darurat') + '</h2><div class="callg"><a class="call big" href="tel:112"><b>112</b><span>' + t('Nomor darurat') + '</span></a>' +
        nums.map(function (n) { return '<a class="call" href="tel:' + n.n + '"><b>' + n.icon + ' ' + n.n + '</b><span>' + t(n.label) + '</span></a>'; }).join('') + '</div>' +
        (nums.length ? '<p class="note">' + t('112 belum aktif di semua kabupaten/kota. Jika tidak tersambung, telepon 110 atau 119.') + '</p>' : '') +
        '<div class="soshere"><b>📍 ' + t('Posisi Anda') + '</b><div id="sosAddr">' + (p ? no(p.lat.toFixed(5) + ', ' + p.lon.toFixed(5)) + (p.acc != null ? ' (±' + p.acc + ' m)' : '') : t('Menunggu lokasi Anda…')) + '</div></div>' +
        '<h3>' + t('Kirim lokasi saya') + '</h3>' + cs.map(function (c, i) {
          return '<div class="soscon"><b translate="no">' + esc(c.name) + '</b><button class="btn primary" data-wa="' + i + '">WhatsApp</button><button class="btn" data-sms="' + i + '">SMS</button><a class="btn" href="tel:+' + c.tel + '" aria-label="' + t('Telepon') + '">📞</a></div>';
        }).join('') + '<div class="row">' + (navigator.share ? '<button class="btn" id="sosOther">📤 ' + t('Kirim ke orang lain') + '</button>' : '') + '<button class="btn" id="sosEdit">' + (cs.length ? '✏️ ' + t('Ubah kontak') : '➕ ' + t('Tambah kontak darurat')) + '</button></div>' +
        '<h3>' + t('Terdekat') + '</h3><div id="sosNear"><div class="sub">' + (p ? t('Mencari rumah sakit, polisi, dan bengkel…') : t('Menunggu lokasi Anda…')) + '</div></div>', 'sos');
      Array.prototype.forEach.call(document.querySelectorAll('#sheetBody [data-wa]'), function (b) { b.onclick = function () { window.open(SO.waLink(cs[+b.dataset.wa].tel, sosText()), '_blank', 'noopener'); }; });
      Array.prototype.forEach.call(document.querySelectorAll('#sheetBody [data-sms]'), function (b) { b.onclick = function () { location.href = SO.smsLink(cs[+b.dataset.sms].tel, sosText()); }; });
      if ($('sosOther')) $('sosOther').onclick = function () { navigator.share({ text: sosText() }).catch(function () {}); };
      $('sosEdit').onclick = editContacts;
      if (p) near(no1, { lat: p.lat, lon: p.lon }); else waitPos(no1, 0);
    }
    function waitPos(no1, n) { if (no1 !== sosNo || X.sheetKind() !== 'sos' || n > 60) return; if (X.pos()) sosSheet(); else setTimeout(function () { waitPos(no1, n + 1); }, 1000); }
    function near(no1, p) {
      X.fetchJSON(CFG.photon + '/reverse?lat=' + p.lat.toFixed(5) + '&lon=' + p.lon.toFixed(5) + '&limit=1', 8000).then(function (j) {
        var f = j && j.features && j.features[0], q = f && f.properties, e = $('sosAddr'); if (!q || !e || no1 !== sosNo) return;
        var a = [q.street || q.name, q.district || q.locality, q.city || q.county].filter(function (x, i, l) { return x && l.indexOf(x) === i; }).join(', '); if (a) e.insertAdjacentHTML('beforeend', '<br>' + no(esc(a)));
      }).catch(function () {});
      var all = Object.keys(SO.KINDS), got = [];
      function step(i) {
        var miss = all.filter(function (k) { return !SO.nearest(got, p)[k].length; });
        if (!miss.length || i >= SO.RADII.length) return Promise.resolve();
        return overpass(SO.query(p, SO.RADII[i], miss)).then(function (j) { got = got.concat(AL.parse(j)); return step(i + 1); });
      }
      step(0).catch(function () { return photonNear([p], 30, all.map(function (k) { return SO.KINDS[k].ph; }), null, 5).then(function (l) { got = got.concat(l); }); }).then(function () { showNear(no1, SO.nearest(got, p)); }, function () {
        var e = $('sosNear'); if (e && no1 === sosNo) e.innerHTML = '<div class="sub">' + t('Tidak bisa mencari tempat terdekat sekarang. Telepon dan SMS tetap bisa dipakai.') + '</div>';
      });
    }
    function showNear(no1, by) {
      var e = $('sosNear'), flat = []; if (!e || no1 !== sosNo) return;
      e.innerHTML = Object.keys(SO.KINDS).map(function (k) {
        var K = SO.KINDS[k]; if (!by[k].length) return '<div class="sub">' + K.icon + ' ' + t(K.label) + ': ' + t('tidak ditemukan') + '</div>';
        return by[k].map(function (x) { flat.push(x); return '<div class="soscon"><div class="tx"><b>' + K.icon + ' ' + (x.name ? no(esc(x.name)) : t(K.label)) + '</b><small>' + G.fmtDist(x.d) + '</small></div>' + (x.phone ? '<a class="btn" href="tel:' + x.phone + '" aria-label="' + t('Telepon') + '">📞</a>' : '') + '<button class="btn" data-go="' + (flat.length - 1) + '">🧭 ' + t('Rute') + '</button></div>'; }).join('');
      }).join('') + '<p class="note">' + t('Jarak garis lurus. Data OpenStreetMap, bisa tidak lengkap.') + '</p>';
      Array.prototype.forEach.call(e.querySelectorAll('[data-go]'), function (b) { b.onclick = function () { var x = flat[+b.dataset.go]; X.goTo({ lat: x.lat, lon: x.lon, name: x.name || t(SO.KINDS[x.tags.amenity] ? SO.KINDS[x.tags.amenity].label : 'Bengkel') }); }; });
    }
    function editContacts() {
      var cs = SO.contacts(X.get('sos', []));
      X.openModal('<h1>' + t('Kontak darurat') + '</h1><p class="sub">' + t('Paling banyak 3 orang. Hanya disimpan di HP ini.') + '</p>' + [0, 1, 2].map(function (i) {
        var c = cs[i] || { name: '', tel: '' };
        return '<div class="row sosin"><input type="text" id="scN' + i + '" maxlength="40" placeholder="' + t('Nama') + '" value="' + esc(c.name) + '" aria-label="' + t('Nama') + ' ' + (i + 1) + '"><input type="tel" id="scT' + i + '" maxlength="20" placeholder="08…" value="' + (c.tel ? '+' + c.tel : '') + '" aria-label="' + t('Nomor HP') + ' ' + (i + 1) + '"></div>';
      }).join('') + '<div class="row"><button class="btn primary" id="scSave">' + t('Simpan') + '</button><button class="btn" id="scNo">' + t('Batal') + '</button></div>');
      $('scNo').onclick = X.closeModal;
      $('scSave').onclick = function () {
        var out = [], bad = false;
        [0, 1, 2].forEach(function (i) { var n = $('scN' + i).value.trim(), raw = $('scT' + i).value.trim(); if (!raw && !n) return; var tel = SO.intl(raw, country()); if (!tel) { bad = true; return; } out.push({ name: n || '+' + tel, tel: tel }); });
        if (bad) { X.toast(t('Nomor HP belum benar. Contoh: 081234567890')); return; }
        X.set('sos', out); X.closeModal(); sosSheet();
      };
    }

    /* ---------- 4. limit of this road ---------- */
    var lim = null; // { r, list, upTo, busy }
    function limitTick() {
      var r = road(), m = X.mode(); if (!X.nav() || !r || (m !== 'car' && m !== 'moto') || X.profile().roadLim === false) { lim = null; return; }
      if (!lim || lim.r !== r) lim = { r: r, list: [], upTo: Math.max(0, X.along() - 200), busy: false, fails: 0 };
      var cum = cumOf(r), total = cum[cum.length - 1], s = X.along(), L = lim;
      if (L.busy || L.upTo >= total - 50 || s < L.upTo - 5000 || L.fails > 3 || Date.now() < (L.wait || 0)) return;
      var a = L.upTo, b = Math.min(total, a + LM.CHUNK); L.busy = true;
      fetch(CFG.valhalla + '/trace_attributes', { method: 'POST', body: LM.body(TR.slice(r.geometry.coordinates, cum, a, b), m) }) // text/plain: no preflight request needed
        .then(function (x) { if (!x.ok) throw new Error('HTTP ' + x.status); return x.json(); })
        .then(function (j) { L.busy = false; L.fails = 0; L.upTo = b; L.list = L.list.concat(LM.parse(j, a, b)); }, function () { L.busy = false; L.fails++; L.wait = Date.now() + 60000 * L.fails; });
    }
    /** The limit where you are. 80 m back: time to slow down after the sign. */
    function roadLimit() { return lim && lim.r === X.route() && X.nav() && X.onRoute() ? LM.at(lim.list, Math.max(0, X.along() - 80)) : null; }
    function speedNow() { var own = X.profile().spdLim, e = LM.effective(own != null ? own : 100, roadLimit()), s = $('spdSign'); s.hidden = e.road == null; if (e.road != null) s.textContent = e.road; return e; }

    /* ---------- 5. rain ahead ---------- */
    var met = {}, rainAt = 0, rainSaid = 0, rainT = null;
    function forecast(p) {
      var u = RN.url(CFG.met, p), h = met[u]; if (h && Date.now() - h.t < 30 * 60000) return h.p;
      var q = X.fetchJSON(u, 12000).catch(function () { delete met[u]; return null; }); met[u] = { t: Date.now(), p: q }; return q;
    }
    function rainAhead(r, fromS, sec) {
      var pts = RN.points(r.geometry.coordinates, cumOf(r), fromS, sec, Date.now());
      return Promise.all(pts.map(forecast)).then(function (js) { var mm = js.map(function (j, i) { return j && RN.mmAt(j, pts[i].t); }); return { ok: mm.some(function (v) { return v != null; }), hit: RN.first(pts, mm) }; });
    }
    function km5(m) { return m < 10000 ? G.fmtDist(m) : Math.round(m / 5000) * 5 + ' km'; }
    function rainText(h) {
      var x = h.heavy ? t('hujan lebat') : t('hujan');
      return '🌧️ ' + (h.s < 1000 ? t('Perkiraan {x} di sekitar Anda.', { x: x }) : t('Perkiraan {x} sekitar {d} lagi, kira-kira pukul {c}.', { x: x, d: km5(h.s), c: clock(h.t) }));
    }
    function rainOn() { return X.profile().rain !== false; }
    /** One line in the route sheet; the forecast arrives after the sheet is open. */
    function rainLine(r) { return r.multi || !rainOn() || !r.rain || !r.rain.hit ? '' : '<div class="toll rain">' + rainText(r.rain.hit) + '</div>'; }
    function rainPlan(r) {
      if (r.multi || !rainOn() || r.rain || r.rainAsk) return; r.rainAsk = true;
      rainAhead(r, 0, X.etaSec(r)).then(function (x) { r.rain = x; var e = $('rRain'); if (e && X.route() === r && X.sheetKind() === 'route') { e.innerHTML = rainLine(r); if (x.hit) X.sheetResized(); } });
    }
    function rainTick() {
      var r = road(), n = X.nav(), now = Date.now(); if (!n || !r || !rainOn() || now - rainAt < 10 * 60000) return; rainAt = now;
      var e = X.eta(); if (!e) return;
      rainAhead(r, X.along(), e.sec).then(function (x) {
        if (X.nav() !== n || X.route() !== r || !x.hit || now - rainSaid < 60 * 60000) return; rainSaid = now;
        note(rainText(x.hit)); if (x.hit.s >= 1000) X.sayLater(LG.phrase(LANG, 'rain', { d: CD.voice.distWords(Math.max(1000, Math.round(x.hit.s / 5000) * 5000), LANG) }));
      });
    }
    /** One small line above the speedometer line, gone after 10 s or on tap. */
    function note(txt) { var e = $('roadNote'); e.textContent = txt; e.hidden = false; clearTimeout(rainT); rainT = setTimeout(function () { e.hidden = true; }, 10000); }
    $('roadNote').onclick = function () { this.hidden = true; };

    /* ---------- 6. trip summary ---------- */
    var track = null;
    function summary(res, name) {
      if (res.m < 500) return;
      var ln = SM.line(res.pts);
      X.openSheet('<h2>🏁 ' + t('Perjalanan selesai') + '</h2><div class="sub">' + (name ? t('Rute ke {x}', { x: no(esc(name)) }) : '') + '</div><div class="sumg"><div><b>' + G.fmtDist(res.m) + '</b><span>' + t('jarak') + '</span></div><div><b>' + G.fmtDur(res.sec) + '</b><span>' + t('lama perjalanan') + '</span></div><div><b>' + Math.round(res.kmh) + ' ' + t('km/j') + '</b><span>' + t('rata-rata') + '</span></div></div>' +
        (ln ? '<div id="sumPic" class="sumpic"><div class="sub">' + t('Membuat gambar…') + '</div></div><div class="row"><button class="btn primary" id="sumShare" disabled>📤 ' + t('Bagikan gambar') + '</button><button class="btn" id="sumOk">' + t('Tutup') + '</button></div><p class="note">' + t('300 m di awal dan akhir perjalanan tidak ditampilkan di gambar, supaya alamat Anda tidak terlihat.') + '</p>'
          : '<div class="row"><button class="btn" id="sumOk">' + t('Tutup') + '</button></div>'), 'summary');
      $('sumOk').onclick = X.closeSheet;
      if (!ln) return;
      Promise.all([shoot(ln), hero()]).then(function (a) {
        var cv = SM.card(document.createElement('canvas'), { line: ln, shot: a[0], hero: a[1], title: t('Perjalanan saya bersama CUMIE'), credit: a[0] ? '© OpenFreeMap © OpenStreetMap' : '', foot: '',
          rows: [[G.fmtDist(res.m), t('jarak')], [G.fmtDur(res.sec), t('lama perjalanan')], [Math.round(res.kmh) + ' ' + t('km/j'), t('rata-rata')]] });
        cv.toBlob(function (blob) {
          var box = $('sumPic'), b = $('sumShare'); if (!blob || !box || !b) return;
          var url = URL.createObjectURL(blob), img = new Image(); img.alt = t('Gambar ringkasan perjalanan'); img.src = url; box.innerHTML = ''; box.appendChild(img); b.disabled = false;
          b.onclick = function () { sharePic(blob, url); };
        }, 'image/png');
      }).catch(function () { var box = $('sumPic'); if (box) box.innerHTML = ''; });
    }
    function sharePic(blob, url) {
      var f = null; try { f = new File([blob], 'perjalanan-cumie.png', { type: 'image/png' }); } catch (e) {}
      if (f && navigator.canShare && navigator.canShare({ files: [f] })) { navigator.share({ files: [f] }).catch(function () {}); return; }
      var a = document.createElement('a'); a.href = url; a.download = 'perjalanan-cumie.png'; document.body.appendChild(a); a.click(); a.remove(); X.toast(t('Gambar disimpan. Kirim lewat WhatsApp dari galeri atau folder unduhan.'), 4000);
    }
    function hero() { return new Promise(function (ok) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { ok(null); }; i.src = '../assets/icons/cumi-darat.webp'; }); }
    /** A picture of the map with the driven line, taken from the map itself; null when the map cannot be drawn in 8 s. */
    function shoot(ln) {
      return new Promise(function (ok) {
        var over = false, tm = setTimeout(function () { finish(null); }, 8000);
        function drop() { try { if (map.getLayer('sum-line')) map.removeLayer('sum-line'); if (map.getLayer('sum-case')) map.removeLayer('sum-case'); if (map.getSource('sum')) map.removeSource('sum'); } catch (e) {} }
        function finish(cv) { if (over) return; over = true; clearTimeout(tm); drop(); ok(cv); }
        try {
          drop(); map.addSource('sum', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ln } } });
          map.addLayer({ id: 'sum-case', type: 'line', source: 'sum', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0b4f9c', 'line-width': 10 } });
          map.addLayer({ id: 'sum-line', type: 'line', source: 'sum', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#2f8cff', 'line-width': 6 } });
          var b = new maplibregl.LngLatBounds(); ln.forEach(function (c) { b.extend(c); });
          var el = map.getContainer(), w = el.clientWidth, h = el.clientHeight, side = Math.min(w, h * 960 / 760), ph = side * 760 / 960; // the part of the screen that fills the picture
          map.stop(); map.fitBounds(b, { padding: { top: (h - ph) / 2 + 36, bottom: (h - ph) / 2 + 36, left: (w - side) / 2 + 36, right: (w - side) / 2 + 36 }, maxZoom: 16, pitch: 0, bearing: 0, duration: 0 });
          map.once('idle', function () {
            if (over) return;
            map.once('render', function () {
              if (over) return;
              try { var src = map.getCanvas(), cv = document.createElement('canvas'); cv.width = src.width; cv.height = src.height; cv.getContext('2d').drawImage(src, 0, 0); finish(cv); } catch (e) { finish(null); }
            });
            map.triggerRepaint();
          });
        } catch (e) { finish(null); }
      });
    }

    return {
      openAlong: openAlong, clearMarks: clearMarks, speedNow: speedNow, rainLine: rainLine, rainPlan: rainPlan, shareEnd: shareEnd, sharing: function () { return !!pub; }, sosSheet: sosSheet,
      onPos: function (p) { if (track) track.add(p); },
      onNavStart: function () { track = SM.tracker(); rainAt = Date.now() - 9 * 60000; rainSaid = 0; lim = null; shareUI(); }, // first rain check a minute after the start
      onNavTick: function () { limitTick(); shareTick(); rainTick(); },
      /** why: 'arrived' or 'stopped'; near = within 1 km of the destination (many people press Selesai when they park). */
      onNavStop: function (why, near, name) {
        var res = track && track.result(); track = null; lim = null; $('roadNote').hidden = true; clearTimeout(alTimer); clearMarks();
        shareEnd(why); if (res && near) setTimeout(function () { if (!X.nav() && !X.route()) summary(res, name); }, 400);
      }
    };
  };
})();

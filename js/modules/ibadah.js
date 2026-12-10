/*
 * CUMIE — Ibadah for every religion recognised in Indonesia. First choose a religion; each one has its own tabs:
 *   Islam: nearby mosques (map), prayer times, Qibla, calendar      Kristen / Katolik: nearby churches, service days, calendar
 *   Hindu: nearby pura, Tri Sandhya + Purnama/Tilem, calendar       Buddha: nearby vihara, Uposatha days, calendar
 *   Konghucu: nearby klenteng/litang, Ce It & Cap Go, calendar
 * Places come from js/modules/worship.js (OpenStreetMap via Overpass, loaded when the Places tab opens). Everything else is computed on the
 * phone (js/core/prayer.js, js/core/lunar.js) or comes from js/data/holidays.js (SKB 3 Menteri). All religious dates are
 * marked as estimates: the religious authorities decide.
 */
(function () {
  'use strict';
  var ui = MEIKO.ui, icon = ui.icon, esc = ui.esc, F = MEIKO.features, C = window.MeikoCore || {};
  var DAY = 86400000;
  var RELIGIONS = [
    { id: 'islam', e: '☪️', name: 'Islam', place: 'masjid', tabs: ['places', 'salat', 'qibla', 'cal'] },
    { id: 'kristen', e: '✝️', name: 'Kristen', place: 'gereja', tabs: ['places', 'ibadah', 'cal'] },
    { id: 'katolik', e: '⛪', name: 'Katolik', place: 'katolik', tabs: ['places', 'ibadah', 'cal'] },
    { id: 'hindu', e: '🕉️', name: 'Hindu', place: 'pura', tabs: ['places', 'ibadah', 'cal'] },
    { id: 'buddha', e: '☸️', name: 'Buddha', place: 'vihara', tabs: ['places', 'ibadah', 'cal'] },
    { id: 'konghucu', e: '🏮', name: 'Konghucu', place: 'klenteng', tabs: ['places', 'ibadah', 'cal'] }
  ];
  var TAB_LABEL = { places: ['i-pin', 'Places'], salat: ['i-clock', 'Salat'], qibla: ['i-kaaba', 'Qibla'], ibadah: ['i-clock', 'Schedule'], cal: ['i-book', 'Calendar'] };

  function rel(id) { return RELIGIONS.filter(function (r) { return r.id === id; })[0] || null; }
  function tzHours() { return -new Date().getTimezoneOffset() / 60; }
  function todayKey() { return C.lunar.key(C.lunar.ymd(Date.now(), tzHours())); }
  function keyMs(k) { var p = k.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function lang() { return (MEIKO.settings && MEIKO.settings.get && MEIKO.settings.get('lang')) || document.documentElement.lang || 'id'; }
  function fmtDate(k) { try { return new Date(keyMs(k)).toLocaleDateString(lang(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); } catch (e) { return k; } }
  function fmtTime(ms) { var d = new Date(Math.ceil(ms / 60000) * 60000); return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes(); }
  function daysTo(k) { return Math.round((keyMs(k) - keyMs(todayKey())) / DAY); }
  function inDays(k) { var n = daysTo(k); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n + ' days'; }
  function estimate() { return '<span class="badge warn">estimate</span>'; }
  /*
   * The official Indonesian name stays as it is; in other app languages a short explanation is shown under it
   * (English here, translated by the page translator). Meiko, 2026-12-10: "sesuai bahasa yang dipilih".
   */
  var GLOSS = [
    [/^1 Muharam/, 'Islamic New Year'], [/^Idulfitri .*hari kedua/, 'Eid al-Fitr, second day'], [/^Idulfitri/, 'Eid al-Fitr'], [/^Iduladha/, 'Eid al-Adha'],
    [/^Isra Mikraj/, 'Isra and Mi\'raj, the Prophet\'s night journey'], [/^Maulid Nabi/, 'Birthday of the Prophet Muhammad'], [/^Awal Ramadan/, 'Start of Ramadan'],
    [/\(Natal\)/, 'Christmas'], [/\(Paskah\)/, 'Easter Sunday'], [/\(Jumat Agung\)/, 'Good Friday'], [/^Kenaikan Yesus/, 'Ascension Day'], [/^Rabu Abu/, 'Ash Wednesday'],
    [/^Minggu Palma/, 'Palm Sunday'], [/^Kamis Putih/, 'Maundy Thursday'], [/^Pentakosta/, 'Pentecost'], [/Bunda Allah/, 'Solemnity of Mary, Mother of God'],
    [/Diangkat ke Surga/, 'Assumption of Mary'], [/Semua Orang Kudus/, 'All Saints\' Day'], [/^Misa Hari Minggu/, 'Sunday Mass (also Saturday evening)'], [/^Ibadah Minggu/, 'Sunday service'],
    [/^Hari Suci Nyepi/, 'Nyepi, Balinese New Year: day of silence'], [/^Hari Raya Galungan/, 'Galungan: victory of dharma'], [/^Hari Raya Kuningan/, 'Kuningan: end of Galungan'],
    [/^Purnama \(/, 'Full-moon Uposatha'], [/^Purnama$/, 'Full moon'], [/^Tilem$/, 'New moon'], [/^Hari Raya Waisak/, 'Vesak'],
    [/^Tahun Baru Imlek/, 'Chinese New Year'], [/^Cap Go Meh/, 'Lantern Festival, 15th day of Chinese New Year'], [/^Ceng Beng/, 'Qingming, tomb-sweeping day (around 4–5 April)']
  ];
  function gloss(name) {
    if (!MEIKO.i18n || MEIKO.i18n.lang() === 'id') return '';
    for (var i = 0; i < GLOSS.length; i++) if (GLOSS[i][0].test(name)) return '<small class="ev-gloss">' + GLOSS[i][1] + '</small>';
    return '';
  }
  function row(k, name, badges) {
    return '<div class="ev"><div class="ev-date"><b>' + esc(fmtDate(k)) + '</b><small>' + inDays(k) + '</small></div><div class="ev-name"><span translate="no">' + esc(name) + '</span>' + (badges || '') + gloss(name) + '</div></div>';
  }

  /* ---------- calendars ---------- */
  function events(r) {
    var L = C.lunar, from = todayKey(), to = L.addDays(from, 400), y = +from.slice(0, 4), out = [], have = {};
    function add(k, name, official, fixed) { if (k < from || k > to) return; var id = k + name; if (have[id]) return; have[id] = 1; out.push({ k: k, name: name, official: official, fixed: fixed }); }
    var rid = r.id === 'katolik' ? 'kristen' : r.id;
    (MEIKO.HOLIDAYS || []).forEach(function (h) { if (h[1] === rid) add(h[0], h[2], true, /-12-25$/.test(h[0])); });
    var offDates = {}; out.forEach(function (e) { offDates[e.k] = 1; });
    for (var yy = y; yy <= y + 1; yy++) {
      if (r.id === 'kristen' || r.id === 'katolik') {
        var E = L.easter(yy);
        var list = [[-46, 'Rabu Abu'], [-7, 'Minggu Palma'], [-3, 'Kamis Putih'], [-2, 'Wafat Yesus Kristus (Jumat Agung)'], [0, 'Kebangkitan Yesus Kristus (Paskah)'], [39, 'Kenaikan Yesus Kristus'], [49, 'Pentakosta']];
        list.forEach(function (x) { var k = L.addDays(E, x[0]); if (!offDates[k]) add(k, x[1], false, false); });
        if (!offDates[yy + '-12-25']) add(yy + '-12-25', 'Kelahiran Yesus Kristus (Natal)', false, true);
        if (r.id === 'katolik') {
          add(yy + '-01-01', 'Hari Raya Santa Maria Bunda Allah', false, true);
          add(yy + '-08-15', 'Hari Raya Santa Perawan Maria Diangkat ke Surga', false, true);
          add(yy + '-11-01', 'Hari Raya Semua Orang Kudus', false, true);
        }
      }
      if (r.id === 'konghucu') (MEIKO.HOLIDAYS || []).forEach(function (h) { if (h[1] === 'konghucu' && h[0].slice(0, 4) == yy) add(L.addDays(h[0], 14), 'Cap Go Meh', false, false); });
      if (r.id === 'konghucu') add(yy + '-04-05', 'Ceng Beng (Qingming), sekitar 4–5 April', false, false);
    }
    if (r.id === 'islam') (MEIKO.HOLIDAYS || []).forEach(function (h) { if (h[1] === 'islam' && /^Idulfitri [0-9]+ H$/.test(h[2])) add(L.addDays(h[0], -30), 'Awal Ramadan', false, false); });
    if (r.id === 'hindu') L.galungan(from, to).forEach(function (g) { add(g, 'Hari Raya Galungan', false, false); add(L.addDays(g, 10), 'Hari Raya Kuningan', false, false); });
    if (r.id === 'buddha') moonDays(['full'], 8, 400).forEach(function (m) { if (!out.some(function (e) { return Math.abs(daysTo(e.k) - daysTo(m.k)) <= 1; })) add(m.k, 'Purnama (Uposatha bulan purnama)', false, false); });
    out.sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : 0; });
    return out;
  }
  /** Calendar days of moon phases in a time zone (default: the phone's), from today. */
  function moonDays(types, tz, days) {
    tz = tz == null ? tzHours() : tz;
    var from = keyMs(todayKey()) - tz * 3600000, names = { 'new': 'Bulan baru', first: 'Kuartal pertama', full: 'Bulan purnama', last: 'Kuartal terakhir' };
    return C.lunar.phases(from, from + (days || 120) * DAY).filter(function (p) { return types.indexOf(p.type) !== -1; })
      .map(function (p) { return { k: C.lunar.key(C.lunar.ymd(p.at, tz)), type: p.type, label: names[p.type] }; });
  }
  function renderCal(el, r) {
    var ev = events(r);
    el.innerHTML = '<div class="card worship-card"><h3 class="worship-h">' + r.e + ' <span>Holidays and feast days</span></h3>' +
      (ev.length ? '<div class="ev-list">' + ev.map(function (e) { return row(e.k, e.name, (e.official ? '<span class="badge info">national holiday</span>' : '') + (e.fixed ? '' : estimate())); }).join('') + '</div>' : '<p class="small muted">No dates yet.</p>') +
      '<p class="small muted mt-12">National holidays follow the SKB 3 Menteri for 2026 and 2027. Dates marked "estimate" are computed on your phone or set in advance; the religious authorities decide the final date (for Islamic holidays, after the sidang isbat).</p></div>';
  }

  /* ---------- worship times ---------- */
  function salat(el) {
    var alive = true;
    el.innerHTML = '<div class="card worship-card"><h3 class="worship-h">☪️ <span>Prayer times today</span></h3><div data-st></div>' +
      '<button type="button" class="btn" data-st-loc>' + icon('i-gps') + 'Use my current location</button>' +
      '<p class="small muted mt-12">Computed on your phone with commonly used Kemenag RI parameters (Subuh −20°, Isya −18°, 2 minutes ihtiyat). This is an estimate: always follow the official schedule of your local mosque or Kemenag.</p></div>';
    var box = ui.$('[data-st]', el), btn = ui.$('[data-st-loc]', el);
    function draw(f) {
      var tz = tzHours(), d = C.lunar.ymd(Date.now(), tz), t = C.prayer.times(d, f.lat, f.lon, tz), now = Date.now();
      var names = [['imsak', 'Imsak'], ['subuh', 'Subuh'], ['terbit', 'Terbit'], ['dzuhur', 'Dzuhur'], ['ashar', 'Ashar'], ['maghrib', 'Maghrib'], ['isya', 'Isya']];
      var next = null; names.forEach(function (n) { if (!next && n[0] !== 'imsak' && n[0] !== 'terbit' && t[n[0]] && t[n[0]] > now) next = n[0]; });
      box.innerHTML = '<div class="st-grid">' + names.map(function (n) {
        return '<div class="st' + (n[0] === next ? ' next' : '') + (n[0] === 'imsak' || n[0] === 'terbit' ? ' minor' : '') + '"><span translate="no">' + n[1] + '</span><b>' + (t[n[0]] ? fmtTime(t[n[0]]) : '—') + '</b></div>';
      }).join('') + '</div><p class="small muted">' + esc(fmtDate(C.lunar.key(d))) + ' · ' + f.lat.toFixed(3) + ', ' + f.lon.toFixed(3) + '</p>';
    }
    function locate() {
      btn.disabled = true;
      MEIKO.gps.getPosition().then(function (f) { if (alive) draw(f); }, function (e) { if (alive) box.innerHTML = ui.notice('err', esc(e.message)); }).then(function () { btn.disabled = false; });
    }
    btn.addEventListener('click', locate);
    var last = MEIKO.gps.last && MEIKO.gps.last();
    if (last && Date.now() - last.timestamp < 6 * 3600000) draw(last); else box.innerHTML = '<p class="small muted">Tap the button below to compute the times for where you are.</p>';
    return function () { alive = false; };
  }
  function nextWeekday(wd, n) { var k = todayKey(), out = []; for (var i = 0; out.length < n && i < 60; i++) { var kk = C.lunar.addDays(k, i); if (new Date(keyMs(kk)).getUTCDay() === wd) out.push(kk); } return out; }
  function ibadah(el, r) {
    var h = '<div class="card worship-card">';
    if (r.id === 'kristen') {
      h += '<h3 class="worship-h">✝️ <span>Sunday service</span></h3><div class="ev-list">' + nextWeekday(0, 4).map(function (k) { return row(k, 'Ibadah Minggu'); }).join('') + '</div>' +
        '<p class="small muted mt-12">Service times differ from church to church. Find a church nearby and check its schedule.</p>';
    } else if (r.id === 'katolik') {
      h += '<h3 class="worship-h">⛪ <span>Sunday Mass</span></h3><div class="ev-list">' + nextWeekday(0, 4).map(function (k) { return row(k, 'Misa Hari Minggu (juga Sabtu sore)'); }).join('') + '</div>' +
        '<p class="small muted mt-12">Mass times differ from parish to parish. Find a church nearby and check its schedule.</p>';
    } else if (r.id === 'hindu') {
      var moons = moonDays(['full', 'new'], 8, 120).slice(0, 6);
      h += '<h3 class="worship-h">🕉️ <span>Tri Sandhya</span></h3><div class="st-grid st3"><div class="st"><span>Pagi</span><b>06:00</b></div><div class="st"><span>Siang</span><b>12:00</b></div><div class="st"><span>Sore</span><b>18:00</b></div></div>' +
        '<h3 class="worship-h mt-12">🌕 <span>Purnama and Tilem</span></h3><div class="ev-list">' + moons.map(function (m) { return row(m.k, m.type === 'full' ? 'Purnama' : 'Tilem', estimate()); }).join('') + '</div>' +
        '<p class="small muted mt-12">Purnama and Tilem are estimated from the full and new moon (WITA). The Balinese calendar (kalender Saka Bali) can differ by a day; follow the Parisada and your pura.</p>';
    } else if (r.id === 'buddha') {
      var up = moonDays(['new', 'first', 'full', 'last'], null, 70).slice(0, 8);
      h += '<h3 class="worship-h">☸️ <span>Uposatha days</span></h3><div class="ev-list">' + up.map(function (m) { return row(m.k, 'Uposatha · ' + m.label, estimate()); }).join('') + '</div>' +
        '<p class="small muted mt-12">Uposatha falls on the new moon, full moon and the two quarter moons. Estimated from the moon; your vihara or tradition may use a different calendar.</p>';
    } else if (r.id === 'konghucu') {
      var nm = moonDays(['new'], 8, 100).slice(0, 3), list = [];
      nm.forEach(function (m) { list.push({ k: m.k, n: 'Ce It (tanggal 1 Imlek)' }); list.push({ k: C.lunar.addDays(m.k, 14), n: 'Cap Go (tanggal 15 Imlek)' }); });
      list = list.filter(function (x) { return daysTo(x.k) >= 0; }).slice(0, 6);
      h += '<h3 class="worship-h">🏮 <span>Ce It and Cap Go</span></h3><div class="ev-list">' + list.map(function (x) { return row(x.k, x.n, estimate()); }).join('') + '</div>' +
        '<p class="small muted mt-12">Prayers at the klenteng or litang on the 1st and 15th day of each Chinese lunar month. Estimated from the new moon (UTC+8); check with your klenteng or MATAKIN.</p>';
    }
    el.innerHTML = h + '</div>';
  }

  F.register({
    id: 'ibadah', cat: 'prayer', order: 0, icon: 'i-pray', title: 'Prayer',
    desc: 'For every religion: nearby places of worship, worship times and calendar', keywords: 'ibadah agama islam kristen katolik hindu buddha budha konghucu masjid gereja pura vihara klenteng litang kiblat qibla sholat salat jadwal imsak kalender natal paskah nyepi galungan waisak imlek uposatha',
    render: function (view) {
      var cur = rel(MEIKO.storage.get('ibadah:rel', null)), tab = null, cleanup = null;
      view.innerHTML = '<div class="rel-grid" role="tablist">' + RELIGIONS.map(function (r) { return '<button type="button" class="rel" data-rel="' + r.id + '"><span class="rel-e" aria-hidden="true">' + r.e + '</span><span translate="no">' + r.name + '</span></button>'; }).join('') + '</div>' +
        '<div data-rtabs></div><div data-ibadah></div>';
      var tabsEl = ui.$('[data-rtabs]', view), sub = ui.$('[data-ibadah]', view);
      function stop() { if (typeof cleanup === 'function') { try { cleanup(); } catch (e) {} } cleanup = null; }
      function show(t) {
        stop(); tab = t; MEIKO.storage.set('ibadah:tab:' + cur.id, t);
        ui.$$('[data-tab]', view).forEach(function (b) { var on = b.dataset.tab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
        try {
          if (t === 'places') cleanup = MEIKO.worship.places(sub, cur.place);
          else if (t === 'salat') cleanup = salat(sub);
          else if (t === 'qibla') { var q = F.get('qibla'); cleanup = q.render.call(q, sub); }
          else if (t === 'ibadah') ibadah(sub, cur);
          else renderCal(sub, cur);
        } catch (e) { console.error(e); sub.innerHTML = ui.notice('err', esc(e.message)); }
      }
      function choose(r) {
        stop(); cur = r; MEIKO.storage.set('ibadah:rel', r.id);
        ui.$$('[data-rel]', view).forEach(function (b) { var on = b.dataset.rel === r.id; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
        tabsEl.innerHTML = '<div class="seg ibadah-tabs' + (r.tabs.length > 3 ? ' tabs4' : '') + '" role="tablist" style="grid-template-columns:repeat(' + r.tabs.length + ',minmax(0,1fr))">' + r.tabs.map(function (t) { return '<button type="button" role="tab" data-tab="' + t + '">' + icon(TAB_LABEL[t][0]) + '<span>' + TAB_LABEL[t][1] + '</span></button>'; }).join('') + '</div>';
        var t = MEIKO.storage.get('ibadah:tab:' + r.id, 'places');
        show(r.tabs.indexOf(t) !== -1 ? t : 'places');
      }
      ui.$('.rel-grid', view).addEventListener('click', function (e) { var b = e.target.closest('[data-rel]'); if (b) choose(rel(b.dataset.rel)); });
      tabsEl.addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b && b.dataset.tab !== tab) show(b.dataset.tab); });
      if (cur) choose(cur); else sub.innerHTML = '<p class="muted rel-hint">Choose your religion to see nearby places of worship, worship times and the calendar.</p>';
      return stop;
    }
  });
  MEIKO.ibadah = { events: events, RELIGIONS: RELIGIONS };
})();

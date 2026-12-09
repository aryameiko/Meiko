/*
 * CUMIE — Ibadah: Qibla finder and Maghrib time on one page (a choice on the CUMIE home).
 * It hosts the existing tools ('qibla' in qibla.js, 'maghrib' in prayer.js) under two tabs.
 */
(function () {
  'use strict';
  var ui = MEIKO.ui, icon = ui.icon, F = MEIKO.features, KEY = 'ibadah:tab';
  F.register({
    id: 'ibadah', cat: 'prayer', order: 0, icon: 'i-kaaba', title: 'Prayer',
    desc: 'Qibla finder and Maghrib time', keywords: 'ibadah kiblat qibla sholat salat shalat magrib maghrib prayer kompas compass',
    render: function (view) {
      var tab = MEIKO.storage.get(KEY, 'qibla'), sub = null, cleanup = null;
      if (tab !== 'qibla' && tab !== 'maghrib') tab = 'qibla';
      view.innerHTML = '<div class="seg ibadah-tabs" role="tablist"><button type="button" role="tab" data-tab="qibla">' + icon('i-kaaba') + 'Qibla Finder</button>' +
        '<button type="button" role="tab" data-tab="maghrib">' + icon('i-moon') + 'Maghrib Time</button></div><div data-ibadah></div>';
      sub = ui.$('[data-ibadah]', view);
      function show(id) {
        if (typeof cleanup === 'function') { try { cleanup(); } catch (e) {} }
        cleanup = null; tab = id; MEIKO.storage.set(KEY, id);
        ui.$$('[data-tab]', view).forEach(function (b) { var on = b.dataset.tab === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
        var t = F.get(id);
        try { cleanup = t.render.call(t, sub); } catch (e) { console.error(e); sub.innerHTML = ui.notice('err', ui.esc(e.message)); }
      }
      ui.$('.ibadah-tabs', view).addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b && b.dataset.tab !== tab) show(b.dataset.tab); });
      show(tab);
      return function () { if (typeof cleanup === 'function') { try { cleanup(); } catch (e) {} } };
    }
  });
})();

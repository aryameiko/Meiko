/*
 * CUMIE — Ibadah (for every religion): nearby places of worship, Qibla finder and Maghrib time on one page.
 * It hosts the tools 'worship' (worship.js), 'qibla' (qibla.js) and 'maghrib' (prayer.js) under three tabs.
 */
(function () {
  'use strict';
  var ui = MEIKO.ui, icon = ui.icon, F = MEIKO.features, KEY = 'ibadah:tab';
  F.register({
    id: 'ibadah', cat: 'prayer', order: 0, icon: 'i-pray', title: 'Prayer',
    desc: 'Nearby places of worship, Qibla and Maghrib time', keywords: 'ibadah masjid gereja pura vihara klenteng kiblat qibla sholat salat shalat magrib maghrib prayer kompas compass',
    render: function (view) {
      var tab = MEIKO.storage.get(KEY, 'worship'), sub = null, cleanup = null;
      if (tab !== 'worship' && tab !== 'qibla' && tab !== 'maghrib') tab = 'worship';
      view.innerHTML = '<div class="seg ibadah-tabs" role="tablist"><button type="button" role="tab" data-tab="worship">' + icon('i-pray') + 'Places</button><button type="button" role="tab" data-tab="qibla">' + icon('i-kaaba') + 'Qibla</button>' +
        '<button type="button" role="tab" data-tab="maghrib">' + icon('i-moon') + 'Maghrib</button></div><div data-ibadah></div>';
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

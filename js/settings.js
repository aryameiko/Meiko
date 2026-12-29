/*
 * CUMIE — user preferences (stored locally).
 */
(function () {
  'use strict';
  var deviceTz = -new Date().getTimezoneOffset() / 60;
  var DEFAULTS = {
    theme: 'dark',            // dark (navy, default) | light ('system' from older versions = dark)
    rainFx: 'on',             // rain in the 3D scenes when it rains here (forecast, js/core/weather.js)
    graphics3d: 'auto',       // 3D scene on the home: auto | on | off (js/hero3d.js)
    distUnit: 'nm',           // nm | km
    speedUnit: 'kn',          // kn | kmh | ms | mph
    timeFormat: '24',         // 24 | 12
    coordFormat: 'DDM',       // DD | DDM | DMS
    tz: deviceTz,             // preferred UTC offset in hours
    gpsSource: 'auto',        // auto | device | external
    lang: 'en',               // see js/i18n.js (langSet: chosen by the person)
    langSet: false
  };
  var listeners = [];
  var state = Object.assign({}, DEFAULTS, MEIKO.storage.get('settings', {}));
  // Until the person picks a language (onboarding or Settings), follow the browser's language.
  if (!state.langSet) state.lang = MEIKO.i18n.detect();

  function applyTheme() {
    var root = document.documentElement;
    var dark = state.theme !== 'light';
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', '#0B1F3A');
  }

  MEIKO.settings = {
    DEFAULTS: DEFAULTS,
    get: function (k) { return k ? state[k] : Object.assign({}, state); },
    set: function (k, v) {
      state[k] = v; MEIKO.storage.set('settings', state);
      if (k === 'theme') applyTheme();
      if (k === 'lang') { state.langSet = true; MEIKO.storage.set('settings', state); MEIKO.i18n.setLang(v); MEIKO.i18n.onReady(function () { if (MEIKO.app && MEIKO.app.rerender && !document.querySelector('.onb')) MEIKO.app.rerender(); }); }
      listeners.forEach(function (fn) { fn(k, v); });
    },
    reset: function () { state = Object.assign({}, DEFAULTS, { lang: MEIKO.i18n.detect() }); MEIKO.storage.set('settings', state); applyTheme(); MEIKO.i18n.setLang(state.lang); },
    onChange: function (fn) { listeners.push(fn); },
    applyTheme: applyTheme
  };
  MEIKO.i18n.setLang(state.lang);
  applyTheme();
  if (window.matchMedia) {
    var mq = matchMedia('(prefers-color-scheme: dark)');
    (mq.addEventListener ? mq.addEventListener.bind(mq, 'change') : mq.addListener.bind(mq))(applyTheme);
  }
})();

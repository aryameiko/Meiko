/*
 * CUMIE — 3D scene (Captain CUMIE in his boat): home, CUMIE Laut, tool headers, welcome page and the
 * sea view of live navigation. There is one scene; it moves to the screen that is open. This file only
 * decides whether to show it, loads js/scene3d.js (built from tools/scene3d) when needed, and pauses it to save battery.
 * Without WebGL 2, with data saver, or when it is switched off, the normal page stays.
 */
(function () {
  'use strict';
  var KEY = 'scene3d', IDLE = { home: 90000, laut: 45000, welcome: 90000, nav: 180000 }; // stop moving after this time without a touch (others: 20 s)
  var DEV = window.MeikoCore.device, low = false, scene = null, loading = null, broken = false, losses = 0;

  function mode() { var m = MEIKO.settings.get('graphics3d'); return m === 'on' || m === 'off' ? m : 'auto'; }
  function reduced() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function memo() { return MEIKO.storage.get(KEY, {}) || {}; }
  function allowed() {
    if (broken || mode() === 'off' || !window.WebGL2RenderingContext) return false;
    if (mode() === 'on') return true;
    var net = navigator.connection || {};
    return !net.saveData && !(navigator.deviceMemory && navigator.deviceMemory < 2);
  }
  /** Measured too slow in the last 30 days, or no graphics chip: a still picture. */
  function stillOnly() { var m = memo(); return !!m.still && Date.now() - (m.at || 0) < 30 * 86400000 || (mode() !== 'on' && DEV.mine() < 0); }
  DEV.lowBattery(function (on) { low = on; if (scene) scene.setSaver(on && mode() === 'auto'); });
  /**
   * Rain in the scene when it rains outside (js/core/weather.js). Only with a position CUMIE already has; it never asks for one.
   */
  var W = window.MeikoCore.weather, rainK = 0, rainWind = 0, opened = false;
  function rainOn() { return MEIKO.settings.get('rainFx') !== 'off'; }
  function setRain(k, wind) { rainK = k; rainWind = wind || 0; if (scene) { scene.setRain(rainK, rainWind); if (current) current.redraw(); } }
  function weather() {
    if (!rainOn()) { if (rainK) setRain(0); return; }
    if (navigator.onLine === false) return;
    W.here(MEIKO.gps && MEIKO.gps.last && MEIKO.gps.last(), 'https://api.met.no', function (u) { return fetch(u, { credentials: 'omit', referrerPolicy: 'origin' }).then(function (r) { if (!r.ok) throw new Error('weather ' + r.status); return r.json(); }); })
      .then(function (r) { var k = r && rainOn() ? r.k : 0; if (k !== rainK || (r && k && r.wind !== rainWind)) setRain(k, r ? r.wind : 0); });
  }
  function hour() { var d = new Date(); return d.getHours() + d.getMinutes() / 60; }
  function load() {
    if (scene) return Promise.resolve(scene);
    if (loading) return loading;
    loading = new Promise(function (ok, fail) {
      if (window.CumieScene) return ok();
      var s = document.createElement('script'); s.src = 'js/scene3d.js'; s.onload = ok;
      s.onerror = function () { s.remove(); fail(new Error('scene3d.js did not load')); };
      document.head.appendChild(s);
    }).then(function () {
      scene = window.CumieScene.create({
        hour: hour(), strict: mode() !== 'on', tier: mode() === 'on' ? DEV.start(0, memo()) : DEV.start(DEV.mine(), memo()), // starts at what the chip can carry (2.17.0)
        // slower phone: remember the lighter level; -1 = too slow to move, keep a still picture
        onSlow: function (tier) { MEIKO.storage.set(KEY, tier < 0 ? { tier: 3, still: true, at: Date.now() } : { tier: tier, at: Date.now() }); }
      });
      var mine = scene; scene.setSaver(low && mode() === 'auto'); scene.setRain(rainK, rainWind, true);
      scene.canvas.addEventListener('webglcontextlost', function () { 
        if (scene !== mine) return;
        // the phone took the graphics memory back (app in the background): plain page now, a new scene on the next page
        scene = null; loading = null; if (++losses > 3) broken = true; if (current) current.fail();
      });
      return scene;
    });
    loading.then(null, function () { loading = null; });
    return loading;
  }

  var current = null;
  /** Take the scene off the screen that shows it. */
  function release() { if (current) current.fail(true); }
  /**
   * Put the scene in an element, behind its content. opts: view (VIEWS in tools/scene3d/src/main.js),
   * onFrame(scene), onGone(). Returns the clean-up function, with feed(data) for live navigation.
   */
  function attach(el, opts) {
    opts = opts || {}; var view = opts.view || 'home', nav = view === 'nav', data = null;
    if (!el || !allowed()) return null;
    if (document.body.classList.contains('onb-open') && !el.closest('.onb')) return null; // hidden behind the welcome pages
    release();
    var gone = false, live = null, seen = true, idle = false, idleTimer = 0, clockTimer = 0, io = null, box = document.createElement('div');
    box.className = 'cumie-scene'; box.setAttribute('aria-hidden', 'true');
    el.insertBefore(box, el.firstChild); el.classList.add('has-3d');

    function still() { return reduced() || stillOnly(); }
    function sync() {
      if (!live) return;
      if (seen && !idle && !document.hidden && !still()) live.play(); else live.pause();
    }
    function wake() { clearTimeout(idleTimer); idleTimer = setTimeout(function () { idle = true; sync(); }, IDLE[view] || 20000); if (idle) { idle = false; sync(); } }
    function at(e) { var r = box.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1]; }
    function move(e) { if (live && !still()) { var p = at(e); live.aim(p[0], p[1]); } wake(); }
    function tilt(e) { if (live && e.gamma != null && !idle && !still()) live.aim(e.gamma / 28, (e.beta - 45) / 40); }
    function tap(e) { if (e.target.closest('a,button,input,select') || !live) return; var p = at(e); live.tap(p[0], -p[1]); }
    function resize() { if (live) { live.resize(); live.redraw(); } }
    function stop() {
      gone = true; clearTimeout(idleTimer); clearInterval(clockTimer); if (io) io.disconnect(); if (current === me) current = null;
      window.removeEventListener('scroll', wake); window.removeEventListener('resize', resize); window.removeEventListener('deviceorientation', tilt);
      document.removeEventListener('visibilitychange', sync);
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerdown', move); el.removeEventListener('click', tap);
      if (live) { live.onFrame(null); live.unmount(); } live = null;
    }
    function fail(moved) { stop(); box.remove(); el.classList.remove('has-3d', 'ready-3d'); if (!moved && opts.onGone) opts.onGone(); }
    stop.feed = function (d) {
      data = d; if (!live) return;
      live.setSail(d); if (idle || still()) live.redraw(1); // standing still: one new picture for each GPS fix
    };
    var me = current = { fail: fail, redraw: function () { if (live && (idle || still() || document.hidden)) live.redraw(); } };
    stop.cheer = function () { if (live && !idle && !still()) live.cheer(); }; // reached a waypoint or the destination

    function start() {
      if (gone) return;
      load().then(function (s) { return s.ready().then(function () { return s; }); }).then(function (s) {
        if (gone) return;
        live = s; if (!nav) s.setHour(hour()); s.setView(view); if (nav && data) s.setSail(data);
        if (opts.onFrame) s.onFrame(function () { opts.onFrame(s); });
        if (!opened && (view === 'home' || view === 'welcome') && !still()) { opened = true; s.intro(); } // the camera eases back once, when CUMIE opens
        s.mount(box); s.redraw(); weather(); el.classList.add('ready-3d');
        el.addEventListener('pointermove', move, { passive: true }); el.addEventListener('pointerdown', move, { passive: true }); el.addEventListener('click', tap);
        window.addEventListener('scroll', wake, { passive: true }); window.addEventListener('resize', resize); document.addEventListener('visibilitychange', sync);
        // Phone tilt moves the view. iPhone would ask for permission first, so it is not used there.
        if (window.DeviceOrientationEvent && !DeviceOrientationEvent.requestPermission) window.addEventListener('deviceorientation', tilt);
        if (window.IntersectionObserver) { io = new IntersectionObserver(function (x) { seen = x[x.length - 1].isIntersecting; sync(); }); io.observe(el); }
        if (nav) clockTimer = setInterval(weather, 300000);
        if (!nav) clockTimer = setInterval(function () { weather(); s.setHour(hour()); if (idle || still()) s.redraw(); }, 300000);
        wake(); sync();
      }).catch(function (e) { console.warn('CUMIE 3D scene is off:', e && e.message); if (!gone) fail(); });
    }
    // The menu comes first; the scene is loaded when the page is quiet.
    if (window.requestIdleCallback) requestIdleCallback(start, { timeout: 1500 }); else setTimeout(start, 300);
    return stop;
  }

  MEIKO.settings.onChange(function (k) {
    if (k === 'rainFx') weather();
    if (k !== 'graphics3d') return;
    MEIKO.storage.set(KEY, {}); broken = false; loading = null;
    release(); if (scene) { scene.unmount(); scene.dispose(); scene = null; } // created again with the new choice
  });
  MEIKO.hero3d = { attach: attach, release: release, allowed: allowed, rain: setRain, weather: weather, scene: function () { return scene; } };
})();

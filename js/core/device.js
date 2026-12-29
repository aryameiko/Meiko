/*
 * CUMIE core: how strong is this phone's graphics chip (2.17.0)? The 3D scenes start at a level it can carry, instead of
 * starting at the highest one and becoming lighter only after it stutters. 0 = everything, 1 and 2 = lighter, 3 = lightest,
 * -1 = no graphics chip at all (drawn by the processor): a still picture only. What was measured on this phone while the
 * scene ran always counts more than this guess (js/hero3d.js, darat/js/app.js). Nothing of this leaves the phone.
 * Works in the browser (MeikoCore.device) and in Node (tests).
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.MeikoCore = root.MeikoCore || {}; root.MeikoCore.device = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /** Level of a graphics chip by its name, or null when it is unknown or hidden by the browser. */
  function chip(name) {
    var s = String(name || ''), m;
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(s)) return -1;
    if ((m = /adreno[^0-9]*(\d{3})/i.exec(s))) { m = +m[1]; return m < 510 ? 3 : m < 620 ? (m >= 530 && m < 600 ? 1 : 2) : m < 650 ? 1 : m >= 700 && m < 720 ? 1 : 0; }
    if ((m = /mali-g(\d+)/i.exec(s))) { m = +m[1]; return m < 50 ? 3 : m < 60 ? 2 : m === 68 || m === 71 || m === 72 || (m >= 300 && m < 700) ? (m >= 300 && m < 600 ? 2 : 1) : 0; }
    if (/mali-(t|4)/i.test(s)) return 3;
    if (/powervr/i.test(s)) return /\bG[MT]\s?9|\bBXM|\bDXT/i.test(s) ? 1 : 3;
    if (/apple|xclipse|nvidia|geforce|radeon|amd/i.test(s)) return 0;
    if (/intel/i.test(s)) return 1;
    return null;
  }
  /** d = { gpu, mem (GB, at most 8), cores, mobile } */
  function level(d) {
    var c = chip(d.gpu); if (c === -1) return -1;
    var t = c != null ? c : d.mem && d.mem <= 2 ? 3 : d.mem && d.mem <= 4 ? 2 : 1;
    if (d.mem && d.mem <= 2) t = 3; else if (d.mem && d.mem < 4) t = Math.max(t, 2);
    if (c == null && d.mobile && d.cores && d.cores <= 4) t = Math.max(t, 2);
    return t;
  }
  var known;
  /** Level of this phone (worked out once per page). */
  function mine() {
    if (known !== undefined) return known;
    var gpu = '';
    try {
      var cv = document.createElement('canvas'), gl = cv.getContext('webgl2') || cv.getContext('webgl'), x = gl && gl.getExtension('WEBGL_debug_renderer_info');
      gpu = gl ? gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : ''; var lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    } catch (e) {}
    return (known = level({ gpu: gpu, mem: navigator.deviceMemory, cores: navigator.hardwareConcurrency, mobile: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) }));
  }
  /** The level to start with: the guess, or the lighter level this phone needed in the last 30 days. memo = { tier, at } */
  function start(guess, memo, now) {
    var old = memo && typeof memo.tier === 'number' && (now || Date.now()) - (memo.at || 0) < 30 * 86400000 ? memo.tier : 0;
    return Math.max(guess < 0 ? 3 : guess, old);
  }
  /** Tells fn(true) while the battery is at 20 percent or less and not charging. Browsers without this are silent. */
  function lowBattery(fn) {
    if (typeof navigator === 'undefined' || !navigator.getBattery) return;
    navigator.getBattery().then(function (b) { function say() { fn(!b.charging && b.level <= 0.2); } say(); b.addEventListener('levelchange', say); b.addEventListener('chargingchange', say); }).catch(function () {});
  }
  return { chip: chip, level: level, mine: mine, start: start, lowBattery: lowBattery };
});

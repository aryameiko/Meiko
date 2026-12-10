/*
 * CUMIE Darat voice guidance (2.8.0): what to say and when, in Bahasa Indonesia, plus a small speaker on top of the
 * browser's own speech (Web Speech API speechSynthesis, voice id-ID). No sound files and no outside service.
 * iOS Safari only speaks after a tap: call speaker.unlock() (or speak) inside a click handler first.
 * The pure parts (spoken, distWords, next) work in Node for the tests.
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.voice = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /** Text as it should be read aloud: emoji out, road abbreviations written in full. */
  function spoken(text) {
    return String(text || '')
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
      .replace(/\bJl\.?\s/gi, 'Jalan ').replace(/\bJln\.?\s/gi, 'Jalan ').replace(/\bGg\.?\s/gi, 'Gang ').replace(/\bKH\.?\s/g, 'Kiai Haji ')
      .replace(/\s*\/\s*/g, ' atau ').replace(/\s+/g, ' ').trim();
  }
  /** "300 meter", "1,5 kilometer", "12 kilometer". */
  function distWords(m) {
    if (m < 1000) { var r = m < 200 ? 50 : 100; return Math.max(r, Math.round(m / r) * r) + ' meter'; }
    if (m < 10000) { var k = Math.round(m / 500) / 2; return String(k).replace('.', ',') + ' kilometer'; }
    return Math.round(m / 1000) + ' kilometer';
  }
  /** How far ahead to give the first notice, by speed (km/h): 1,5 km on toll roads, 800 m outside town, 300 m in town. */
  function farDist(kmh) { return kmh > 70 ? 1500 : kmh > 40 ? 800 : 300; }
  /** The "now" notice: about 6 seconds before the turn, at least 40 m. */
  function nearDist(kmh) { return Math.max(40, (kmh || 0) / 3.6 * 6); }
  /**
   * What to say now for the next maneuver, or null. state = {} kept by the caller for the whole navigation.
   * i = index of the next maneuver, d = metres to it, kmh = current speed, step = { text, distance }, after = the maneuver after it.
   */
  function next(state, i, d, kmh, step, after) {
    if (!step) return null;
    state.done = state.done || {};
    var k = state.done[i] || (state.done[i] = {}), text = spoken(step.text);
    var arrive = /^Tiba|^Tujuan ada/.test(step.text || '');
    var near = nearDist(kmh), far = farDist(kmh);
    if (d <= near) {
      if (k.near) return null;
      k.near = k.far = true;
      var then = after && after.text && after.distance != null && after.distance < 150 && !/^Tiba|^Tujuan ada/.test(after.text) ? ', lalu ' + lower(spoken(after.text)) : '';
      return (arrive ? spoken(step.text) : text) + then;
    }
    if (d <= far && d > near + 60) {
      if (k.far) return null;
      k.far = true;
      return 'Dalam ' + distWords(d) + ', ' + lower(text);
    }
    // A long stretch without turns: say once how long to keep going.
    if (d > far && !k.long && d > 2000 && state.lastI !== i) {
      state.lastI = i; k.long = true;
      return 'Ikuti jalan ini sejauh ' + distWords(d);
    }
    return null;
  }
  function lower(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  /** Browser speaker. opts: { lang: 'id-ID', muted: bool }. */
  function speaker(opts) {
    opts = opts || {};
    var ss = typeof window !== 'undefined' && window.speechSynthesis, voice = null, muted = !!opts.muted, unlocked = false;
    function pick() {
      if (!ss) return;
      var vs = ss.getVoices() || [];
      voice = vs.filter(function (v) { return /^id[-_]/i.test(v.lang); }).sort(function (a, b) { return (b.localService ? 1 : 0) - (a.localService ? 1 : 0); })[0] || null;
    }
    if (ss) { pick(); if (typeof ss.addEventListener === 'function') ss.addEventListener('voiceschanged', pick); else ss.onvoiceschanged = pick; }
    function utter(text, vol) {
      var u = new SpeechSynthesisUtterance(text); u.lang = 'id-ID'; if (voice) u.voice = voice; u.rate = 1; u.pitch = 1; u.volume = vol == null ? 1 : vol; return u;
    }
    return {
      ok: !!ss,
      hasIndonesian: function () { pick(); return !!voice; },
      muted: function () { return muted; },
      setMuted: function (m) { muted = !!m; if (muted && ss) ss.cancel(); },
      /** Call inside a tap (iOS needs it once before any speech). */
      unlock: function () { if (!ss || unlocked) return; unlocked = true; try { ss.cancel(); ss.speak(utter(' ', 0)); } catch (e) {} },
      say: function (text) {
        if (!ss || muted || !text) return false;
        try { ss.cancel(); if (ss.paused) ss.resume(); ss.speak(utter(text)); unlocked = true; return true; } catch (e) { return false; }
      },
      stop: function () { if (ss) try { ss.cancel(); } catch (e) {} }
    };
  }
  return { spoken: spoken, distWords: distWords, farDist: farDist, nearDist: nearDist, next: next, speaker: speaker };
});

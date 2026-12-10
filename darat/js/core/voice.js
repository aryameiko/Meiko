/*
 * CUMIE Darat voice guidance (2.8.0): what to say and when, in Bahasa Indonesia, plus a small speaker on top of the
 * browser's own speech (Web Speech API speechSynthesis, voice id-ID). No sound files and no outside service.
 * iOS Safari only speaks after a tap: call speaker.unlock() (or speak) inside a click handler first.
 * The pure parts (spoken, distWords, next) work in Node for the tests.
 */
(function (root, factory) {
  var mod = factory(typeof module === 'object' && module.exports ? require('./lang.js') : root.CD.lang);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.voice = mod; }
})(typeof self !== 'undefined' ? self : this, function (LG) {
  'use strict';
  /** Text as it should be read aloud: emoji out, road abbreviations written in full. */
  function spoken(text) {
    return String(text || '')
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
      .replace(/\bJl\.?\s/gi, 'Jalan ').replace(/\bJln\.?\s/gi, 'Jalan ').replace(/\bGg\.?\s/gi, 'Gang ').replace(/\bKH\.?\s/g, 'Kiai Haji ')
      .replace(/\s*\/\s*/g, ' atau ').replace(/\s+/g, ' ').trim();
  }
  /** "300 meter", "1,5 kilometer", "12 kilometer" (in the app language; Indonesian by default). */
  function distWords(m, lang) { return LG.distWords(m, lang || 'id'); }
  /** How far ahead to give the first notice, by speed (km/h): 1,5 km on toll roads, 800 m outside town, 300 m in town. */
  function farDist(kmh) { return kmh > 70 ? 1500 : kmh > 40 ? 800 : 300; }
  /** The "now" notice: about 6 seconds before the turn, at least 40 m. */
  function nearDist(kmh) { return Math.max(40, (kmh || 0) / 3.6 * 6); }
  /**
   * What to say now for the next maneuver, or null. state = {} kept by the caller for the whole navigation.
   * i = index of the next maneuver, d = metres to it, kmh = current speed, step = { text, distance }, after = the maneuver after it.
   */
  function isArrive(step) { return step && (/^arrive/.test(step.code || '') || /^Tiba|^Tujuan ada/.test(step.text || '')); }
  function next(state, i, d, kmh, step, after, lang) {
    if (!step) return null;
    lang = lang || 'id';
    state.done = state.done || {};
    var k = state.done[i] || (state.done[i] = {}), text = spoken(LG.stepText(lang, step));
    var near = nearDist(kmh), far = farDist(kmh);
    if (d <= near) {
      if (k.near) return null;
      k.near = k.far = true;
      return after && after.distance != null && after.distance < 150 && !isArrive(after) && (after.text || after.code)
        ? LG.phrase(lang, 'then', { a: text, b: lower(spoken(LG.stepText(lang, after))) }) : text;
    }
    if (d <= far && d > near + 60) {
      if (k.far) return null;
      k.far = true;
      return LG.phrase(lang, 'inD', { d: distWords(d, lang), i: lower(text) });
    }
    // A long stretch without turns: say once how long to keep going.
    if (d > far && !k.long && d > 2000 && state.lastI !== i) {
      state.lastI = i; k.long = true;
      return LG.phrase(lang, 'follow', { d: distWords(d, lang) });
    }
    return null;
  }
  function lower(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  /** Browser speaker. opts: { lang: 'id' (app language code), muted: bool }. */
  function speaker(opts) {
    opts = opts || {};
    var ss = typeof window !== 'undefined' && window.speechSynthesis, voice = null, muted = !!opts.muted, unlocked = false, lang = opts.lang || 'id';
    function prefix(l) { return l === 'tl' ? /^(fil|tl)[-_]?/i : new RegExp('^' + l + '([-_]|$)', 'i'); }
    function find(l) {
      var vs = ss.getVoices() || [], re = prefix(l);
      return vs.filter(function (v) { return re.test(v.lang); }).sort(function (a, b) { return (b.localService ? 1 : 0) - (a.localService ? 1 : 0); })[0] || null;
    }
    function pick() { if (ss) voice = find(lang); }
    if (ss) { pick(); if (typeof ss.addEventListener === 'function') ss.addEventListener('voiceschanged', pick); else ss.onvoiceschanged = pick; }
    function utter(text, vol) {
      var u = new SpeechSynthesisUtterance(text); u.lang = LG.LOCALE[lang] || 'id-ID'; if (voice) u.voice = voice; u.rate = 1; u.pitch = 1; u.volume = vol == null ? 1 : vol; return u;
    }
    return {
      ok: !!ss,
      /** True when the phone has a voice for the app language. */
      hasVoice: function () { pick(); return !!voice; },
      lang: function () { return lang; },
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
  return { lower: lower, spoken: spoken, distWords: distWords, farDist: farDist, nearDist: nearDist, next: next, speaker: speaker };
});

/*
 * CUMIE Darat screens in the 7 CUMIE app languages (2.10.0). The source text in darat/ is Indonesian; this file holds
 * the translations (en, ms, tl, vi, th, zh) keyed by the Indonesian text. The language is the one picked at sign-up or
 * in Settings (meiko:v1:settings.lang), the same as the rest of CUMIE.
 *  t(key, vars)  : a translated template, {name} filled with vars (values are inserted as given: escape them first)
 *  html(s)       : translate every text piece and placeholder/title/aria-label of an HTML string (exact pieces)
 *  dom(root)     : the same for elements already on the page (index.html)
 * Unknown text stays as it is (Indonesian). Works in Node for the tests.
 */
(function (root, factory) {
  var mod = factory(typeof module === 'object' && module.exports ? require('./uilang-dict.js') : root.CD.uiDict);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.CD = root.CD || {}; root.CD.ui = mod; }
})(typeof self !== 'undefined' ? self : this, function (DICT) {
  'use strict';
  var COL = { en: 0, ms: 1, tl: 2, vi: 3, th: 4, zh: 5 }, lang = 'id', col = -1;
  function setLang(l) { lang = COL[l] != null ? l : 'id'; col = COL[l] != null ? COL[l] : -1; }
  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  /** Exact lookup; also tries without leading emoji/marks and trailing punctuation ("📍 Posisi saat ini", "Batal."). */
  function look(s) {
    if (col < 0) return null;
    var k = norm(s); if (!k) return null;
    var e = DICT[k]; if (e && e[col]) return e[col];
    var m = /^([^A-Za-z]*?)([A-Za-z(“"].*?)([\s.,:;!?…)]*)$/.exec(k);
    if (m && m[2] !== k) { e = DICT[m[2]]; if (e && e[col]) return m[1] + e[col] + m[3]; }
    return null;
  }
  function fill(s, vars) { return vars ? String(s).replace(/\{(\w+)\}/g, function (x, n) { return vars[n] != null ? vars[n] : x; }) : s; }
  function t(key, vars) { return fill(look(key) || key, vars); }
  /** Plain text (a toast, a confirm): whole text, else unchanged. */
  function text(s) { var r = look(s); return r == null ? s : r; }
  function piece(seg) {
    if (!/[A-Za-z]/.test(seg)) return seg;
    var r = look(seg.replace(/&amp;/g, '&')); if (r == null) return seg;
    var lead = /^\s*/.exec(seg)[0], trail = /\s*$/.exec(seg)[0];
    return lead + r.replace(/&(?!(?:amp|lt|gt|quot|#\d+);)/g, '&amp;') + trail;
  }
  var ATTR = /\b(placeholder|title|aria-label|label)="([^"]*)"/g;
  function html(s) {
    if (col < 0 || !s) return s;
    var skip = null, depth = 0; // inside an element marked translate="no" (names, street names, ids)
    return String(s).split(/(<[^>]*>)/).map(function (p) {
      if (p.charAt(0) === '<') {
        var m = /^<(\/?)([a-zA-Z0-9]+)/.exec(p);
        if (skip) { if (m && m[2].toLowerCase() === skip && !/\/>$/.test(p)) { depth += m[1] ? -1 : 1; if (!depth) skip = null; } return p; }
        if (m && !m[1] && /\btranslate="no"/.test(p)) { skip = m[2].toLowerCase(); depth = 1; }
        return p.replace(ATTR, function (x, a, v) { var r = look(v.replace(/&amp;/g, '&')); return r == null ? x : a + '="' + r.replace(/"/g, '&quot;') + '"'; });
      }
      return skip ? p : piece(p);
    }).join('');
  }
  function dom(rootEl) {
    if (col < 0 || !rootEl || typeof document === 'undefined') return;
    var w = document.createTreeWalker(rootEl, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 1 && n.getAttribute('translate') === 'no') { var nx = n; while (nx.lastChild) nx = nx.lastChild; w.currentNode = nx; continue; } // skip its subtree
      if (n.nodeType === 3) { var r = /[A-Za-z]/.test(n.nodeValue) ? look(n.nodeValue) : null; if (r != null) n.nodeValue = /^\s*/.exec(n.nodeValue)[0] + r + /\s*$/.exec(n.nodeValue)[0]; }
      else ['placeholder', 'title', 'aria-label', 'label'].forEach(function (a) { if (n.hasAttribute(a)) { var v = look(n.getAttribute(a)); if (v != null) n.setAttribute(a, v); } });
    }
  }
  /** Distances, durations and "… ago" of geo.js (and drive.js when given) in the app language. */
  function localize(G, D) {
    var DEC = lang === 'id' || lang === 'vi' ? ',' : '.', fd = G.fmtDist;
    G.fmtDist = function (m) { var x = fd(m); return DEC === '.' ? x.replace(/(\d),(\d)/, '$1.$2') : x; };
    G.fmtDur = function (sec) {
      if (sec == null || !isFinite(sec)) return '–';
      var min = Math.max(1, Math.round(sec / 60)); if (min < 60) return t('{n} mnt', { n: min });
      var h = Math.floor(min / 60), mm = min % 60;
      if (h >= 24) { var dd = Math.floor(h / 24), hh = h % 24 + (mm >= 30 ? 1 : 0); if (hh === 24) { dd++; hh = 0; } return hh ? t('{d} hari {h} j', { d: dd, h: hh }) : t('{d} hari', { d: dd }); }
      return mm ? t('{h} j {m} mnt', { h: h, m: mm }) : t('{h} j', { h: h });
    };
    G.ago = function (ms, now) {
      var sec = Math.max(0, Math.round(((now || Date.now()) - ms) / 1000));
      if (sec < 45) return t('baru saja'); if (sec < 3600) return t('{n} mnt lalu', { n: Math.round(sec / 60) });
      if (sec < 86400) return t('{n} jam lalu', { n: Math.round(sec / 3600) }); return t('{n} hari lalu', { n: Math.round(sec / 86400) });
    };
    if (D) D.fmtHM = function (min) { var h = Math.floor(min / 60), mm = Math.round(min % 60); return h ? (mm ? t('{h} jam {m} menit', { h: h, m: mm }) : t('{h} jam', { h: h })) : t('{m} menit', { m: mm }); };
  }
  return { localize: localize, setLang: setLang, lang: function () { return lang; }, t: t, text: text, html: html, dom: dom, has: function (k) { return !!DICT[norm(k)]; } };
});

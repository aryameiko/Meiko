/*
 * CUMIE Darat: trip summary after arriving (2.16.0): distance, time, and a picture to share. Kept only in memory on this
 * phone. The first and last 300 m are left out of the picture so it does not show where someone lives.
 * tracker/line work in Node for the tests; card() draws on a canvas.
 */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var mod = factory(node ? require('./geo.js') : root.CD.geo, node ? require('./trips.js') : root.CD.trips);
  if (node) module.exports = mod; else root.CD.summary = mod;
})(typeof self !== 'undefined' ? self : this, function (G, TP) {
  'use strict';
  var MAXP = 1500;
  function tracker(now) {
    var pts = [], step = 20, m = 0, last = null, t0 = now || Date.now();
    return {
      add: function (p) {
        if (!p || !isFinite(p.lat) || !isFinite(p.lon) || (p.acc != null && p.acc > 50)) return;
        if (last) { var d = G.dist(last, p); if (d < 20) return; m += d; }
        last = { lat: p.lat, lon: p.lon };
        if (!pts.length || G.dist(pts[pts.length - 1], p) >= step) pts.push(last);
        if (pts.length > MAXP) { step *= 2; pts = pts.filter(function (x, i) { return i % 2 === 0; }); } // long trips: fewer points, same shape
      },
      result: function (t) { var sec = Math.max(1, ((t || Date.now()) - t0) / 1000); return { m: m, sec: sec, kmh: m / sec * 3.6, pts: pts.slice() }; }
    };
  }
  /** The line for the picture as [[lon, lat], …], or null when the trip is too short to hide its ends. */
  function line(pts) { var x = TP.trim(pts, 300, 300); return x && x.pts.map(function (p) { return [p.lon, p.lat]; }); }
  /**
   * 1080 × 1350 picture. o = { line, shot (canvas of the map, or null), hero (image or null), title, rows: [[value, label] ×3], foot, credit }.
   */
  function card(cv, o) {
    var W = cv.width = 1080, H = cv.height = 1350, x = cv.getContext('2d'), F = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    var g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0B1F3A'); g.addColorStop(1, '#1A3863'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    function fit(text, max, size, weight) { do { x.font = weight + ' ' + size + 'px ' + F; size -= 2; } while (x.measureText(text).width > max && size > 20); }
    x.fillStyle = '#fff'; x.textBaseline = 'alphabetic'; fit(o.title, W - 120, 64, 800); x.fillText(o.title, 60, 122);
    var bx = 60, by = 170, bw = W - 120, bh = 760;
    x.save(); x.beginPath(); if (x.roundRect) x.roundRect(bx, by, bw, bh, 36); else x.rect(bx, by, bw, bh); x.clip();
    x.fillStyle = '#12305a'; x.fillRect(bx, by, bw, bh);
    if (o.shot) {
      var k = Math.max(bw / o.shot.width, bh / o.shot.height), sw = bw / k, sh = bh / k;
      x.drawImage(o.shot, (o.shot.width - sw) / 2, (o.shot.height - sh) / 2, sw, sh, bx, by, bw, bh);
    } else if (o.line && o.line.length > 1) {
      var la = o.line.map(function (c) { return c[1]; }), lo = o.line.map(function (c) { return c[0]; }), a0 = Math.min.apply(null, la), a1 = Math.max.apply(null, la), o0 = Math.min.apply(null, lo), o1 = Math.max.apply(null, lo);
      var kx = Math.cos((a0 + a1) / 2 * Math.PI / 180), sc = Math.min((bw - 160) / Math.max(1e-6, (o1 - o0) * kx), (bh - 160) / Math.max(1e-6, a1 - a0));
      var X = function (c) { return bx + bw / 2 + (c[0] - (o0 + o1) / 2) * kx * sc; }, Y = function (c) { return by + bh / 2 - (c[1] - (a0 + a1) / 2) * sc; };
      [[22, '#0b4f9c'], [13, '#4da3ff']].forEach(function (s) { x.beginPath(); o.line.forEach(function (c, i) { if (i) x.lineTo(X(c), Y(c)); else x.moveTo(X(c), Y(c)); }); x.lineWidth = s[0]; x.strokeStyle = s[1]; x.lineJoin = x.lineCap = 'round'; x.stroke(); });
    }
    if (o.credit) { x.font = '500 22px ' + F; var cw = x.measureText(o.credit).width; x.fillStyle = 'rgba(255,255,255,.82)'; x.fillRect(bx, by + bh - 38, cw + 28, 38); x.fillStyle = '#333'; x.fillText(o.credit, bx + 14, by + bh - 12); }
    x.restore();
    var hw = 300, rowW = (W - 120 - hw + 30) / 2;
    x.fillStyle = '#fff'; fit(o.rows[0][0], W - 120 - hw, 104, 800); x.fillText(o.rows[0][0], 60, 1050);
    x.fillStyle = '#a9c1e6'; x.font = '500 32px ' + F; x.fillText(o.rows[0][1], 62, 1094);
    [1, 2].forEach(function (i) {
      var lx = 60 + (i - 1) * rowW; x.fillStyle = '#fff'; fit(o.rows[i][0], rowW - 24, 52, 700); x.fillText(o.rows[i][0], lx, 1184);
      x.fillStyle = '#a9c1e6'; fit(o.rows[i][1], rowW - 24, 30, 500); x.fillText(o.rows[i][1], lx, 1226);
    });
    if (o.hero && o.hero.width) { var hh = hw * o.hero.height / o.hero.width; x.drawImage(o.hero, W - hw - 40, Math.max(900, 1290 - hh), hw, hh); }
    x.fillStyle = '#ff9f6b'; x.font = '700 34px ' + F; x.fillText('CUMIE', 60, 1300);
    x.fillStyle = '#a9c1e6'; x.font = '500 28px ' + F; x.fillText(o.foot, 195, 1299);
    return cv;
  }
  return { tracker: tracker, line: line, card: card };
});

/*
 * CUMIE road data (2.15.0): compares trips people shared from CUMIE Darat with OpenStreetMap and learns the stretches
 * that people really drive but that the route server does not know or thinks are closed. Pure functions, no network
 * (tools/roads/run.js does that), tested by tools/roads/test.js.
 *
 * A stretch is only ever learned for the way it was driven (direction and vehicle) and when the reason is harmless:
 *   missing       no road in OpenStreetMap there
 *   construction  still marked as under construction or planned
 *   closed        marked access=no without anything more specific
 * Everything else is kept back and never published: against a one-way street, private or military roads, roads closed to
 * this vehicle, motorcycles on toll roads, footpaths, railways, ferries.
 */
'use strict';
const NEAR = 30, ANGLE = 45, MIN_GAP = 120, MAX_GAP = 3000, MAX_HOP = 200, SAME_END = 60, SAME_LINE = 35;
const GOOD = ['missing', 'construction', 'closed'];
const DAY = 86400000;

const rad = d => d * Math.PI / 180;
function dist(a, b) {
  const k = Math.cos(rad((a.lat + b.lat) / 2)) * 111320, dx = (a.lon - b.lon) * k, dy = (a.lat - b.lat) * 110540;
  return Math.hypot(dx, dy);
}
function length(pts) { let m = 0; for (let i = 1; i < pts.length; i++) m += dist(pts[i - 1], pts[i]); return m; }
function heading(a, b) { return (Math.atan2((b.lon - a.lon) * Math.cos(rad(a.lat)), b.lat - a.lat) * 180 / Math.PI + 360) % 360; }
function angDiff(a, b) { const x = Math.abs(a - b) % 360; return x > 180 ? 360 - x : x; }

/* ---------- what OpenStreetMap allows ---------- */
const CAR = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|track|road|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$/;
const KEYS = { car: ['motorcar', 'motor_vehicle', 'vehicle'], moto: ['motorcycle', 'motor_vehicle', 'vehicle'], bike: ['bicycle', 'vehicle'], foot: ['foot'] };
/** { ok, why, dir } for a way and a travel mode; dir: 0 both ways, 1 only as drawn, -1 only against the drawing. */
function classify(tags, mode) {
  const hw = tags.highway || '';
  let dir = 0;
  if (mode !== 'foot') {
    const own = mode === 'bike' ? tags['oneway:bicycle'] : mode === 'moto' ? tags['oneway:motorcycle'] : null, ow = own || tags.oneway;
    if (ow === '-1' || ow === 'reverse') dir = -1;
    else if (ow === 'yes' || ow === 'true' || ow === '1') dir = 1;
    else if (ow !== 'no' && (tags.junction === 'roundabout' || /^motorway/.test(hw))) dir = 1;
  }
  const no = why => ({ ok: false, why, dir });
  let own = null, specific = false;
  for (const k of KEYS[mode]) if (tags[k]) { own = tags[k]; specific = true; break; }
  if (!own) own = tags.access || null;
  if (own && /^(private|customers|delivery|military|permit|residents|employees|agricultural|forestry)$/.test(own)) return no('private');
  if (own === 'no' && specific) return no('banned');
  if ((mode === 'moto' || mode === 'bike' || mode === 'foot') && (/^motorway/.test(hw) || (mode === 'moto' && tags.toll === 'yes'))) return no('banned');
  if (hw === 'construction' || hw === 'proposed') return mode !== 'car' && /^motorway/.test(tags.construction || tags.proposed || '') ? no('banned') : no('construction');
  if (own === 'no') return no('closed');
  if (mode === 'car' || mode === 'moto') {
    const allowed = specific && /^(yes|designated|permissive|destination)$/.test(own);
    if (!CAR.test(hw) && !allowed) return no('banned'); // footways, steps, cycleways, paths
  } else if (mode === 'bike' && /^(steps|footway|pedestrian|corridor)$/.test(hw) && !specific) return no('banned');
  return { ok: true, why: '', dir };
}

/* ---------- matching ---------- */
const CELL = 0.002;
/** ways: Overpass elements { type: 'way', tags, geometry: [{ lat, lon }] } */
function index(ways, mode) {
  const grid = new Map();
  const seen = new Set();
  ways.forEach(w => {
    if (!w || !w.geometry || !w.tags || seen.has(w.id)) return;
    seen.add(w.id);
    const c = w.tags.highway ? classify(w.tags, mode) : { ok: false, why: w.tags.railway ? 'rail' : 'ferry', dir: 0 };
    for (let i = 1; i < w.geometry.length; i++) {
      const a = w.geometry[i - 1], b = w.geometry[i]; if (!a || !b) continue;
      const seg = { a, b, c };
      const la0 = Math.floor(Math.min(a.lat, b.lat) / CELL) - 1, la1 = Math.floor(Math.max(a.lat, b.lat) / CELL) + 1;
      const lo0 = Math.floor(Math.min(a.lon, b.lon) / CELL) - 1, lo1 = Math.floor(Math.max(a.lon, b.lon) / CELL) + 1;
      if ((la1 - la0) * (lo1 - lo0) > 40000) continue; // a ferry line hundreds of km long between two nodes
      for (let y = la0; y <= la1; y++) for (let x = lo0; x <= lo1; x++) { const k = y + ',' + x; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(seg); }
    }
  });
  return grid;
}
function segDist(p, a, b) {
  const k = Math.cos(rad(p.lat)) * 111320, ax = (a.lon - p.lon) * k, ay = (a.lat - p.lat) * 110540, bx = (b.lon - p.lon) * k, by = (b.lat - p.lat) * 110540;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
/** One word per point: '' = on a road this vehicle may use in this direction, else why not. */
function marks(pts, ways, mode) {
  const grid = index(ways, mode);
  return pts.map((p, i) => {
    const h = heading(pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]);
    let best = null, ok = false;
    for (const s of grid.get(Math.floor(p.lat / CELL) + ',' + Math.floor(p.lon / CELL)) || []) {
      const d = segDist(p, s.a, s.b);
      if (d > (s.c.why === 'ferry' ? 100 : NEAR)) continue;
      const wh = heading(s.a, s.b), fwd = angDiff(h, wh) <= ANGLE, back = angDiff(h, wh + 180) <= ANGLE;
      if (!fwd && !back) continue;
      const against = (s.c.dir === 1 && !fwd) || (s.c.dir === -1 && !back);
      if (s.c.ok && !against) { ok = true; break; }
      const why = s.c.ok || (against && GOOD.includes(s.c.why)) ? 'oneway' : s.c.why;
      if (!best || d < best.d) best = { d, why };
    }
    return ok ? '' : best ? best.why : 'missing';
  });
}
/**
 * Stretches of the trip the map does not know, each with the last and first point on known road at its ends (so a route
 * can be joined there). [{ from, to, pts, m, why }]; from/to are indexes in the trip.
 */
function gaps(pts, mk) {
  const bad = mk.map(Boolean), out = [];
  for (let i = 1; i < bad.length - 1; i++) if (!bad[i] && bad[i - 1] && bad[i + 1]) bad[i] = true; // a side street crossed
  for (let i = 0; i < bad.length; i++) {
    if (!bad[i]) continue;
    let j = i; while (j + 1 < bad.length && bad[j + 1]) j++;
    if (i > 0 && j < bad.length - 1) {
      const line = pts.slice(i - 1, j + 2), m = length(line), n = {};
      for (let k = i; k <= j; k++) if (mk[k]) n[mk[k]] = (n[mk[k]] || 0) + 1;
      if (m >= MIN_GAP) {
        const total = Object.values(n).reduce((a, b) => a + b, 0), hard = Object.keys(n).filter(k => !GOOD.includes(k)).sort((a, b) => n[b] - n[a]);
        const hardN = hard.reduce((a, k) => a + n[k], 0);
        let why = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
        if (hardN >= 2 || hardN / total > 0.15) why = hard[0];
        if (m > MAX_GAP) why = 'long';
        for (let k = 1; k < line.length; k++) if (dist(line[k - 1], line[k]) > MAX_HOP) why = 'jump'; // GPS lost: not a line one can follow
        out.push({ from: i - 1, to: j + 1, pts: line, m, why });
      }
    }
    i = j;
  }
  return out;
}

/* ---------- counting: how many phones, how many days ---------- */
/** "0-12,40-41" -> test(i). The phone marks the parts of the trip it never sent before, so one person counts once without any ID. */
function freshTest(s) {
  const r = String(s || '').split(',').map(x => /^(\d+)-(\d+)$/.exec(x)).filter(Boolean).map(m => [+m[1], +m[2]]);
  return i => r.some(x => i >= x[0] && i <= x[1]);
}
function lineDist(a, b) { return Math.max(...a.map(p => { let d = Infinity; for (let i = 1; i < b.length; i++) d = Math.min(d, segDist(p, b[i - 1], b[i])); return d; })); }
function same(cand, mode, g, decode) {
  if (cand.m !== mode || Math.abs(cand.d - g.m) > Math.max(120, 0.2 * g.m)) return false;
  const c = decode(cand.l);
  if (dist(c[0], g.pts[0]) > SAME_END || dist(c[c.length - 1], g.pts[g.pts.length - 1]) > SAME_END) return false;
  return lineDist(c, g.pts) < SAME_LINE && lineDist(g.pts, c) < SAME_LINE;
}
/**
 * Adds one stretch to the list of candidates of its area. trip = { mode, day, fresh }. Trips from before 2.15.0 have no
 * `fresh`: together they count as one phone at most. Returns the candidate, or null when the reason is not harmless.
 */
function learn(cands, g, trip, tp, today, newId) {
  if (!GOOD.includes(g.why)) return null;
  let c = cands.find(x => same(x, trip.mode, g, tp.decode));
  if (!c) { c = { i: newId(), m: trip.mode, l: tp.encode(g.pts), d: Math.round(g.m), w: g.why, n: 0, days: [], ok: 0, chk: 0 }; cands.push(c); }
  if (trip.fresh == null) { if (!c.old) { c.old = 1; c.n++; } }
  else { const f = freshTest(trip.fresh); let k = 0; for (let i = g.from; i <= g.to; i++) if (f(i)) k++; if (k >= (g.to - g.from + 1) / 2) c.n++; }
  if (!c.days.includes(trip.day) && c.days.length < 5) c.days.push(trip.day);
  c.last = today;
  return c;
}
/** Enough different phones and days, and driven in the last half year. recheck() then decides whether it may be used. */
function ready(c, min, today) {
  return c.n >= min && c.days.length >= 2 && (Date.parse(today) - Date.parse(c.last)) / DAY <= 180;
}
/** The candidate against the map of today: 'fixed' (OpenStreetMap knows it now) or the reason it is still not known. */
function recheck(c, ways, tp) {
  const pts = dense(tp.decode(c.l)), mk = marks(pts, ways, c.m);
  // hard obstacles first; the two ends lie on known road
  const n = {}; mk.forEach(w => { if (w) n[w] = (n[w] || 0) + 1; });
  const hard = Object.keys(n).filter(k => !GOOD.includes(k)), hardN = hard.reduce((a, k) => a + n[k], 0), bad = Object.values(n).reduce((a, b) => a + b, 0);
  if (bad * length(pts) / pts.length < MIN_GAP * 0.6) return 'fixed';
  if (hardN >= 3 || hardN / bad > 0.15) return hard.sort((a, b) => n[b] - n[a])[0];
  return Object.keys(n).filter(k => GOOD.includes(k)).sort((a, b) => n[b] - n[a])[0];
}
/** Points at most 25 m apart, so short pieces are seen. */
function dense(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], k = Math.max(1, Math.ceil(dist(a, b) / 25));
    for (let j = 1; j <= k; j++) out.push({ lat: a.lat + (b.lat - a.lat) * j / k, lon: a.lon + (b.lon - a.lon) * j / k });
  }
  return out;
}
/** Map squares of about 1 km the points pass through: only these are asked from OpenStreetMap, never the trip itself. */
const SQ = 0.01;
function squares(pts) {
  const s = new Set(), M = 0.001;
  pts.forEach(p => [-M, M].forEach(a => [-M, M].forEach(o => s.add(Math.floor((p.lat + a) / SQ) + ',' + Math.floor((p.lon + o) / SQ)))));
  return [...s];
}
/** Area document (half a degree) a candidate belongs to. */
function areaOf(p) { return Math.floor(p.lat * 2) + '_' + Math.floor(p.lon * 2); }
/** The areas within about 100 m of a point (one, or up to four at an edge). */
function areasNear(p) { const M = 0.001; return [...new Set([-M, M].flatMap(a => [-M, M].map(o => areaOf({ lat: p.lat + a, lon: p.lon + o }))))]; }

module.exports = { areasNear, classify, marks, gaps, freshTest, same, learn, ready, recheck, dense, squares, areaOf, dist, length, SQ, GOOD };

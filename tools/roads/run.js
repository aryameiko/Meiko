/*
 * CUMIE road data, the part that runs by itself (GitHub Actions, .github/workflows/road-data.yml; README.md here).
 *   1. reads new trips from Firestore trips/ (todo == true)
 *   2. compares them with OpenStreetMap (Overpass, by map square) and counts the stretches it does not know (roadwork/{area})
 *   3. publishes the stretches driven by enough different phones to roads/all, which every CUMIE app reads
 *   4. once a day looks at the published stretches again and withdraws those the map knows by now or that became closed
 * Owner's switches, by hand in the Firebase console, document config/roads: off (boolean) publishes nothing,
 * min (number, default 3, never under 2) phones needed, block (list of ids) stretches never to publish.
 * Needs FIREBASE_SERVICE_ACCOUNT (JSON key, role Cloud Datastore User). Logs hold counts only: the log is public.
 */
'use strict';
const crypto = require('crypto'), M = require('./match.js'), TP = require('../../darat/js/core/trips.js');
const MAX_TRIPS = 100, MAX_MS = 12 * 60000, MAX_ROADS = 2000, MAX_JSON = 900000, MAX_KM = 400;
const OVERPASS = (process.env.OVERPASS || 'https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter').split(',');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Firestore REST ---------- */
function val(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  return { stringValue: String(v) };
}
function plain(v) {
  if (!v) return undefined;
  if ('integerValue' in v) return +v.integerValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(plain);
  return v[Object.keys(v)[0]];
}
function unpack(doc) { const o = {}; Object.keys(doc.fields || {}).forEach(k => { o[k] = plain(doc.fields[k]); }); return o; }
async function connect(sa, base) {
  base = base || 'https://firestore.googleapis.com/v1';
  let token = 'owner';
  if (sa.private_key) {
    const b = o => Buffer.from(JSON.stringify(o)).toString('base64url'), now = Math.floor(Date.now() / 1000);
    const body = b({ alg: 'RS256', typ: 'JWT' }) + '.' + b({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
    const jwt = body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), sa.private_key).toString('base64url');
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
    if (!r.ok) throw new Error('Google sign-in failed: ' + r.status);
    token = (await r.json()).access_token;
  }
  const root = 'projects/' + sa.project_id + '/databases/(default)/documents';
  async function call(path, body, okMissing) {
    const r = await fetch(base + '/' + root + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404 && okMissing) return null;
    if (!r.ok) throw new Error('Firestore ' + path.split('?')[0].split('/').slice(0, 2).join('/') + ': ' + r.status);
    return r.json();
  }
  return {
    get: async p => { const d = await call('/' + p, null, true); return d ? unpack(d) : null; },
    newTrips: async n => (await call(':runQuery', { structuredQuery: { from: [{ collectionId: 'trips' }], where: { fieldFilter: { field: { fieldPath: 'todo' }, op: 'EQUAL', value: { booleanValue: true } } }, limit: n } }))
      .filter(x => x.document).map(x => Object.assign(unpack(x.document), { name: x.document.name })),
    list: async (col, token2) => { const j = await call('/' + col + '?pageSize=300' + (token2 ? '&pageToken=' + encodeURIComponent(token2) : '')); return { docs: (j.documents || []).map(d => Object.assign(unpack(d), { name: d.name })), next: j.nextPageToken }; },
    /** All or nothing: a trip is never counted twice because a run stopped halfway. */
    commit: ws => call(':commit', { writes: ws.map(w => ({
      update: { name: w.name || root + '/' + w.path, fields: Object.fromEntries(Object.entries(w.set).map(([k, v]) => [k, val(v)])) },
      ...(w.merge ? { updateMask: { fieldPaths: Object.keys(w.set) }, currentDocument: { exists: true } } : {})
    })) })
  };
}

/* ---------- OpenStreetMap ---------- */
async function overpass(q) {
  let err;
  for (let i = 0; i < 4; i++) {
    if (i) await sleep(+(process.env.WAIT_MS || 8000) * i);
    try {
      const r = await fetch(OVERPASS[i % OVERPASS.length], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'road-data-check/1.0' }, body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error('Overpass ' + r.status);
      const j = await r.json();
      // a query that ran out of time still answers 200 with half the roads: that would look like missing roads
      if (j.remark || !Array.isArray(j.elements)) throw new Error('Overpass answer incomplete');
      return j.elements;
    } catch (e) { err = e; }
  }
  throw err;
}
const cache = new Map();
/** Roads, railways and ferries in the map squares the points pass through. */
async function waysFor(pts) {
  const sq = M.squares(pts), need = sq.filter(k => !cache.has(k));
  for (let i = 0; i < need.length; i += 10) {
    const part = need.slice(i, i + 10), P = 0.0005;
    const boxes = part.map(k => { const [a, o] = k.split(',').map(Number); return [a * M.SQ - P, o * M.SQ - P, (a + 1) * M.SQ + P, (o + 1) * M.SQ + P].map(x => x.toFixed(4)).join(','); });
    const els = await overpass('[out:json][timeout:90];(' + boxes.map(b => `way[highway](${b});way[railway~"^(rail|light_rail|subway)$"](${b});way[route=ferry](${b});`).join('') + ');out tags geom;');
    part.forEach(k => cache.set(k, els)); // the 10 squares of one answer share it
    await sleep(+(process.env.PAUSE_MS || 1500));
  }
  return [...new Set(sq.map(k => cache.get(k)))].flat();
}
/** Is any part of the stretch inside a military, prison, airport or private area? Asked only right before publishing. */
async function guarded(pts) {
  const p = M.dense(pts), step = Math.max(1, Math.floor(p.length / 6)), some = p.filter((x, i) => i % step === 0);
  const els = await overpass('[out:json][timeout:60];(' + some.map(x => `is_in(${x.lat.toFixed(5)},${x.lon.toFixed(5)});`).join('') + ')->.a;(' +
    'area.a[landuse=military];area.a[military];area.a[amenity=prison];area.a[aeroway=aerodrome];area.a[access~"^(private|no|military)$"];);out ids;');
  return els.length > 0;
}

/* ---------- the run ---------- */
async function main(opt) {
  const db = await connect(opt.sa, opt.base), t0 = Date.now(), now = new Date(), today = now.toISOString().slice(0, 10);
  const cfg = (await db.get('config/roads')) || {}, min = Math.max(2, Math.round(+cfg.min) || 3), block = Array.isArray(cfg.block) ? cfg.block : [];
  const state = await db.get('roadwork/state'), stat = { trips: 0, skipped: 0, waiting: 0, learned: 0, published: 0, withdrawn: 0 };
  const areas = new Map();
  async function area(id) { if (!areas.has(id)) { const d = await db.get('roadwork/' + id); areas.set(id, d && d.j ? JSON.parse(d.j) : []); } return areas.get(id); }

  if (!state || opt.backfill) { // trips from before 2.15.0 do not carry `todo` yet
    let tok; do {
      const r = await db.list('trips', tok); tok = r.next;
      const old = r.docs.filter(d => d.todo === undefined);
      if (old.length) await db.commit(old.map(d => ({ name: d.name, set: { todo: true }, merge: true })));
    } while (tok);
  }

  // 1 + 2: new trips
  const touched = new Set(); let failed = 0;
  for (const trip of await db.newTrips(MAX_TRIPS)) {
    if (Date.now() - t0 > MAX_MS || failed >= 3) { stat.waiting++; continue; }
    const done = { name: trip.name, set: { todo: false }, merge: true };
    let pts = []; try { pts = TP.decode(String(trip.line || '')); } catch (e) {}
    const age = (Date.parse(today) - Date.parse(trip.day)) / 86400000;
    if (pts.length < 10 || pts.some(p => !(Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180)) || !TP.MODES.includes(trip.mode) || !(age >= -1 && (trip.fresh == null || age <= 45)) || M.length(pts) > MAX_KM * 1000) {
      stat.skipped++; await db.commit([done]); continue;
    }
    let found;
    try { found = M.gaps(pts, M.marks(pts, await waysFor(pts), trip.mode)); }
    catch (e) { // OpenStreetMap is busy: the trip waits for the next run, at most 5 times
      failed++; const tries = (trip.tries || 0) + 1; stat.waiting++;
      await db.commit([{ name: trip.name, set: { tries, todo: tries < 5 }, merge: true }]); continue;
    }
    failed = 0;
    const mine = new Set(), counted = new Set();
    for (const g of found) {
      // near the edge of an area the same road may have been filed in the next one
      let id = M.areaOf(g.pts[0]);
      for (const x of M.areasNear(g.pts[0])) if ((await area(x)).some(c => M.same(c, trip.mode, g, TP.decode))) { id = x; break; }
      const list = await area(id), before = JSON.stringify(list);
      const c = M.learn(list, g, trip, TP, today, () => crypto.randomBytes(6).toString('hex'));
      if (!c) continue;
      if (counted.has(c.i)) { areas.set(id, JSON.parse(before)); continue; } // the same stretch twice in one trip counts once
      counted.add(c.i); mine.add(id); touched.add(id); stat.learned++;
    }
    await db.commit([done, ...[...mine].map(id => ({ path: 'roadwork/' + id, set: { j: JSON.stringify(areas.get(id)) } }))]);
    stat.trips++;
  }

  // 3 + 4: what is ready to be used by everyone
  const pub = await db.get('roads/all'); let roads = [];
  try { roads = JSON.parse(pub.j); } catch (e) {}
  const was = JSON.stringify(roads), daily = !state || Date.now() - (state.checked || 0) > 20 * 3600000;
  if (daily) { // every area: also a stretch held back before (now unblocked, opened, no longer private) gets its turn
    let tok; do { const l = await db.list('roadwork', tok); tok = l.next; l.docs.forEach(d => { const id = d.name.split('/').pop(); if (id !== 'state') touched.add(id); }); } while (tok);
  }
  let complete = true;
  for (const id of touched) {
    const list = await area(id), before = JSON.stringify(list);
    for (const c of list) {
      const live = roads.some(r => r.i === c.i);
      if (!M.ready(c, min, today) || block.includes(c.i)) continue;
      if (c.chk && Date.now() - c.chk < 6 * 86400000) continue; // looked at this week
      if (Date.now() - t0 > MAX_MS + 3 * 60000) { complete = false; continue; }
      try {
        const pts = TP.decode(c.l), v = M.recheck(c, await waysFor(pts), TP);
        c.w = M.GOOD.includes(v) && await guarded(pts) ? 'guarded' : v;
        c.chk = Date.now(); c.ok = M.GOOD.includes(c.w) ? 1 : 0;
      } catch (e) { complete = false; if (!live) c.ok = 0; } // cannot check now: a new one waits, a published one stays until the next check
    }
    const keep = list.filter(c => c.w !== 'fixed' && (Date.parse(today) - Date.parse(c.last)) / 86400000 <= 400);
    areas.set(id, keep);
    if (JSON.stringify(keep) !== before) await db.commit([{ path: 'roadwork/' + id, set: { j: JSON.stringify(keep) } }]);
    roads = roads.filter(r => M.areaOf(TP.decode(r.l)[0]) !== id)
      .concat(keep.filter(c => c.ok && M.ready(c, min, today) && !block.includes(c.i)).map(c => ({ i: c.i, m: c.m, l: c.l, d: c.d, w: c.w })));
  }
  roads = cfg.off === true ? [] : roads.filter(r => !block.includes(r.i));
  roads.sort((a, b) => a.i < b.i ? -1 : 1); roads = roads.slice(0, MAX_ROADS);
  while (JSON.stringify(roads).length > MAX_JSON) roads.pop();
  const j = JSON.stringify(roads);
  if (j !== was || !pub) {
    const ids = new Set(JSON.parse(was).map(r => r.i)), nw = new Set(roads.map(r => r.i));
    stat.published = roads.filter(r => !ids.has(r.i)).length; stat.withdrawn = [...ids].filter(i => !nw.has(i)).length;
    await db.commit([{ path: 'roads/all', set: { rev: Date.now(), j } }]);
  }
  stat.total = roads.length;
  await db.commit([{ path: 'roadwork/state', set: { checked: daily && complete ? Date.now() : (state && state.checked) || 0 } }]);
  return stat;
}
module.exports = { main };
if (require.main === module) {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) { console.log('::notice::FIREBASE_SERVICE_ACCOUNT is not set yet, nothing done (tools/roads/README.md)'); process.exit(0); }
  let sa; try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); } catch (e) { console.log('::error::FIREBASE_SERVICE_ACCOUNT is not valid JSON'); process.exit(1); }
  main({ sa, backfill: process.env.BACKFILL === 'true' }).then(s => console.log('trips read: ' + s.trips + ', skipped: ' + s.skipped + ', waiting: ' + s.waiting + '; stretches seen: ' + s.learned + '; newly published: ' + s.published + ', withdrawn: ' + s.withdrawn + ', published in total: ' + s.total),
    e => { console.log('::error::' + e.message); process.exit(1); });
}

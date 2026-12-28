/* CUMIE road data tests: node tools/roads/test.js (no network: Firestore and Overpass are small local stand-ins) */
'use strict';
const assert = require('assert'), http = require('http'), M = require('./match.js'), TP = require('../../darat/js/core/trips.js'), L = require('../../darat/js/core/learned.js');
let n = 0; const ok = name => console.log('ok ' + (++n) + ' ' + name);
const at = (x, y) => ({ lat: -7 + y / 110540, lon: 112 + x / (Math.cos(7 * Math.PI / 180) * 111320) }); // metres east, north
let wid = 1; const way = (tags, ...xy) => ({ type: 'way', id: wid++, tags, geometry: xy.map(p => at(p[0], p[1])) });
/** East-west trip from x0 to x1, one point per 40 m, a few metres of GPS noise. */
const drive = (x0, x1, y = 0, seed = 1) => { const o = [], s = Math.sign(x1 - x0); for (let x = x0, i = 0; s * x <= s * x1; x += 40 * s, i++) o.push(at(x, y + 6 * Math.sin(i * 1.7 + seed))); return o; };
const west = way({ highway: 'secondary' }, [-3000, 0], [0, 0]), east = way({ highway: 'secondary' }, [800, 0], [4000, 0]);
const middle = tags => [west, east, way(tags, [0, 0], [800, 0])];
const why = (ways, mode, pts) => { pts = pts || drive(-2000, 3000); return M.gaps(pts, M.marks(pts, ways, mode)).map(g => g.why); };

assert.deepEqual(why(middle({ highway: 'residential' }), 'car'), []);
assert.deepEqual(why([west, east], 'car'), ['missing']);
assert.deepEqual(why(middle({ highway: 'construction', construction: 'primary' }), 'car'), ['construction']);
assert.deepEqual(why(middle({ highway: 'secondary', access: 'no' }), 'car'), ['closed']);
assert.deepEqual(why(middle({ highway: 'secondary', access: 'no', motor_vehicle: 'yes' }), 'car'), []);
ok('roads missing, under construction or closed on the map are found; roads the map knows are not');

const hard = { oneway: [{ highway: 'primary', oneway: '-1' }, 'car'], private: [{ highway: 'service', access: 'private' }, 'moto'], banned: [{ highway: 'footway' }, 'moto'] };
Object.keys(hard).forEach(k => assert.deepEqual(why(middle(hard[k][0]), hard[k][1]), [k]));
assert.deepEqual(why(middle({ highway: 'motorway', oneway: 'yes' }), 'moto'), ['banned']);
assert.deepEqual(why(middle({ highway: 'primary', oneway: 'yes' }), 'car', drive(3000, -2000)), ['oneway']);
assert.deepEqual(why(middle({ highway: 'construction', construction: 'motorway' }), 'moto'), ['banned']);
assert.deepEqual(why([west, east, way({ route: 'ferry' }, [0, 0], [800, 0])], 'car'), ['ferry']);
assert.deepEqual(why([west, east, way({ railway: 'rail' }, [0, 0], [800, 0])], 'car'), ['rail']);
const jump = drive(-2000, 3000).filter((p, i) => i < 55 || i > 62);
assert.deepEqual(why([west, east], 'car', jump), ['jump']);
assert.equal(M.learn([], { why: 'oneway', pts: [], from: 0, to: 1, m: 200 }, { mode: 'car' }, TP, '2027-01-01', () => 'x'), null);
ok('against one-way, private, footpaths, motorcycles on motorways, ferries, railways and lost GPS are never learned');

(() => {
  const st = {}, ls = { getItem: k => st[k] || null, setItem: (k, v) => { st[k] = v; }, removeItem: k => { delete st[k]; } };
  const pts = drive(-2000, 3000), a = TP.encode(pts), t0 = Date.parse('2027-01-01');
  assert.equal(TP.markFresh(ls, a, 'car', t0), '0-' + (pts.length - 1));
  assert.equal(TP.markFresh(ls, TP.encode(drive(-2000, 3000, 0, 4)), 'car', t0 + 86400000), '', 'same road again, other GPS noise');
  assert.notEqual(TP.markFresh(ls, TP.encode(drive(3000, -2000)), 'car', t0), '', 'the way back is another direction');
  assert.notEqual(TP.markFresh(ls, a, 'moto', t0), '', 'another vehicle');
  const part = M.freshTest(TP.markFresh(ls, TP.encode(drive(-2000, 5000)), 'car', t0)); assert(!part(10) && part(170));
  assert.notEqual(TP.markFresh(ls, a, 'car', t0 + 91 * 86400000), '', 'after 90 days it counts again');
  assert(!/\d{4}-\d\d/.test(TP.markFresh(ls, a, 'bike', t0)));
  TP.clear(ls); assert.deepEqual(st, {}, 'turning sharing off wipes the memory');
})();
ok('a phone counts once per road, direction and vehicle, without an ID');

(() => {
  const c = drive(-40, 840), road = { i: 'r1', m: 'car', l: TP.encode(c), d: 880, w: 'missing' }, from = at(-2000, 0), to = at(3000, 0);
  assert.equal(L.pick([road], 'car', from, to, { duration: 340 }).length, 1);
  assert.equal(L.pick([road], 'moto', from, to, { duration: 1200 }).length, 0, 'only the vehicle it was driven with');
  assert.equal(L.pick([road], 'car', to, from, { duration: 340 }).length, 0, 'not backwards');
  assert.equal(L.pick([road], 'car', from, to, { duration: 200 }).length, 0, 'cannot be faster');
  assert.equal(L.pick([road], 'car', from, to, { duration: 1200, closed: [at(400, 0)] }).length, 0, 'reported closed');
  const step = (code, p) => ({ code, distance: 100, duration: 10, name: 'Jl. A', maneuver: { location: [p.lon, p.lat] } });
  const leg = (a, b) => ({ geometry: { coordinates: [[a.lon, a.lat], [b.lon, b.lat]] }, distance: 2000, duration: 200, toll: { m: 0, stretches: 0 }, steps: [step('depart', a), step('arrive', b)] });
  const p = L.pick([road], 'car', from, to, { duration: 1200 })[0], r = L.join(leg(from, p.a), p, leg(p.b, to), 'car');
  assert.deepEqual(r.steps.map(s => s.code), ['depart', 'cont', 'cont', 'arrive']); assert.equal(r.distance, 4880); assert.equal(r.learned.m, 'car'); assert(r.duration > 520 && r.duration < 530);
  assert.deepEqual(L.join(null, p, null, 'car').steps.map(s => s.code), ['cont', 'arrive']);
  assert.deepEqual(L.read({ getItem: () => '{broken' }), []);
})();
ok('a learned road is joined to normal routes at both ends');

/* the whole run against stand-ins */
(async () => {
  const db = new Map(), root = 'projects/test/databases/(default)/documents/', enc = v => typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { stringValue: v };
  const put = (p, o) => db.set(root + p, Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)])));
  const body = q => new Promise(r => { let s = ''; q.on('data', d => { s += d; }); q.on('end', () => r(s)); });
  let osm = [west, east], mode = 'good', areaHit = false; const asked = [];
  const srv = http.createServer(async (q, s) => {
    const b = await body(q), send = (c, o) => { s.writeHead(c, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
    if (q.url === '/osm') {
      const query = new URLSearchParams(b).get('data'); asked.push(query);
      if (mode === 'busy') return send(429, {});
      if (mode === 'half') return send(200, { elements: [], remark: 'runtime error: Query timed out' });
      return send(200, { elements: /is_in/.test(query) ? (areaHit ? [{ type: 'area', id: 1 }] : []) : osm });
    }
    const path = decodeURIComponent(q.url.split('?')[0]).replace('/' + root.slice(0, -1), '');
    if (path === ':runQuery') return send(200, [...db].filter(([k, f]) => k.startsWith(root + 'trips/') && f.todo && f.todo.booleanValue).map(([k, f]) => ({ document: { name: k, fields: f } })).concat({ readTime: 'x' }));
    if (path === ':commit') { JSON.parse(b).writes.forEach(w => db.set(w.update.name, w.updateMask ? Object.assign({}, db.get(w.update.name), w.update.fields) : w.update.fields)); return send(200, {}); }
    if (path === '/trips' || path === '/roadwork') return send(200, { documents: [...db].filter(([k]) => k.startsWith(root + path.slice(1) + '/')).map(([k, f]) => ({ name: k, fields: f })) });
    const f = db.get(root + path.slice(1)); return f ? send(200, { fields: f }) : send(404, {});
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  Object.assign(process.env, { OVERPASS: base + '/osm', PAUSE_MS: '0', WAIT_MS: '1' });
  const fresh = () => { delete require.cache[require.resolve('./run.js')]; return require('./run.js').main({ sa: { project_id: 'test' }, base }); }; // new process, empty map cache
  const day = k => new Date(Date.now() - k * 86400000).toISOString().slice(0, 10);
  let tn = 0; const trip = (d, o) => { const pts = drive(-2000, 3000, 0, tn); put('trips/t' + (tn++), Object.assign({ line: TP.encode(pts), mode: 'car', km: 5, day: day(d), fresh: '0-' + (pts.length - 1), todo: true }, o)); };
  const roads = () => JSON.parse(db.get(root + 'roads/all').j.stringValue), todo = () => [...db].filter(([k, f]) => f.todo && f.todo.booleanValue).length;

  const old = drive(-2000, 3000, 0, 9); for (let i = 0; i < 6; i++) put('trips/old' + i, { line: TP.encode(old), mode: 'car', km: 5, day: day(i + 1) });
  await fresh(); assert.equal(roads().length, 0); assert.equal(todo(), 0);
  ok('six old trips without phone counting count as one phone: nothing is published');
  trip(1); trip(1, { fresh: '' }); trip(1, { fresh: '' }); await fresh(); assert.equal(roads().length, 0);
  ok('one person driving it again and again does not publish a road');
  mode = 'half'; trip(0); await fresh(); assert.equal(todo(), 1); assert.equal(roads().length, 0); mode = 'busy'; await fresh(); assert.equal(todo(), 1);
  ok('a half or refused answer from the map server is not taken for a missing road; the trip waits');
  mode = 'good'; let s = await fresh(); assert.equal(s.published, 1); assert.equal(roads().length, 1); assert.equal(roads()[0].w, 'missing'); assert(!('n' in roads()[0]) && !('days' in roads()[0]));
  const rev = db.get(root + 'roads/all').rev.integerValue; await fresh(); assert.equal(db.get(root + 'roads/all').rev.integerValue, rev, 'nothing new: not written again');
  ok('the third phone publishes the road by itself');
  const nums = asked.filter(q => /highway/.test(q)).join(' ').match(/-?\d+\.\d{4}/g);
  assert(nums.length > 20 && nums.every(x => /(05|95)$/.test(x)), 'only the edges of 0.01 degree squares');
  ok('the map server is asked for squares, not for the trip');
  const work = [...db.keys()].find(k => /roadwork\/-/.test(k)), stale = () => { const l = JSON.parse(db.get(work).j.stringValue); l.forEach(c => { c.chk = 1; }); put(work.slice(root.length), { j: JSON.stringify(l) }); put('roadwork/state', { checked: 0 }); };
  areaHit = true; stale(); s = await fresh(); assert.equal(s.withdrawn, 1); assert.equal(roads().length, 0); areaHit = false; stale(); await fresh(); assert.equal(roads().length, 1);
  ok('inside a military or private area it is withdrawn');
  const id = roads()[0].i; put('config/roads', { block: [id] }); await fresh(); stale(); await fresh(); assert.equal(roads().length, 0); db.delete(root + 'config/roads'); stale(); await fresh(); assert.equal(roads().length, 1);
  put('config/roads', { off: true }); await fresh(); assert.equal(roads().length, 0); db.delete(root + 'config/roads'); stale(); await fresh(); assert.equal(roads().length, 1);
  ok('the owner can block one road or switch everything off');
  osm = middle({ highway: 'secondary' }); stale(); await fresh(); assert.equal(roads().length, 0);
  ok('once OpenStreetMap has the road, the learned one goes');
  osm = [west, east]; trip(0, { line: 'broken' }); trip(0, { mode: 'boat' }); trip(-400); trip(200); s = await fresh(); assert.equal(s.skipped, 4); assert.equal(todo(), 0);
  ok('broken trips are skipped and do not block the others');
  srv.close(); console.log(n + ' tests passed');
})().catch(e => { console.error(e); process.exit(1); });

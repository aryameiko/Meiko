/* CUMIE Darat core tests: node darat/tests/run-tests.js */
'use strict';
const assert = require('assert');
const G = require('../js/core/geo.js'), FL = require('../../js/core/fleet.js');
let n = 0; function t(name, fn) { fn(); n++; console.log('ok ' + n + ' ' + name); }
t('distance Monas → Bundaran HI ≈ 2.3 km', () => { const d = G.dist({ lat: -6.1754, lon: 106.8272 }, { lat: -6.1950, lon: 106.8230 }); assert(d > 2100 && d < 2400, d); });
t('bearing north = 0', () => assert(Math.abs(G.bearing({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })) < 1e-9));
t('fmtDist', () => { assert.equal(G.fmtDist(234), '230 m'); assert.equal(G.fmtDist(1850), '1,9 km'); assert.equal(G.fmtDist(25400), '25 km'); });
t('fmtDur', () => { assert.equal(G.fmtDur(420), '7 mnt'); assert.equal(G.fmtDur(3900), '1 j 5 mnt'); });
t('stepText', () => {
  assert.equal(G.stepText({ name: 'Jalan Sudirman', maneuver: { type: 'turn', modifier: 'left' } }), 'Belok kiri ke Jalan Sudirman');
  assert.equal(G.stepText({ name: '', maneuver: { type: 'roundabout', exit: 2 } }), 'Masuk bundaran dan ambil keluar kedua');
  assert.equal(G.stepText({ maneuver: { type: 'arrive' } }), 'Tiba di tujuan');
});
t('routeUrl uses car network for motor', () => assert(/routed-car\/route\/v1\/driving\/106\.800000,-6\.200000;106\.900000,-6\.100000\?/.test(G.routeUrl('https://x', 'moto', { lat: -6.2, lon: 106.8 }, { lat: -6.1, lon: 106.9 }))));
t('distToLine', () => { const d = G.distToLine({ lat: 0.001, lon: 0.5 }, [[0, 0], [1, 0]]); assert(Math.abs(d - 110.5) < 2, d); });
t('CUMIE network: a land user with a sea-animal avatar and a vessel user both pass the shared sanitizer', () => {
  const p = FL.sanitize({ k: 'live', name: 'A\u0000b', v: { type: 'animal', e: '🦑', h: '#112233' }, pos: { lat: -6.2, lon: 106.8, sog: 16.2, cog: 90 }, evil: 1 });
  assert.equal(p.name, 'A b'); assert.deepEqual(p.vessel, { type: 'animal', e: '🦑', h: '#112233' }); assert.equal(p.pos.sog, 16.2); assert(!('evil' in p));
  assert.equal(FL.sanitize({ k: 'live', pos: { lat: 999, lon: 0 } }).pos, undefined);
  assert.equal(FL.sanitize({ k: 'live', v: { type: 'animal', e: '💣', h: '#112233' } }).vessel, null);
  assert.equal(FL.sanitize({ k: 'live', v: { type: 'cargo', h: 'red;x' } }).vessel.h, null);
});
t('toll metres + estimate', () => {
  const tm = G.tollMetres([{ distance: 5000, intersections: [{ classes: ['toll'] }, { classes: ['toll'] }] }, { distance: 2000, intersections: [{}] }, { distance: 3000, intersections: [{ classes: ['toll'] }] }]);
  assert.deepEqual(tm, { m: 8000, stretches: 2 }); assert.equal(G.tollCost(tm), 20000); assert.equal(G.tollCost(tm, 4), 40000);
  assert.equal(G.tollCost({ m: 0, stretches: 0 }), 0); assert.equal(G.rupiah(1234500), 'Rp 1.234.500');
});
t('motor/car exclude toll url', () => assert(/&exclude=toll$/.test(G.routeUrl('https://x', 'moto', { lat: 0, lon: 0 }, { lat: 1, lon: 1 }, { noToll: true }))));
t('Valhalla motorcycle request avoids tolls, motorways and ferries', () => {
  const u = decodeURIComponent(G.valhallaUrl('https://v', 'moto', { lat: -6.1, lon: 106.8 }, { lat: -6.2, lon: 106.9 }));
  assert(/"costing":"motorcycle"/.test(u) && /"use_tolls":0/.test(u) && /"use_highways":0/.test(u) && /"use_ferry":0/.test(u));
  assert(/"costing":"bicycle".*"use_ferry":0/.test(decodeURIComponent(G.valhallaUrl('https://v', 'bike', { lat: 0, lon: 0 }, { lat: 1, lon: 1 }))));
});
t('fromValhalla: shape, toll, ferry, Indonesian text', () => {
  const r = G.fromValhalla({ trip: { status: 0, summary: { length: 3, time: 600, has_toll: true, has_ferry: false }, legs: [{ shape: '_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI', maneuvers: [
    { type: 1, street_names: ['Jl. A'], length: 1, time: 100, begin_shape_index: 0 }, { type: 10, street_names: ['Tol B'], length: 1.5, time: 300, begin_shape_index: 1, toll: true },
    { type: 28, street_names: ['Merak–Bakauheni'], length: 0.5, time: 200, begin_shape_index: 2, travel_type: 'ferry' }, { type: 4, length: 0, time: 0, begin_shape_index: 2 }] }] } });
  assert.deepEqual(r.geometry.coordinates[0], [-120.2, 38.5]); assert.equal(r.distance, 3000); assert.deepEqual(r.toll, { m: 1500, stretches: 1 }); assert(r.hasFerry);
  assert.equal(r.steps[1].text, 'Belok kanan ke Tol B'); assert.deepEqual(r.steps[1].maneuver.location, [-120.95, 40.7]); assert.equal(r.steps[3].text, 'Tiba di tujuan');
  assert.equal(G.stepText(r.steps[2]), '⛴️ Naik kapal ferry (Merak–Bakauheni)');
  assert.equal(G.fromValhalla({ trip: { status: 442 } }), null);
});
const D = require('../js/core/drive.js');
t('speed message above 100 km/h, once per minute, re-armed below 95', () => {
  const m = D.create({ speedLimit: 100 }); let t0 = 0;
  assert.equal(m.update({ spd: 90, t: t0 }).length, 0);
  assert.equal(m.update({ spd: 105, t: t0 += 1000 })[0].type, 'speed');
  assert.equal(m.update({ spd: 108, t: t0 += 1000 }).length, 0);
  assert.equal(m.update({ spd: 108, t: t0 += 61000 })[0].spd, 108);
  m.update({ spd: 90, t: t0 += 1000 }); assert.equal(m.update({ spd: 101, t: t0 += 1000 })[0].type, 'speed');
  assert.equal(D.create({ speedLimit: 0 }).update({ spd: 150, t: 0 }).length, 0);
});
t('rest message after 3 h of driving; short stops do not reset, 15 min stop does', () => {
  const m = D.create({ restAfterMin: 180 }); const min = 60000; let ev = [];
  for (let i = 0; i <= 179; i++) ev = ev.concat(m.update({ spd: i === 90 ? 0 : 60, t: i * min }));
  assert.equal(ev.filter(e => e.type === 'rest').length, 0);
  const r = m.update({ spd: 60, t: 181 * min }); assert.equal(r[0].type, 'rest'); assert(r[0].min >= 180);
  assert.equal(m.update({ spd: 60, t: 190 * min }).length, 0);
  assert.equal(m.update({ spd: 60, t: 212 * min })[0].type, 'rest');
  m.update({ spd: 0, t: 213 * min }); assert.equal(m.update({ spd: 0, t: 229 * min })[0].type, 'rested');
  assert.equal(m.drivingMin(230 * min), 0);
});
t('speedFrom + fmtHM', () => { assert.equal(D.speedFrom({ t: 0 }, { t: 2000 }, 50), 90); assert.equal(D.speedFrom({ t: 0 }, { t: 500 }, 50), null); assert.equal(D.fmtHM(185), '3 jam 5 menit'); assert.equal(D.fmtHM(40), '40 menit'); });
/* 2.8.0: voice, congestion estimate, recent places */
const V = require('../js/core/voice.js'), TR = require('../js/core/traffic.js'), RC = require('../js/core/recent.js');
t('voice: spoken text and distances', () => {
  assert.equal(V.spoken('⛴️ Naik kapal ferry'), 'Naik kapal ferry');
  assert.equal(V.spoken('Belok kiri ke Jl. Sudirman'), 'Belok kiri ke Jalan Sudirman');
  assert.equal(V.distWords(320), '300 meter'); assert.equal(V.distWords(140), '150 meter'); assert.equal(V.distWords(1480), '1,5 kilometer'); assert.equal(V.distWords(23400), '23 kilometer');
});
t('voice: early notice once, then the turn, by speed', () => {
  const st = {}, step = { text: 'Belok kiri ke Jl. Mawar', distance: 400 };
  assert.equal(V.next(st, 3, 900, 30, step), null);                               // too far in town
  assert.equal(V.next(st, 3, 290, 30, step), 'Dalam 300 meter, belok kiri ke Jalan Mawar');
  assert.equal(V.next(st, 3, 250, 30, step), null);                               // not twice
  assert.equal(V.next(st, 3, 45, 30, step, { text: 'Belok kanan', distance: 80 }), 'Belok kiri ke Jalan Mawar, lalu belok kanan');
  assert.equal(V.next(st, 3, 30, 30, step), null);
  const s2 = {};
  assert.equal(V.next(s2, 1, 1450, 90, { text: 'Keluar di kiri' }), 'Dalam 1,5 kilometer, keluar di kiri'); // toll speed: 1,5 km ahead
  assert.equal(V.next({}, 1, 8000, 90, { text: 'Keluar di kiri' }), 'Ikuti jalan ini sejauh 8 kilometer');
});
// A straight 2 km road going north, two steps: 1 km "town main road" at 36 km/h, 1 km slow lane at 18 km/h.
const line = []; for (let i = 0; i <= 20; i++) line.push([106.8, -6.2 + i * 0.0009]);
const R = { geometry: { coordinates: line }, steps: [{ distance: 1000, duration: 100 }, { distance: 1000, duration: 200 }, { distance: 0, duration: 0 }] };
t('traffic: nothing outside rush hour with nobody around', () => {
  const e = TR.estimate(R, { probes: [], rush: false }); assert.equal(e.jamM, 0); assert.equal(TR.features(R, e).features.length, 0);
});
t('traffic: rush hour colours town main roads only (not the slow lane)', () => {
  const e = TR.estimate(R, { probes: [], rush: true });
  assert(e.jamM > 900 && e.jamM < 1100, e.jamM); assert(e.extraSec > 20, e.extraSec);
  const f = TR.features(R, e).features; assert.equal(f.length, 1); assert.equal(f[0].properties.lvl, 1);
  assert(TR.isRush(new Date(2026, 11, 10, 7, 30)) && !TR.isRush(new Date(2026, 11, 10, 12, 0)) && !TR.isRush(new Date(2026, 11, 13, 7, 30)));
});
t('traffic: a slow CUMIE user going the same way makes it red; the other direction and parked users do not count', () => {
  const at = { lat: -6.2 + 5 * 0.0009, lon: 106.8 };
  const red = TR.estimate(R, { probes: [Object.assign({ spd: 6, hdg: 0 }, at)], rush: false });
  assert(red.bins.indexOf(2) >= 0 && red.sources.crowd === 1);
  assert.equal(TR.estimate(R, { probes: [Object.assign({ spd: 6, hdg: 180 }, at)], rush: false }).jamM, 0);
  assert.equal(TR.estimate(R, { probes: [Object.assign({ spd: 6, hdg: 0, ns: 23 }, at)], rush: false }).jamM, 0);
  assert.equal(TR.estimate(R, { probes: [Object.assign({ spd: 0 }, at)], rush: false }).jamM, 0);
  assert(TR.estimate(R, { probes: [Object.assign({ spd: 0, ns: 22 }, at)], rush: false }).bins.indexOf(2) >= 0);
  assert(TR.estimate(R, { probes: [Object.assign({ spd: 15, hdg: 0 }, at)], rush: false }).bins.indexOf(1) >= 0);
  assert.equal(TR.estimate(R, { probes: [{ lat: -6.2, lon: 106.81, spd: 5 }], rush: false }).jamM, 0); // 1 km away
});
t('traffic: someone moving freely clears the rush-hour orange around them', () => {
  const at = { lat: -6.2 + 5 * 0.0009, lon: 106.8, spd: 40, hdg: 0 };
  const e = TR.estimate(R, { probes: [at], rush: true }), all = TR.estimate(R, { probes: [], rush: true });
  assert(e.jamM < all.jamM - 400, e.jamM + ' vs ' + all.jamM);
});
t('recent places: newest first, no duplicates, max 12, match, remove', () => {
  let l = [];
  l = RC.add(l, { name: 'Monas', addr: 'Jakarta', lat: -6.1754, lon: 106.8272 }, 1);
  l = RC.add(l, { name: 'Masjid Istiqlal', addr: 'Jakarta Pusat', lat: -6.17, lon: 106.83 }, 2);
  l = RC.add(l, { name: 'Monas', addr: 'Jakarta', lat: -6.17541, lon: 106.82721 }, 3);
  assert.deepEqual(l.map(x => x.name), ['Monas', 'Masjid Istiqlal']);
  assert.equal(RC.add(l, { name: '', lat: 0, lon: 0 }).length, 2);
  for (let i = 0; i < 20; i++) l = RC.add(l, { name: 'P' + i, lat: i, lon: i });
  assert.equal(l.length, 12);
  l = RC.add(l, { name: 'Masjid Istiqlal', addr: 'Jakarta Pusat', lat: -6.17, lon: 106.83 });
  assert.equal(RC.match(l, 'istiq')[0].x.name, 'Masjid Istiqlal'); assert.equal(RC.match(l, 'masjid pusat').length, 1); assert.equal(RC.match(l, 'zzz').length, 0);
  assert.equal(RC.remove(l, 0)[0].name, 'P19');
  assert.deepEqual(RC.clean('x'), []); assert.equal(RC.clean([{ name: 'A', lat: 1, lon: 1 }, { name: 'bad' }]).length, 1);
});
console.log(n + ' tests passed');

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
t('speed message above 100 km/h: ends when slowing down, no nagging, re-armed below 95', () => {
  const m = D.create({ speedLimit: 100 }); let t0 = 0;
  assert.equal(m.update({ spd: 90, t: t0 }).length, 0);
  assert.equal(m.update({ spd: 105, t: t0 += 1000 })[0].type, 'speed');
  assert.equal(m.update({ spd: 108, t: t0 += 1000 }).length, 0);
  assert.equal(m.update({ spd: 108, t: t0 += 61000 }).length, 0, 'not again every minute');
  assert.equal(m.update({ spd: 108, t: t0 += 240000 })[0].spd, 108, 'again after 5 minutes above the limit');
  assert.deepEqual(m.update({ spd: 99, t: t0 += 1000 }), [{ type: 'speedok' }]);
  assert.equal(m.update({ spd: 98, t: t0 += 1000 }).length, 0, 'speedok only once');
  assert.equal(m.update({ spd: 101, t: t0 += 120000 }).length, 0, 'hovering around the limit does not warn again');
  assert.equal(m.update({ spd: 75, t: t0 += 1000 })[0].type, 'speedok');
  assert.equal(m.update({ spd: 101, t: t0 += 1000 })[0].type, 'speed', 'really slowed down, then too fast again');
  m.update({ spd: 75, t: t0 += 1000 });
  assert.equal(m.update({ spd: 101, t: t0 += 1000 }).length, 0, 'at least a minute between two warnings');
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
/* 2.9.0: voice in 7 languages, road reports */
const LG = require('../js/core/lang.js'), RPT = require('../js/core/reports.js');
t('step texts in all 7 languages from the step code', () => {
  const st = { code: 'left', name: 'Jalan Mawar', text: 'Belok kiri ke Jalan Mawar' };
  assert.equal(LG.stepText('id', st), 'Belok kiri ke Jalan Mawar');
  assert.equal(LG.stepText('en', st), 'Turn left onto Jalan Mawar');
  assert.equal(LG.stepText('ms', st), 'Belok kiri ke Jalan Mawar');
  assert.equal(LG.stepText('tl', st), 'Kumaliwa papunta sa Jalan Mawar');
  assert.equal(LG.stepText('vi', st), 'Rẽ trái vào Jalan Mawar');
  assert.equal(LG.stepText('th', st), 'เลี้ยวซ้าย เข้าสู่ Jalan Mawar');
  assert.equal(LG.stepText('zh', st), '左转进入Jalan Mawar');
  assert.equal(LG.stepText('en', { code: 'roundabout', exit: 2 }), 'At the roundabout, take the second exit');
  assert.equal(LG.stepText('en', { code: 'roundabout' }), 'Enter the roundabout');
  assert.equal(LG.stepText('xx', st), 'Belok kiri ke Jalan Mawar');
  LG.LANGS.forEach(l => ['start', 'follow2', 'reroute', 'arrived', 'voiceOn', 'rptAhead', 'rptThanks', 'rptStill', 'closedReroute', 'inD', 'then', 'follow'].forEach(k => assert(LG.phrase(l, k).length > 1, l + ' ' + k)));
  LG.LANGS.forEach(l => LG.REPORT_TYPES.forEach(ty => assert(LG.reportName(l, ty) !== ty, l + ' ' + ty)));
  assert.equal(LG.distWords(1480, 'zh'), '1.5公里'); assert.equal(LG.distWords(320, 'en'), '300 metres');
  assert.equal(LG.osrmCode({ maneuver: { type: 'turn', modifier: 'slight left' } }), 'slightL'); assert.equal(LG.osrmCode({ maneuver: { type: 'off ramp', modifier: 'right' } }), 'exitR');
});
t('voice phrases follow the app language', () => {
  const step = { code: 'right', name: 'Jl. A', text: 'Belok kanan ke Jl. A' };
  assert.equal(V.next({}, 1, 290, 30, step, null, 'en'), 'In 300 metres, turn right onto Jalan A');
  assert.equal(V.next({}, 1, 290, 30, step, null, 'zh'), '300米后，右转进入Jalan A');
  assert.equal(V.next({}, 1, 30, 30, step, { code: 'left', distance: 90 }, 'vi'), 'Rẽ phải vào Jalan A, sau đó rẽ trái');
  assert.equal(V.next({}, 1, 290, 30, step), 'Dalam 300 meter, belok kanan ke Jalan A');
});
t('Valhalla steps carry a language-free code and the roundabout exit', () => {
  const r = G.fromValhalla({ trip: { status: 0, summary: { length: 1, time: 60 }, legs: [{ shape: '_izlhA~rlgdF_{geC~ywl@', maneuvers: [{ type: 26, roundabout_exit_count: 3, street_names: ['X'], length: 1, time: 60, begin_shape_index: 0 }, { type: 4, length: 0, time: 0, begin_shape_index: 1 }] }] } });
  assert.equal(r.steps[0].code, 'roundabout'); assert.equal(r.steps[0].exit, 3); assert.equal(r.steps[1].code, 'arrive');
  const u = decodeURIComponent(G.valhallaUrl('https://v', 'car', { lat: 0, lon: 0 }, { lat: 1, lon: 1 }, { avoid: [{ lat: 0.5, lon: 0.5 }] }));
  assert(/"exclude_locations":\[\{"lat":0.5,"lon":0.5\}\]/.test(u), u);
});
t('road reports: same type nearby merges, votes, expiry, reporter can remove, per-sender cap', () => {
  const S = RPT.create(), H = 3600e3, t0 = 1e12;
  const a = S.add({ id: 'a'.repeat(16), t: 'accident', lat: -6.2, lon: 106.8, from: 'A', name: 'Ani', at: t0 }, t0);
  assert(a); assert.equal(S.active(t0).length, 1);
  S.add({ id: 'b'.repeat(16), t: 'accident', lat: -6.2005, lon: 106.8, from: 'B', at: t0 + 1000 }, t0 + 1000); // 55 m away: same accident
  assert.equal(S.active(t0 + 1000).length, 1); assert.equal(S.confirms(a), 2);
  assert.equal(S.expiresAt(a), t0 + 1000 + 2 * H, 'expires 2 h after the last confirmation');
  S.vote({ id: 'a'.repeat(16), v: 1, from: 'C', at: t0 + 1.5 * H });
  assert.equal(S.active(t0 + 2.5 * H).length, 1, '"masih ada" extends it');
  S.vote({ id: 'a'.repeat(16), v: -1, from: 'D', at: t0 + 1.6 * H }); assert.equal(S.active(t0 + 1.7 * H).length, 1, 'one "gone" is not enough');
  S.vote({ id: 'a'.repeat(16), v: -1, from: 'E', at: t0 + 1.6 * H }); assert.equal(S.active(t0 + 1.7 * H).length, 0, 'two "gone" after the last yes removes it');
  const S2 = RPT.create();
  S2.vote({ id: 'c'.repeat(16), v: -1, from: 'A', at: t0 + 5 }); // vote before the report
  S2.add({ id: 'c'.repeat(16), t: 'police', lat: 0, lon: 0, from: 'A', at: t0 }, t0);
  assert.equal(S2.active(t0 + 10).length, 0, 'the reporter said it is gone');
  const S3 = RPT.create();
  for (let i = 0; i < 7; i++) S3.add({ id: ('0' + i).repeat(8), t: 'hazard', lat: i, lon: 0, from: 'Z', at: t0 + i }, t0 + i);
  assert.equal(S3.active(t0 + 10).length, 5);
  assert.equal(S3.add({ id: 'zz', t: 'hazard', lat: 0, lon: 0, from: 'Z', at: t0 }), null); assert.equal(S3.add({ id: 'f'.repeat(16), t: 'bomb', lat: 0, lon: 0, from: 'Z', at: t0 }), null);
  assert.equal(S3.add({ id: 'e'.repeat(16), t: 'police', lat: 0, lon: 0, from: 'Z', at: t0 - 2 * H }, t0), null, 'already expired');
  assert(/^[0-9a-f]{16}$/.test(RPT.newId()));
  const S4 = RPT.create(); // a flood of votes for unknown reports stays bounded
  for (let i = 0; i < 2000; i++) S4.vote({ id: i.toString(16).padStart(16, '0'), v: -1, from: 'X' + i, at: t0 });
  for (let i = 0; i < 50; i++) S4.vote({ id: 'd'.repeat(16), v: -1, from: 'Y' + i, at: t0 });
  S4.add({ id: 'd'.repeat(16), t: 'hazard', lat: 0, lon: 0, from: 'Q', at: t0 }, t0);
  assert.equal(S4.active(t0 + 1).length, 0, 'buffered votes still apply');
  const S5 = RPT.create(); // expired reports are forgotten, not kept in memory all day
  for (let i = 0; i < 20; i++) S5.add({ id: (i + 100).toString(16).padStart(16, '0'), t: 'police', lat: i, lon: 0, from: 'P' + i, at: t0 }, t0);
  assert.equal(S5.active(t0 + 10).length, 20); assert.equal(S5.active(t0 + 1.5 * H).length, 0);
  assert.equal(S5.get((100).toString(16).padStart(16, '0')), null, 'pruned');
});
t('road reports on the route add delay and colour; other direction ignored', () => {
  const at = { lat: -6.2 + 10 * 0.0009, lon: 106.8 }, ty = RPT.TYPES.accident;
  const e = TR.estimate(R, { probes: [], reports: [Object.assign({ hdg: 0, lvl: ty.lvl, back: ty.back, ahead: ty.ahead, add: ty.add }, at)], rush: false });
  assert(e.bins.indexOf(2) >= 0 && e.sources.reports === 1 && e.extraSec >= 300, e.extraSec);
  assert.equal(TR.estimate(R, { reports: [Object.assign({ hdg: 180, lvl: 2, back: 500, add: 5 }, at)], rush: false }).extraSec, 0);
  assert.equal(TR.estimate(R, { reports: [Object.assign({ lvl: 2, back: 500, add: 5 }, at)], rush: false, fromS: 1500 }).extraSec, 0, 'already passed');
  const on = RPT.onRoute([Object.assign({ id: 'x', t: 'closed' }, at), { id: 'y', t: 'police', lat: -6.19, lon: 106.81 }], p => TR.project(p, R.geometry.coordinates, TR.cumulative(R.geometry.coordinates)));
  assert.deepEqual(on.map(o => o.r.id), ['x']);
});
t('CUMIE network: road reports and votes pass the sanitizer, junk does not', () => {
  const r = FL.sanitize({ k: 'rpt', id: 'ab'.repeat(8), t: 'flood', lat: -6.2, lon: 106.8, hdg: 90, name: 'Budi', text: 'x', evil: 1 });
  assert.deepEqual(r, { k: 'rpt', id: 'ab'.repeat(8), t: 'flood', lat: -6.2, lon: 106.8, hdg: 90, name: 'Budi' });
  assert.equal(FL.sanitize({ k: 'rpt', id: 'ab'.repeat(8), t: 'party', lat: 0, lon: 0 }), null);
  assert.equal(FL.sanitize({ k: 'rpt', id: 'xyz', t: 'flood', lat: 0, lon: 0 }), null);
  assert.equal(FL.sanitize({ k: 'rpt', id: 'ab'.repeat(8), t: 'flood', lat: 99, lon: 0 }), null);
  assert.deepEqual(FL.sanitize({ k: 'rvote', id: 'ab'.repeat(8), v: -1 }), { k: 'rvote', id: 'ab'.repeat(8), v: -1 });
  assert.equal(FL.sanitize({ k: 'rvote', id: 'ab'.repeat(8), v: 5 }), null);
});
t('Darat screens follow the app language (uilang)', () => {
  const UI = require('../js/core/uilang.js'), DICT = require('../js/core/uilang-dict.js'), fs = require('fs'), path = require('path');
  UI.setLang('id'); assert.equal(UI.t('Rute ke {x}', { x: 'Bali' }), 'Rute ke Bali');
  UI.setLang('en'); assert.equal(UI.t('Rute ke {x}', { x: 'Bali' }), 'Route to Bali');
  assert.equal(UI.text('Tidak ditemukan.'), 'Nothing found.');
  assert.equal(UI.html('<li class="hd"><span>Terakhir dicari</span><button aria-label="Hapus dari riwayat">Hapus riwayat</button></li>'), '<li class="hd"><span>Recent searches</span><button aria-label="Remove from history">Clear history</button></li>');
  assert.equal(UI.html('<b translate="no">Rumah</b> <span>Rumah</span>'), '<b translate="no">Rumah</b> <span>Home</span>', 'names marked translate=no stay');
  assert.equal(UI.text('Teks yang tidak dikenal'), 'Teks yang tidak dikenal');
  UI.setLang('zh'); assert.equal(UI.t('{n} mnt', { n: 5 }), '5 分钟');
  UI.setLang('xx'); assert.equal(UI.lang(), 'id');
  // every t('…') key in the Darat app and every report / mode label has all 6 translations with the same {placeholders}
  const src = ['app', 'road', 'ikuti'].map(f => fs.readFileSync(path.join(__dirname, '../js/' + f + '.js'), 'utf8')).join('\n'), keys = new Set();
  src.replace(/\bt\('((?:[^'\\]|\\.)*)'/g, (m, k) => keys.add(k.replace(/\\'/g, "'")));
  const AL = require('../js/core/along.js'), SO = require('../js/core/sos.js'); Object.values(AL.CATS).concat(Object.values(SO.KINDS), SO.numbers('ID')).forEach(c => keys.add(c.label));
  Object.keys(RPT.TYPES).forEach(k => keys.add(RPT.TYPES[k].label)); Object.keys(G.MODES).forEach(k => keys.add(G.MODES[k].label));
  const miss = [...keys].filter(k => /[a-z]/.test(k) && !k.startsWith('[') && !(DICT[k] && DICT[k].length === 6 && DICT[k].every(Boolean)));
  assert.deepEqual(miss, []); assert.equal(DICT.SPBU.length, 6);
  Object.keys(DICT).forEach(k => DICT[k].forEach(v => assert.deepEqual((v.match(/\{\w+\}/g) || []).sort(), (k.match(/\{\w+\}/g) || []).sort(), k)));
});
t('land + sea trips: when to offer, port choice, combined route', () => {
  const M = require('../js/core/multimodal.js'), P = require('../../js/data/ports-data.js'), DT = require('../../js/data/distance-tables.js'), SD = require('../../js/core/seadist.js');
  const ports = P.all(), by = {}; ports.forEach(p => { by[p.id] = p; });
  const sea = SD.create(DT, (a, b) => by[a] && by[b] ? M.dist(by[a], by[b]) / 1852 : null);
  const nm = (a, b) => { const v = sea.best(a, b); return v != null ? v : (sea.route(a, b) || {}).nm; };
  const blitar = { lat: -8.098, lon: 112.168 }, sorong = { lat: -0.95, lon: 131.3 }, malang = { lat: -7.98, lon: 112.63 };
  assert.equal(M.worth(blitar, malang, null), false, 'short trips never');
  assert.equal(M.worth(blitar, sorong, null), true, 'no road');
  assert.equal(M.worth(blitar, sorong, { distance: 2.0 * M.dist(blitar, sorong), steps: [] }), false, 'a normal road');
  assert.equal(M.worth(blitar, sorong, { distance: 3e6, steps: [{ ferry: true, distance: 200000 }] }), true, 'long ferry');
  const c = M.candidates(blitar, sorong, ports, nm);
  assert(c.length >= 2 && c[0].b.id === 'id-sorong', JSON.stringify(c.map(x => x.a.id + '>' + x.b.id)));
  assert(c.some(x => x.a.id === 'id-tperak'), 'Surabaya is a candidate');
  assert(c.every(x => x.a.id !== 'tl-dili' && x.b.id !== 'tl-dili'));
  const arc = M.arc(by['id-tperak'], by['id-sorong']); assert.equal(arc.length, 49); assert.deepEqual(arc[0].map(v => +v.toFixed(3)), [112.733, -7.2]);
  const leg = (a, b) => ({ geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] }, distance: 1000, duration: 600, toll: { m: 0, stretches: 0 },
    steps: [{ code: 'depart', distance: 1000, maneuver: { location: [a.lon, a.lat] } }, { code: 'arrive', distance: 0, maneuver: { location: [b.lon, b.lat] } }] });
  const pick = c.find(x => x.a.id === 'id-tperak');
  const m = M.combine(leg(blitar, pick.a), leg(pick.b, sorong), pick);
  assert(m.multi && m.legs.length === 2 && m.sea.coordinates.length === 49);
  assert.deepEqual(m.steps.map(x => x.code), ['depart', 'ship', 'depart', 'arrive']);
  assert(Math.abs(m.distance - (2000 + pick.nm * 1852)) < 1 && Math.abs(m.seaSec - pick.nm / M.SHIP_KN * 3600) < 1);
  assert.equal(LG.stepText('en', m.steps[1]), '⛴️ Take a ship: Tanjung Perak → Sorong');
});
t('CUMIE Darat asks for the same Privacy/Terms version as the start page', () => {
  const fs = require('fs'), path = require('path');
  const a = /LEGAL_VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, '../js/account.js'), 'utf8'));
  const b = /var VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, '../../js/modules/legal.js'), 'utf8'));
  assert(a && b); assert.equal(a[1], b[1]);
});
t('2.13.0 route choices: alternates asked, parsed, same roads dropped, named by a road', () => {
  const u = JSON.parse(decodeURIComponent(G.valhallaUrl('https://v', 'car', { lat: 0, lon: 0 }, { lat: 1, lon: 1 }, { alts: 2 }).split('json=')[1]));
  assert.equal(u.alternates, 2);
  assert(!('alternates' in JSON.parse(decodeURIComponent(G.valhallaUrl('https://v', 'car', { lat: 0, lon: 0 }, { lat: 1, lon: 1 }).split('json=')[1]))));
  assert(/alternatives=true/.test(G.routeUrl('https://x', 'car', { lat: 0, lon: 0 }, { lat: 1, lon: 1 }, { alts: true })));
  const trip = { status: 0, summary: { length: 3, time: 600 }, legs: [{ shape: '_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI', maneuvers: [{ type: 1, length: 3, time: 600, begin_shape_index: 0 }] }] };
  const all = G.fromValhallaAll({ trip, alternates: [{ trip }, { trip: { status: 1 } }] });
  assert.equal(all.length, 2); assert(all[1].alt && !all[0].alt);
  const line = (pts, d, names) => ({ geometry: { type: 'LineString', coordinates: pts }, distance: d, steps: names.map(([n, m]) => ({ name: n, distance: m })) });
  const A = line([[106.80, -6.20], [106.81, -6.20], [106.82, -6.20]], 2210, [['Jl. Sudirman', 2210]]);
  const A2 = line([[106.80, -6.2001], [106.82, -6.2001]], 2215, [['Jl. Sudirman', 2215]]);
  const B = line([[106.80, -6.20], [106.81, -6.21], [106.82, -6.20]], 2400, [['Jl. Sudirman', 400], ['Jl. Gatot Subroto', 1600], ['Jl. Kecil', 400]]);
  assert(G.sameRoute(A, A2) && G.sameRoute(A2, A), 'same road, 11 m apart');
  assert(!G.sameRoute(A, B), 'different road');
  assert.equal(G.viaName(B, [A, B]), 'Jl. Gatot Subroto'); assert.equal(G.viaName(A2, [A, A2]), '');
});
t('2.13.0 congestion is not drawn on the road already driven', () => {
  const TR = require('../js/core/traffic.js');
  const coords = [[106.80, -6.20], [106.82, -6.20]], cum = TR.cumulative(coords), total = cum[1];
  const est = { bins: Array(Math.ceil(total / TR.BIN)).fill(2), cum, total };
  const all = TR.features({ geometry: { coordinates: coords } }, est), part = TR.features({ geometry: { coordinates: coords } }, est, total * 0.75);
  assert.equal(all.features.length, 1); assert.equal(part.features.length, 1);
  assert(part.features[0].geometry.coordinates[0][0] > 106.814, part.features[0].geometry.coordinates[0]);
  assert.equal(TR.features({ geometry: { coordinates: coords } }, est, total + 10).features.length, 0);
});
t('2.13.0 trips: 40 m points, 300 m cut at both ends, short trips dropped, queue capped', () => {
  const TP = require('../js/core/trips.js');
  const rec = TP.recorder();
  for (let i = 0; i <= 300; i++) rec.add({ lat: -6.2, lon: 106.8 + i * 0.0001, acc: 10 }); // ~11 m steps, 3.3 km
  rec.add({ lat: 0, lon: 0, acc: 500 }); // poor accuracy ignored
  const pts = rec.points(); assert(pts.length > 70 && pts.length < 95, pts.length);
  const trip = TP.finish(pts, 'moto', new Date(2026, 11, 18, 7, 30));
  assert.equal(trip.mode, 'moto'); assert.equal(trip.day, '2026-12-18'); assert(Math.abs(trip.km - 2.7) < 0.15, trip.km);
  assert(!/\d{2}:\d{2}/.test(JSON.stringify(trip)) && !('name' in trip) && !('id' in trip), 'no identity, no clock time');
  const G2 = require('../js/core/geo.js'); // decode with the 5-digit polyline: first point is 300 m from the real start
  let i = 0, lat = 0, lon = 0, first = null; const str = trip.line;
  const rd = () => { let r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return (r & 1) ? ~(r >> 1) : (r >> 1); };
  lat += rd(); lon += rd(); first = { lat: lat / 1e5, lon: lon / 1e5 };
  const d0 = G2.dist(first, { lat: -6.2, lon: 106.8 }); assert(d0 > 280 && d0 < 320, d0);
  assert.equal(TP.finish(pts.slice(0, 20), 'car'), null, 'under 1 km after the cut');
  const mem = { s: {}, getItem(k) { return this.s[k] || null; }, setItem(k, v) { this.s[k] = v; }, removeItem(k) { delete this.s[k]; } };
  for (let k = 0; k < 25; k++) TP.enqueue(mem, Object.assign({}, trip, { at: Date.now() }));
  assert.equal(TP.readQ(mem).length, 20);
  TP.enqueue(mem, Object.assign({}, trip, { at: Date.now() - 40 * 86400000 })); // a stale one in the list is dropped on the next add
  TP.enqueue(mem, Object.assign({}, trip, { at: Date.now() }));
  assert(TP.readQ(mem).every(x => x.at > Date.now() - 31 * 86400000));
  TP.clear(mem); assert.equal(TP.readQ(mem).length, 0);
});
t('2.14.0 progress along the route: there and back over the same road stays on the way out, then follows the way back', () => {
  const TR = require('../js/core/traffic.js'), c = [];
  for (let i = 0; i <= 50; i++) c.push([106.8, -6.2 + i * 0.00018]); // ~20 m steps, 1 km north ...
  for (let i = 49; i >= 0; i--) c.push([106.8, -6.2 + i * 0.00018]); // ... and back
  const cum = TR.cumulative(c), at = i => ({ lat: -6.2 + i * 0.00018, lon: 106.80003 });
  let from = 0; for (let i = 0; i <= 50; i += 5) { const s = TR.progress(at(i), c, cum, from); assert(Math.abs(s - cum[i]) < 5, i + ' ' + s); from = Math.max(from, s); }
  for (let i = 40; i >= 0; i -= 5) { const s = TR.progress(at(i), c, cum, from); assert(Math.abs(s - cum[100 - i]) < 5, 'back ' + i + ' ' + s); from = Math.max(from, s); }
  assert.equal(TR.progress({ lat: -6.195, lon: 106.81 }, c, cum, 0), null, 'far from the road');
});
/* 2.16.0 on the road. A straight road to the north from -6.2, 20 m steps, 60 km */
const road = []; for (let i = 0; i <= 3000; i++) road.push([106.8, -6.2 + i * 20 / 110540]);
const rcum = TR.cumulative(road), posAt = (m, off) => ({ lat: -6.2 + m / 110540, lon: 106.8 + (off || 0) / 110660 });
t('2.16.0 along the route: only places ahead and near the road, spread, without duplicates', () => {
  const AL = require('../js/core/along.js');
  const el = (id, m, off, name) => Object.assign({ type: 'node', id, tags: { name, opening_hours: '24/7' } }, posAt(m, off));
  const places = AL.parse({ elements: [el(1, 5000, 100, 'A'), el(1, 5000, 100, 'A'), el(2, 5050, 100, 'A'), el(3, 900, 50, 'behind'), el(4, 9000, 900, 'far'), { type: 'way', id: 9, center: posAt(12000, -200), tags: { brand: 'Pertamina\u202e' } }, { type: 'node', id: 10, tags: {} }] });
  const got = AL.pick(places, road, rcum, 2000, 40000);
  assert.deepEqual(got.map(x => x.name), ['A', 'Pertamina']); assert(Math.abs(got[0].s - 5000) < 30); assert.equal(got[0].open, true);
  const many = []; for (let i = 0; i < 60; i++) many.push(el(100 + i, 2100 + i * 600, 60, 'P' + i));
  const spread = AL.pick(AL.parse({ elements: many }), road, rcum, 2000, 40000); assert.equal(spread.length, AL.SHOW); assert(spread[7].s > 30000);
  assert(AL.simplify(road, 60).length === 2); const q = AL.query('fuel', road); assert(/around:560,-6\.20000,106\.80000/.test(q) && q.includes('"amenity"="fuel"') && q.length < 400);
});
t('2.16.0 along the route: extra time = to the place and back on the road, minus straight on', () => {
  const AL = require('../js/core/along.js'), list = [Object.assign({ s: 10000 }, posAt(10000, 50)), Object.assign({ s: 20000 }, posAt(20000, 50))];
  const rq = JSON.parse(decodeURIComponent(AL.matrixUrl('https://v', 'car', false, list, road, rcum, 9000).split('json=')[1]));
  assert.equal(rq.sources.length, 4); assert.equal(rq.targets.length, 4); assert.equal(rq.costing, 'auto'); assert(rq.sources[0].heading < 2 || rq.sources[0].heading > 358);
  assert(Math.abs(rq.sources[0].lat - posAt(9000).lat) < 1e-4, 'never before the car'); assert(Math.abs(rq.sources[1].lat - posAt(17000).lat) < 1e-3);
  const c = v => v == null ? { time: null } : { time: v }, X = c(1);
  assert.deepEqual(AL.extras({ sources_to_targets: [[c(100), X, c(180), X], [X, c(null), X, c(200)], [X, X, c(200), X], [X, X, X, c(5)]] }, 2), [120, null]);
  assert.deepEqual(AL.extras({ error: 'x' }, 2), []);
});
t('2.16.0 stops: sent as break points, legs joined, the stop step is marked', () => {
  const via = [Object.assign({ name: 'SPBU X' }, posAt(500))], u = JSON.parse(decodeURIComponent(G.valhallaUrl('https://v', 'car', posAt(0), posAt(1000), { via }).split('json=')[1]));
  assert.equal(u.locations.length, 3); assert(/;106\.800000,-6\.19/.test(G.routeUrl('https://x', 'car', posAt(0), posAt(1000), { via })));
  const { encode6 } = require('../js/core/limits.js'), leg = (a, b) => ({ summary: { length: 0.5, time: 60 }, shape: encode6(road.slice(a, b + 1)), maneuvers: [{ type: 1, length: 0.5, time: 60, begin_shape_index: 0, end_shape_index: b - a }, { type: 4, length: 0, time: 0, begin_shape_index: b - a, end_shape_index: b - a }] });
  const r = G.fromValhalla({ trip: { status: 0, summary: { length: 1, time: 120 }, legs: [leg(0, 25), leg(25, 50)] } }, via);
  assert.equal(r.distance, 1000); assert.equal(r.steps.filter(s => s.code === 'stop').length, 1); assert.equal(r.steps.find(s => s.code === 'stop').text, 'Tempat singgah: SPBU X');
  assert.equal(r.geometry.coordinates.length, 51); const st = r.steps.find(s => s.code === 'stop').maneuver.location; assert(Math.abs(st[1] - posAt(500).lat) < 1e-5);
});
t('2.16.0 limit of the road: placed along the route, refused when the matched road is another length', () => {
  const LM = require('../js/core/limits.js'), j = { edges: [{ length: 1, speed_limit: 50 }, { length: 0.5, speed_limit: 50 }, { length: 1.5 }, { length: 2, speed_limit: 80 }] };
  const l = LM.parse(j, 1000, 6000); assert.deepEqual(l.map(x => x.v), [50, null, 80]); assert.equal(LM.at(l, 1200), 50); assert.equal(LM.at(l, 3000), null); assert.equal(LM.at(l, 5900), 80); assert.equal(LM.at(l, 7000), null);
  assert.deepEqual(LM.parse(j, 0, 9000), []); assert.deepEqual(LM.parse({ error: 1 }, 0, 10), []);
  assert.deepEqual(LM.effective(100, 60), { lim: 60, warn: 65, road: 60 }); assert.deepEqual(LM.effective(80, 100), { lim: 80, warn: 80, road: 100 }); assert.equal(LM.effective(0, 60).warn, 0, 'off stays off'); assert.equal(LM.effective(100, null).lim, 100);
  assert.deepEqual(G.decodePolyline6(LM.encode6([[106.8, -6.2], [106.81, -6.21]])), [[106.8, -6.2], [106.81, -6.21]]);
});
t('2.16.0 rain: rounded points at the time of passing, first wet one counts', () => {
  const RN = require('../js/core/rain.js'), now = Date.parse('2026-12-29T10:00:00Z'), pts = RN.points(road, rcum, 0, 3600, now);
  assert.equal(pts.length, 5); assert(Math.abs(pts[4].s - 60000) < 200 && Math.abs(pts[4].t - now - 3600000) < 60000); pts.forEach(p => assert(/^-?\d+(\.\d{1,2})?$/.test(String(p.lat))));
  const row = (h, mm) => ({ time: new Date(now + h * 3600000).toISOString(), data: { next_1_hours: { details: { precipitation_amount: mm } } } }), j = { properties: { timeseries: [row(0, 0), row(1, 5)] } };
  assert.equal(RN.mmAt(j, now + 1800000), 0); assert.equal(RN.mmAt(j, now + 3700000), 5); assert.equal(RN.mmAt(j, now + 86400000), null); assert.equal(RN.mmAt({}, now), null);
  assert.equal(RN.first(pts, [0, null, 0.1, 0.5, 6]).s, pts[3].s); assert.equal(RN.first(pts, [0, null, 0.1, 0.5, 6]).heavy, true); assert.equal(RN.first(pts, [0, 0, 0, 0, 0]), null);
});
t('2.16.0 emergency: phone numbers, contacts, nearest', () => {
  const SO = require('../js/core/sos.js');
  assert.equal(SO.intl('0812-3456-7890'), '6281234567890'); assert.equal(SO.intl('+62 812 3456 7890'), '6281234567890'); assert.equal(SO.intl('012-345 6789', 'MY'), '60123456789'); assert.equal(SO.intl('abc'), ''); assert.equal(SO.intl('0812'), '');
  assert.deepEqual(SO.numbers('ID').map(x => x.n), ['110', '119', '113', '115']); assert.deepEqual(SO.numbers('MY'), []);
  assert.deepEqual(SO.contacts([{ name: 'A', tel: '62812345678' }, { name: 'B', tel: 'javascript:1' }, null]), [{ name: 'A', tel: '62812345678' }]);
  const n = SO.nearest([Object.assign({ tags: { amenity: 'hospital' }, name: 'far' }, posAt(9000)), Object.assign({ tags: { amenity: 'hospital' }, name: 'near' }, posAt(100)), Object.assign({ tags: { shop: 'tyres' } }, posAt(5))], posAt(0));
  assert.deepEqual(n.hospital.map(x => x.name), ['near', 'far']); assert.equal(n.repair.length, 1); assert.equal(n.police.length, 0);
});
t('2.16.0 trip summary: distance, long trips stay small, ends hidden', () => {
  const SM = require('../js/core/summary.js'), tr = SM.tracker(1000);
  for (let m = 0; m <= 60000; m += 25) tr.add(posAt(m)); tr.add(Object.assign({ acc: 500 }, posAt(90000)));
  const r = tr.result(1000 + 3600000); assert(Math.abs(r.m - 60000) < 600, r.m); assert(Math.abs(r.kmh - 60) < 1.5); assert(r.pts.length <= 1501);
  const ln = SM.line(r.pts); assert(ln[0][1] > posAt(290).lat && ln[ln.length - 1][1] < posAt(59710).lat); assert.equal(SM.line([posAt(0), posAt(400)]), null);
});
/* 2.17.0 many users */
const SVX = require('../js/core/servers.js'), OFX = require('../js/core/offline.js');
t('2.17.0 spare map and search: tile numbers, addresses, places', () => {
  assert.deepEqual(SVX.tileAt(-6.1754, 106.8272, 14), { z: 14, x: 13053, y: 8473 }); assert.equal(SVX.tileUrl('https://h/{z}/{x}/{y}.png', { z: 1, x: 2, y: 3 }), 'https://h/1/2/3.png');
  const u = SVX.searchUrl('https://n', 'Jl. A & B', { lat: -6, lon: 106 }, 'id'); assert(/q=Jl\.%20A%20%26%20B&viewbox=104\.50,-4\.50,107\.50,-7\.50&accept-language=id$/.test(u), u);
  assert.deepEqual(SVX.places([{ lat: '-6.2', lon: '106.8', name: 'Monas', display_name: 'Monas, Gambir, Jakarta' }, { lat: 'x' }, null]), [{ lat: -6.2, lon: 106.8, name: 'Monas', addr: 'Gambir, Jakarta' }]);
  const st = SVX.rasterStyle('https://h/{z}/{x}/{y}.png'); assert.equal(st.version, 8); assert(st.layers.every(l => l.type === 'background' || st.sources[l.source]));
});
t('2.17.0 kept map: tiles along the route, start first, never more than allowed', () => {
  const line = []; for (let i = 0; i <= 600; i++) line.push([106.8 + i * 0.001, -6.2 + i * 0.0002]);
  const l = OFX.tilesAlong(line), set = new Set(l); assert.equal(set.size, l.length); assert(l.length <= 900 && l.length > 40, l.length);
  line.forEach(c => { const x = SVX.tileAt(c[1], c[0], 14); assert(set.has('14/' + x.x + '/' + x.y)); });
  const far = OFX.tilesAlong([[95.3, 5.5], [106.8, -6.2]]); assert.equal(far.length, 900); const a = SVX.tileAt(5.5, 95.3, 14); assert(far.includes('14/' + a.x + '/' + a.y), 'the start of a long trip is kept');
  assert.deepEqual(OFX.tilesAlong([]), []); assert.equal(OFX.budget({ saveData: true }), 0); assert.equal(OFX.budget({ type: 'wifi' }), 45e6); assert.equal(OFX.budget(null), 20e6);
});
t('2.17.0 kept map: found again after a new version of the map data', () => {
  assert.equal(OFX.key('https://tiles.openfreemap.org/planet/20261201_001001_pt/14/13053/8474.pbf'), OFX.tileKey('14/13053/8474'));
  assert.equal(OFX.key('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf'), 'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf'); assert.equal(OFX.key('https://evil.example/planet/14/1/1.pbf'), null);
});
t('2.17.0 kept route: small, comes back the same, 12 hours, not after arrival', () => {
  const r = { mode: 'car', distance: 10, duration: 5, dest: { lat: -6.1, lon: 106.9, name: 'X' }, geometry: { type: 'LineString', coordinates: [[106.8000001, -6.2], [106.9, -6.1]] }, steps: [{ name: 'A', intersections: [1, 2], maneuver: { type: 'depart' } }], traffic: { a: 1 } }; r.options = [r];
  const s = JSON.parse(JSON.stringify(OFX.pack(r, { stops: [] }, 1000))), b = OFX.unpack(s); assert.equal(b.steps[0].intersections, undefined); assert.deepEqual(b.geometry.coordinates[0], [106.8, -6.2]); assert.equal(b.options[0].dest.name, 'X'); assert.equal(b.traffic, null);
  assert(OFX.resumable(s, 1000 + 11 * 3600000)); assert(!OFX.resumable(s, 1000 + 13 * 3600000)); assert(!OFX.resumable(Object.assign({}, s, { active: false }), 2000)); assert(!OFX.resumable({ v: 1, active: true, at: 1000, route: {} }, 2000)); assert(!OFX.resumable(null));
});
t('2.17.0 guests open Darat only after agreeing; others go to the start page', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../js/account.js'), 'utf8'), V = /LEGAL_VERSION = '([^']+)'/.exec(src)[1];
  assert(require('fs').readFileSync(require('path').join(__dirname, '../../js/modules/legal.js'), 'utf8').includes("'" + V + "'"), 'LEGAL_VERSION differs from legal.js');
  const open = store => { const w = {}, loc = { href: '', replace(x) { this.to = x; }, search: '', hash: '' }; w.location = loc;
    new Function('window', 'localStorage', 'location', 'document', 'sessionStorage', src)(w, { getItem: k => store[k] === undefined ? null : JSON.stringify(store[k]) }, loc, { documentElement: { style: {} } }, { getItem: () => null, setItem() {} }); return w.CUMIE_ACCOUNT; };
  assert.deepEqual(open({ 'meiko:v1:guest': { v: V, age18: true } }), { nickname: '', guest: true }); assert(!open({ 'meiko:v1:guest': { v: 'old', age18: true } })); assert(!open({ 'meiko:v1:guest': { v: V } })); assert(!open({}));
});
/* 2.18.1 */
t('2.18.1 the driving time starts again after CUMIE was closed, unless you drove on', () => {
  const H = 3600000, go = (d, t, lat) => d.update({ t, spd: 60, lat, lon: 106.8 });
  let d = D.create({}, { start: 0, warned: 0 }); go(d, 24 * H, -6.2); assert.equal(d.drivingMin(24 * H), 0, 'saved by an older version, a day ago');
  d = D.create({}); go(d, 1, -6.2); go(d, 10 * 60000, -6.2); assert.equal(d.drivingMin(10 * 60000), 9, 'a short gap goes on counting');
  d = D.create({}); go(d, 1, -6.2); go(d, H, -6.7); assert.equal(d.drivingMin(H), 59, '55 km further in an hour: drove on');
  d = D.create({}); go(d, 1, -6.2); go(d, H, -6.21); assert.equal(d.drivingMin(H), 0, '1 km further in an hour: a stop');
  const s = JSON.parse(JSON.stringify(d.state())), e = D.create({}, s); go(e, 26 * H, -9); assert.equal(e.drivingMin(26 * H), 0, 'a day later, far away');
});
t('2.18.1 no "1000 m" and no "10,0 km"', () => { assert.equal(G.fmtDist(994), '990 m'); assert.equal(G.fmtDist(996), '1,0 km'); assert.equal(G.fmtDist(9940), '9,9 km'); assert.equal(G.fmtDist(9960), '10 km'); });
{ /* 2.18.1 weak signal: the service worker answers from the phone */
  const src = require('fs').readFileSync(require('path').join(__dirname, '../service-worker.js'), 'utf8');
  const html = require('fs').readFileSync(require('path').join(__dirname, '../index.html'), 'utf8'), app = require('fs').readFileSync(require('path').join(__dirname, '../js/app.js'), 'utf8');
  t('2.18.1 every file of Darat is asked for by the version its service worker keeps', () => { const v = src.match(/'cd-v([\d.]+)'/)[1]; const all = (html + app).match(/\?v=[\d.]+/g); assert(all.length > 25); all.forEach(x => assert.equal(x, '?v=' + v)); });
}
/* Trip sharing over a small in-memory relay */
(async () => {
  /* 2.17.0 spare servers */
  { let now = 0, dead = false; const log = [], br = SVX.breaker(() => now), run = () => SVX.chain(br, [{ name: 'a', run: () => { log.push('a'); return dead ? Promise.reject(new Error('Failed to fetch')) : Promise.resolve('A'); } }, { name: 'b', run: () => { log.push('b'); return dead === 'all' ? Promise.reject(new Error('Failed to fetch')) : Promise.resolve('B'); } }]);
    assert.equal(await run(), 'A'); dead = true; assert.equal(await run(), 'B'); assert.equal(await run(), 'B'); log.length = 0; assert.equal(await run(), 'B'); assert.deepEqual(log, ['b'], 'the dead server rests');
    now += SVX.REST_MS + 1; dead = false; assert.equal(await run(), 'A', 'tried again after the rest');
    dead = 'all'; for (let i = 0; i < 3; i++) await assert.rejects(run()); assert(!br.resting('a') && !br.resting('b'), 'no internet is not the fault of a server');
    await assert.rejects(SVX.chain(br, [{ name: 'c', run: () => Promise.reject(new Error('HTTP 400')) }, { name: 'd', run: () => Promise.reject(new Error('HTTP 503')) }]), /HTTP 400/); assert(!br.resting('c'));
    const at = []; let clock = 0; const get = SVX.polite(u => { at.push([u, clock]); return Promise.resolve(u); }, () => clock, ms => { const due = clock + ms; return Promise.resolve().then(() => { clock = Math.max(clock, due); }); });
    await get('1'); await get('2'); await get('1'); assert.equal(at.length, 2); assert(at[1][1] - at[0][1] >= 1000);
    n++; console.log('ok ' + n + ' 2.17.0 spare servers: next one answers, the dead one rests, one request a second'); }
  const SH = require('../js/core/share.js'), nc = (require('../../js/vendor/nostr-crypto.js'), globalThis.MeikoNostrCrypto), subtle = require('crypto').webcrypto.subtle, wait = ms => new Promise(r => setTimeout(r, ms));
  const store = {}, subs = []; let accept = true;
  class Relay { constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen(); }, 1); } out(d) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify(d) }), 1); } close() { this.readyState = 3; }
    send(m) { const d = JSON.parse(m); if (d[0] === 'EVENT') { const ev = d[1], k = ev.pubkey + ev.tags[0][1]; if (!accept) return this.out(['OK', ev.id, false, 'no']); if (!store[k] || store[k].created_at < ev.created_at) store[k] = ev; this.out(['OK', ev.id, true, '']); subs.forEach(s => s.out(['EVENT', 'trip', ev])); } else { subs.push(this); Object.values(store).forEach(ev => this.out(['EVENT', 'trip', ev])); } } }
  const o = { nc, subtle, WebSocket: Relay, relays: ['wss://a'] }, trip = SH.newTrip(nc), link = SH.parseFrag('#' + SH.frag(nc, trip)); assert(link && SH.okTrip(trip) && !SH.parseFrag('#abc'));
  const seen = [], pub = SH.publisher(Object.assign({ trip }, o)), go = { n: 'Budi', eta: 5, left: 1000, pos: { lat: -6.2, lon: 106.8, hdg: 1, spd: 60, t: 1 }, dest: { lat: -6.1, lon: 106.8, name: 'Rumah' } };
  await pub.update(go); await wait(20); const w = SH.watcher(o, link, s => seen.push(s)); await wait(60);
  assert.equal(seen.length, 1); assert.equal(seen[0].pos.lat, -6.2); assert.equal(seen[0].dest.name, 'Rumah');
  const raw = JSON.stringify(Object.values(store)); assert(!/Budi|Rumah|106\.8/.test(raw) && !raw.includes(trip.secret), 'the relay sees no names, places or key');
  // somebody who only knows the link cannot write in the driver's name
  const fake = SH.publisher(Object.assign({ trip: Object.assign(SH.newTrip(nc), { secret: trip.secret }) }, o)); await wait(5); await fake.update(Object.assign({}, go, { n: 'Palsu' })); await wait(40); assert.equal(seen.length, 1);
  assert.equal(await pub.end('arrived', 'Budi'), true); await wait(40); assert.equal(seen[seen.length - 1].s, 'end'); assert.equal(seen[seen.length - 1].why, 'arrived');
  assert.equal(await pub.update(go), 0); assert.equal(Object.values(store).filter(e => e.pubkey.slice(0, 16) === link.pub).length, 1, 'the position was replaced');
  accept = false; const p2 = SH.publisher(Object.assign({ trip: SH.newTrip(nc) }, o)); assert.equal(await p2.end('stopped', '', 60), false, 'not confirmed: tried again later'); w.stop();
  n++; console.log('ok ' + n + ' 2.16.0 shared trip: encrypted, only the driver can write, ends and replaces the position'); console.log(n + ' tests passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

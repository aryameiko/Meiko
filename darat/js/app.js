/*
 * CUMIE Darat (formerly Cumie Darat) — map, search, routes, and the live positions of everyone online.
 * Map: MapLibre GL + OpenFreeMap (OpenStreetMap data). Search: Photon. Routes: Valhalla (FOSSGIS), OSRM fallback.
 * Positions: the same encrypted CUMIE network as CUMIE Laut (../js/core/fleet.js, public key from the CUMIE
 * account, same device key), so land and sea users see each other. Chat is the one CUMIE Chat (../#/t/fleet).
 * Account, nickname and avatar come from the CUMIE start page (js/account.js, storage prefix 'meiko:v1:').
 * Own storage (prefix 'cd:'): profile (vehicle, speed and rest warnings), view, mode, drive.
 */
(function () {
  'use strict';
  if (window.CUMIE_ACCOUNT === false) return; // not signed in: js/account.js is sending the user to the CUMIE start page
  var G = CD.geo, FL = window.MeikoCore.fleet, AV = window.MeikoCore.avatar, nc = window.MeikoNostrCrypto;
  var CFG = Object.assign({
    style: 'https://tiles.openfreemap.org/styles/liberty',
    photon: 'https://photon.komoot.io',
    osrm: 'https://routing.openstreetmap.de',
    valhalla: 'https://valhalla1.openstreetmap.de',
    // Satellite (2.13.0): EOxCloudless 2016, CC BY 4.0 (same source as the CUMIE Laut map), 10 m per pixel, sharp up to zoom 15.
    sat: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg',
    // 2.16.0 (js/road.js): places along the route, rain ahead
    overpass: ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
    met: 'https://api.met.no',
    // 2.17.0: spare servers, used only while the first one is down (js/core/servers.js)
    tilejson: 'https://tiles.openfreemap.org/planet',
    spareMap: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    nominatim: 'https://nominatim.openstreetmap.org',
    publicCode: '', // tests only; the app uses the CUMIE account's network key
    relays: null,
    liveEveryMs: 15000
  }, window.CD_CONFIG || {});
  var PEER_TTL = 3 * 60 * 1000, PEER_STALE = 75 * 1000;
  var EMOJIS = ['🦑', '🐙', '🦈', '🐟', '🐠', '🐡', '🐬', '🐳', '🐋', '🦀', '🦞', '🦐', '🦪', '🐢', '🦭', '🪼', '🐚', '🐧'];
  var SEA_NAMES = { '🦑': 'Cumi', '🐙': 'Gurita', '🦈': 'Hiu', '🐟': 'Ikan', '🐠': 'Ikan tropis', '🐡': 'Buntal', '🐬': 'Lumba-lumba', '🐳': 'Paus', '🐋': 'Paus biru',
    '🦀': 'Kepiting', '🦞': 'Lobster', '🦐': 'Udang', '🦪': 'Tiram', '🐢': 'Penyu', '🦭': 'Anjing laut', '🪼': 'Ubur-ubur', '🐚': 'Kerang', '🐧': 'Penguin' };
  var VEHICLES = [['moto', '🏍️ Motor'], ['g1', '🚗 Mobil · Gol. I: sedan, jip, pikap kecil, bus kecil'], ['g2', '🚚 Truk · Gol. II: 2 gandar'], ['g3', '🚚 Truk · Gol. III: 3 gandar'],
    ['g4', '🚛 Truk · Gol. IV: 4 gandar'], ['g5', '🚛 Truk · Gol. V: 5 gandar atau lebih'], ['bike', '🚲 Sepeda'], ['foot', '🚶 Jalan kaki']];
  var VEH_MODE = { moto: 'moto', bike: 'bike', foot: 'foot', g1: 'car', g2: 'car', g3: 'car', g4: 'car', g5: 'car' };
  function vehOf(pr) { return pr.veh || (pr.gol ? 'g' + pr.gol : 'moto'); }
  function seaEmoji(e) { return EMOJIS.indexOf(e) >= 0 ? e : '🐟'; }
  /** Short text icon for lists: the animal, or a ship for a vessel avatar. */
  function avEmoji(av) { return av && av.type === 'animal' ? seaEmoji(av.e) : '⛴️'; }
  var COLORS = ['#0e7c86', '#1a73e8', '#8e44ad', '#e84393', '#d63031', '#e67e22', '#f1c40f', '#27ae60', '#2d3436', '#6d4c41'];

  /* ---------------- helpers ---------------- */
  var $ = function (id) { return document.getElementById(id); };
  function get(k, d) { try { var v = localStorage.getItem('cd:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem('cd:' + k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function clean(s, max) { return String(s || '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ').trim().slice(0, max); }
  var toastT;
  function toast(msg, ms) { var t = $('toast'); t.textContent = trT(msg); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, ms || 2600); }
  /** Avatar disc: a sea animal (emoji) or a vessel (side view, js/core/avatar.js). av = normalized avatar or null. */
  function avHTML(av, cls) {
    if (av && av.type !== 'animal') return '<span class="av ship ' + (cls || '') + '"><span class="sw"><span class="em">' + AV.side(av.type, av, { noWater: true }) + '</span></span></span>';
    av = av || { e: '🐟', h: '#9aa7b5' };
    return '<span class="av ' + (cls || '') + '" style="background:' + esc(AV.okColor(av.h)) + '"><span class="sw"><span class="em">' + esc(seaEmoji(av.e)) + '</span></span></span>';
  }
  /* CUMIE account data saved by the start page (same origin). */
  function mget(k, d) { try { var v = localStorage.getItem('meiko:v1:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function mset(k, v) { try { localStorage.setItem('meiko:v1:' + k, JSON.stringify(v)); } catch (e) {} }
  /* Language (2.10.0): the CUMIE app language picked at sign-up or in Settings. Screens via js/core/uilang.js, voice via js/core/lang.js. */
  var LANG = (function () { var st = mget('settings', null), l = st && st.lang; return CD.lang.has(l) ? l : 'id'; })();
  CD.ui.setLang(LANG);
  var t = CD.ui.t, trH = CD.ui.html, trT = CD.ui.text;
  CD.ui.localize(G, CD.drive); // numbers and times in the app language
  document.documentElement.setAttribute('lang', LANG === 'tl' ? 'fil' : LANG);
  CD.ui.dom(document.body);
  function fcfg() { var c = mget('fleet', null); return c && typeof c === 'object' ? c : {}; }
  function setFcfg(patch) { mset('fleet', Object.assign(fcfg(), patch)); }
  /** Every guest has the same plain grey squid; choosing an avatar comes with an account (Meiko, 2026-12-29). */
  var GUEST_AV = { type: 'animal', e: '🦑', h: '#66727f', s: '#FFFFFF', a: '#FFFFFF' };
  function myAv() { if (GUEST) return GUEST_AV; return AV.normalize(mget('vessel', null)) || { type: 'animal', e: '🦑', h: '#0e7c86', s: '#FFFFFF', a: '#FFFFFF' }; }
  var GUEST = !!window.CUMIE_ACCOUNT.guest; // 2.17.0: no account; Chat, people, reports and sharing ask to sign up
  if (GUEST) document.body.classList.add('guest');
  function myName() { var c = fcfg(), a = window.CUMIE_ACCOUNT; if (GUEST) return t('Tamu'); return clean(c.name || (a && a.nickname) || 'Tanpa nama', 40); }
  function isBlocked(k) { var b = fcfg().blocked; return (Array.isArray(b) && b.indexOf(k) >= 0) || isBanned(k); }
  /** Removed by the CUMIE team after reports (list saved by the main app together with the network key). */
  function isBanned(k) { var b = mget('fleetBanned', null); return !!k && !!b && Array.isArray(b.ids) && b.ids.indexOf(k) >= 0; }
  /* Position sharing needs the person's own yes (2.7.0). Same question version (shareV 2) as the main app. */
  var SHARE_V = 2;
  if ((fcfg().shareV || 0) < SHARE_V && fcfg().share) setFcfg({ share: false });
  function hhmm(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function debounce(fn, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); }; }
  function fetchJSON(url, ms) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null, t = ctl && setTimeout(function () { ctl.abort(); }, ms || 15000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) { clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }

  /* ---------------- spare servers and trips without signal (2.17.0) ---------------- */
  var SV = CD.servers, OF = CD.offline, servers = SV.breaker(), nominatim = SV.polite(function (u) { return fetchJSON(u, 10000); });
  function noNet() { return navigator.onLine === false; }
  function photonPlaces(j) { return (j.features || []).map(function (f) { var t = photonText(f); return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], name: t.title, addr: t.sub }; }).filter(function (x) { return x.name; }); }
  /** Name and address of a point the person tapped (or of their own position in an emergency). null = nothing known there. */
  function whatIsAt(p) {
    return SV.chain(servers, [
      { name: 'photon', run: function () { return fetchJSON(CFG.photon + '/reverse?lat=' + p.lat.toFixed(6) + '&lon=' + p.lon.toFixed(6) + '&limit=1', 7000).then(photonPlaces); } },
      { name: 'nominatim', run: function () { return nominatim(SV.reverseUrl(CFG.nominatim, p, LANG)).then(SV.places); } }
    ]).then(function (l) { return l[0] || null; });
  }

  /* ---------------- state ---------------- */
  var profile = get('profile', null) || { veh: 'moto', gol: 1, spdLim: 100, restMin: 240 };
  var me = { pos: null, follow: false };
  var peers = {};        // pub -> { name, av, pos, at, st }
  var unreadDM = 0;
  var client = null, myPub = null;
  var place = null, placeMarker = null, route = null, nav = null;
  /* js/road.js, ready at the end of this file; until then nothing happens there. */
  function noop() {}
  var RX = { clearMarks: noop, onPos: noop, rainLine: function () { return ''; }, rainPlan: noop, sharing: noop, speedNow: function () { var l = profile.spdLim != null ? profile.spdLim : 100; return { lim: l, warn: l, road: null }; } };

  /* ---------------- map ---------------- */
  maplibregl.setWorkerUrl('vendor/maplibre/maplibre-gl-csp-worker.js');
  var view = get('view', null), DEV = window.MeikoCore.device, WX = window.MeikoCore.weather;
  var map = new maplibregl.Map({
    container: 'map', style: CFG.style,
    center: view ? [view.lon, view.lat] : [106.8272, -6.1754], zoom: view ? view.z : 11,
    attributionControl: { compact: true }, maxPitch: 75,
    pixelRatio: DEV.mine() >= 2 ? Math.min(window.devicePixelRatio || 1, 2) : undefined // weaker phones: fewer pixels, smoother map (2.17.0)
  });
  window.CD.map = map;
  map.on('moveend', function () { var c = map.getCenter(); set('view', { lat: +c.lat.toFixed(5), lon: +c.lng.toFixed(5), z: +map.getZoom().toFixed(2) }); });
  map.on('dragstart', function () { if (me.follow && !nav) setFollow(false); });
  /* Compass (2.12.0): the needle shows where north is. In navigation a tap switches between "north up" and
     "map follows the vehicle"; outside navigation it turns the map back to north. Choice kept in cd:northUp. */
  var northUp = !!get('northUp', false);
  function compassUI() {
    var b = map.getBearing(), btn = $('btnCompass');
    $('compassNeedle').setAttribute('transform', 'rotate(' + (-b).toFixed(1) + ' 12 12)');
    btn.hidden = !(nav || Math.abs(b) > 0.5 || map.getPitch() > 1);
    btn.classList.toggle('north', !!nav && northUp);
    btn.setAttribute('aria-pressed', nav && northUp ? 'true' : 'false');
  }
  map.on('rotate', compassUI); map.on('pitch', compassUI);
  $('btnCompass').onclick = function () {
    if (nav) {
      northUp = !northUp; set('northUp', northUp);
      toast(northUp ? t('Utara di atas') : t('Peta mengikuti arah kendaraan'));
      if (nav.free) setFree(false); else navTick();
      compassUI(); return;
    }
    map.easeTo({ bearing: 0, pitch: 0, duration: 400 });
  };
  /*
   * Spare map (2.17.0): when OpenFreeMap does not answer but the internet works, the plain OpenStreetMap picture map is
   * shown, and CUMIE goes back to the normal map by itself. Without internet nothing is switched: saved tiles stay.
   */
  var spare = false, mapMiss = 0, mapProbe = 0;
  map.on('error', function (e) {
    var m = String(e && e.error && e.error.message || ''); if (!/style|Failed to fetch|NetworkError|Load failed|AJAXError/i.test(m)) return;
    if (!map.isStyleLoaded() && !mapReady) netNote('Peta belum termuat. Periksa koneksi internet.');
    if (e.sourceId === 'sat') return;
    if (++mapMiss >= 4 || !mapReady) mapTrouble();
  });
  function ping(url, ms) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null, tm = setTimeout(function () { if (ctl) ctl.abort(); }, ms);
    return fetch(url, { signal: ctl ? ctl.signal : undefined, cache: 'no-store', credentials: 'omit' }).then(function (r) { clearTimeout(tm); if (!r.ok) throw new Error('HTTP ' + r.status); return r; });
  }
  /** The normal map: its table of contents and one real tile. "?probe" keeps the saved copies (service worker) out of it. */
  function pingMap() {
    var c = map.getCenter();
    return ping(CFG.tilejson + '?probe=1', 8000).then(function (r) { return r.json(); }).then(function (j) { return ping(SV.tileUrl(j.tiles[0], SV.tileAt(c.lat, c.lng, Math.min(12, Math.round(map.getZoom())))) + '?probe=1', 8000); });
  }
  function pingSpare() { var c = map.getCenter(); return ping(SV.tileUrl(CFG.spareMap, SV.tileAt(c.lat, c.lng, Math.min(16, Math.round(map.getZoom())))), 8000); }
  function mapTrouble() {
    if (spare || noNet() || Date.now() - mapProbe < 30000) return; mapProbe = Date.now(); mapMiss = 0;
    pingMap().catch(function () { return pingSpare().then(function () { if (!spare) useSpare(true); }); }).catch(function () {}); // both down: no internet
  }
  function useSpare(on) {
    spare = on; mapMiss = 0; map.setStyle(on ? SV.rasterStyle(CFG.spareMap) : CFG.style, { diff: false });
    if (on) { netNote('Server peta utama sedang gangguan. Peta cadangan dipakai sementara.'); setTimeout(mapBack, 5 * 60000); }
  }
  function mapBack() {
    if (!spare) return;
    if (nav || document.visibilityState !== 'visible') { setTimeout(mapBack, 60000); return; } // no change of map while driving
    pingMap().then(function () { useSpare(false); }, function () { setTimeout(mapBack, 10 * 60000); });
  }
  var mapReady = false;
  setTimeout(function () { if (!mapReady) mapTrouble(); }, 12000);
  function addRouteLayers() {
    if (map.getSource('route')) return;
    // Other route choices (2.13.0): grey lines under the chosen one; a tap on one picks it.
    map.addSource('route-alts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'route-alt-casing', type: 'line', source: 'route-alts', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#6b7785', 'line-width': 8 } });
    map.addLayer({ id: 'route-alt-line', type: 'line', source: 'route-alts', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#b7c3d0', 'line-width': 5 } });
    map.addLayer({ id: 'route-alt-hit', type: 'line', source: 'route-alts', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 24 } });
    map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0b4f9c', 'line-width': 9 } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#1a73e8', 'line-width': 6 } });
    // Land + sea trips (2.11.0): the ship leg is a dashed line (an estimate, not the ship's real track).
    map.addSource('route-sea', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'route-sea', type: 'line', source: 'route-sea', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0e7490', 'line-width': 4, 'line-dasharray': [1.2, 1.6] } });
    // Congestion on top of the blue line: orange = padat, red = macet (js/core/traffic.js, an estimate).
    map.addSource('traffic', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'route-traffic', type: 'line', source: 'traffic', layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: { 'line-color': ['match', ['get', 'lvl'], 2, '#d93025', '#f29900'], 'line-width': 6 } });
  }
  map.on('style.load', function () {
    var again = mapReady; mapReady = true;
    addRouteLayers(); applySat(); if (route) { var s = passedS; drawRoute(route); if (nav && s) { passedS = s; trimTo(s); } }
    if (again && nav) { document.body.classList.remove('nav3d'); if (g3) g3.stop(); g3 = null; g3Looks = false; g3Start(); } // the 3D layer went with the old map
  });
  map.on('click', 'route-alt-hit', function (e) {
    var f = e.features && e.features[0]; if (!f || nav || !route || !route.options) return;
    var o = route.options[f.properties.i]; if (!o || o === route) return;
    route = o; drawRoute(route); renderRoute();
  });
  map.on('mouseenter', 'route-alt-hit', function () { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'route-alt-hit', function () { map.getCanvas().style.cursor = ''; });
  function drawRoute(r) {
    var src = map.getSource('route'); if (!src) return;
    var none = { type: 'FeatureCollection', features: [] };
    var alts = map.getSource('route-alts');
    if (alts) alts.setData(r && !nav && r.options && r.options.length > 1 ? { type: 'FeatureCollection', features: r.options.map(function (o, i) {
      return o === r || o.multi ? null : { type: 'Feature', geometry: o.geometry, properties: { i: i } };
    }).filter(Boolean) } : none);
    passedS = 0;
    if (r && r.multi) src.setData({ type: 'FeatureCollection', features: r.legs.map(function (l) { return { type: 'Feature', geometry: l.geometry, properties: {} }; }) });
    else src.setData(r ? { type: 'Feature', geometry: r.geometry, properties: {} } : none);
    var sea = map.getSource('route-sea'); if (sea) sea.setData(r && r.multi ? { type: 'Feature', geometry: r.sea, properties: {} } : none);
    drawStops();
    updateTraffic(true);
  }
  /* ---------------- congestion (estimate, no outside service) ---------------- */
  var trafficAt = 0, mySpeeds = [];
  /** Recompute the orange/red stretches of the route from CUMIE users on it, your own speed and rush hours. */
  function updateTraffic(force) {
    var src = map.getSource && map.getSource('traffic');
    if (!route || route.multi) { if (src) src.setData({ type: 'FeatureCollection', features: [] }); return; }
    if (!force && Date.now() - trafficAt < 5000) return;
    trafficAt = Date.now();
    var fromS = nav ? mySAlong() : null;
    var est = CD.traffic.estimate(route, { probes: probesNow(), reports: rptInputs(), fromS: fromS, now: new Date() });
    route.traffic = est;
    if (src) src.setData(CD.traffic.features(route, est, nav ? passedS : 0));
  }
  function probesNow() {
    var now = Date.now(), probes = [];
    Object.keys(peers).forEach(function (k) {
      var p = peers[k]; if (!p.pos || now - p.at > 3 * 60000 || p.pos.spd == null) return;
      probes.push({ lat: p.pos.lat, lon: p.pos.lon, spd: p.pos.spd, hdg: p.pos.hdg, ns: p.ns });
    });
    // You: average speed over the last minute while navigating (one slow moment at a light does not count).
    mySpeeds = mySpeeds.filter(function (x) { return now - x.t < 60000; });
    if (nav && me.pos && mySpeeds.length >= 4 && now - mySpeeds[0].t > 40000) {
      var avg = mySpeeds.reduce(function (a, x) { return a + x.v; }, 0) / mySpeeds.length;
      probes.push({ lat: me.pos.lat, lon: me.pos.lon, spd: avg < 2 ? 2.5 : avg, hdg: me.pos.hdg, ns: fcfg().ns, self: true });
    }
    return probes;
  }
  function trafficLine(r) {
    var tr = r.traffic; if (!tr || (tr.jamM < 100 && !tr.extraSec)) return '';
    var why = [tr.sources.reports ? t('laporan pengguna') : '', tr.sources.crowd > tr.sources.reports ? t('pengguna CUMIE yang lambat di jalan ini') : '', tr.sources.rush ? t('jam sibuk') : ''].filter(Boolean).join(', ') || t('laporan pengguna');
    return '<div class="toll jam">🟠 ' + (tr.jamM >= 100 ? t('Padat/macet ±{d} di rute, sekitar <b>+{t}</b>.', { d: G.fmtDist(tr.jamM), t: G.fmtDur(tr.extraSec) }) : t('Perkiraan tambahan waktu <b>+{t}</b>.', { t: G.fmtDur(tr.extraSec) })) + ' ' + t('Dari {x}.', { x: why }) + '</div>';
  }
  function etaSec(r) { return r.duration + (r.traffic ? r.traffic.extraSec : 0); }
  var netT;
  function netNote(t) { var n = $('netState'); n.textContent = trT(t); n.hidden = false; clearTimeout(netT); netT = setTimeout(function () { n.hidden = true; }, 6000); }

  // Long press (touch) or right click: pick a point on the map.
  var lpT = null, lpAt = null;
  map.on('contextmenu', function (e) { pickPoint(e.lngLat); });
  map.on('touchstart', function (e) {
    if (e.originalEvent.touches.length !== 1) { clearTimeout(lpT); return; }
    lpAt = e.point; var ll = e.lngLat;
    clearTimeout(lpT); lpT = setTimeout(function () { pickPoint(ll); }, 650);
  });
  map.on('touchmove', function (e) { if (lpAt && (Math.abs(e.point.x - lpAt.x) > 8 || Math.abs(e.point.y - lpAt.y) > 8)) clearTimeout(lpT); });
  map.on('touchend', function () { clearTimeout(lpT); });
  map.on('movestart', function (e) { if (e.originalEvent) clearTimeout(lpT); });
  function pickPoint(ll) {
    if (nav) return; // a thumb resting on the map must not end the navigation (2.18.1); "Selesai" does that
    var p = { lat: ll.lat, lon: ll.lng, name: 'Titik yang dipilih', addr: ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5) };
    showPlace(p, false);
    whatIsAt(p).then(function (x) { if (!x || place !== p) return; p.name = x.name; p.addr = x.addr || p.addr; showPlace(p, false); }).catch(function () {});
  }

  /* ---------------- my location ---------------- */
  var meEl = document.createElement('div'); meEl.className = 'me-mk';
  function renderMeMarker() {
    meEl.innerHTML = '<span class="hd" hidden></span>' + avHTML(myAv()) + '<span class="lb">' + esc(t('Saya')) + '</span>';
    if (me && me.pos) pose(meEl, me.pos.hdg, me.pos.spd != null && me.pos.spd > 2);
  }
  renderMeMarker();
  var meMarker = new maplibregl.Marker({ element: meEl, anchor: 'top', offset: [0, -22] });
  var watchId = null, firstFix = true, fixAt = 0, hdgFrom = null, gpsGone = false;
  function startGPS() {
    if (!('geolocation' in navigator)) { toast('Perangkat ini tidak punya GPS/lokasi.'); return; }
    if (watchId != null) return;
    watchId = navigator.geolocation.watchPosition(onPos, function (err) {
      if (err.code === 1) { geoDenied = true; toast('Izin lokasi ditolak. Aktifkan lokasi untuk CUMIE di pengaturan browser.', 5000); watchId = null; }
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  }
  /**
   * Driving, and no usable GPS for 12 s (tunnel, parking garage, GPS switched off): say so instead of showing the old speed
   * and distance as if they were live (2.18.1). In the banner and the speedometer, so nothing covers the map.
   */
  function gpsCheck() {
    var old = Date.now() - fixAt; if (!fixAt || !me.pos || gpsGone || old < 12000 || document.hidden || !(me.pos.spd > 5)) return;
    gpsGone = true; $('spdV').textContent = '–'; $('spdWarn').hidden = true;
    if (nav) $('nbLeft').textContent = '📡 ' + t('Sinyal GPS hilang. Menunggu GPS…');
  }
  setInterval(gpsCheck, 2000);
  // Some phones stop sending positions after CUMIE was in the background: ask again, only while navigating.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !nav || watchId == null) return;
    setTimeout(function () { if (!nav || watchId == null || Date.now() - fixAt < 15000) return; navigator.geolocation.clearWatch(watchId); watchId = null; startGPS(); }, 5000);
  });
  function onPos(p) {
    var c = p.coords, prev = me.pos;
    geoDenied = false;
    // Navigating on GPS, and now a rough position from mobile masts (hundreds of metres off): not a move (2.18.1).
    if (nav && prev && c.accuracy > 100 && !(prev.acc > 100)) return;
    fixAt = Date.now(); gpsGone = false;
    me.pos = { lat: c.latitude, lon: c.longitude, acc: c.accuracy != null ? Math.round(c.accuracy) : null,
      spd: c.speed != null && c.speed >= 0 ? +(c.speed * 3.6).toFixed(1) : null,
      hdg: c.heading != null && !isNaN(c.heading) && c.speed > 0.7 ? Math.round(c.heading) : (me.pos && me.pos.hdg), t: p.timestamp || Date.now() };
    if (me.pos.spd == null && prev) { var sp = CD.drive.speedFrom(prev, me.pos, G.dist(prev, me.pos)); if (sp != null) me.pos.spd = sp; }
    // No direction from the phone: take it from the way you moved, or the map and the vehicle never turn (2.18.1).
    if ((c.heading == null || isNaN(c.heading)) && !(me.pos.acc > 60)) {
      var moved = hdgFrom ? G.dist(hdgFrom, me.pos) : 0;
      if (!hdgFrom || moved > 500) hdgFrom = me.pos;
      else if (moved >= Math.max(12, Math.min(30, me.pos.acc || 0))) { me.pos.hdg = Math.round(G.bearing(hdgFrom, me.pos)) % 360; hdgFrom = me.pos; }
    }
    if (nav && me.pos.spd != null) mySpeeds.push({ t: Date.now(), v: me.pos.spd });
    if (nav && tripRec) tripRec.add(me.pos);
    RX.onPos(me.pos);
    driveTick();
    if (!meMarker._map) meMarker.setLngLat([me.pos.lon, me.pos.lat]).addTo(map); else glide(meMarker, [me.pos.lon, me.pos.lat], 900);
    pose(meEl, me.pos.hdg, me.pos.spd != null && me.pos.spd > 2);
    $('btnLocate').classList.add('on');
    if (firstFix) { firstFix = false; if (!view) map.jumpTo({ center: [me.pos.lon, me.pos.lat], zoom: 15 }); sendLive(); }
    if (nav) navTick(); else if (me.follow) map.easeTo({ center: [me.pos.lon, me.pos.lat], duration: 500 });
  }
  /* ---------------- speed + driving time ---------------- */
  var drive = CD.drive.create({ speedLimit: profile && profile.spdLim != null ? profile.spdLim : 100, restAfterMin: profile && profile.restMin != null ? profile.restMin : 240 }, get('drive', null));
  function driveTick() {
    var v = me.pos.spd, b = $('speedo'), sp = RX.speedNow(); // your own warning speed or the road's limit (2.16.0)
    drive.set('speedLimit', sp.warn);
    if (v != null && (v >= 3 || nav)) {
      b.hidden = false; $('spdV').textContent = Math.round(v);
      b.classList.toggle('over', sp.lim > 0 && v > sp.lim);
    } else b.hidden = true;
    var ev = drive.update({ spd: v, t: me.pos.t, lat: me.pos.lat, lon: me.pos.lon }), dm = drive.drivingMin(me.pos.t);
    $('spdT').textContent = dm >= 1 ? '⏱ ' + CD.drive.fmtHM(dm) : '';
    ev.forEach(function (e) {
      if (e.type === 'speed') speedWarn(sp.lim);
      if (e.type === 'speedok') $('spdWarn').hidden = true;
      if (e.type === 'rest') alertCard(t('😴 Anda sudah berkendara <b>{d}</b> tanpa istirahat. Berhentilah di tempat aman (rest area, SPBU) dan istirahat minimal <b>30 menit</b>.', { d: CD.drive.fmtHM(e.min) }), 'rest');
      if (e.type === 'rested') { var a = $('alertCard'); if (a.dataset.kind === 'rest') a.hidden = true; }
    });
    set('drive', drive.state());
  }
  /*
   * Messages while driving must not cover the road ahead (asked by Meiko 2026-12-28). The speed warning is one small
   * line beside the speedometer, which shows the live speed in red; it goes away by itself after 8 s, when the speed is
   * back under the limit, or when tapped. The legal rules are read in the profile sheet, not while driving.
   */
  var spdTimer = null, alertTimer = null;
  function speedWarn(lim) {
    var w = $('spdWarn'); w.innerHTML = t('⚠️ <b>Kurangi kecepatan</b>, di atas {lim} km/j', { lim: lim }); w.hidden = false;
    clearTimeout(spdTimer); spdTimer = setTimeout(function () { w.hidden = true; }, 8000);
  }
  $('spdWarn').onclick = function () { this.hidden = true; };
  /** A message card (no sound, no vibration) below the turn banner or search card; closes with OK or after 20 s. */
  function alertCard(html, kind) {
    var a = $('alertCard'); a.dataset.kind = kind; $('alertText').innerHTML = trH(html); a.hidden = false;
    a.classList.toggle('rest', kind === 'rest');
    a.style.top = nav ? $('navBanner').getBoundingClientRect().bottom + 8 + 'px' : '';
    clearTimeout(alertTimer); alertTimer = setTimeout(function () { a.hidden = true; }, 20000);
  }
  $('alertOk').onclick = function () { $('alertCard').hidden = true; };
  function setFollow(on) {
    me.follow = on; $('btnLocate').classList.toggle('follow', on);
  }
  $('btnLocate').onclick = function () {
    startGPS();
    if (!me.pos) { toast('Mencari lokasi Anda…'); setFollow(true); return; }
    if (nav) { setFree(false); return; }
    if (me.follow) { map.easeTo({ bearing: 0, pitch: 0 }); setFollow(false); return; }
    setFollow(true); map.flyTo({ center: [me.pos.lon, me.pos.lat], zoom: Math.max(map.getZoom(), 16) });
  };

  /* ---------------- search ---------------- */
  var q = $('q'), qFrom = $('qFrom'), results = $('results'), lastQ = '', found = [], field = 'to';
  function photonText(f) {
    var p = f.properties || {};
    var title = p.name || [p.street, p.housenumber].filter(Boolean).join(' ') || p.city || p.county || '';
    var sub = [p.name && p.street ? p.street + (p.housenumber ? ' ' + p.housenumber : '') : '', p.district || p.locality, p.city !== title ? p.city : '', p.state, p.country]
      .filter(function (x, i, a) { return x && a.indexOf(x) === i && x !== title; }).join(', ');
    return { title: title, sub: sub };
  }
  function inputOf(w) { return w === 'from' ? qFrom : q; }
  /* Recent places and Rumah/Kantor (2.8.0), kept only on this phone. */
  var RC = CD.recent, recent = RC.clean(get('recent', [])), saveAs = null;
  var FAV = { home: { icon: '🏠', label: 'Rumah' }, work: { icon: '💼', label: 'Kantor' } };
  function fav(kind) { var f = get(kind, null); return f && typeof f.lat === 'number' && typeof f.lon === 'number' ? f : null; }
  function remember(pt) { if (!pt || pt.me || pt.peer || pt.fav || !pt.name || /^-?\d+\.\d+, -?\d+\.\d+$/.test(pt.name)) return; recent = RC.add(recent, pt); set('recent', recent); }
  function rcHTML(o) {
    return '<li class="rc" data-a="recent" data-r="' + o.i + '"><span class="ic">🕘</span><div class="tx"><div class="t">' + esc(o.x.name) + '</div>' + (o.x.addr ? '<div class="s">' + esc(o.x.addr) + '</div>' : '') + '</div>' +
      '<button class="x" data-a="rdel" data-r="' + o.i + '" aria-label="Hapus dari riwayat">✕</button></li>';
  }
  /** Quick choices shown under the focused field, before and above search results (like the Google Maps search page). */
  function quickHTML(w, text) {
    var t = String(text || '').trim();
    var people = t ? [] : Object.keys(peers).filter(function (k) { return peers[k].pos; }).slice(0, 5);
    var hw = t ? '' : '<li class="hw">' + ['home', 'work'].map(function (k) {
      var f = fav(k);
      return '<button data-a="fav" data-f="' + k + '"><span class="ic">' + FAV[k].icon + '</span><span><b>' + FAV[k].label + '</b><small>' + (f ? esc(f.name) : 'Atur lokasi') + '</small></span></button>';
    }).join('') + '</li>';
    var rs = t ? RC.match(recent, t).slice(0, 4) : recent.map(function (x, i) { return { x: x, i: i }; }).slice(0, 8);
    var rec = rs.length ? (t ? '' : '<li class="hd"><span>Terakhir dicari</span><button class="link" data-a="rclear">Hapus riwayat</button></li>') + rs.map(rcHTML).join('') : '';
    return (t ? '' : '<li data-a="me"><div class="t">📍 Posisi saat ini</div></li><li data-a="map"><div class="t">🗺️ Pilih di peta</div></li>') + hw + rec +
      people.map(function (k) { return '<li data-a="peer" data-k="' + k + '"><div class="t">' + esc(avEmoji(peers[k].av)) + ' ' + esc(peers[k].name) + '</div><div class="s">Posisi orang ini sekarang</div></li>'; }).join('');
  }
  function showList(extra) { results.innerHTML = trH(extra != null ? extra : ''); results.hidden = false; }
  function openField(w) { field = w; var v = inputOf(w).value.trim(); if (v.length < 3 || isName(w, v)) { found = []; showList(quickHTML(w, isName(w, v) ? '' : v)); } else showResults(); }
  function isName(w, v) { var x = rt[w]; return x && !x.me && x.name === v; }
  function showResults() {
    showList(quickHTML(field, inputOf(field).value) + (found.length ? found.map(function (r, i) {
      var d = me.pos ? '<span class="s"> · ' + G.fmtDist(G.dist(me.pos, r)) + '</span>' : '';
      return '<li role="option" data-i="' + i + '"><div class="t">🔎 ' + esc(r.name) + d + '</div><div class="s">' + esc(r.addr) + '</div></li>';
    }).join('') : ''));
  }
  function searchMsg(w, s, txt, btn) { showList(quickHTML(w, s) + '<li class="s">' + txt + (btn ? ' <button class="link" data-a="spare">' + btn + '</button>' : '') + '</li>'); }
  function searchDown(w, s) {
    if (noNet()) searchMsg(w, s, 'Tidak ada internet. Tempat yang pernah dicari tetap bisa dipilih.');
    else searchMsg(w, s, 'Server pencarian sedang gangguan.', 'Cari di server cadangan');
  }
  function gotPlaces(w, s, list) { if (inputOf(w).value.trim() !== s || field !== w) return; found = list; if (found.length) showResults(); else searchMsg(w, s, 'Tidak ditemukan. Coba kata lain.'); }
  var doSearch = debounce(function () {
    var inp = inputOf(field), s = inp.value.trim(); if (s.length < 3 || s === lastQ) return; lastQ = s;
    var c = map.getCenter(), w = field;
    if (servers.resting('photon')) { searchDown(w, s); lastQ = ''; return; }
    fetchJSON(CFG.photon + '/api/?q=' + encodeURIComponent(s) + '&limit=8&lat=' + c.lat.toFixed(4) + '&lon=' + c.lng.toFixed(4), 8000).then(function (j) { servers.ok('photon'); gotPlaces(w, s, photonPlaces(j)); })
      .catch(function () { if (inputOf(w).value.trim() === s && field === w) searchDown(w, s); lastQ = ''; });
  }, 350);
  /** The spare search never runs while typing (rule of Nominatim): only after Enter or a tap. */
  function spareSearch() {
    var w = field, s = inputOf(w).value.trim(), c = map.getCenter(); if (s.length < 3) return;
    searchMsg(w, s, 'Mencari di server cadangan…');
    nominatim(SV.searchUrl(CFG.nominatim, s, { lat: c.lat, lon: c.lng }, LANG)).then(function (j) { servers.miss('photon'); servers.miss('photon'); gotPlaces(w, s, SV.places(j)); })
      .catch(function () { if (inputOf(w).value.trim() === s && field === w) searchMsg(w, s, 'Pencarian gagal. Periksa koneksi internet.'); });
  }
  [['to', q, 'qClear'], ['from', qFrom, 'qFromClear']].forEach(function (x) {
    var w = x[0], inp = x[1];
    inp.addEventListener('input', function () { field = w; $(x[2]).hidden = !inp.value; found = []; if (inp.value.trim().length < 3) { lastQ = ''; showList(quickHTML(w, inp.value)); } doSearch(); });
    inp.addEventListener('focus', function () { openField(w); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (found[0] && field === w) choose(0); else if (results.querySelector('[data-a="spare"]')) spareSearch(); else { lastQ = ''; doSearch(); } } });
  });
  results.addEventListener('click', function (e) {
    var li = e.target.closest('[data-a],li[data-i]'); if (!li) return;
    if (li.dataset.i != null) return choose(+li.dataset.i);
    var a = li.dataset.a;
    if (a === 'spare') { e.stopPropagation(); spareSearch(); return; }
    if (a === 'favcancel') { endFav(); results.hidden = true; q.blur(); syncOD(); return; }
    if (a === 'rdel') { e.stopPropagation(); recent = RC.remove(recent, +li.dataset.r); set('recent', recent); openField(field); return; }
    if (a === 'rclear') { if (confirm(t('Hapus semua riwayat pencarian di HP ini?'))) { recent = []; set('recent', recent); toast('Riwayat pencarian dihapus'); } openField(field); return; }
    if (a === 'recent') { var x = recent[+li.dataset.r]; if (x) setEnd(field, { lat: x.lat, lon: x.lon, name: x.name, addr: x.addr }); return; }
    if (a === 'fav') {
      var k = li.dataset.f, f = fav(k);
      if (f) setEnd(field, { lat: f.lat, lon: f.lon, name: f.name, addr: f.addr, fav: k });
      else askFav(k);
      return;
    }
    if (a === 'me') setEnd(field, ME);
    else if (a === 'peer') { var pp = peers[li.dataset.k]; if (pp && pp.pos) setEnd(field, { lat: pp.pos.lat, lon: pp.pos.lon, name: pp.name, peer: li.dataset.k }); }
    else { results.hidden = true; inputOf(field).blur(); $('sheet').hidden = true; document.body.classList.remove('sheet-open'); mapPick = field; toast(field === 'from' ? 'Ketuk peta untuk memilih lokasi awal' : 'Ketuk peta untuk memilih tujuan', 6000); }
  });
  $('qClear').onclick = function () { if (saveAs) { askFav(saveAs); return; } q.value = ''; $('qClear').hidden = true; results.hidden = true; found = []; lastQ = ''; rt.to = null; stopNav(); clearRoute(); clearPlace(); closeSheet(); syncOD(); };
  $('qFromClear').onclick = function () { setEnd('from', ME); };
  $('qSwap').onclick = function () { var t = rt.from; rt.from = rt.to || ME; rt.to = t && !t.me ? t : (rt.to ? ME : null); if (!rt.to) { syncOD(); return; } planRoute(); };
  // (a tapped choice that rebuilt the list is no longer on the page: that is not a tap outside, 2.18.1)
  document.addEventListener('click', function (e) { if (!e.target.isConnected || e.target.closest('.top')) return; results.hidden = true; if (saveAs) endFav(); });
  function choose(i) { var r = found[i]; if (!r) return; setEnd(field, r); }
  /** Set Rumah or Kantor: the next place picked in the search is saved (not routed to). */
  function askFav(k) {
    saveAs = k; field = 'to'; q.value = ''; $('qClear').hidden = true; found = []; lastQ = '';
    q.placeholder = k === 'home' ? t('Cari alamat rumah, lalu pilih') : t('Cari alamat kantor, lalu pilih'); q.focus();
    showList('<li class="s">' + (k === 'home' ? 'Ketik alamat rumah lalu pilih dari daftar.' : 'Ketik alamat kantor lalu pilih dari daftar.') + ' <button class="link" data-a="favcancel">Batal</button></li>');
  }
  function saveFav(k, pt) {
    set(k, { lat: +pt.lat.toFixed(6), lon: +pt.lon.toFixed(6), name: String(pt.name || '').slice(0, 120), addr: String(pt.addr || '').slice(0, 200) });
    toast(FAV[k].icon + ' ' + t('Disimpan sebagai {x}. Pilih di kolom pencarian kapan saja.', { x: t(FAV[k].label) }), 4000);
  }
  function endFav() { saveAs = null; q.placeholder = t('Cari tujuan atau alamat'); }
  /** Set start or destination from the top bar, then show the route (or the place when only one end is known). */
  function setEnd(w, pt) {
    results.hidden = true; inputOf(w).blur(); found = []; lastQ = '';
    if (saveAs && !pt.me && !pt.peer) { saveFav(saveAs, pt); endFav(); syncOD(); return; }
    endFav(); remember(pt);
    if (w === 'to' && pt.me && rt.from.me) { toast('Tujuan sama dengan lokasi awal.'); syncOD(); return; }
    rt[w] = pt; syncOD();
    if (rt.to) { stopNav(); planRoute(); if (!pt.me) map.flyTo({ center: [pt.lon, pt.lat], zoom: Math.max(map.getZoom(), 14) }); }
    else { endpointMarkers(); if (!pt.me) map.flyTo({ center: [pt.lon, pt.lat], zoom: Math.max(map.getZoom(), 15) }); plannerSheet(t('Lokasi awal: {x}. Sekarang isi kolom "Ke" di atas.', { x: esc(ptName(pt)) })); }
  }
  function syncOD() {
    qFrom.value = rt.from && !rt.from.me ? rt.from.name : ''; $('qFromClear').hidden = !qFrom.value;
    q.value = rt.to ? (rt.to.me ? t('Posisi saat ini') : rt.to.name) : ''; $('qClear').hidden = !q.value;
  }

  /* ---------------- place ---------------- */
  function clearPlace() { if (placeMarker) placeMarker.remove(); placeMarker = null; place = null; }
  function showPlace(p, fly) {
    stopNav(); clearRoute(); if (fromMarker) fromMarker.remove();
    place = p;
    if (!placeMarker) { var el = document.createElement('div'); el.className = 'pin'; el.textContent = '📍'; placeMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }); }
    placeMarker.setLngLat([p.lon, p.lat]).addTo(map);
    if (fly) map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 15) });
    var d = me.pos ? t('{d} dari Anda', { d: G.fmtDist(G.dist(me.pos, p)) }) : '';
    openSheet('<h2>' + esc(p.name) + '</h2><div class="sub">' + esc(p.addr) + (d ? '<br>' + esc(d) : '') + '</div>' +
      '<div class="row"><button class="btn primary" id="pRoute">🧭 Rute ke sini</button><button class="btn" id="pFrom">🟢 Dari sini</button><button class="btn" id="pShare">📤 Bagikan</button><button class="btn" id="pSave">⭐ Simpan</button></div>', 'place');
    $('pRoute').onclick = function () { routeTo(p); };
    $('pFrom').onclick = function () { setEnd('from', p); };
    $('pShare').onclick = function () { goChat('group', locText(p.name, p)); };
    $('pSave').onclick = function () {
      openModal('<h1>⭐ Simpan tempat</h1><p class="sub">' + esc(p.name) + '</p><div class="row"><button class="btn" id="svHome">🏠 Jadikan Rumah</button><button class="btn" id="svWork">💼 Jadikan Kantor</button></div><div class="row"><button class="btn" id="svNo">Batal</button></div>');
      $('svHome').onclick = function () { saveFav('home', p); closeModal(); };
      $('svWork').onclick = function () { saveFav('work', p); closeModal(); };
      $('svNo').onclick = closeModal;
    };
  }
  function locText(name, p) { return '📍 ' + clean(name, 80) + '\nhttps://www.openstreetmap.org/?mlat=' + p.lat.toFixed(5) + '&mlon=' + p.lon.toFixed(5) + '#map=17/' + p.lat.toFixed(5) + '/' + p.lon.toFixed(5); }

  /* ---------------- routing ---------------- */
  var mode = get('mode', 'moto');
  function clearRoute() { planNo++; route = null; drawRoute(null); }
  /* Start and destination: { me: true } = current position, else { lat, lon, name, peer? }. */
  var ME = { me: true, name: 'Posisi saat ini' };
  var rt = { from: ME, to: null }, fromMarker = null, mapPick = null;
  function ptName(x) { return x ? (x.me ? '📍 Posisi saat ini' : x.name) : ''; }
  function ptPos(x) { return x.me ? (me.pos ? { lat: me.pos.lat, lon: me.pos.lon } : null) : { lat: x.lat, lon: x.lon }; }
  /* Stops on the way (2.16.0). They belong to one destination: with another destination they are gone. */
  function stops() { return rt.via && rt.viaFor === rt.to && rt.to ? rt.via : []; }
  function setStops(list) { rt.via = list; rt.viaFor = rt.to; }
  function addStop(p) {
    if (!route || !rt.to) return;
    var c = route.geometry.coordinates, cum = routeCum(), was = stops().slice(), list = was.concat([p]);
    list.forEach(function (x) { x.s = CD.traffic.project(x, c, cum).s; });
    changeStops(list.sort(function (a, b) { return a.s - b.s; }), was, t('{x} ditambahkan sebagai tempat singgah.', { x: p.name }));
  }
  function changeStops(list, was, msg) {
    var old = route, wasNav = nav; setStops(list);
    if (nav) { nav.lastReroute = Date.now(); closeSheet(); toast('Menghitung ulang rute…'); }
    planRoute(nav || (old && old.noToll)).then(function (r) {
      if (nav && nav === wasNav && r) { nav.i = 0; nav.said = {}; toast(msg, 3500); keepTrip(); navTick(); }
      else if (!r && route === old && old) { setStops(was); toast('Rute tidak ditemukan atau server rute sedang sibuk. Coba lagi sebentar lagi.', 4000); if (!nav) renderRoute(); }
      // without navigation the route sheet itself shows the stop
    });
  }
  var stopMarks = [];
  function drawStops() {
    stopMarks.forEach(function (m) { m.remove(); }); stopMarks = [];
    if (route) stops().forEach(function (x) { var el = document.createElement('div'); el.className = 'rpt-mk stop'; el.textContent = x.icon || '📌'; stopMarks.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([x.lon, x.lat]).addTo(map)); });
  }
  function stopsLine() {
    return stops().map(function (x, i) { return '<div class="toll stopl"><span>' + (x.icon || '📌') + ' ' + t('Singgah di {x}', { x: '<b translate="no">' + esc(x.name) + '</b>' }) + '</span><button class="link" data-stop="' + i + '">' + t('Hapus') + '</button></div>'; }).join('');
  }
  function wireStops() {
    Array.prototype.forEach.call(document.querySelectorAll('#sheetBody [data-stop]'), function (b) {
      b.onclick = function () { var was = stops(); changeStops(was.filter(function (x, i) { return i !== +b.dataset.stop; }), was, t('Tempat singgah dihapus.')); };
    });
  }
  /** While navigating: a stop is done when you stand still next to it or drove past its point on the route. */
  function checkStops(p) {
    var v = stops(); if (!v.length || !nav) return;
    var past = 0; for (var i = 0; i <= nav.i; i++) if (route.steps[i].code === 'stop') past++;
    var done = Math.max(0, past - (route.stopsDone || 0)); // stops this route has already counted
    if (!done && G.dist(p, v[0]) < 60 && (p.spd == null || p.spd < 10)) done = 1;
    if (!done) return;
    route.stopsDone = (route.stopsDone || 0) + done; setStops(v.slice(done)); drawStops();
    if (trip && trip.active) { trip = Object.assign({}, trip, { stops: stops(), route: Object.assign({}, trip.route, { stopsDone: route.stopsDone }) }); putTrip(); } // resumed later: not announced again
    toast(t('Tiba di tempat singgah: {x}', { x: v[0].name }), 4000); return LG.phrase(LANG, 'stopArrived');
  }
  function routeTo(dest) { remember(dest); rt.to = dest; return planRoute(); }
  function odHTML() {
    return '';
    return '<div class="od"><div class="odcol"><button class="odf" id="odFrom"><span>Dari</span><b>' + esc(ptName(rt.from)) + '</b></button>' +
      '<button class="odf" id="odTo"><span>Ke</span><b>' + (rt.to ? esc(ptName(rt.to)) : '<i>Pilih tujuan…</i>') + '</b></button></div>' +
      '<button class="icon odsw" id="odSwap" aria-label="Tukar titik awal dan tujuan" title="Tukar">⇅</button></div>';
  }
  function wireOD() {
    if (!$('odFrom')) return;
    $('odFrom').onclick = function () { pickEndpoint('from'); };
    $('odTo').onclick = function () { pickEndpoint('to'); };
    $('odSwap').onclick = function () { if (!rt.to) return; var t = rt.from; rt.from = rt.to; rt.to = t; planRoute(); };
  }
  function endpointMarkers() {
    if (rt.to && !rt.to.me) {
      if (!placeMarker) { var el = document.createElement('div'); el.className = 'pin'; el.textContent = '📍'; placeMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }); }
      placeMarker.setLngLat([rt.to.lon, rt.to.lat]).addTo(map);
    } else if (placeMarker) placeMarker.remove();
    if (rt.from && !rt.from.me) {
      if (!fromMarker) { var e2 = document.createElement('div'); e2.className = 'start-pin'; fromMarker = new maplibregl.Marker({ element: e2 }); }
      fromMarker.setLngLat([rt.from.lon, rt.from.lat]).addTo(map);
    } else if (fromMarker) fromMarker.remove();
  }
  function plannerSheet(msg) {
    openSheet('<h2>' + (rt.to ? t('Rute ke {x}', { x: esc(trT(ptName(rt.to))) }) : 'Rute') + '</h2>' + (msg ? '<div class="sub">' + msg + '</div>' : ''), 'route');
  }
  /** Choose a start or destination: current position, an online person, search, or a tap on the map. */
  function pickEndpoint(which) {
    var people = Object.keys(peers).filter(function (k) { return peers[k].pos; }).slice(0, 6);
    openModal('<h1>' + (which === 'from' ? '🟢 Titik awal' : '📍 Tujuan') + '</h1>' +
      '<label class="field"><input type="text" id="pkQ" placeholder="Cari tempat atau alamat" autocomplete="off" enterkeyhint="search"></label>' +
      '<ul class="people pk" id="pkL"><li data-a="me"><span class="av">📍</span><div class="nm">Posisi saat ini</div></li>' +
      '<li data-a="map"><span class="av">🗺️</span><div class="nm">Pilih di peta</div></li>' +
      people.map(function (k) { return '<li data-a="peer" data-k="' + k + '">' + avHTML(peers[k].av) + '<div><div class="nm">' + esc(peers[k].name) + '</div><div class="meta">Posisi orang ini sekarang</div></div></li>'; }).join('') +
      '</ul><ul class="people pk" id="pkR"></ul><div class="row"><button class="btn" id="pkCancel">Batal</button></div>');
    var res = [];
    function done(pt) { closeModal(); rt[which] = pt; planRoute(); }
    $('pkCancel').onclick = closeModal;
    $('pkL').onclick = function (e) {
      var li = e.target.closest('li[data-a]'); if (!li) return;
      if (li.dataset.a === 'me') { startGPS(); done(ME); }
      else if (li.dataset.a === 'peer') { var pp = peers[li.dataset.k]; if (pp && pp.pos) done({ lat: pp.pos.lat, lon: pp.pos.lon, name: pp.name, peer: li.dataset.k }); }
      else { closeModal(); $('sheet').hidden = true; document.body.classList.remove('sheet-open'); mapPick = which; toast(which === 'from' ? 'Ketuk peta untuk memilih lokasi awal' : 'Ketuk peta untuk memilih tujuan', 6000); }
    };
    $('pkR').onclick = function (e) { var li = e.target.closest('li[data-i]'); if (li) done(res[+li.dataset.i]); };
    var last = '';
    var search = debounce(function () {
      var v = $('pkQ') && $('pkQ').value.trim(); if (!v || v.length < 3 || v === last) return; last = v;
      var c = map.getCenter();
      fetchJSON(CFG.photon + '/api/?q=' + encodeURIComponent(v) + '&limit=8&lat=' + c.lat.toFixed(4) + '&lon=' + c.lng.toFixed(4), 10000).then(function (j) {
        if (!$('pkR') || $('pkQ').value.trim() !== v) return;
        res = (j.features || []).map(function (f) { var t = photonText(f); return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], name: t.title, addr: t.sub }; }).filter(function (x) { return x.name; });
        $('pkR').innerHTML = trH(res.length ? res.map(function (r, i) { return '<li data-i="' + i + '"><span class="av">🔎</span><div style="min-width:0"><div class="nm">' + esc(r.name) + '</div><div class="meta">' + esc(r.addr) + '</div></div></li>'; }).join('') : '<li class="meta">Tidak ditemukan.</li>');
      }).catch(function () { if ($('pkR')) $('pkR').innerHTML = trH('<li class="meta">Pencarian gagal. Periksa koneksi.</li>'); last = ''; });
    }, 350);
    $('pkQ').addEventListener('input', search);
    $('pkQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (res[0]) done(res[0]); else { last = ''; search(); } } });
  }
  map.on('click', function (e) {
    if (!mapPick) return;
    var which = mapPick, ll = e.lngLat; mapPick = null;
    var pt = { lat: ll.lat, lon: ll.lng, name: ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5) };
    rt[which] = pt; planRoute();
    whatIsAt(pt).then(function (x) { if (!x || rt[which] !== pt) return; pt.name = x.name; syncOD(); }).catch(function () {});
  });
  /* ---------------- land + sea trips (2.11.0) ---------------- */
  var SEA = null, navPort = null, seaNoRoad = false, forcePort = null;
  function seaNM(a, b) {
    if (!SEA) {
      var by = {}; window.MeikoData.ports.all().forEach(function (p) { by[p.id] = p; });
      SEA = window.MeikoCore.seadist.create(window.MeikoData.distances, function (x, y) { return by[x] && by[y] ? CD.multi.dist(by[x], by[y]) / 1852 : null; });
    }
    var v = SEA.best(a, b); if (v != null) return v;
    var r = SEA.route(a, b); return r ? r.nm : null;
  }
  /** One road leg (Valhalla only: the OSRM fallback happily routes over the sea). */
  function roadLeg(a, b, gol) {
    return fetchJSON(G.valhallaUrl(CFG.valhalla, mode, a, b, { noToll: mode === 'moto' }), 25000).then(function (j) {
      var r = G.fromValhalla(j); if (!r) throw new Error('noroute'); r.tollCost = G.tollCost(r.toll, gol); return r;
    });
  }
  /**
   * Road to a port, ship, road from a port. The two best port pairs by estimate are routed on the road and the
   * faster one wins (a road leg that needs a ferry counts 3 h extra: waiting at the harbour). force = {a, b} keeps a pair.
   */
  function seaTrip(from, dest, gol, force) {
    seaNoRoad = false;
    if (!window.MeikoData || !window.MeikoData.ports || !window.MeikoCore || !CD.multi) return Promise.resolve(null);
    var kmh = mode === 'foot' ? 4.5 : mode === 'bike' ? 14 : 45, ports = window.MeikoData.ports.all();
    var all = CD.multi.candidates(from, dest, ports, seaNM, { landKmh: kmh, max: 4 });
    if (!all.length) return Promise.resolve(null);
    var pick = force ? all.filter(function (c) { return c.a.id === force.a.id && c.b.id === force.b.id; }) : [];
    var tryC = (pick.length ? pick : all).slice(0, 2);
    return Promise.all(tryC.map(function (c) {
      return Promise.all([roadLeg(from, c.a, gol), roadLeg(c.b, dest, gol)]).then(function (L) {
        var m = CD.multi.combine(L[0], L[1], c);
        m.score = m.duration + c.pen + (L[0].hasFerry ? 3 * 3600 : 0) + (L[1].hasFerry ? 3 * 3600 : 0);
        return m;
      }, function () { return null; });
    })).then(function (ms) {
      ms = ms.filter(Boolean).sort(function (x, y) { return x.score - y.score; });
      if (!ms.length) { seaNoRoad = true; return null; }
      var m = ms[0];
      m.dest = dest; m.to = rt.to; m.from = rt.from; m.tollCost = G.tollCost(m.toll, gol);
      m.alts = all.filter(function (c) { return !(c.a.id === m.port.a.id && c.b.id === m.port.b.id); }).slice(0, 3);
      return m;
    });
  }
  /** One line for the small route sheet; the details are under "Langkah". */
  function seaShort(r) {
    return '<div class="toll sea">' + t('⛴️ Kapal <b>{a} → {b}</b> ±{t}', { a: '<span translate="no">' + esc(r.port.a.name) + '</span>', b: '<span translate="no">' + esc(r.port.b.name) + '</span>', t: G.fmtDur(r.seaSec) }) +
      ' · <small>' + t('perkiraan, bukan jadwal kapal') + '</small></div>';
  }
  /** The land + sea part of the route sheet. */
  function seaInfo(r) {
    if (!r.multi) return '';
    var P = r.port, alts = (r.alts || []).map(function (c, i) {
      return '<button class="btn sm" data-alt="' + i + '">⚓ <span translate="no">' + esc(c.a.name) + ' → ' + esc(c.b.name) + '</span> · ±' + G.fmtDur(c.estSec - (c.pen || 0)) + '</button>';
    }).join('');
    return '<div class="toll sea">' + t('⛴️ Jalur laut: <b>{a} → {b}</b>, ±{nm} NM ({km}), sekitar <b>{t}</b> dengan kapal (perkiraan {kn} knot).', {
        a: '<span translate="no">' + esc(P.a.name) + '</span>', b: '<span translate="no">' + esc(P.b.name) + '</span>', nm: Math.round(P.nm).toLocaleString(LANG === 'id' ? 'id-ID' : 'en-US'),
        km: G.fmtDist(r.seaM), t: G.fmtDur(r.seaSec), kn: CD.multi.SHIP_KN }) +
      '<br>' + t('🚗 Darat: {a} ke pelabuhan, {b} dari pelabuhan.', { a: G.fmtDist(r.legs[0].distance), b: G.fmtDist(r.legs[1].distance) }) +
      '<br><small>' + t('Ini perkiraan, bukan jadwal kapal. Kapal penumpang (mis. Pelni) tidak berangkat setiap hari: cek jadwal dan tiket di pelabuhan atau situs operator. Waktu menunggu kapal belum dihitung.') + '</small></div>' +
      (alts ? '<div class="sub" style="margin:6px 0 2px">' + t('Pelabuhan lain:') + '</div><div class="row alts">' + alts + '</div>' : '');
  }
  var gpsWait = null, planNo = 0; // planNo: an answer that comes after a newer request (or after Selesai) is ignored (2.14.0)
  function planRoute(keepChoice) {
    var no = ++planNo; clearInterval(gpsWait);
    endpointMarkers(); syncOD(); wireModes();
    if (!rt.to) { if (!nav) plannerSheet('Isi kolom "Ke" di atas untuk melihat rute.'); return Promise.resolve(null); }
    if ((rt.from.me || rt.to.me) && !me.pos) {
      startGPS(); if (!nav) plannerSheet('Menunggu lokasi Anda…');
      // one waiting timer at a time (2.12.1: each tap used to add another, and each one planned the route again)
      clearInterval(gpsWait);
      var tries = 0, iv = gpsWait = setInterval(function () { 
        if (me.pos) { clearInterval(iv); planRoute(keepChoice); return; }
        if (++tries !== 30 || !rt.to || nav) return;
        // A first fix can take minutes: the wait goes on and the route comes by itself (2.18.1). Refused: it never comes.
        if (geoDenied) clearInterval(iv);
        plannerSheet(geoDenied ? 'Lokasi Anda belum ditemukan. Pilih titik awal lain atau aktifkan GPS.' : 'Masih mencari lokasi Anda. Rute muncul sendiri begitu GPS ditemukan. Pastikan lokasi HP menyala, atau pilih titik awal lain.');
      }, 500);
      return Promise.resolve(null);
    }
    var from = ptPos(rt.from), dest = navPort ? { lat: navPort.lat, lon: navPort.lon } : ptPos(rt.to); dest.name = navPort ? navPort.name : rt.to.me ? t('Posisi saat ini') : rt.to.name;
    if (G.dist(from, dest) < 15) { if (!nav) plannerSheet('Titik awal dan tujuan sama. Pilih titik lain.'); return Promise.resolve(null); }
    if (!nav) plannerSheet(t('Menghitung rute {x}…', { x: t(G.MODES[mode].label).toLowerCase() }));
    var md = G.MODES[mode], gol = (profile && profile.gol) || 1, via = stops();
    function osrm(noToll, alts) {
      return fetchJSON(G.routeUrl(CFG.osrm, mode, from, dest, { noToll: noToll, alts: alts && !via.length, via: via }), 20000).then(function (j) {
        if (!j || j.code !== 'Ok' || !j.routes || !j.routes[0]) throw new Error(j && j.code || 'noroute');
        return j.routes.slice(0, 3).map(function (r, i) { var o = osrmOne(r); if (i) o.alt = true; return o; });
      });
    }
    function osrmOne(r) {
      var steps = [].concat.apply([], r.legs.map(function (l) { return l.steps; })), ferry = false;
        steps.forEach(function (st) {
          st.toll = (st.intersections || []).some(function (x) { return x.classes && x.classes.indexOf('toll') >= 0; });
          if (st.mode === 'ferry') { st.ferry = true; ferry = true; }
          st.text = G.stepText(st); st.code = LG.osrmCode(st); st.exit = (st.maneuver && st.maneuver.exit) || 0;
        });
        r.legs.slice(0, -1).forEach(function (l, i) { if (l.steps.length) G.markStop(l.steps[l.steps.length - 1], via[i]); });
        return { geometry: r.geometry, distance: r.distance, duration: r.duration * (md.factor || 1), steps: steps, toll: G.tollMetres(steps), hasFerry: ferry, engine: 'osrm' };
    }
    /** One request; with alts it also asks for up to 2 other roads (not while navigating: a reroute takes the best). */
    function one(noToll, alts) {
      return SV.chain(servers, [
        { name: 'valhalla', run: function () {
          return fetchJSON(G.valhallaUrl(CFG.valhalla, mode, from, dest, { noToll: noToll, avoid: closedReports(), alts: alts && !via.length ? 2 : 0, via: via }), 15000).then(function (j) {
            var rs = G.fromValhallaAll(j, via); if (!rs.length) throw new Error('noroute'); return rs;
          });
        } },
        { name: 'osrm', run: function () { return osrm(noToll, alts); } }
      ]).then(function (rs) {
        return rs.map(function (r) {
          r.dest = dest; r.to = navPort ? { lat: navPort.lat, lon: navPort.lon, name: navPort.name } : rt.to; r.from = rt.from; r.noToll = !!noToll; r.tollCost = G.tollCost(r.toll, gol);
          if (mode === 'moto' && r.toll.m > 200) r.warnToll = true;
          return r;
        });
      });
    }
    var want = mode === 'car' ? [false, true] : mode === 'moto' ? [true] : [false];
    var seq = mode === 'car' && route && keepChoice ? (route.noToll ? [true] : [false]) : want;
    return Promise.all(seq.map(function (nt, i) { return one(nt, !nav && i === 0).catch(function () { return null; }); })).then(function (rs) {
      // best first, then the other roads; the same road found twice (or the "no toll" road equal to the fastest) is shown once
      var all = [].concat.apply([], rs.filter(Boolean)), opts = [];
      all.forEach(function (o) { if (opts.length < 4 && !opts.some(function (k) { return G.sameRoute(o, k) && G.sameRoute(k, o); })) opts.push(o); });
      if (opts.length > 1) { var best = opts[0]; opts = [best].concat(opts.slice(1).sort(function (a, b) { return a.duration - b.duration; })); }
      if (navPort || via.length || !CD.multi.worth(from, dest, opts[0] || null)) return opts;
      if (!nav) plannerSheet(t('Mencari rute darat + laut lewat pelabuhan…'));
      var forced = forcePort || (keepChoice && route && route.multi ? route.port : null); forcePort = null;
      return seaTrip(from, dest, gol, forced).then(function (m) {
        if (!m) return opts;
        if (forced) return [m].concat(opts); // a port pair the user picked (or kept while replanning)
        // no road, or a road that already crosses long stretches of sea: the land + sea trip comes first
        if (!opts.length || CD.multi.ferryMetres(opts[0]) > 60000) return [m].concat(opts);
        return opts.concat([m]);
      });
    }).then(function (opts) {
      if (no !== planNo) return null;
      if (!opts.length) throw new Error('noroute');
      var pr = probesNow();
      var ri = rptInputs(), avoided = closedReports().map(function (x) { return x.id; });
      opts.forEach(function (o) { o.options = opts; o.avoided = avoided; o.traffic = o.multi ? null : CD.traffic.estimate(o, { probes: pr, reports: ri, now: new Date() }); });
      route = opts[0]; route.at = Date.now();
      drawRoute(route);
      if (!nav) renderRoute(); // opens the small route sheet, then fits the whole route above it
      if (!nav && !navPort && !route.multi && !via.length) addLearned(no, opts, from, dest, gol);

      return route;
    }).catch(function () {
      if (nav || no !== planNo) return null;
      return savedRoute(dest).then(function (r) {
        if (nav || no !== planNo) return null;
        if (!r) return planFailed();
        route = r; drawRoute(route); renderRoute(); toast('Server rute tidak terjangkau. Rute yang tersimpan di HP dipakai.', 4500); return route;
      });
    });
    function planFailed() {
      if (noNet()) { plannerSheet('Tidak ada internet, jadi rute baru belum bisa dihitung.<div class="row"><button class="btn" id="rAgain">Coba lagi</button></div>'); $('rAgain').onclick = function () { planRoute(); }; return null; }
      if (seaNoRoad) { plannerSheet(t('Tidak ada jalan darat ke tujuan ini, juga tidak dari pelabuhan terdekat. Tujuan ini mungkin hanya bisa dicapai dengan pesawat atau kapal lokal.')); return null; }
      if (route && route.to !== rt.to) { route = null; drawRoute(null); } // not the line to the place before this one
      plannerSheet('Rute tidak ditemukan atau server rute sedang sibuk. Coba lagi sebentar lagi.<div class="row"><button class="btn" id="rAgain">Coba lagi</button></div>');
      $('rAgain').onclick = function () { planRoute(); };
      return null;
    }
  }
  /**
   * Roads CUMIE learned from its users' trips (2.15.0, js/core/learned.js). When one could make this trip faster, the
   * roads to and from it are asked from Valhalla and the result is added as one more choice. It is never chosen by
   * itself: the route server does not know this road, so the driver decides.
   */
  function addLearned(no, opts, from, dest, gol) {
    var L = CD.learned, avoid = closedReports(), best = Math.min.apply(null, opts.map(function (o) { return o.duration; }));
    var pick = L.pick(L.read(localStorage), mode, from, dest, { duration: best, closed: avoid });
    if (!pick.length) return;
    function leg(a, b) {
      if (G.dist(a, b) < 15) return Promise.resolve(null); // starts or ends right at the learned road
      return fetchJSON(G.valhallaUrl(CFG.valhalla, mode, a, b, { noToll: mode === 'moto', avoid: avoid }), 25000).then(function (j) { var r = G.fromValhalla(j); if (!r) throw new Error('noroute'); return r; });
    }
    Promise.all(pick.map(function (road) {
      return Promise.all([leg(from, road.a), leg(road.b, dest)]).then(function (x) { return L.join(x[0], road, x[1], mode); }).catch(function () { return null; });
    })).then(function (rs) {
      var r = rs.filter(function (x) { return x && x.duration < best * 0.95 && !x.hasFerry; }).sort(function (a, b) { return a.duration - b.duration; })[0];
      if (!r || no !== planNo || nav || !route || route.options !== opts || $('sheet').hidden) return;
      r.dest = dest; r.to = rt.to; r.from = rt.from; r.noToll = mode === 'moto'; r.tollCost = G.tollCost(r.toll, gol); r.warnToll = mode === 'moto' && r.toll.m > 200;
      r.options = opts; r.avoided = opts[0].avoided;
      r.traffic = CD.traffic.estimate(r, { probes: probesNow(), reports: rptInputs(), now: new Date() });
      opts.push(r); drawRoute(route); renderRoute();
    });
  }
  /** What the users travelled by on the learned road (asked by Meiko 2026-12-29). A road is only offered for that same vehicle. */
  function learnedBy(r) { var k = r.learned.m; return k === 'foot' ? t('🚶 Jalan kaki') : G.MODES[k].icon + ' ' + t(G.MODES[k].label); }
  function learnedLine(r) {
    if (!r.learned) return '';
    return '<div class="toll"><b>' + t('Dilalui pengguna dengan: {v}', { v: learnedBy(r) }) + '</b><br>👥 ' + t('Rute ini lewat jalan sepanjang {d} yang dipelajari dari perjalanan pengguna CUMIE. Jalan ini belum ada atau masih ditandai tertutup di peta. Ikuti rambu di lapangan; tol di jalan ini tidak diketahui.', { d: G.fmtDist(r.learned.d) }) + '</div>';
  }
  /** Show the whole route between the top bar (or the nav banner) and the sheet. */
  function fitRoute() {
    if (!route) return;
    var b = new maplibregl.LngLatBounds(); route.geometry.coordinates.forEach(function (c) { b.extend(c); });
    var top = (nav ? $('navBanner').offsetHeight + 20 : $('topCard').getBoundingClientRect().bottom) + 24;
    var bottom = ($('sheet').hidden ? 0 : $('sheet').offsetHeight) + 30, h = window.innerHeight;
    if (top + bottom > h - 120) bottom = Math.max(30, h - 120 - top);
    map.fitBounds(b, { padding: { top: Math.max(40, top), bottom: bottom, left: 40, right: 90 }, maxZoom: 17, pitch: 0, bearing: 0, duration: 600 });
  }
  function modesHTML() {
    return '<div class="modes">' + Object.keys(G.MODES).map(function (k) { var m = G.MODES[k]; return '<button data-m="' + k + '" class="' + (k === mode ? 'on' : '') + '">' + m.icon + ' ' + t(m.label) + '</button>'; }).join('') + '</div>';
  }
  function wireModes() {
    $('topModes').innerHTML = trH(modesHTML()).replace(/^<div class="modes">|<\/div>$/g, '');
    Array.prototype.forEach.call(document.querySelectorAll('#topModes button'), function (b) { b.onclick = function () { mode = b.dataset.m; set('mode', mode); wireModes(); if (rt.to) planRoute(); }; });
  }
  /** Button title: the first road is the suggested one; the others are named by a road only they use ("Lewat Jl. X"). */
  function optLabel(o, i, opts) {
    if (o.multi) return t('⛴️ Darat + laut');
    if (o.learned) return t('👥 Jalan dari pengguna');
    var road = opts.filter(function (x) { return !x.multi; });
    if (o === road[0]) return opts.some(function (x) { return x.learned; }) ? t('Rute biasa') : t('Rute tercepat');
    var via = G.viaName(o, road);
    if (via) return t('Lewat {x}', { x: '<span translate="no">' + esc(via) + '</span>' });
    return o.noToll && o.toll.m <= 200 ? t('Tanpa tol') : t('Alternatif {n}', { n: road.indexOf(o) });
  }
  function tollLine(o) {
    var ferry = o.hasFerry ? '<div class="toll">⛴️ Rute ini menyeberang dengan kapal ferry. Cek jadwal dan tiket kapal.</div>' : '';
    if (o.multi) ferry = '';
    if (o.toll.m <= 200) return (mode === 'moto' && !o.learned ? '<div class="toll ok">🏍️ Rute motor tidak lewat jalan tol</div>' : '') + ferry;
    if (mode === 'moto') return '<div class="toll">⚠️ Tidak ditemukan rute motor tanpa tol. Motor dilarang masuk tol: ikuti rambu dan cari jalan lain.</div>' + ferry;
    return '<div class="toll">🛣️ ' + t('Lewat tol ±{d} · perkiraan biaya <b>{c}</b> (Gol. {g})', { d: G.fmtDist(o.toll.m), c: G.rupiah(o.tollCost), g: (profile && profile.gol) || 1 }) + '</div>' + ferry;
  }
  function renderRoute() {
    var r = route, opts = r.options || [r], min = routeMin; // a new route starts small
    var alt = opts.length > 1 ? '<div class="opts">' + opts.map(function (o, i) {
      return '<button data-o="' + i + '" class="' + (o === r ? 'on' : '') + '"><b>' + optLabel(o, i, opts) + '</b><span>' + G.fmtDur(etaSec(o)) + ' · ' + G.fmtDist(o.distance) + '</span><span>' + (o.toll.m > 200 ? G.rupiah(o.tollCost) : o.learned ? learnedBy(o) : 'Gratis') + '</span></button>';
    }).join('') + '</div>' : '';
    var steps = r.steps.map(function (s) { var tl = s.toll && !s.ferry; return '<li><span>' + (tl ? '🛣️ ' : '') + esc(T(s)) + '</span><span class="d">' + (s.distance ? G.fmtDist(s.distance) : '') + '</span></li>'; }).join('');
    var canNav = r.from && r.from.me && !(r.to && r.to.me);
    openSheet('<h2>' + t('Rute ke {x}', { x: esc(trT(ptName(r.to))) }) + '</h2>' + (r.from && !r.from.me ? '<div class="sub" style="margin:0 0 4px">' + t('dari {x}', { x: esc(r.from.name) }) + '</div>' : '') + alt +
      '<div class="big">' + G.fmtDur(etaSec(r)) + ' <small>(' + G.fmtDist(r.distance) + ')</small></div>' + (r.multi ? seaShort(r) : stopsLine() + '<div id="rRain">' + RX.rainLine(r) + '</div>' + learnedLine(r) + reportsLine(r) + trafficLine(r) + tollLine(r)) +

      '<div class="row">' + (canNav ? '<button class="btn primary" id="rGo">' + (r.multi ? t('▶ Mulai ke pelabuhan') : '▶ Mulai') + '</button>' : '') + (r.multi ? '' : '<button class="btn" id="rAlong">🔎 ' + t('Cari di rute') + '</button>') + '<button class="btn" id="rBack">Kembali</button><button class="btn more-btn" id="rMore">' + (min ? t('Langkah ▴') : t('Sembunyikan ▾')) + '</button></div>' +
      '<div class="more">' + (r.multi ? seaInfo(r) + reportsLine(r) + trafficLine(r) + tollLine(r) : '') + (canNav ? '' : '<p class="note">Navigasi belokan langsung hanya tersedia jika titik awal = posisi saat ini.</p>') +
      '<ol class="steps" translate="no">' + steps + '</ol><p class="note">' + t('Rute dari {e} (FOSSGIS) / OpenStreetMap.', { e: r.engine === 'osrm' ? 'OSRM' : 'Valhalla' }) + ' ' + t('Warna macet (oranye = padat, merah = macet) adalah perkiraan dari kecepatan pengguna CUMIE yang online di jalan yang sama dan dari jam sibuk hari kerja (06.30–09.30, 16.00–19.30), bukan data lalu lintas resmi. Biaya tol hanya perkiraan (rata-rata ±Rp 1.000/km, tarif resmi per ruas bisa berbeda; ubah golongan di profil). Selalu patuhi rambu lalu lintas.') + '</p></div>', 'route', { min: min });

    Array.prototype.forEach.call(document.querySelectorAll('#sheetBody .opts button'), function (b) { b.onclick = function () { route = opts[+b.dataset.o]; drawRoute(route); renderRoute(); }; });
    if (canNav) $('rGo').onclick = startNav;
    if ($('rAlong')) $('rAlong').onclick = RX.openAlong;
    wireStops();
    RX.rainPlan(r);
    Array.prototype.forEach.call(document.querySelectorAll('#sheetBody [data-alt]'), function (b) {
      b.onclick = function () { var c = r.alts[+b.dataset.alt]; if (!c) return; forcePort = { a: c.a, b: c.b }; planRoute(); };
    });
    $('rBack').onclick = function () { closeSheet(); };
    $('rMore').onclick = function () { setSheetMin(!$('sheet').classList.contains('min')); };
  }

  /* ---------------- language (2.9.0) ---------------- */
  var LG = CD.lang; // LANG is set at the top (the CUMIE app language)
  function T(step) { return LG.stepText(LANG, step); }

  /* ---------------- road reports from CUMIE users (2.9.0) ---------------- */
  var RP = CD.reports, reports = RP.create(), rptMarkers = {}, lastReportAt = 0, voted = get('rvoted', {}) || {};
  (function () { var now = Date.now(); Object.keys(voted).forEach(function (k) { if (now - voted[k] > 24 * 3600 * 1000) delete voted[k]; }); set('rvoted', voted); })();
  function closedReports() { return reports.active().filter(function (r) { return r.t === 'closed'; }); }
  function rptInputs() { return reports.active().map(function (r) { var ty = RP.TYPES[r.t]; return { lat: r.lat, lon: r.lon, hdg: r.hdg, lvl: ty.lvl, back: ty.back, ahead: ty.ahead, add: ty.add }; }); }
  function routeCum() { if (!route) return null; if (!route._cum) route._cum = CD.traffic.cumulative(route.geometry.coordinates); return route._cum; }
  function mySAlong() { if (!route || !me.pos) return 0; if (nav && !route.multi) { var s = CD.traffic.progress(me.pos, route.geometry.coordinates, routeCum(), passedS); if (s != null) return Math.max(s, passedS); } return CD.traffic.project(me.pos, route.geometry.coordinates, routeCum()).s; }
  function routeReports(r) {
    r = r || route; if (!r) return [];
    var c = r.geometry.coordinates, cum = r === route ? routeCum() : CD.traffic.cumulative(c);
    return RP.onRoute(reports.active(), function (x) { return CD.traffic.project(x, c, cum); });
  }
  function reportsLine(r) {
    var on = routeReports(r); if (!on.length) return '';
    var closed = on.filter(function (o) { return o.r.t === 'closed'; }).length;
    return '<div class="toll rp">' + on.slice(0, 4).map(function (o) { var ty = RP.TYPES[o.r.t]; return ty.icon + ' ' + t(ty.label); }).join(' · ') + (on.length > 4 ? ' · +' + (on.length - 4) : '') +
      ' ' + t('dilaporkan di rute ini.') + (closed ? ' <b>Tidak ada jalan lain yang menghindari jalan ditutup.</b>' : '') + '</div>';
  }
  function onReport(m) {
    if (!m || isBlocked(m.from)) return;
    if (m.k === 'rpt') reports.add({ id: m.id, t: m.t, lat: m.lat, lon: m.lon, hdg: m.hdg, from: m.from, name: m.name, at: m.at });
    else reports.vote({ id: m.id, v: m.v, from: m.from, at: m.at });
    rptDirty();
  }
  var rptT = null;
  function rptDirty() { clearTimeout(rptT); rptT = setTimeout(function () { renderReports(); if (route) { updateTraffic(true); checkClosed(); } }, 300); }
  setInterval(function () { renderReports(); }, 30000);
  function renderReports() {
    var act = reports.active(), ids = {};
    act.forEach(function (r) {
      ids[r.id] = 1;
      var m = rptMarkers[r.id];
      if (!m) {
        var el = document.createElement('button'); el.className = 'rpt-mk'; el.type = 'button';
        el.setAttribute('aria-label', t(RP.TYPES[r.t].label)); el.textContent = RP.TYPES[r.t].icon;
        el.addEventListener('click', function (e) { e.stopPropagation(); openReport(r.id); });
        m = rptMarkers[r.id] = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([r.lon, r.lat]).addTo(map);
      }
      m.getElement().classList.toggle('old', Date.now() - reports.lastSeen(r) > 30 * 60000);
    });
    Object.keys(rptMarkers).forEach(function (k) { if (!ids[k]) { rptMarkers[k].remove(); delete rptMarkers[k]; } });
  }
  $('btnReport').onclick = reportSheet;
  /** Big buttons, one tap: the report goes at your position. */
  function reportSheet() {
    if (GUEST) { inviteSheet(); return; }
    voice.unlock();
    if (!client) { toast('Belum tersambung ke jaringan CUMIE. Laporan butuh internet.', 4000); return; }
    // Standing still, many phones send no new position: ask for one now, and keep the last place when it is still true (2.18.1).
    if (!me.pos || Date.now() - me.pos.t > 60000) { freshPos(); return; }
    openSheet(t('<h2>Laporkan di lokasi Anda</h2><div class="sub">Semua pengguna CUMIE di sekitar akan melihatnya. Jika sedang menyetir, minta penumpang yang melapor.</div><div class="rgrid">') +
      RP.ORDER.map(function (t) { var ty = RP.TYPES[t]; return '<button class="rbtn" data-t="' + t + '"><span>' + ty.icon + '</span><b>' + esc(CD.ui.t(ty.label)) + '</b></button>'; }).join('') + '</div>', 'report');
    Array.prototype.forEach.call(document.querySelectorAll('#sheetBody .rbtn'), function (b) { b.onclick = function () { sendReport(b.dataset.t); }; });
  }
  var asking = false;
  function freshPos() {
    if (asking) return; asking = true; startGPS(); toast('Menunggu lokasi Anda…');
    function no() { asking = false; if (me.pos && Date.now() - me.pos.t < 10 * 60000 && !(me.pos.spd > 5)) { me.pos.t = Date.now(); reportSheet(); } else toast('Menunggu lokasi Anda… coba lagi sebentar.'); }
    if (!('geolocation' in navigator)) { no(); return; }
    navigator.geolocation.getCurrentPosition(function (p) { asking = false; onPos(p); if (me.pos && Date.now() - me.pos.t < 60000) reportSheet(); else no(); }, no, { enableHighAccuracy: true, maximumAge: 20000, timeout: 10000 });
  }
  function sendReport(type) {
    if (Date.now() - lastReportAt < 30000) { toast('Tunggu 30 detik sebelum melapor lagi.'); return; }
    var ty = RP.TYPES[type]; if (!ty || !client || !me.pos) return;
    lastReportAt = Date.now();
    var p = { k: 'rpt', id: RP.newId(function (n) { return nc.randomBytes(n); }), t: type, lat: Math.round(me.pos.lat * 1e5) / 1e5, lon: Math.round(me.pos.lon * 1e5) / 1e5,
      hdg: me.pos.spd != null && me.pos.spd > 5 && me.pos.hdg != null ? me.pos.hdg : undefined, name: myName() };
    voted[p.id] = Date.now(); set('rvoted', voted);
    client.sendReport(p, Math.round(ty.ttl / 1000) * 3).then(function (r) {
      toast(r.sent ? t('✅ Laporan {x} terkirim. Terima kasih!', { x: t(ty.label) }) : 'Laporan disimpan, tapi belum terkirim: koneksi terputus.', 3500);
    }, function () { toast('Laporan gagal dikirim.'); });
    voice.say(LG.phrase(LANG, 'rptThanks'));
    closeSheet();
  }
  function sendVote(id, v) {
    if (!client) { toast('Belum tersambung ke jaringan CUMIE.'); return; }
    voted[id] = Date.now(); set('rvoted', voted);
    client.sendReport({ k: 'rvote', id: id, v: v }, 12 * 3600).catch(function () {});
    toast(v === 1 ? '👍 Terima kasih, laporan diperpanjang' : '👎 Terima kasih, laporan ditandai sudah tidak ada');
  }
  function openReport(id) {
    var r = reports.get(id); if (!r) return;
    var ty = RP.TYPES[r.t], mine = r.from === myPub, n = reports.confirms(r);
    var d = me.pos ? ' · ' + t('{d} dari Anda', { d: G.fmtDist(G.dist(me.pos, r)) }) : '';
    openSheet('<div class="rhead"><span class="ric">' + ty.icon + '</span><div><h2>' + esc(t(ty.label)) + '</h2><div class="sub" style="margin:0">' + t('Dilaporkan {ago} oleh {who}', { ago: G.ago(r.at), who: esc(mine ? t('Anda') : r.name) }) + esc(d) + '</div></div></div>' +
      '<div class="sub">👍 ' + t('{n} orang bilang masih ada · terakhir {ago}. Hilang otomatis {dur} lagi jika tidak ada yang memastikan.', { n: n, ago: G.ago(reports.lastSeen(r)), dur: G.fmtDur((reports.expiresAt(r) - Date.now()) / 1000) }) + '</div>' +
      '<div class="row votes">' + (mine ? '<button class="btn big" id="rvNo">🗑️ Sudah tidak ada</button>'
        : '<button class="btn primary big" id="rvYes">👍 Masih ada</button><button class="btn big" id="rvNo">👎 Sudah tidak ada</button>') + '</div>' +
      (mine ? '' : '<div class="row"><button class="btn" id="rvAbuse">🚩 Laporan palsu / penyalahgunaan</button></div>'), 'rpt');
    if ($('rvYes')) $('rvYes').onclick = function () { sendVote(id, 1); closeSheet(); };
    $('rvNo').onclick = function () { sendVote(id, -1); closeSheet(); };
    if ($('rvAbuse')) $('rvAbuse').onclick = function () {
      try { sessionStorage.setItem('cumie:report', JSON.stringify({ id: r.from, name: r.name })); } catch (e) {}
      location.href = '../#/t/fleet';
    };
  }
  /** While navigating: say reports ahead once, ask "masih ada?" after passing one, reroute around a new road closure. Returns text to say. */
  function navReports(p) {
    var on = routeReports(); if (!on.length) return '';
    var s0 = mySAlong(), out = [], spd = p.spd || 0;
    on.forEach(function (o) {
      var d = o.s - s0, id = o.r.id, ty = RP.TYPES[o.r.t];
      if (d > 20 && d < Math.max(800, CD.voice.farDist(spd) * 1.5) && !nav.rpt[id]) {
        nav.rpt[id] = 'said';
        out.push(LG.phrase(LANG, 'rptAhead', { t: LG.reportName(LANG, o.r.t), d: CD.voice.distWords(d, LANG) }));
        toast(ty.icon + ' ' + t('{x} dilaporkan {d} di depan', { x: t(ty.label), d: G.fmtDist(d) }), 5000);
      }
      if (d < -60 && d > -500 && nav.rpt[id] !== 'asked' && o.r.from !== myPub && !voted[id]) { nav.rpt[id] = 'asked'; askStill(o.r); out.push(LG.phrase(LANG, 'rptStill', { t: LG.reportName(LANG, o.r.t) })); }
    });
    return out.join('. ');
  }
  var askT = null;
  function askStill(r) {
    var ty = RP.TYPES[r.t];
    $('askText').innerHTML = '<span class="ric">' + ty.icon + '</span> ' + t('Masih ada <b>{x}</b> di sini?', { x: esc(t(ty.label).toLowerCase()) });
    $('askCard').hidden = false; document.body.classList.add('asking'); // the question is spoken by navTick together with any turn instruction
    function hide() { $('askCard').hidden = true; document.body.classList.remove('asking'); clearTimeout(askT); }
    $('askYes').onclick = function () { sendVote(r.id, 1); hide(); };
    $('askNo').onclick = function () { sendVote(r.id, -1); hide(); };
    clearTimeout(askT); askT = setTimeout(hide, 20000);
  }
  /** A closed road reported on the route (after the route was made): find a way around it. */
  function checkClosed() {
    if (!route) return;
    var s0 = nav ? mySAlong() : -1, fresh = routeReports().filter(function (o) { return o.r.t === 'closed' && o.s > s0 && (route.avoided || []).indexOf(o.r.id) < 0; });
    if (!fresh.length) return;
    if (nav) {
      if (Date.now() - nav.lastReroute < 20000) return;
      if (Date.now() < (nav.closedNext || 0)) return;
      var ids = fresh.map(function (o) { return o.r.id; }).join(); // the same closure is announced once; without an answer it is tried again quietly (2.18.1)
      nav.lastReroute = Date.now(); if (nav.closedSaid !== ids) { nav.closedSaid = ids; toast('⛔ Jalan ditutup di depan. Mencari rute lain…', 5000); sayNav(LG.phrase(LANG, 'closedReroute')); }
      planRoute(true).then(function (r) { if (!nav) return; if (r) { nav.i = 0; nav.said = {}; keepTrip(); } else nav.closedNext = Date.now() + 120000; });
    } else planRoute(true);
  }

  /* ---------------- turn-by-turn ---------------- */
  /* Voice (2.8.0; 2.9.0 in the CUMIE app language): spoken turn-by-turn with the phone's own voice. 🔊/🔇 in the banner; the choice is kept. */
  var LANG_NAME = { id: 'Indonesia', en: 'Inggris', ms: 'Melayu', tl: 'Filipino', vi: 'Vietnam', th: 'Thailand', zh: 'Mandarin' };
  var voice = CD.voice.speaker({ muted: get('voiceMute', false), lang: LANG });
  function voiceBtn() { var b = $('nbVoice'); b.hidden = !voice.ok; b.textContent = voice.muted() ? '🔇' : '🔊'; b.setAttribute('aria-label', voice.muted() ? t('Suara mati. Ketuk untuk menyalakan') : t('Suara menyala. Ketuk untuk mematikan')); b.classList.toggle('off', voice.muted()); }
  $('nbVoice').onclick = function () {
    voice.setMuted(!voice.muted()); set('voiceMute', voice.muted()); voiceBtn();
    if (!voice.muted()) { voice.unlock(); voice.say(LG.phrase(LANG, 'voiceOn')); if (!voice.hasVoice()) toast(t('Suara bahasa {x} belum terpasang di HP ini. Pasang di pengaturan Text-to-speech / Ucapan HP.', { x: t(LANG_NAME[LANG]) }), 6000); }
    else toast('Suara navigasi dimatikan');
  };
  function sayNav(text) { if (nav && text) voice.say(text); }
  /* Keep the screen on while navigating (Screen Wake Lock; Safari 16.4+, Chrome). */
  /* Keep the screen on while navigating. Screen Wake Lock where it works; on iPhone/iPad (and browsers without Wake Lock)
     also a tiny silent looping video, because Wake Lock in home-screen apps does not work on many iOS versions
     (Meiko's screen went off during a drive, 2026-12-10). Released on Selesai / arrival. */
  var wake = null, waking = false, awakeVid = null;
  var IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function wakeOn() {
    if (!nav) return;
    if (!wake && !waking && navigator.wakeLock) { waking = true; navigator.wakeLock.request('screen').then(function (w) {
      waking = false;
      if (!nav) { w.release().catch(function () {}); return; }
      wake = w; w.addEventListener('release', function () { wake = null; });
    }).catch(function () { waking = false; videoOn(); }); }
    if (IOS || !navigator.wakeLock) videoOn();
  }
  function videoOn() {
    if (!nav) return;
    if (!awakeVid) {
      awakeVid = document.createElement('video');
      awakeVid.setAttribute('playsinline', ''); awakeVid.setAttribute('muted', ''); awakeVid.muted = true; awakeVid.loop = true;
      awakeVid.setAttribute('aria-hidden', 'true'); awakeVid.src = 'assets/keep-awake.mp4';
      awakeVid.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;z-index:-1';
      document.body.appendChild(awakeVid);
    }
    if (awakeVid.paused) { var pr = awakeVid.play(); if (pr && pr.catch) pr.catch(function () {}); }
  }
  function wakeOff() {
    if (wake) { wake.release().catch(function () {}); wake = null; }
    if (awakeVid) awakeVid.pause();
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') wakeOn(); });
  // iOS may only start the video after a tap: any tap during navigation tries again.
  document.addEventListener('touchend', function () { if (nav) wakeOn(); }, { passive: true });
  function startNav() {
    if (!route) return;
    planNo++;
    if (route.multi) { // turn-by-turn to the departure port; the ship and the road after it are planned again on arrival
      var M = route, leg = M.legs[0]; navPort = { lat: M.port.a.lat, lon: M.port.a.lon, name: M.port.a.name, to: M.port.b.name, trip: M };
      leg.dest = { lat: leg.geometry.coordinates[leg.geometry.coordinates.length - 1][1], lon: leg.geometry.coordinates[leg.geometry.coordinates.length - 1][0], name: M.port.a.name };
      leg.to = { lat: M.port.a.lat, lon: M.port.a.lon, name: M.port.a.name }; leg.from = M.from; leg.options = [leg]; leg.traffic = null;
      route = leg; drawRoute(route);
    }
    nav = { i: 0, off: 0, lastReroute: 0, free: false, said: {}, rpt: {}, intro: LG.phrase(LANG, 'start', { name: CD.voice.spoken(ptName(route.to)) }) };
    voice.unlock(); voiceBtn(); mySpeeds = [];
    tripRec = tripShare === false ? null : CD.trips.recorder(); // not asked yet: kept so the first trip can be saved after a Ya
    closeSheet(); document.body.classList.add('navigating'); $('navBanner').hidden = false;
    drawRoute(route); // hides the other route choices
    RX.onNavStart(); setFollow(true); wakeOn(); navTick(); compassUI(); g3Start(); keepTrip();
  }
  /*
   * Without signal (2.17.0, js/core/offline.js): the route and a narrow strip of map along it are saved when navigation
   * starts, so turn-by-turn, voice and map go on in a dead zone, and also after CUMIE was closed on the way.
   */
  var trip = null, tripQ = Promise.resolve(), mapNo = 0, offMap = get('offMap', true) !== false;
  function putTrip() { var v = trip; tripQ = tripQ.then(function () { return OF.saveTrip(v); }).catch(function () {}); }
  function keepTrip() {
    if (!nav || !route || route.multi) return;
    var P = navPort; trip = OF.pack(route, { mode: mode, stops: stops(), port: P ? { lat: P.lat, lon: P.lon, name: P.name, to: P.to } : null }, trip && trip.active ? trip.at : 0); putTrip();
    var bytes = offMap && !spare ? OF.budget(navigator.connection) : 0, mine = nav, my = ++mapNo, coords = route.geometry.coordinates; if (!bytes) return;
    setTimeout(function () { // after the first screen of navigation is loaded
      if (nav !== mine || my !== mapNo) return;
      OF.saveMap({ coords: coords, styleUrl: CFG.style, dpr: window.devicePixelRatio || 1, bytes: bytes, stopped: function () { return nav !== mine || my !== mapNo; } }).then(function (x) {
        if (x.all && nav === mine && my === mapNo && !mine.savedSaid) { mine.savedSaid = true; toast('💾 Rute dan peta di sekitarnya tersimpan. Navigasi tetap jalan tanpa sinyal.', 4000); }
      }).catch(function () {});
    }, 4000);
  }
  function dropTrip() { if (trip && trip.active) { trip = Object.assign({}, trip, { active: false }); putTrip(); } }
  /** The saved route, when it goes to this same place and starts near you: used when no route server can be reached. */
  function savedRoute(dest) {
    if (!rt.from.me || !me.pos) return Promise.resolve(null);
    return OF.loadTrip().then(function (s) {
      var r = OF.unpack(s); if (!r || s.port || s.mode !== mode || G.dist(r.dest, dest) > 150 || G.distToLine(me.pos, r.geometry.coordinates) > 300) return null;
      r.to = rt.to; r.from = ME; setStops([]); return r;
    });
  }
  function resumeTrip(s) {
    var r = OF.unpack(s); if (!r) return;
    trip = s; mode = s.mode; set('mode', mode); wireModes(); rt = { from: ME, to: r.to }; r.from = ME; setStops(s.stops || []); navPort = s.port || null;
    route = r; endpointMarkers(); syncOD(); startNav(); nav.resume = true; navTick();
  }
  /** CUMIE was closed while navigating (phone restarted, app cleared from memory): offer to go on, also without internet. */
  function offerResume() {
    OF.loadTrip().then(function (s) {
      if (!OF.resumable(s) || nav || route || rt.to) return; trip = s;
      openSheet('<h2>' + t('Lanjutkan perjalanan?') + '</h2><div class="sub">' + t('Rute ke {x} masih tersimpan di HP ini.', { x: '<b translate="no">' + esc(trT(s.route.to && s.route.to.name || s.route.dest.name || '')) + '</b>' }) + '</div>' +
        '<div class="row"><button class="btn primary" id="reGo">▶ ' + t('Lanjutkan') + '</button><button class="btn" id="reNo">' + t('Tidak') + '</button></div>', 'resume');
      $('reGo').onclick = function () { resumeTrip(s); };
      $('reNo').onclick = function () { dropTrip(); closeSheet(); };
    });
  }
  /** arrived = true at the destination, 'quiet' when another route starts at once; otherwise the driver ended it. */
  function stopNav(arrived) {
    if (!nav) return;
    var dEnd = me.pos && route && route.dest ? G.dist(me.pos, route.dest) : Infinity, close = arrived !== 'quiet' && (arrived === true || dEnd < 1000) && !navPort, toName = destName();
    var party = arrived === true && !navPort && g3Party(); nav = null; planNo++; if (!party) g3Stop(); mapNo++; dropTrip();
    var rec = tripRec; tripRec = null; if (rec) tripDone(rec); navPort = null; voice.stop(); wakeOff();
    document.body.classList.remove('navigating'); $('navBanner').hidden = true; $('btnRecenter').hidden = true;
    if (sheetKind === 'along' || sheetKind === 'share') hideSheet();
    if (!party) map.easeTo({ pitch: 0, bearing: 0 }); compassUI();
    RX.onNavStop(arrived === true || dEnd < 200 ? 'arrived' : 'stopped', close, toName);
  }
  /*
   * While navigating, moving or zooming the map by hand stops the camera from following, so the route can be
   * checked; "Kembali ke posisi" (or the ◎ button) follows again. Meiko, 2026-12-10.
   */
  function setFree(on) { if (!nav) return; nav.free = on; $('btnRecenter').hidden = !on; if (!on) navTick(); }
  map.on('movestart', function (e) { if (nav && e.originalEvent && !nav.free) setFree(true); });
  $('btnRecenter').onclick = function () { setFree(false); };
  $('nbOverview').onclick = function () { setFree(true); fitRoute(); };
  function clearTrip() { clearRoute(); clearPlace(); if (fromMarker) fromMarker.remove(); rt = { from: ME, to: null }; syncOD(); }
  $('nbStop').onclick = function () { stopNav(); clearTrip(); setFollow(false); };
  function destName() { var r = route; return r && r.to ? trT(ptName(r.to)).replace(/^📍 /, '') : ''; }
  /** Metres and seconds left, and the time of arrival, as shown in the banner. */
  function etaNow() { return nav && nav.eta ? nav.eta : null; }
  function navTick() {
    if (!nav || !route || !me.pos) return;
    var st = route.steps, p = me.pos;
    var rough = p.acc > 100; // too rough to tell a turn, an arrival or a wrong road (2.18.1)
    if (nav.resume) { nav.resume = false; var at0 = CD.traffic.project(p, route.geometry.coordinates, routeCum()); if (G.distToLine(p, route.geometry.coordinates) < 60) passedS = Math.max(0, at0.s - 5); }
    // advance past maneuvers we have reached
    while (!rough && nav.i < st.length - 1) {
      var loc = st[nav.i + 1].maneuver.location;
      if (G.dist(p, { lat: loc[1], lon: loc[0] }) < 25 || passedStep(nav.i + 1, p)) nav.i++; else break;
    }
    var stopped = rough ? null : checkStops(p), dest = route.dest;
    var endAt = route.geometry.coordinates[route.geometry.coordinates.length - 1]; // the road can end more than 30 m from the place (a park, a mall): the end of the route counts too
    var atEnd = G.dist(p, dest) < 30 || (nav.i >= st.length - 2 && G.dist(p, { lat: endAt[1], lon: endAt[0] }) < 30);
    if (!rough && atEnd && (!stops().length || p.spd == null || p.spd < 5)) { // with a stop still open only when standing still: the road to the stop may pass here
      if (navPort) { toast(t('⚓ Anda sudah tiba di pelabuhan {a}. Lanjutkan dengan kapal ke {b}. Setelah tiba, cari tujuan Anda lagi.', { a: navPort.name, b: navPort.to }), 9000); voice.say(LG.phrase(LANG, 'arrived')); stopNav(true); clearTrip(); return; }
      toast('🏁 Anda sudah tiba di tujuan'); voice.say(LG.phrase(LANG, 'arrived')); stopNav(true); clearTrip(); return;
    }
    var next = st[Math.min(nav.i + 1, st.length - 1)], nl = next.maneuver.location;
    var dNext = G.dist(p, { lat: nl[1], lon: nl[0] });
    var left = dNext; for (var k = nav.i + 1; k < st.length; k++) left += st[k].distance;
    $('nbDist').textContent = G.fmtDist(dNext); $('nbText').textContent = T(next);
    updateTraffic();
    var sec = etaSec(route) * Math.min(1, left / Math.max(1, route.distance));
    nav.eta = { left: left, sec: sec, at: Date.now() + sec * 1000 };
    $('nbLeft').textContent = t('Sisa {d} · {t} · tiba {c}', { d: G.fmtDist(left), t: G.fmtDur(sec), c: hhmm(Date.now() + sec * 1000).replace(':', LANG === 'id' ? '.' : ':') });
    var said = CD.voice.next(nav.said, nav.i + 1, dNext, p.spd || 0, next, st[nav.i + 2], LANG);
    if (nav.intro) { said = nav.intro + ' ' + (said || LG.phrase(LANG, 'follow2')); nav.intro = null; }
    var rs = navReports(p);
    sayNav([stopped, said, rs, nav.later].filter(Boolean).join('. ')); nav.later = null;
    RX.onNavTick();
    checkClosed();
    trimPassed(p);
    var d3 = g3On(); if (d3 && Date.now() - g3Light > 120000) g3Sky(); if (d3 && Date.now() - g3RainAt > 10 * 60000) g3Weather();
    // 3D: lower camera and the vehicle in the lower part of the screen, so more of the road ahead is visible
    if (!nav.free) {
      var camTo = { center: [p.lon, p.lat], zoom: 17, pitch: northUp ? 0 : 50, bearing: northUp ? 0 : (p.hdg != null ? p.hdg : map.getBearing()), duration: 600 };
      if (d3 && !northUp) { camTo.zoom = 17.4; camTo.pitch = g3Pitch(); camTo.offset = [0, Math.round(map.getContainer().clientHeight * 0.17)]; camTo.duration = 950; camTo.easing = function (k) { return k; }; }
      map.easeTo(camTo);
    }
    // off route → recalculate (at most every 20 s)
    if (rough) return;
    if (G.distToLine(p, route.geometry.coordinates) > 60) nav.off++; else nav.off = 0;
    if (nav.off >= 2 && Date.now() - nav.lastReroute > 20000) { reroute(); }
  }

  /** A new route after leaving the old one. Without signal: said once, the old route stays, and it is tried again quietly. */
  function reroute() {
    var mine = nav; nav.lastReroute = Date.now(); nav.off = 0;
    if (!nav.lost) { if (noNet()) lostNet(); else { toast('Menghitung ulang rute…'); sayNav(LG.phrase(LANG, 'reroute')); } }
    if (noNet()) return;
    planRoute(true).then(function (r) {
      if (nav !== mine || !nav) return;
      if (r) { if (nav.lost) sayNav(LG.phrase(LANG, 'reroute')); nav.lost = false; nav.i = 0; nav.said = {}; keepTrip(); navTick(); } else if (!nav.lost) lostNet();
    });
  }
  function lostNet() { nav.lost = true; toast('📵 Rute baru belum bisa dihitung. Kembali ke rute di peta; CUMIE mencoba lagi sendiri.', 6000); sayNav(LG.phrase(LANG, 'noNet')); }

  /*
   * The road already driven disappears from the map while navigating (2.13.0, asked by Meiko 2026-12-18): the blue
   * line starts at your position. Only moves forward, and only while you are on the line (within 40 m).
   */
  var passedS = 0;
  /** Is turn i behind you? At speed, or with rough GPS, no fix may fall within 25 m of it (2.14.0: the banner stayed on the old turn). */
  function passedStep(i, p) {
    if (route.multi) return false;
    var c = route.geometry.coordinates, cum = routeCum();
    if (!route._turns) { var s0 = 0; route._turns = route.steps.map(function (st) { var l = st.maneuver.location, s = CD.traffic.progress({ lat: l[1], lon: l[0] }, c, cum, s0); if (s != null) s0 = Math.max(s0, s); return s0; }); }
    var s = CD.traffic.progress(p, c, cum, passedS);
    return s != null && s > route._turns[i] + 30;
  }
  function trimPassed(p) {
    if (!nav || !route || route.multi) return;
    var c = route.geometry.coordinates, cum = routeCum(), s = CD.traffic.progress(p, c, cum, passedS);
    if (s == null || s < passedS + 5) return;
    passedS = s; trimTo(s);
  }
  function trimTo(s) {
    var c = route.geometry.coordinates, cum = routeCum(), src = map.getSource('route'); if (!src || route.multi) return;
    src.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: CD.traffic.slice(c, cum, s, cum[cum.length - 1]) }, properties: {} });
  }

  /* ---------------- trips that enrich CUMIE road data (2.13.0, only with a Ya; js/core/trips.js) ---------------- */
  var tripShare = get('tripShare', null), tripRec = null; // null = not asked yet
  function tripDone(rec) {
    var trip = CD.trips.finish(rec.points(), mode);
    if (!trip) return;
    if (GUEST) { if (!get('guestAsked', false)) { set('guestAsked', true); setTimeout(function () { if (!nav && $('modal').hidden) inviteSheet(true); }, 2500); } return; } // once, after the first real trip
    if (tripShare === true) CD.trips.enqueue(localStorage, trip);
    else if (tripShare == null) setTimeout(function () { askTrip(trip); }, 1500);
  }
  /** Asked once, after the first trip long enough to keep. Nothing is kept unless the person taps Ya. */
  function askTrip(trip) {
    if (tripShare != null || !$('modal').hidden) return;
    openModal('<h1 style="font-size:19px">' + t('Simpan rute perjalanan Anda (tanpa identitas) untuk memperkaya data jalan CUMIE?') + '</h1>' +
      '<p class="sub">' + t('Bisa diubah kapan saja di Pengaturan.') + '</p>' +
      '<div class="row"><button class="btn primary" id="tsYes">' + t('Ya') + '</button><button class="btn" id="tsNo">' + t('Tidak') + '</button></div>' +
      '<p class="note" style="text-align:center"><a href="../privacy.html#rute" target="_blank" rel="noopener">' + t('Selengkapnya') + '</a></p>');
    $('tsYes').onclick = function () { tripShare = true; set('tripShare', true); CD.trips.enqueue(localStorage, trip); closeModal(); toast(t('Terima kasih. Rute perjalanan Anda membantu data jalan CUMIE.')); };
    $('tsNo').onclick = function () { tripShare = false; set('tripShare', false); closeModal(); };
  }

  /*
   * 3D navigation (2.14.0): Captain CUMIE's vehicle, the destination pin, the sky and a lower camera while
   * navigating (../js/scene3d.js, built from tools/scene3d). The switch is the one of CUMIE's Settings
   * (graphics3d: auto | on | off). Without it, or on a slow phone, navigation looks as before.
   */
  var g3 = null, g3Load = null, g3Opacity = {}, g3Off = false, g3Looks = false, g3Light = 0, NAV3D_PITCH = 73, NAV3D_FOV = 50, MAP_FOV = 36.87;
  /* 2.17.0: starts at the level this phone's graphics chip can carry; measured on the road it only gets lighter. */
  function g3Tier() { return Math.min(2, DEV.start(g3Mode() === 'on' ? 0 : DEV.mine(), get('g3tier', null))); }
  function g3Pitch() { return [NAV3D_PITCH, 68, 60][g3Tier()]; } // a flatter view loads fewer map tiles
  function g3Mode() { var st = mget('settings', null); var m = st && st.graphics3d; return m === 'on' || m === 'off' ? m : 'auto'; }
  function g3Allowed() {
    if (g3Off || g3Mode() === 'off' || !window.WebGL2RenderingContext) return false;
    if (g3Mode() === 'on') return true;
    var net = navigator.connection || {};
    return !net.saveData && !(navigator.deviceMemory && navigator.deviceMemory < 2) && DEV.mine() >= 0 && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) && Date.now() > get('g3slow', 0);
  }
  function g3On() { return !!(g3 && nav && document.body.classList.contains('nav3d')); }
  function g3Kind() { var v = vehOf(profile); return mode === 'car' ? (/^g[2-5]$/.test(v) ? 'truck' : 'car') : mode === 'moto' || mode === 'bike' || mode === 'foot' ? mode : 'car'; }
  function g3Start() {
    if (!nav || !g3Allowed()) return;
    if (!g3Load) g3Load = new Promise(function (ok, fail) {
      if (window.CumieScene) return ok();
      var el = document.createElement('script'); el.src = '../js/scene3d.js?v=2.18.1'; el.onload = ok; el.onerror = function () { el.remove(); fail(new Error('scene3d.js')); }; document.head.appendChild(el);
    });
    g3Load.then(function () {
      if (!nav || !map.isStyleLoaded || !map.getStyle()) return;
      if (!g3) g3 = window.CumieScene.drive(map, { tier: g3Tier(), onSlow: function (lv) { if (lv >= 0) { set('g3tier', { tier: lv, at: Date.now() }); return; } if (g3Mode() === 'auto') { set('g3slow', Date.now() + 7 * 86400000); g3Off = true; g3Stop(); if (nav) navTick(); } } });
      g3.setSaver(g3Low);
      if (!map.getLayer('cumie-3d')) map.addLayer(g3.layer);
      g3Feed(); if (g3Rain == null) { g3Rain = 0; g3Weather(); } g3.setRain(g3Rain); g3.start(); g3Sky(); g3Look(true); document.body.classList.add('nav3d'); navTick();
    }).catch(function (e) { g3Load = null; g3 = null; document.body.classList.remove('nav3d'); console.warn('CUMIE 3D navigation is off:', e && e.message); });
  }
  /** Rain on the picture when it is forecast to rain here now (../js/core/weather.js): this place rounded to about 11 km, twice an hour. */
  var g3Rain = null, g3RainAt = 0;
  function g3Weather() {
    g3RainAt = Date.now(); var p = me.pos;
    (profile.rain === false || !p ? Promise.resolve(null) : WX.here({ lat: p.lat, lon: p.lon, timestamp: Date.now() }, CFG.met, function (u) { return fetchJSON(u, 12000); })).then(function (r) { g3SetRain(r ? r.k : 0); });
  }
  function g3SetRain(k) { if (k === g3Rain) return; g3Rain = k; if (!g3) return; g3.setRain(k); if (g3On()) g3Sky(); }
  var g3Low = false; DEV.lowBattery(function (on) { g3Low = on; if (g3) g3.setSaver(on); });
  function g3Stop() { g3Look(false); document.body.classList.remove('nav3d'); if (g3) g3.stop(); }
  // The phone took the graphics memory back (CUMIE in the background): MapLibre rebuilds its own map but drops the
  // 3D layer, and with it the only mark of your position. Show the normal marker, then build the layer again.
  map.on('webglcontextlost', function () { document.body.classList.remove('nav3d'); if (g3) g3.stop(); g3 = null; });
  map.on('webglcontextrestored', function () { setTimeout(function () { g3Start(); }, 300); });
  /** Arrived: the camera turns slowly around the vehicle while it waves, with a ring and sparks; then the flat map. About 3 seconds. */
  function g3Party() {
    if (!g3On() || document.hidden || !g3.cheer) return false;
    var mine = g3, at = [me.pos.lon, me.pos.lat]; g3Feed(); mine.set({ lng: at[0], lat: at[1], speed: 0 }); mine.cheer(); var moved = false, onMove = function (e) { if (e.originalEvent) moved = true; }; map.on('movestart', onMove); map.easeTo({ center: at, pitch: 58, zoom: 17.7, bearing: map.getBearing() + 28, offset: [0, -Math.round(map.getContainer().clientHeight * 0.12)], duration: 3000, easing: function (k) { return 1 - (1 - k) * (1 - k); } });
    setTimeout(function () { map.off('movestart', onMove); if (nav) return; if (g3 === mine || !g3) g3Stop(); map.easeTo(moved ? { pitch: 0, bearing: 0 } : { center: at, pitch: 0, bearing: 0 }); compassUI(); }, 3200);
    return true;
  }
  /** Wider lens so the horizon shows below the banner, and see-through buildings so the road stays visible. */
  function g3Look(on) {
    if (on === g3Looks) return; g3Looks = on; // once: the second time it would remember the see-through value as the normal one
    try {
      if (map.setVerticalFieldOfView) map.setVerticalFieldOfView(on ? NAV3D_FOV : MAP_FOV);
      map.getStyle().layers.forEach(function (l) {
        if (l.type !== 'fill-extrusion') return;
        if (on) { var was = map.getPaintProperty(l.id, 'fill-extrusion-opacity'); if (was !== 0.6 || g3Opacity[l.id] == null) g3Opacity[l.id] = was; } // 0.6 is our own value, still there after the graphics memory was lost
        map.setPaintProperty(l.id, 'fill-extrusion-opacity', on ? 0.6 : g3Opacity[l.id]);
      });
    } catch (e) {}
  }
  /** Position (gliding with the marker), heading, speed and destination for the 3D layer. */
  function g3Feed() {
    if (!g3 || !nav || !me.pos) return;
    var ll = meMarker._map ? meMarker.getLngLat() : { lng: me.pos.lon, lat: me.pos.lat };
    g3.set({ lng: ll.lng, lat: ll.lat, hdg: me.pos.hdg != null ? me.pos.hdg : map.getBearing(), speed: me.pos.spd || 0, kind: g3Kind() });
    if (route && route.dest) g3.dest(route.dest.lon, route.dest.lat); else g3.dest(null);
  }
  map.on('render', function () { if (g3On()) g3Feed(); });
  /** Sky, haze and light of the buildings follow the real sun at this place. */
  function g3Sky() {
    if (!g3 || !me.pos) return;
    g3Light = Date.now(); var d = g3.daylight();
    try {
      if (map.setSky) map.setSky({ 'sky-color': d.sky, 'horizon-color': d.horizon, 'fog-color': d.fog, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75, 'atmosphere-blend': 0 });
      map.setLight({ anchor: 'map', position: [1.4, d.az, d.polar], color: d.night > 0.5 ? '#9fb4e0' : '#ffffff', intensity: 0.25 });
    } catch (e) {}
  }

  /* ---------------- satellite (2.13.0) ---------------- */
  var satOn = !!get('sat', false);
  /** Satellite photo under the roads and names of the normal map (area fills hidden), like a "hybrid" map. */
  function applySat() {
    var b = $('btnSat'); if (b) { b.classList.toggle('on', satOn); b.setAttribute('aria-pressed', satOn ? 'true' : 'false'); b.textContent = satOn ? '🗺️' : '🛰️'; b.title = t(satOn ? 'Peta biasa' : 'Peta satelit'); }
    if (!map.getStyle || !map.getStyle() || !map.getStyle().layers) return;
    var layers = map.getStyle().layers;
    if (satOn && !map.getSource('sat')) {
      map.addSource('sat', { type: 'raster', tiles: [CFG.sat], tileSize: 256, maxzoom: 15,
        attribution: '<a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless 2016</a> by <a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2016 &amp; 2017), CC BY 4.0' });
      var first = layers.filter(function (l) { return l.type !== 'background'; })[0];
      map.addLayer({ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 150 } }, first ? first.id : undefined);
    }
    layers.forEach(function (l) {
      if (l.type === 'fill' || l.type === 'fill-extrusion' || l.type === 'hillshade') map.setLayoutProperty(l.id, 'visibility', satOn ? 'none' : 'visible');
    });
    if (map.getLayer('osm-spare')) map.setLayoutProperty('osm-spare', 'visibility', satOn ? 'none' : 'visible');
    if (map.getLayer('sat')) map.setLayoutProperty('sat', 'visibility', satOn ? 'visible' : 'none');
  }
  $('btnSat').onclick = function () {
    satOn = !satOn; set('sat', satOn); applySat();
    if (satOn && map.getZoom() > 15.5) toast(t('Foto satelit paling tajam sampai zoom kota/kecamatan (10 m per piksel). Jalan dan nama tetap tampil di atasnya.'), 5000);
  };
  applySat();

  /* ---------------- sheet & modal ---------------- */
  var sheetKind = null;
  function openSheet(html, kind, opts) {
    if (kind !== 'along') RX.clearMarks();
    var s = $('sheet'); $('sheetBody').innerHTML = trH(html); s.hidden = false; s.classList.toggle('tall', kind === 'chat');
    s.classList.toggle('min', !!(opts && opts.min)); s.style.transform = '';
    if (!(opts && opts.keepScroll)) s.scrollTop = 0;
    sheetKind = kind; document.body.classList.add('sheet-open');
    requestAnimationFrame(sheetResized);
  }
  function sheetResized() {
    var s = $('sheet'); document.documentElement.style.setProperty('--sheet-h', (s.hidden ? 0 : s.offsetHeight) + 'px');
    if (sheetKind === 'route' && route && !nav) fitRoute();
  }
  /** Small sheet (only the summary) or full sheet (with the steps). */
  var routeMin = true;
  function setSheetMin(on) {
    var s = $('sheet'); if (s.hidden) return;
    if (sheetKind === 'route') routeMin = on;
    s.classList.toggle('min', on); s.scrollTop = 0;
    var b = $('rMore'); if (b) b.textContent = on ? t('Langkah ▴') : t('Sembunyikan ▾');
    requestAnimationFrame(sheetResized);
  }
  /* Drag the handle: down makes the route sheet small (other sheets close), up makes it full again. Tap toggles. */
  (function () {
    var zone = $('sheetGrab'), y0 = null, dy = 0, moved = false;
    function start(y) { y0 = y; dy = 0; moved = false; $('sheet').classList.add('dragging'); }
    function move(y) { if (y0 == null) return; dy = y - y0; if (Math.abs(dy) > 6) moved = true; if (dy > 0) $('sheet').style.transform = 'translateY(' + dy + 'px)'; }
    function end() {
      if (y0 == null) return; var s = $('sheet'); s.classList.remove('dragging'); s.style.transform = ''; y0 = null;
      var min = s.classList.contains('min');
      if (!moved) { if (sheetKind === 'route') setSheetMin(!min); return; }
      if (dy > 50) { if (sheetKind === 'route') { if (!min) setSheetMin(true); } else closeSheet(); }
      else if (dy < -40 && min) setSheetMin(false);
    }
    zone.addEventListener('touchstart', function (e) { start(e.touches[0].clientY); }, { passive: true });
    zone.addEventListener('touchmove', function (e) { move(e.touches[0].clientY); e.preventDefault(); }, { passive: false });
    zone.addEventListener('touchend', end); zone.addEventListener('touchcancel', end);
    zone.addEventListener('mousedown', function (e) { start(e.clientY); function mm(ev) { move(ev.clientY); } function mu() { document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu); end(); } document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu); });
  })();
  window.addEventListener('resize', function () { var s = $('sheet'); if (!s.hidden) document.documentElement.style.setProperty('--sheet-h', s.offsetHeight + 'px'); });
  function hideSheet() { $('sheet').hidden = true; document.body.classList.remove('sheet-open'); document.documentElement.style.setProperty('--sheet-h', '0px'); sheetKind = null; RX.clearMarks(); }
  function closeSheet() {
    if (/^(along|sos|share|people|person|greet|report|rpt)$/.test(sheetKind)) { /* people and reports too (2.18.1: the route stayed on the map without its Mulai button) */ hideSheet(); if (route && !nav) renderRoute(); return; } // opened over the route: back to it
    $('sheet').hidden = true; document.body.classList.remove('sheet-open'); document.documentElement.style.setProperty('--sheet-h', '0px');
    if (sheetKind === 'place') clearPlace();
    if (sheetKind === 'route') routeMin = true;
    if (sheetKind === 'route' && !nav) { clearInterval(gpsWait); clearRoute(); clearPlace(); if (fromMarker) fromMarker.remove(); mapPick = null; rt = { from: ME, to: null }; syncOD(); }
    sheetKind = null;
  }
  $('sheetClose').onclick = closeSheet;
  function openModal(html) { $('modalBody').innerHTML = trH(html); $('modal').hidden = false; }
  function closeModal() { $('modal').hidden = true; }

  /* ---------------- settings (account, avatar and name live on the CUMIE start page) ---------------- */
  function renderMeBtn() {
    if (typeof renderMeMarker === 'function') renderMeMarker();
    var b = $('btnMe'), av = myAv();
    if (av.type === 'animal') { b.textContent = av.e; b.style.background = AV.okColor(av.h); b.classList.remove('ship'); }
    else { b.innerHTML = AV.side(av.type, av, { noWater: true }); b.style.background = '#fff'; b.classList.add('ship'); }
  }
  /** Status shown next to your avatar (same list as Chat; land statuses first). */
  var NS_ID = { 20: '🚗 Sedang menyetir', 21: '🏍️ Sedang naik motor', 22: '🚦 Terjebak macet', 23: '🅿️ Parkir', 24: '☕ Istirahat', 25: '⛽ Isi bensin', 26: '🚶 Jalan kaki',
    0: '▶ Berlayar dengan mesin', 8: '⛵ Berlayar dengan layar', 1: '⚓ Berlabuh jangkar', 5: '⛓ Tambat / di pelabuhan', 7: '🎣 Menangkap ikan', 3: '◆ Olah gerak terbatas', 4: '▼ Terbatas oleh sarat', 2: '●● Tidak dapat dikendalikan', 6: '⚠ Kandas' };
  function nsText(ns) { return typeof ns === 'number' && NS_ID[ns] ? t(NS_ID[ns]) : ''; }
  function nsSelect(cur) {
    function opt(k) { return '<option value="' + k + '"' + (cur === +k ? ' selected' : '') + '>' + NS_ID[k] + '</option>'; }
    return '<select id="fNs"><option value="">— belum diatur —</option><optgroup label="Di darat">' + [20, 21, 22, 23, 24, 25, 26].map(opt).join('') + '</optgroup><optgroup label="Di laut">' + [0, 8, 1, 5, 7, 3, 4, 2, 6].map(opt).join('') + '</optgroup></select>';
  }
  function profileForm() {
    var pr = profile, c = fcfg(), av = myAv();
    openModal('<h1>Pengaturan CUMIE Darat</h1>' +
      '<div class="row me-card" style="align-items:center">' + avHTML(av, 'lg') + '<div style="min-width:0"><b>' + esc(myName()) + '</b><div class="sub" style="margin:2px 0 0">' + esc(t(AV.label(av, 'id'))) + '</div></div>' +
      (GUEST ? '<a class="btn primary" href="../#/welcome" style="margin-left:auto">Daftar gratis</a></div>' : '<a class="btn" href="../#/t/vessel" style="margin-left:auto">Ubah avatar</a></div>') +
      '<label class="field"><span>Kendaraan utama (jadi pilihan awal rute & golongan tol)</span><select id="fVeh">' + VEHICLES.map(function (v) { return '<option value="' + v[0] + '"' + (vehOf(pr) === v[0] ? ' selected' : '') + '>' + v[1] + '</option>'; }).join('') + '</select></label>' +
      '<div class="row" style="gap:10px"><label class="field" style="flex:1;margin:0"><span>Peringatan kecepatan di atas</span><select id="fSpd">' + [[80, '80 km/j'], [100, '100 km/j'], [120, '120 km/j'], [0, 'Mati']].map(function (o) { return '<option value="' + o[0] + '"' + ((pr.spdLim != null ? pr.spdLim : 100) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="field" style="flex:1;margin:0"><span>Ingatkan istirahat setelah</span><select id="fRest">' + [[120, '2 jam'], [180, '3 jam'], [240, '4 jam (sesuai UU, bawaan)'], [0, 'Mati']].map(function (o) { return '<option value="' + o[0] + '"' + ((pr.restMin != null ? pr.restMin : 240) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="check"><input type="checkbox" id="fRoadLim"' + (pr.roadLim !== false ? ' checked' : '') + '><span>' + t('<b>Ikuti batas kecepatan jalan</b><br>Saat navigasi, peringatan memakai batas jalan itu jika lebih rendah. Belum semua jalan punya data batas; rambu di jalan tetap yang berlaku.') + '</span></label>' +
      '<label class="check"><input type="checkbox" id="fRain"' + (pr.rain !== false ? ' checked' : '') + '><span>' + t('<b>Perkiraan hujan di rute</b><br>Titik di rute (dibulatkan sekitar 1 km) dikirim ke layanan cuaca MET Norway.') + '</span></label>' +
      '<details class="rules"><summary>' + t('Aturan kecepatan dan istirahat') + '</summary><p class="note">' + t('<b>Aturan batas kecepatan</b> (PP 79/2013 Pasal 23): jalan tol paling tinggi 100 km/j, jalan antarkota 80 km/j, kawasan perkotaan 50 km/j, kawasan permukiman 30 km/j. Ikuti juga rambu di jalan.') + '</p><p class="note">' + t('<b>Aturan istirahat</b> (UU No. 22/2009 tentang LLAJ, Pasal 90 ayat 3): pengemudi kendaraan bermotor umum setelah mengemudi 4 jam berturut-turut <b>wajib beristirahat paling singkat 30 menit</b>. Waktu kerja pengemudi paling lama 8 jam sehari (ayat 2). Aturan ini juga baik diikuti pengendara pribadi karena kantuk dan lelah adalah penyebab umum kecelakaan.') + '</p></details>' +
      '<label class="check"><input type="checkbox" id="fOffMap"' + (offMap ? ' checked' : '') + '><span>' + t('<b>Simpan peta rute untuk daerah tanpa sinyal</b><br>Saat navigasi dimulai, peta di sepanjang rute disimpan di HP: paling banyak 20 MB lewat data seluler, 45 MB lewat Wi-Fi. Tidak jalan saat penghemat data HP menyala.') + '</span></label>' +
      '<label class="field"><span>Navigasi 3D (kendaraan, langit, gedung)</span><select id="fG3">' + [['auto', 'Otomatis (mati di HP lambat)'], ['on', 'Nyala'], ['off', 'Mati']].map(function (o) { return '<option value="' + o[0] + '"' + (g3Mode() === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<div' + (GUEST ? ' hidden' : '') + '><label class="field"><span>Status saya (tampil di samping avatar Anda, di peta darat dan laut)</span>' + nsSelect(typeof c.ns === 'number' ? c.ns : null) + '</label>' +
      '<label class="check"><input type="checkbox" id="fShare"' + (c.share ? ' checked' : '') + '><span>' + t('<b>Tampilkan posisi saya di peta</b><br>Posisi Anda terlihat oleh <b>semua pengguna CUMIE yang online</b> (darat dan laut). Pengaturan yang sama dengan Chat.') + '</span></label>' +
      '<label class="check"><input type="checkbox" id="fOff"' + (c.publicOff ? ' checked' : '') + '><span>' + t('<b>Mode tidak terlihat</b><br>Putus dari jaringan CUMIE: Anda tidak terlihat dan tidak melihat orang lain.') + '</span></label>' +
      '<label class="check"><input type="checkbox" id="fTrip"' + (tripShare === true ? ' checked' : '') + '><span>' + t('<b>Simpan rute perjalanan saya</b><br>Tanpa identitas; 300 m awal dan akhir dipotong. Untuk memperkaya data jalan CUMIE.') + ' <a href="../privacy.html#rute" target="_blank" rel="noopener">' + t('Selengkapnya') + '</a></span></label></div>' +
      '<div class="row"><button class="btn primary" id="fSave">Simpan</button><button class="btn" id="fCancel">Batal</button></div>' +
      '<hr><div class="row"><a class="btn" href="../#/">⌂ Menu CUMIE</a><a class="btn" href="../#/t/account">Akun</a><button class="btn danger" id="fWipe">Hapus data darat</button></div>' +
      '<p class="note">' + t('ID perangkat: {id}', { id: '<span translate="no">' + esc(myPub ? FL.shortId(myPub) : '–') + '</span>' }) + '<br>' + t('Peta © <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>, data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">kontributor OpenStreetMap</a>. Pencarian: Photon (komoot). Rute: Valhalla (FOSSGIS), cadangan OSRM. Cadangan peta dan pencarian: OpenStreetMap. Cuaca: <a href="https://api.met.no" target="_blank" rel="noopener">MET Norway</a> (CC BY 4.0). Posisi: relay Nostr publik, terenkripsi.') + '</p>');
    $('fSave').onclick = function () {
      var wasOff = !!fcfg().publicOff, off = $('fOff').checked;
      var veh0 = vehOf(pr);
      profile = { spdLim: +$('fSpd').value, restMin: +$('fRest').value, roadLim: $('fRoadLim').checked, rain: $('fRain').checked, veh: $('fVeh').value, gol: /^g\d$/.test($('fVeh').value) ? +$('fVeh').value.slice(1) : (pr.gol || 1) };
      if ($('fOffMap').checked !== offMap) { offMap = !offMap; set('offMap', offMap); }
      var tr = $('fTrip').checked; if (tr !== (tripShare === true)) { tripShare = tr; set('tripShare', tr); if (!tr) CD.trips.clear(localStorage); }
      g3RainAt = 0; if (nav && g3On()) g3Weather();
      if ($('fG3').value !== g3Mode()) { mset('settings', Object.assign({}, mget('settings', null) || {}, { graphics3d: $('fG3').value })); set('g3slow', 0); set('g3tier', null); g3Off = false; if (nav) { if (g3Allowed()) g3Start(); else { g3Stop(); navTick(); } } }
      set('profile', profile); if (!GUEST) setFcfg({ share: $('fShare').checked, shareAsked: true, shareV: SHARE_V, publicOff: off, ns: $('fNs').value === '' ? null : +$('fNs').value }); closeModal();
      if (profile.veh !== veh0) { mode = VEH_MODE[profile.veh] || 'car'; set('mode', mode); wireModes(); if (rt.to && !nav) planRoute(); } // another setting must not change the vehicle picked for this route (2.18.1)
      $('spdWarn').hidden = true; drive.set('restAfterMin', profile.restMin);
      if (GUEST) return;
      if (off && client) { sendBye(); client.stop(); client = null; peers = {}; renderPeers(); netNote('Mode tidak terlihat'); }
      else if (!off && (wasOff || !client)) startLive();
      else sendLive();
    };
    $('fCancel').onclick = closeModal;
    $('fWipe').onclick = function () {
      if (!confirm(t('Hapus pengaturan CUMIE Darat (kendaraan, peringatan, tampilan peta, riwayat pencarian, Rumah/Kantor, kontak darurat) dari HP ini? Akun dan avatar CUMIE tidak terhapus.'))) return;
      Object.keys(localStorage).filter(function (k) { return k.indexOf('cd:') === 0; }).forEach(function (k) { localStorage.removeItem(k); });
      CD.trips.clear(localStorage);
      OF.clear().catch(function () {}).then(function () { location.reload(); });
    };
  }
  /** Ask before anything is shared: nothing is sent until the person taps "Tampilkan posisi saya". */
  function shareNotice() {
    openModal('<h1>CUMIE Darat 🚗</h1><p class="sub">Peta jalan, rute, dan posisi semua pengguna CUMIE yang sedang online, di darat maupun di laut.</p>' +
      '<p><b>Tampilkan posisi Anda kepada pengguna CUMIE lain?</b></p>' +
      '<div class="warn">' + t('Jika Anda setuju, posisi, arah, kecepatan, nama panggilan, status, dan avatar Anda terlihat oleh semua pengguna CUMIE yang online (darat dan laut), diperbarui tiap 30 detik selama CUMIE terbuka. Posisi Anda <b>belum dibagikan</b> sampai Anda memilih. Jangan tampilkan posisi saat di rumah jika tidak ingin alamat Anda diketahui orang lain. Bisa diubah kapan saja lewat tombol avatar. Lihat <a href="../privacy.html" target="_blank" rel="noopener">Kebijakan Privasi</a>.') + '</div>' +
      '<div class="row"><button class="btn primary" id="snShow">Tampilkan posisi saya</button><button class="btn" id="snHide">Jangan tampilkan</button></div>');
    function done(share) { setFcfg({ share: share, shareAsked: true, shareV: SHARE_V }); closeModal(); sendLive(); }
    $('snShow').onclick = function () { done(true); };
    $('snHide').onclick = function () { done(false); };
  }
  $('btnMe').onclick = function () { profileForm(); };

  /* ---------------- live positions (the CUMIE network, shared with CUMIE Laut) ---------------- */
  function deviceKey() {
    var h = mget('fleet:sk', null);
    if (!h || !/^[0-9a-f]{64}$/.test(h)) { h = nc.bytesToHex(nc.randomBytes(32)); mset('fleet:sk', h); }
    return nc.hexToBytes(h);
  }
  /** The room: the private group the user joined in Chat, else the public CUMIE network (key from the account). */
  function roomCode() {
    if (CFG.publicCode) return CFG.publicCode;
    var c = fcfg(); if (c.joined && c.code && FL.codeOk(c.code)) return FL.normCode(c.code);
    var k = mget('fleetKey', null); return k && typeof k.k === 'string' && FL.codeOk(k.k) ? FL.normCode(k.k) : null;
  }
  function relays() {
    if (CFG.relays) return CFG.relays;
    var custom = String(fcfg().relays || '').split(/[\s,]+/).filter(function (u) { return /^wss:\/\/[^\s]+$/i.test(u); });
    return custom.length ? custom : FL.DEFAULT_RELAYS;
  }
  function startLive() {
    if (GUEST) { guestCount(); guestGreet(); return; }
    if (client || fcfg().publicOff) return;
    if (!window.crypto || !crypto.subtle) { toast('Browser ini tidak mendukung enkripsi (butuh HTTPS).'); return; }
    var code = roomCode();
    if (!code) { netNote('Belum tersambung ke pengguna lain. Buka Chat di menu CUMIE sekali saat ada internet.'); return; }
    client = FL.createClient({
      relays: relays(), code: code, sk: deviceKey(), WebSocket: window.WebSocket, nc: nc, subtle: crypto.subtle,
      greet: GR, onGuest: roomIsPublic(code) ? function (g) { if (Object.keys(guests).length < 300 || guests[g.id]) guests[g.id] = g; if (sheetKind === 'people') renderPeopleList(true); } : null,
      onLive: onLive, onChat: function () {}, onDM: onDM, onStatus: updateNet, onReport: onReport
    });
    myPub = client.pubkey;
    if (isBanned(myPub)) { client = null; netNote('Perangkat ini dikeluarkan dari jaringan CUMIE karena melanggar Syarat Penggunaan.'); return; }
    client.start().then(function () { setTimeout(sendLive, 1500); }, function () { client = null; });
  }
  function meInfo() {
    var acc = mget('profile', null) || {}, av = myAv();
    var cc = acc.country && acc.country !== 'ZZ' ? acc.country : '', lang = acc.country === 'ZZ' ? '' : (acc.lang || acc.language || '');
    return { name: myName(), callsign: '', cc: cc, lang: lang, v: av.type === 'animal' ? { type: 'animal', e: av.e, h: av.h } : { type: av.type, h: av.h, s: av.s, a: av.a } };
  }
  function sendLive() {
    if (!client) return;
    var p = meInfo(); p.k = 'live'; var ns = fcfg().ns; if (typeof ns === 'number' && NS_ID[ns]) p.ns = ns;
    var share = !!fcfg().share; p.sh = share;
    /* Standing still often means no new GPS fixes: send the last one for up to 30 minutes and ask for a fresh one
       when it is older than a minute (before 2.6.3 a parked user vanished after 2 minutes). */
    if (!me.pos || (share && Date.now() - me.pos.t > 60000)) refreshPos();
    if (share && me.pos && Date.now() - me.pos.t < 30 * 60000) p.pos = { lat: Math.round(me.pos.lat * 1e5) / 1e5, lon: Math.round(me.pos.lon * 1e5) / 1e5, cog: me.pos.hdg != null ? me.pos.hdg : null, sog: me.pos.spd != null ? Math.round(me.pos.spd / 1.852 * 10) / 10 : null, t: me.pos.t, acc: me.pos.acc };
    client.sendLive(p).catch(function () {});
  }
  var refreshingPos = false, geoDenied = false;
  /* 2.13.1: this runs every 15 s in the background. It never asks for location: only when location is already
     allowed (iPhone kept showing "Would Like to Use Your Location" again and again), and never after a refusal. */
  function refreshPos() {
    if (refreshingPos || geoDenied || !('geolocation' in navigator)) return;
    refreshingPos = true;
    var go = function () {
      navigator.geolocation.getCurrentPosition(function (pos) { refreshingPos = false; onPos(pos); }, function (e) { refreshingPos = false; if (e && e.code === 1) geoDenied = true; }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });
    };
    if (!navigator.permissions || !navigator.permissions.query) { if (watchId != null) go(); else refreshingPos = false; return; }
    navigator.permissions.query({ name: 'geolocation' }).then(function (r) { if (r.state === 'granted') go(); else refreshingPos = false; }, function () { refreshingPos = false; });
  }
  /* 2.17.0: signed-in apps tell guests how many people are online: a bare number, signed with a key of this session only. */
  var ON = window.MeikoCore.online, GR = window.MeikoCore.greet, guests = {}, greeted = {}, noteKey = null, onlineN = null;
  function roomIsPublic(code) { var k = mget('fleetKey', null); return !!CFG.publicCode || !!(k && typeof k.k === 'string' && code === FL.normCode(k.k)); }
  /* 2.17.0: greet guests who allowed it (../js/core/greet.js): ready greetings only. */
  function greetSheet(id) {
    var g = guests[id]; if (!g) return;
    openSheet('<h2>' + t('Sapa Tamu {n}', { n: g.num || '' }) + '</h2><div class="sub">Nama Anda ikut terkirim. Tamu bisa membalas setelah membuat akun.</div>' + GR.WORDS_ID.map(function (w, i) { return '<div class="row"><button class="btn" data-word="' + i + '" style="flex:1">' + esc(t(w)) + '</button></div>'; }).join(''), 'greet');
    Array.prototype.forEach.call(document.querySelectorAll('[data-word]'), function (b) { b.onclick = function () {
      if (!client || !client.status().connected) { toast('Belum tersambung. Coba lagi sebentar.'); return; }
      GR.hello(nc, crypto.subtle, deviceKey(), id, +b.dataset.word, myName()).then(function (ev) { client.sendNote(ev); greeted[id] = Date.now(); closeSheet(); toast('Sapaan terkirim'); }, function () { toast('Sapaan tidak terkirim. Coba lagi.'); });
    }; });
  }
  /** Guest: receive greetings here too, when switched on under Chat (../js/guest.js). */
  var stopGreet = null;
  function guestGreet() {
    var o = mget('guestGreet', null); if (!GUEST || !o || !o.on || stopGreet || !window.WebSocket || !crypto.subtle) return;
    o = GR.key(nc, o); o.on = true; mset('guestGreet', o);
    stopGreet = GR.listen({ relays: CFG.relays || FL.DEFAULT_RELAYS, WebSocket: window.WebSocket, nc: nc, subtle: crypto.subtle, sk: nc.hexToBytes(o.sk), no: (mget('guest', null) || {}).no, hidden: function () { return document.hidden; }, onHello: function (h) {
      var n = GR.add(mget('guestHello', []), h, mget('guestBlocked', [])); if (!n) return; mset('guestHello', n); unreadDM++; badge();
      if (!nav) toast('👋 ' + (h.name || 'CUMIE') + ': ' + t(GR.WORDS_ID[h.g]), 4000);
    } });
  }
  function tellCount() {
    if (!client || !roomIsPublic(roomCode()) || document.hidden || !client.status().connected) return;
    var n = 1 + Object.keys(peers).length; if (!ON.myTurn(n)) return;
    if (!noteKey) noteKey = nc.randomBytes(32);
    client.sendNote(FL.signEvent(nc, noteKey, ON.note(n)));
  }
  setTimeout(tellCount, 45000); setInterval(tellCount, ON.EVERY_MS);
  function guestCount() {
    $('peopleN').textContent = '–'; if (!window.WebSocket) return;
    ON.watch({ relays: CFG.relays || FL.DEFAULT_RELAYS, WebSocket: window.WebSocket, verify: function (ev) { return FL.verifyEvent(nc, ev); }, hidden: function () { return document.hidden; }, onCount: function (n) { onlineN = n; $('peopleN').textContent = n || '–'; } });
  }
  /** What needs an account, for a guest who taps Chat, people, reports or sharing; and once after the first trip. */
  function inviteSheet(afterTrip) {
    if (nav) { toast('Perlu akun CUMIE. Daftar gratis setelah perjalanan selesai.', 4000); return; }
    openModal('<h1>' + (afterTrip ? 'Suka memakai CUMIE?' : 'Perlu akun CUMIE') + '</h1><p class="sub">' + (onlineN ? t('Sekarang ada {n} orang online.', { n: onlineN }) + ' ' : '') + t('Dengan akun gratis Anda bisa menyapa pengguna lain, chat, tampil di peta, melihat dan mengirim laporan jalan, serta membagikan perjalanan.') + '</p>' +
      '<div class="row"><a class="btn primary" id="gvJoin" href="../#/welcome">Daftar gratis</a><button class="btn" id="gvNo">Nanti saja</button></div>');
    $('gvNo').onclick = closeModal;
  }
  function sendBye() { if (client) client.sendLive({ k: 'bye', name: myName() }).catch(function () {}); }
  setInterval(sendLive, CFG.liveEveryMs);
  var netWas = null;
  function updateNet() {
    var s = client ? client.status() : { connected: 0 }, ok = s.connected > 0;
    if (fcfg().publicOff) netNote('Mode tidak terlihat');
    else if (netWas === true && !ok) netNote('Koneksi terputus, menyambung ulang…');
    netWas = ok;
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && client) { client.reconnect(); sendLive(); } });
  window.addEventListener('pagehide', sendBye);
  window.addEventListener('online', function () { if (client) { client.reconnect(); sendLive(); } });

  function onLive(p) {
    if (p.me || isBlocked(p.from)) return;
    if (p.k === 'bye') { delete peers[p.from]; renderPeers(); return; }
    var old = peers[p.from];
    if (old && old.at > p.at) return;
    // Network positions: cog (° true) and sog (knots); here: hdg and spd (km/h).
    var pos = p.pos ? { lat: p.pos.lat, lon: p.pos.lon, acc: p.pos.acc, hdg: p.pos.cog, spd: p.pos.sog != null ? +(p.pos.sog * 1.852).toFixed(1) : null, t: p.pos.t } : null;
    if (pos && pos.hdg == null && old && old.pos) {
      var mv = G.dist(old.pos, pos);
      pos.hdg = mv > 5 ? Math.round(G.bearing(old.pos, pos)) : old.pos.hdg;
      if (pos.spd == null && mv > 5 && p.at > old.at) pos.spd = +(mv / ((p.at - old.at) / 1000) * 3.6).toFixed(1);
    }
    // No position in this message but the person still shares (waiting for GPS): keep the last one for 30 minutes.
    if (!pos && p.sh !== false && old && old.pos && p.at - old.posAt < 30 * 60000) pos = old.pos;
    peers[p.from] = { name: p.name, av: AV.normalize(p.vessel), pos: pos, posAt: pos === (old && old.pos) ? old.posAt : p.at, at: p.at, ns: p.ns, sh: p.sh };
    renderPeers();
  }
  var markers = {};
  /** Glide a marker from where it is to ll over ms (fish swim instead of jumping). */
  function glide(m, ll, ms) {
    var a = m._map ? m.getLngLat() : null; if (!a) { m.setLngLat(ll); return; }
    var b = { lng: ll[0], lat: ll[1] }, t0 = performance.now(); cancelAnimationFrame(m._raf);
    if (Math.abs(a.lng - b.lng) > 0.5 || Math.abs(a.lat - b.lat) > 0.5) { m.setLngLat(ll); return; }
    (function step(t) { var k = Math.min(1, (t - t0) / ms), e = k * (2 - k); m.setLngLat([a.lng + (b.lng - a.lng) * e, a.lat + (b.lat - a.lat) * e]); if (k < 1) m._raf = requestAnimationFrame(step); })(t0);
  }
  /** Face the fish left/right by heading, wiggle while moving, point the small arrow at the heading. */
  function pose(el, hdg, moving) {
    var av = el.querySelector('.av'), hd = el.querySelector('.hd');
    if (av) { if (hdg != null) av.classList.toggle('right', hdg > 0 && hdg < 180); av.classList.toggle('moving', !!moving); }
    if (hd) { hd.hidden = hdg == null || !moving; if (hdg != null) hd.style.transform = 'rotate(' + hdg + 'deg)'; }
  }
  function renderPeers() {
    var now = Date.now(), n = 0;
    Object.keys(peers).forEach(function (k) { if (now - peers[k].at > PEER_TTL) delete peers[k]; });
    Object.keys(markers).forEach(function (k) { if (!peers[k] || !peers[k].pos) { markers[k].remove(); delete markers[k]; } });
    Object.keys(peers).forEach(function (k) {
      var p = peers[k]; n++;
      if (!p.pos) return;
      var m = markers[k];
      if (!m) {
        var el = document.createElement('div'); el.className = 'pm';
        el.addEventListener('click', function (e) { e.stopPropagation(); openPerson(k); });
        m = markers[k] = new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -19] });
      }
      var el2 = m.getElement();
      var sig = JSON.stringify(p.av) + p.name;
      if (el2._sig !== sig) { el2._sig = sig; el2.innerHTML = '<span class="hd" hidden></span>' + avHTML(p.av) + '<span class="lb">' + esc(p.name) + '</span>'; }
      el2.classList.toggle('stale', now - p.at > PEER_STALE);
      pose(el2, p.pos.hdg, p.pos.spd != null && p.pos.spd > 2 && now - p.at < PEER_STALE);
      if (!m._map) { m.setLngLat([p.pos.lon, p.pos.lat]).addTo(map); } else glide(m, [p.pos.lon, p.pos.lat], 1200);
    });
    if (!GUEST) $('peopleN').textContent = n;
    if (route) updateTraffic();
    if (sheetKind === 'people') renderPeopleList(true);
    if (sheetKind === 'person' && personOpen && peers[personOpen]) openPerson(personOpen, true);
  }
  setInterval(renderPeers, 10000);

  /* ---------------- people ---------------- */
  $('btnPeople').onclick = function () { renderPeopleList(); };
  function renderPeopleList(refresh) { // refresh: every few seconds while it is open; it stays where you scrolled (2.18.1)
    if (GUEST) { inviteSheet(); return; }
    var ks = Object.keys(peers).sort(function (a, b) {
      var pa = peers[a], pb = peers[b];
      if (me.pos && pa.pos && pb.pos) return G.dist(me.pos, pa.pos) - G.dist(me.pos, pb.pos);
      return (pb.pos ? 1 : 0) - (pa.pos ? 1 : 0) || pb.at - pa.at;
    });
    var html = ks.map(function (k) {
      var p = peers[k], d = me.pos && p.pos ? G.fmtDist(G.dist(me.pos, p.pos)) : (p.pos ? '' : p.sh === true ? t('menunggu GPS') : t('posisi disembunyikan'));
      return '<li data-k="' + k + '">' + avHTML(p.av) + '<div><div class="nm">' + esc(p.name) + '</div><div class="meta"><span class="dot"></span>' + G.ago(p.at) + (nsText(p.ns) ? ' · ' + esc(nsText(p.ns)) : '') + '</div></div><div class="r">' + esc(d) + '</div></li>';
    }).join('');
    var gs = GR.present(guests);
    openSheet('<h2>' + t('Orang online ({n})', { n: ks.length }) + '</h2><div class="sub">Semua pengguna CUMIE yang sedang online, di darat dan di laut.</div>' +
      (ks.length ? '<ul class="people" id="pl">' + html + '</ul>' : '<div class="empty">Belum ada orang lain yang online. Ajak teman memasang CUMIE!</div>') +
      (gs.length ? '<h2>Tamu yang boleh disapa</h2><ul class="people" id="gl">' + gs.map(function (g) { var d = Date.now() - (greeted[g.id] || 0) < GR.GAP_MS; return '<li>' + avHTML(GUEST_AV, 'gst') + '<div><div class="nm">' + t('Tamu {n}', { n: g.num || '' }) + '</div><div class="meta">Belum punya akun</div></div><div class="r"><button class="btn" data-g="' + g.id + '"' + (d ? ' disabled' : '') + '>' + (d ? 'Sudah disapa' : '👋 Sapa') + '</button></div></li>'; }).join('') + '</ul>' : ''), 'people', { keepScroll: refresh === true });
    if ($('gl')) $('gl').onclick = function (e) { var b = e.target.closest('[data-g]'); if (b) greetSheet(b.dataset.g); };
    if ($('pl')) $('pl').onclick = function (e) { var li = e.target.closest('li[data-k]'); if (li) openPerson(li.dataset.k); };
  }
  var personOpen = null;
  function openPerson(k, refresh) {
    var p = peers[k];
    if (!p) { toast('Orang ini sudah offline.'); return; }
    personOpen = k;
    var online = peers[k] && Date.now() - p.at < PEER_TTL;
    var d = me.pos && p.pos ? t('{d} dari Anda', { d: G.fmtDist(G.dist(me.pos, p.pos)) }) : p.pos ? '' : p.sh === true ? t('Menunggu GPS orang ini') : t('Posisi disembunyikan');
    openSheet('<div class="row" style="align-items:center">' + avHTML(p.av, 'lg') + '<div><h2>' + esc(p.name) + '</h2><div class="sub" style="margin:0"><span class="dot' + (online ? '' : ' off') + '"></span>' + (online ? t('Online · {ago}', { ago: G.ago(p.at) }) : 'Offline') + ' · ID <span translate="no">' + esc(FL.shortId(k)) + '</span>' + '</div></div></div>' +
      '<div class="sub">' + (nsText(p.ns) ? '<b>' + esc(nsText(p.ns)) + '</b> · ' : '') + esc(d) + (p.pos && p.pos.spd ? ' · ' + Math.round(p.pos.spd) + ' ' + t('km/j') : '') + '</div>' +
      '<div class="row"><button class="btn primary" id="psChat">💬 Chat</button>' + (p.pos ? '<button class="btn" id="psShow">📍 Lihat</button><button class="btn" id="psRoute">🧭 Rute ke sini</button>' : '') + '</div>' +
      '<div class="row"><button class="btn danger" id="psBlock">🚫 Blokir</button><button class="btn" id="psReport">🚩 Laporkan</button></div>' +
      '<p class="note">Laporkan jika orang ini mengganggu, mengancam, menipu, atau mengirim konten tidak pantas. Tim CUMIE meninjau setiap laporan paling lambat 24 jam.</p>', 'person', { keepScroll: refresh === true });
    $('psChat').onclick = function () { goChat(k); };
    if (p.pos) {
      $('psShow').onclick = function () { map.flyTo({ center: [p.pos.lon, p.pos.lat], zoom: Math.max(map.getZoom(), 16) }); };
      $('psRoute').onclick = function () { if (nav) { stopNav('quiet'); rt.from = ME; } routeTo({ lat: p.pos.lat, lon: p.pos.lon, name: p.name, peer: k }); };
      if (!refresh) map.easeTo({ center: [p.pos.lon, p.pos.lat] });
    }
    $('psReport').onclick = function () {
      try { sessionStorage.setItem('cumie:report', JSON.stringify({ id: k, name: p.name })); } catch (e) {}
      location.href = '../#/t/fleet';
    };
    $('psBlock').onclick = function () {
      if (!confirm(t('Blokir {name}? Posisi dan pesannya tidak akan tampil lagi di HP ini.', { name: p.name }))) return;
      var b = fcfg().blocked; b = Array.isArray(b) ? b : []; if (b.indexOf(k) < 0) b.push(k); setFcfg({ blocked: b });
      delete peers[k]; closeSheet(); renderPeers(); toast('Diblokir');
    };
  }

  /* ---------------- chat: the one CUMIE Chat on the start page ---------------- */
  /** Open CUMIE Chat (to = 'group' or a person's id; text = a draft, e.g. a shared place). */
  function goChat(to, text) {
    if (GUEST) { if (unreadDM && !nav) location.href = '../#/t/fleet'; else inviteSheet(); return; } // greetings are read there
    if (nav && !confirm(t('Navigasi akan berhenti saat membuka Chat. Lanjutkan?'))) return;
    var who = to && peers[to] ? peers[to].name : '';
    var spd = me.pos && me.pos.spd != null && Date.now() - me.pos.t < 60000 ? me.pos.spd : null; // km/h, for the driving reminder in Chat
    try { sessionStorage.setItem('cumie:chat', JSON.stringify({ to: to || 'group', text: text || '', name: who || '', from: 'darat', spd: spd, at: Date.now() })); } catch (e) {}
    function go() { location.href = '../#/t/fleet'; }
    if (RX.sharing()) Promise.race([RX.shareEnd('stopped'), new Promise(function (ok) { setTimeout(ok, 3000); })]).then(go); else go(); // the link must not stay open
  }
  function onDM(m) {
    if (m.me || isBlocked(m.peer) || Date.now() - m.at > 10 * 60000) return;
    unreadDM++; badge();
    toast('🔒 ' + t('Pesan dari {x}. Buka 💬 Chat untuk membaca.', { x: (peers[m.peer] && peers[m.peer].name) || m.name || t('seseorang') }), 4000);
  }
  function badge() { var b = $('chatBadge'); b.hidden = !unreadDM; b.textContent = unreadDM > 99 ? '99+' : unreadDM; }
  $('btnChat').onclick = function () { goChat(unreadDM ? null : 'group'); };

  /* ---------------- on the road (2.16.0, js/road.js) ---------------- */
  RX = CD.road({
    $: $, esc: esc, cfg: CFG, map: map, fetchJSON: fetchJSON, whatIsAt: whatIsAt, toast: toast, get: get, set: set, mget: mget, startGPS: startGPS,
    route: function () { return route; }, nav: function () { return nav; }, pos: function () { return me.pos; }, mode: function () { return mode; }, profile: function () { return profile || {}; },
    along: function () { return Math.max(0, mySAlong()); }, onRoute: function () { return nav && !nav.off; }, eta: etaNow, etaSec: etaSec, destName: destName, name: myName,
    stops: stops, stopsLine: stopsLine, wireStops: wireStops, addStop: addStop, goTo: function (p) { stopNav('quiet'); hideSheet(); rt.from = ME; map.flyTo({ center: [p.lon, p.lat], zoom: 14 }); routeTo(p); },
    openSheet: openSheet, closeSheet: closeSheet, sheetKind: function () { return sheetKind; }, sheetResized: sheetResized, openModal: openModal, closeModal: closeModal,
    guest: GUEST, invite: inviteSheet, sayLater: function (x) { if (nav) nav.later = x; }
  });
  wireModes();
  function topH() { document.documentElement.style.setProperty('--top-h', $('topCard').offsetHeight + 'px'); }
  topH(); window.addEventListener('resize', topH);
  /* ---------------- boot ---------------- */
  function boot() { renderMeBtn(); startGPS(); startLive(); }
  boot();
  if (!GUEST && (fcfg().shareV || 0) < SHARE_V) shareNotice();
  var handed = false;
  /* A route asked for by another CUMIE page (Ibadah → nearby places of worship): read once, then forget it. */
  (function () {
    var r = null; try { r = JSON.parse(sessionStorage.getItem('cumie:route') || 'null'); sessionStorage.removeItem('cumie:route'); } catch (e) { r = null; }
    if (!r || typeof r.lat !== 'number' || typeof r.lon !== 'number' || !isFinite(r.lat) || !isFinite(r.lon) || Math.abs(r.lat) > 90 || Math.abs(r.lon) > 180) return;
    var dest = { lat: r.lat, lon: r.lon, name: String(r.name || 'Tujuan').slice(0, 120) };
    handed = true; rt.from = ME; q.value = dest.name; $('qClear').hidden = false;
    map.jumpTo({ center: [dest.lon, dest.lat], zoom: 15 });
    routeTo(dest);
  })();
  if (!handed) offerResume();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('service-worker.js').catch(function () {});
    // Reload once for a new version, not on the first visit (then the start page's worker was in charge) and never while something is open (2.18.1).
    var reloaded = false, had = /\/darat\/service-worker\.js/.test((navigator.serviceWorker.controller || {}).scriptURL || '');
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (!had) { had = true; return; } if (reloaded || nav || rt.to || q.value || !$('modal').hidden || !$('sheet').hidden) return; reloaded = true; location.reload(); });
  }
  window.CD.debug = { servers: servers, spare: function () { return spare; }, nav: function () { return nav; }, peers: function () { return peers; }, me: me, route: function () { return route; }, client: function () { return client; } };
})();

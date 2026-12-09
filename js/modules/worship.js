/*
 * CUMIE — Ibadah: nearby places of worship for every religion (Masjid, Gereja, Pura, Vihara, Klenteng).
 * Data: OpenStreetMap (ODbL) via the public Overpass API, fetched only when the user taps a button; only
 * the search area (position rounded to ~100 m and a radius) is sent. Tapping a place opens CUMIE Darat with a
 * route to it (sessionStorage 'cumie:route', read once by darat/js/app.js). Used by js/modules/ibadah.js.
 */
(function () {
  'use strict';
  var ui = MEIKO.ui, icon = ui.icon, esc = ui.esc;
  var ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  var RADII = [2000, 8000, 25000], WANT = 5, MAX = 40;
  var KLENTENG_NAME = '^(Klenteng|Kelenteng|TITD|Tempat Ibadah Tri Dharma|Litang|Bio )';
  var KINDS = [
    { id: 'masjid', e: '🕌', label: 'Mosque', sel: '["religion"="muslim"]' },
    { id: 'gereja', e: '⛪', label: 'Church', sel: '["religion"="christian"]["denomination"!~"catholic"]' },
    { id: 'katolik', e: '⛪', label: 'Catholic church', sel: '["religion"="christian"]["denomination"~"catholic"]' },
    { id: 'pura', e: '🛕', label: 'Hindu temple', sel: '["religion"="hindu"]' },
    { id: 'vihara', e: '☸️', label: 'Buddhist temple', sel: '["religion"="buddhist"]', notName: KLENTENG_NAME },
    { id: 'klenteng', e: '🏮', label: 'Klenteng / Litang', sel: ['["religion"~"^(taoist|confucian|chinese_folk)$"]', '["name"~"' + KLENTENG_NAME + '",i]'] }
  ];
  /** Overpass QL for one kind around a point; exported for tests. */
  function query(kind, lat, lon, r) {
    var sels = Array.isArray(kind.sel) ? kind.sel : [kind.sel], around = '(around:' + r + ',' + lat.toFixed(3) + ',' + lon.toFixed(3) + ')';
    return '[out:json][timeout:25];(' + sels.map(function (s) { return 'nwr["amenity"="place_of_worship"]' + s + around + ';'; }).join('') + ');out center tags 200;';
  }
  function dist(a, b, c, d) { var R = 6371000, t = Math.PI / 180, x = Math.sin((c - a) * t / 2), y = Math.sin((d - b) * t / 2); return 2 * R * Math.asin(Math.sqrt(x * x + Math.cos(a * t) * Math.cos(c * t) * y * y)); }
  /** Turn an Overpass answer into a sorted, de-duplicated list; exported for tests. */
  function parse(kind, json, lat, lon) {
    var re = kind.notName ? new RegExp(kind.notName, 'i') : null, seen = {}, out = [];
    ((json && json.elements) || []).forEach(function (el) {
      var la = el.lat != null ? el.lat : el.center && el.center.lat, lo = el.lon != null ? el.lon : el.center && el.center.lon, tg = el.tags || {};
      if (typeof la !== 'number' || typeof lo !== 'number' || !isFinite(la) || !isFinite(lo)) return;
      var name = String(tg.name || tg['name:id'] || '').slice(0, 120);
      if (re && re.test(name)) return;
      var key = el.type + el.id; if (seen[key]) return; seen[key] = 1;
      var addr = [tg['addr:street'] && (tg['addr:street'] + (tg['addr:housenumber'] ? ' ' + tg['addr:housenumber'] : '')), tg['addr:city'] || tg['addr:village'] || tg['addr:suburb']].filter(Boolean).join(', ').slice(0, 160);
      out.push({ id: key, name: name, denom: String(tg.denomination || '').replace(/_/g, ' ').slice(0, 40), addr: addr, lat: la, lon: lo, d: dist(lat, lon, la, lo) });
    });
    out.sort(function (a, b) { return a.d - b.d; });
    return out.slice(0, MAX);
  }
  function post(q, i) {
    i = i || 0;
    var ctl = typeof AbortController === 'function' ? new AbortController() : null, tm = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    return fetch(ENDPOINTS[i], { method: 'POST', body: new URLSearchParams({ data: q }), signal: ctl ? ctl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(function (r) { clearTimeout(tm); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function (e) { clearTimeout(tm); if (i + 1 < ENDPOINTS.length) return post(q, i + 1); throw e; });
  }
  function search(kind, lat, lon, step) {
    step = step || 0;
    return post(query(kind, lat, lon, RADII[step])).then(function (j) {
      var list = parse(kind, j, lat, lon);
      if (list.length < WANT && step + 1 < RADII.length) return search(kind, lat, lon, step + 1);
      return { list: list, radius: RADII[step] };
    });
  }
  function km(m) { return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + ' km'; }

  function kindOf(id) { return KINDS.filter(function (k) { return k.id === id; })[0] || KINDS[0]; }
  function goRoute(p, kind) {
    try { sessionStorage.setItem('cumie:route', JSON.stringify({ lat: p.lat, lon: p.lon, name: p.name || kind.label })); } catch (x) {}
    location.href = 'darat/';
  }
  /**
   * Nearby places of one kind, on a map and in a list, inside `el`. Returns a cleanup function.
   * Nothing is fetched until the user taps Search (no surprise network use, position stays on the phone).
   */
  function places(el, kindId) {
    var kind = kindOf(kindId), alive = true, map = null, layer = null, found = [];
    el.innerHTML = '<div class="card worship-card"><h3 class="worship-h">' + kind.e + ' <span>' + esc(kind.label) + '</span> <span>nearby</span></h3>' +
      '<button type="button" class="btn btn-primary" data-wsearch>' + icon('i-search') + 'Search near me</button>' +
      '<div class="worship-map" data-wmap hidden></div><div data-wlist></div>' +
      '<p class="small muted mt-12">Needs internet. Data © OpenStreetMap contributors (ODbL), so small or new places may be missing. Tap a place for a route in CUMIE Darat.</p></div>';
    var listEl = ui.$('[data-wlist]', el), mapEl = ui.$('[data-wmap]', el), btn = ui.$('[data-wsearch]', el);
    function showMap(me) {
      var L = window.L; if (!L) return;
      mapEl.hidden = false;
      if (!map) {
        map = L.map(mapEl, { zoomControl: true, attributionControl: true });
        map.attributionControl.setPrefix('');
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
      }
      if (layer) layer.remove();
      layer = L.layerGroup().addTo(map);
      L.circleMarker([me.lat, me.lon], { radius: 8, weight: 3, color: '#fff', fillColor: '#2F80ED', fillOpacity: 1 }).bindTooltip('You').addTo(layer);
      var pts = [[me.lat, me.lon]];
      found.forEach(function (p, i) {
        var m = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'mk wmk', html: '<span>' + kind.e + '</span>', iconSize: [30, 30], iconAnchor: [15, 15] }), title: p.name || '' }).addTo(layer);
        var box = document.createElement('div'); box.className = 'wpop';
        var b = document.createElement('b'); b.textContent = p.name || '—'; b.setAttribute('translate', 'no'); box.appendChild(b);
        var sm = document.createElement('small'); sm.textContent = km(p.d); box.appendChild(sm);
        var go = document.createElement('button'); go.type = 'button'; go.className = 'btn btn-primary btn-sm'; go.textContent = 'Route'; go.onclick = function () { goRoute(p, kind); }; box.appendChild(go);
        m.bindPopup(box);
        if (i < 8) pts.push([p.lat, p.lon]);
      });
      setTimeout(function () { if (!alive || !map) return; map.invalidateSize(); map.fitBounds(pts, { padding: [28, 28], maxZoom: 16 }); }, 60);
    }
    function run() {
      btn.disabled = true;
      listEl.innerHTML = '<p class="small muted worship-wait">Getting your position…</p>';
      MEIKO.gps.getPosition().then(function (f) {
        if (!alive) return;
        listEl.innerHTML = '<p class="small muted worship-wait">Searching nearby…</p>';
        return search(kind, f.lat, f.lon).then(function (res) {
          if (!alive) return;
          found = res.list;
          if (!found.length) { mapEl.hidden = true; listEl.innerHTML = ui.notice('info', 'Nothing found nearby. The place may not be on OpenStreetMap yet.'); return; }
          showMap(f);
          listEl.innerHTML = '<div class="worship-list">' + found.map(function (p, i) {
            return '<button type="button" class="wp" data-wp="' + i + '"><span class="wp-e" aria-hidden="true">' + kind.e + '</span><span class="wp-main">' + (p.name ? '<b translate="no">' + esc(p.name) + '</b>' : '<b>(no name)</b>') +
              '<small translate="no">' + esc([p.denom, p.addr].filter(Boolean).join(' · ')) + '</small></span><span class="wp-d">' + km(p.d) + '<small>Route</small></span></button>';
          }).join('') + '</div>';
        });
      }).catch(function (e) {
        if (!alive) return;
        var off = navigator.onLine === false, gpsErr = e && (e.code != null || /position|location|denied|GPS/i.test(e.message || ''));
        listEl.innerHTML = ui.notice('err', off ? 'No internet connection.' : gpsErr ? esc(e.message) : 'The place search server is busy. Please try again in a minute.');
      }).then(function () { if (alive) btn.disabled = false; });
    }
    btn.addEventListener('click', run);
    listEl.addEventListener('click', function (e) { var b = e.target.closest('[data-wp]'); if (!b) return; var p = found[+b.dataset.wp]; if (p) goRoute(p, kind); });
    return function () { alive = false; if (map) { try { map.remove(); } catch (x) {} map = null; } };
  }

  MEIKO.worship = { KINDS: KINDS, query: query, parse: parse, places: places };
})();

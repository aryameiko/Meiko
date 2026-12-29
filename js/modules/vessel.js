/*
 * CUMIE — "My Avatar" (formerly CUMIE "My Vessel"). One avatar for the whole app: a vessel or a sea animal.
 *
 * Vessel: type, colours, name (plus optional call sign / home port). Animal: emoji + disc colour (type 'animal').
 * Stored on the device (storage key 'vessel', also read by darat/). Shown on the home screens, as the own
 * marker on both maps (a vessel turns to the course over ground) and to other users in Chat and on their maps.
 * Drawings: js/core/avatar.js.
 *
 * Drawings are original, flat SVG in the CUMIE style:
 *   side(type, colours)  — profile view, viewBox 0 0 200 120, bow to the right
 *   top(type, colours)   — plan view for the map marker, viewBox 0 0 40 80, bow up
 * Colour slots: h = hull, s = superstructure / sails, a = accent (stripe, funnel, containers).
 */
(function () {
  'use strict';
  var ui = MEIKO.ui, icon = ui.icon, esc = ui.esc;
  var KEY = 'vessel';
  var AV = window.MeikoCore.avatar, TYPES = AV.TYPES, PALETTE = AV.PALETTE, ANIMALS = AV.ANIMALS, side = AV.side, top = AV.top, markerHTML = AV.markerHTML, okColor = AV.okColor, type = AV.type;
  function get() {
    var v = MEIKO.storage.get(KEY, null);
    if (!v || !v.type) return null;
    var extra = { name: v.name || '', callsign: v.callsign || '', port: v.port || '', showOnMap: v.showOnMap !== false };
    if (v.type === 'animal') { var n = AV.normalize(v) || AV.normalize({ type: 'animal', e: ANIMALS[0].e }); return Object.assign(n, extra, { callsign: '', port: '' }); }
    var t = type(v.type);
    return Object.assign({ type: t.id, h: v.h || t.def.h, s: v.s || t.def.s, a: v.a || t.def.a }, extra);
  }
  function set(v) { MEIKO.storage.set(KEY, v); }
  function isAnimal(v) { return !!v && v.type === 'animal'; }
  function label(v) { return AV.label(v, MEIKO.i18n && MEIKO.i18n.lang && MEIKO.i18n.lang() === 'id' ? 'id' : 'en'); }

  /** Home block. */
  function heroHTML() {
    var v = get();
    if (!v) return '<a class="hero-vessel empty" href="#/t/vessel"><span class="hv-art">' + side('sailboat', { h: '#E9D18A', s: '#FFFFFF', a: '#C9A227' }) + '</span><span><b>Create your avatar</b><small>A vessel or a sea animal</small></span>' + icon('i-chev', 'chev') + '</a>';
    var nm = v.name || (MEIKO.auth && MEIKO.auth.nickname && MEIKO.auth.nickname()) || 'Unnamed vessel';
    return '<a class="hero-vessel" href="#/t/vessel"><span class="hv-art">' + side(v.type, v) + '</span><span><b translate="no">' + esc(nm) + '</b><small>' + esc(label(v)) + (v.callsign ? ' · ' + esc(v.callsign) : '') + (v.port ? ' · ' + esc(v.port) : '') + '</small></span>' + icon('i-chev', 'chev') + '</a>';
  }

  /** Picker used by the editor and by sign-up: Vessel | Sea animal, the types or animals, and colours.
   *  cur = working copy (mutated). onChange() after every pick. Returns { paint }. */
  function picker(el, cur, onChange) {
    function sw(slot, label, list) {
      return '<div class="field"><span>' + label + '</span><div class="swatches" data-slot="' + slot + '">' + list.map(function (c) {
        return '<button type="button" class="sw' + (c.toLowerCase() === String(cur[slot]).toLowerCase() ? ' on' : '') + '" data-c="' + c + '" style="background:' + c + '" aria-label="' + c + '"></button>';
      }).join('') + '<label class="sw sw-custom" aria-label="Custom colour">' + icon('i-plus') + '<input type="color" data-custom="' + slot + '" value="' + okColor(cur[slot]) + '"></label></div></div>';
    }
    function paint() {
      var an = isAnimal(cur), h = '<div class="seg av-kind" role="group" aria-label="Avatar"><button type="button" data-kind="vessel" class="' + (an ? '' : 'on') + '" aria-pressed="' + !an + '">' + icon('i-anchor') + 'Vessel</button>' +
        '<button type="button" data-kind="animal" class="' + (an ? 'on' : '') + '" aria-pressed="' + an + '">🦑 Sea animal</button></div>';
      if (an) {
        h += '<div class="ani-grid">' + ANIMALS.map(function (a) { return '<button type="button" class="ani-pick' + (a.e === cur.e ? ' on' : '') + '" data-e="' + a.e + '" title="' + esc(a.label) + '" aria-label="' + esc(a.label) + '" aria-pressed="' + (a.e === cur.e) + '" style="background:' + (a.e === cur.e ? okColor(cur.h) : '') + '">' + a.e + '</button>'; }).join('') + '</div>' +
          sw('h', 'Colour', AV.ANIMAL_COLOURS);
      } else {
        h += '<div class="vsl-types">' + TYPES.map(function (t) {
          var col = t.id === cur.type ? cur : t.def;
          return '<button type="button" class="vsl-type' + (t.id === cur.type ? ' on' : '') + '" data-t="' + t.id + '" aria-pressed="' + (t.id === cur.type) + '">' + side(t.id, col, { noWater: true }) + '<b>' + esc(t.label) + '</b><small>' + esc(t.id_label) + '</small></button>';
        }).join('') + '</div>' +
          '<div class="flex" style="justify-content:flex-end"><button type="button" class="btn btn-ghost btn-sm" data-reset-col>' + icon('i-reset') + 'Default colours</button></div>' +
          sw('h', 'Hull', PALETTE) + sw('s', cur.type === 'sailboat' || cur.type === 'pinisi' ? 'Sails & deckhouse' : 'Superstructure', PALETTE) + sw('a', 'Accent (stripe, funnel, cargo)', PALETTE);
      }
      el.innerHTML = h;
    }
    el.addEventListener('click', function (e) {
      var k = e.target.closest('[data-kind]');
      if (k) {
        if (k.dataset.kind === 'animal' && !isAnimal(cur)) { cur._vessel = { type: cur.type, h: cur.h, s: cur.s, a: cur.a }; cur.type = 'animal'; cur.e = cur.e || ANIMALS[0].e; cur.h = cur._animalH || AV.ANIMAL_COLOURS[0]; }
        else if (k.dataset.kind === 'vessel' && isAnimal(cur)) { cur._animalH = cur.h; var pv = cur._vessel || { type: 'fishing', h: type('fishing').def.h, s: type('fishing').def.s, a: type('fishing').def.a }; cur.type = pv.type; cur.h = pv.h; cur.s = pv.s; cur.a = pv.a; }
        paint(); onChange(); return;
      }
      var an = e.target.closest('[data-e]'); if (an) { cur.e = an.dataset.e; paint(); onChange(); return; }
      var b = e.target.closest('[data-t]');
      if (b) {
        var t = type(b.dataset.t), prev = type(cur.type), keep = cur.h !== prev.def.h || cur.s !== prev.def.s || cur.a !== prev.def.a;
        cur.type = t.id; if (!keep) { cur.h = t.def.h; cur.s = t.def.s; cur.a = t.def.a; }
        paint(); onChange(); return;
      }
      if (e.target.closest('[data-reset-col]')) { var td = type(cur.type).def; cur.h = td.h; cur.s = td.s; cur.a = td.a; paint(); onChange(); return; }
      var c = e.target.closest('[data-c]'); if (c) { cur[c.parentNode.dataset.slot] = c.dataset.c; paint(); onChange(); }
    });
    el.addEventListener('input', function (e) { var inp = e.target.closest('[data-custom]'); if (inp) { cur[inp.dataset.custom] = inp.value; onChange(); } });
    el.addEventListener('change', function (e) { if (e.target.closest('[data-custom]')) paint(); });
    paint();
    return { paint: paint };
  }
  /** The record to store from a picker working copy (drops the picker's scratch fields). */
  function clean(cur) {
    var o = { name: cur.name || '', showOnMap: cur.showOnMap !== false };
    if (isAnimal(cur)) return Object.assign(o, { type: 'animal', e: cur.e, h: cur.h });
    return Object.assign(o, { type: cur.type, h: cur.h, s: cur.s, a: cur.a, callsign: cur.callsign || '', port: cur.port || '' });
  }

  /* ---------- Editor page ---------- */
  MEIKO.features.register({
    id: 'vessel', cat: 'settings', icon: 'i-user', title: 'My Avatar',
    desc: 'Your avatar on both maps and in Chat: a vessel or a sea animal',
    keywords: 'avatar kapal vessel boat ship nama kapal my ship profile perahu sailboat pinisi ferry cargo tanker tug hewan laut animal cumi squid ikan',
    lead: 'Choose a vessel or a sea animal. Other CUMIE users see it on the land and sea maps and in Chat. A vessel turns to your course on the map.',
    render: function (view) {
      if (MEIKO.guest && MEIKO.guest.active()) { MEIKO.guest.avatarPage(view); return; }
      var cur = get() || { name: '', type: 'sailboat', h: TYPES[0].def.h, s: TYPES[0].def.s, a: TYPES[0].def.a, callsign: '', port: '', showOnMap: true };
      var isNew = !get();
      view.innerHTML = ui.pageHead({ cat: 'settings', title: 'My Avatar', lead: this.lead }) +
        '<div class="tool-grid"><div class="stack">' +
        '<div class="card card-pad form-gap"><div class="card-title">' + icon('i-anchor') + 'Avatar</div><div data-picker></div></div>' +
        '</div><div class="results-col stack">' +
        '<div class="card card-pad vsl-preview-card"><div class="vsl-preview" data-preview></div>' +
        '<div class="vsl-plate"><b data-pv-name translate="no"></b><small data-pv-sub></small></div></div>' +
        '<div class="card card-pad form-gap">' +
        '<label class="field"><span data-name-label></span><input data-f="name" maxlength="40" value="' + esc(cur.name) + '"></label>' +
        '<div class="row" data-vessel-only><label class="field"><span>Call sign (optional)</span><input data-f="callsign" maxlength="12" autocapitalize="characters" placeholder="e.g. YB1234" value="' + esc(cur.callsign || '') + '"></label>' +
        '<label class="field"><span>Home port (optional)</span><input data-f="port" maxlength="40" placeholder="e.g. Tanjung Priok" value="' + esc(cur.port || '') + '"></label></div>' +
        '<label class="chk"><input type="checkbox" data-f="showOnMap"' + (cur.showOnMap ? ' checked' : '') + '> Show my avatar as the GPS marker on the map</label>' +
        '<div class="flex"><button class="btn btn-primary" data-save>' + icon('i-check') + (isNew ? 'Create avatar' : 'Save') + '</button>' +
        '<a class="btn btn-ghost" href="#/t/map">' + icon('i-map') + 'View on map</a></div>' +
        '<p class="small muted">Stored on this device and sent with your position to other CUMIE users.</p></div>' +
        '</div></div>';
      function preview() {
        ui.$('[data-preview]', view).innerHTML = side(cur.type, cur) + '<div class="vsl-top-pv" title="Map marker">' + (isAnimal(cur) ? markerHTML(cur, null) : top(cur.type, cur)) + '<small>Map</small></div>';
        ui.$('[data-pv-name]', view).textContent = cur.name || (MEIKO.auth && MEIKO.auth.nickname && MEIKO.auth.nickname()) || '';
        ui.$('[data-pv-sub]', view).textContent = label(cur) + (!isAnimal(cur) && cur.callsign ? ' · ' + cur.callsign : '') + (!isAnimal(cur) && cur.port ? ' · ' + cur.port : '');
        ui.$('[data-vessel-only]', view).hidden = isAnimal(cur);
        ui.$('[data-name-label]', view).textContent = isAnimal(cur) ? 'Avatar name (optional)' : 'Vessel name';
        ui.$('[data-f="name"]', view).placeholder = isAnimal(cur) ? 'e.g. Si Cumi' : 'e.g. KM Bahari Jaya';
      }
      function persist() { if (!isNew) set(clean(cur)); }
      picker(ui.$('[data-picker]', view), cur, function () { preview(); persist(); });
      preview();
      ui.$$('[data-f]', view).forEach(function (inp) {
        inp.addEventListener(inp.type === 'checkbox' ? 'change' : 'input', function () {
          cur[inp.dataset.f] = inp.type === 'checkbox' ? inp.checked : inp.value.trim();
          preview(); persist();
        });
      });
      ui.$('[data-save]', view).addEventListener('click', function () {
        if (!cur.name && !isAnimal(cur)) { ui.toast('Give your vessel a name'); ui.$('[data-f="name"]', view).focus(); return; }
        set(clean(cur)); ui.toast(isNew ? 'Avatar created' : 'Avatar saved');
        if (isNew) MEIKO.app.rerender();
      });
    }
  });

  MEIKO.vessel = { get: get, set: set, types: TYPES, palette: PALETTE, animals: ANIMALS, side: side, top: top, markerHTML: markerHTML, markerSize: AV.markerSize, heroHTML: heroHTML, picker: picker, clean: clean, isAnimal: isAnimal, label: label, normalize: AV.normalize };
})();

/*
 * CUMIE Darat: emergency screen data (2.16.0): phone numbers, the person's own emergency contacts (only on this phone,
 * cd:sos) and the nearest hospital, police and workshop from OpenStreetMap. Works in Node for the tests.
 */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var mod = factory(node ? require('./along.js') : root.CD.along, node ? require('./geo.js') : root.CD.geo);
  if (node) module.exports = mod; else root.CD.sos = mod;
})(typeof self !== 'undefined' ? self : this, function (AL, G) {
  'use strict';
  /* Indonesia: 110 Polri, 119 ambulance (Kemenkes PSC), 113 fire brigade, 115 Basarnas. Elsewhere only 112, which mobile phones pass on to the local service. */
  var NUMBERS_ID = [{ n: '110', icon: '👮', label: 'Polisi' }, { n: '119', icon: '🚑', label: 'Ambulans' }, { n: '113', icon: '🚒', label: 'Pemadam' }, { n: '115', icon: '⛑️', label: 'SAR (Basarnas)' }];
  function numbers(country) { return country && country !== 'ID' && country !== 'ZZ' ? [] : NUMBERS_ID; }
  var DIAL = { ID: '62', MY: '60', SG: '65', PH: '63', VN: '84', TH: '66', CN: '86', TL: '670', BN: '673' };
  /** "0812-3456-7890" → "6281234567890" (digits with country code, as WhatsApp needs), '' when it is not a phone number. */
  function intl(raw, country) {
    var s = String(raw || '').replace(/[^\d+]/g, ''), cc = DIAL[country] || DIAL.ID;
    if (s.charAt(0) === '+') s = s.slice(1); else if (s.slice(0, 2) === '00') s = s.slice(2); else if (s.charAt(0) === '0') s = cc + s.slice(1); else if (s.slice(0, cc.length) !== cc) s = cc + s;
    return /^\d{8,15}$/.test(s) ? s : '';
  }
  function contacts(a) {
    return (Array.isArray(a) ? a : []).filter(function (c) { return c && typeof c.name === 'string' && /^\d{8,15}$/.test(c.tel); }).slice(0, 3).map(function (c) { return { name: c.name.slice(0, 40), tel: c.tel }; });
  }
  function mapLink(p) { return 'https://maps.google.com/?q=' + p.lat.toFixed(5) + ',' + p.lon.toFixed(5); }
  function waLink(tel, msg) { return 'https://wa.me/' + tel + '?text=' + encodeURIComponent(msg); }
  function smsLink(tel, msg) { return 'sms:+' + tel + '?&body=' + encodeURIComponent(msg); } // "?&" is read by both Android and iPhone
  var KINDS = {
    hospital: { icon: '🏥', label: 'Rumah sakit', sel: '["amenity"="hospital"]', ph: 'amenity:hospital' },
    police: { icon: '👮', label: 'Kantor polisi', sel: '["amenity"="police"]', ph: 'amenity:police' },
    repair: { icon: '🔧', label: 'Bengkel', sel: '["shop"~"^(car_repair|motorcycle_repair|tyres)$"]', ph: 'shop:car_repair' }
  };
  var RADII = [6000, 30000];
  /** One Overpass question per kind, each with its own limit, so many workshops do not push out the hospital. */
  function query(p, r, kinds) {
    var a = '(around:' + r + ',' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3) + ')';
    return '[out:json][timeout:20];' + kinds.map(function (k) { return 'nwr' + KINDS[k].sel + a + ';out center tags 150;'; }).join('');
  }
  function kindOf(tg) { return tg.amenity === 'hospital' ? 'hospital' : tg.amenity === 'police' ? 'police' : tg.shop ? 'repair' : null; }
  /** { hospital: [2 nearest], police: […], repair: […] } */
  function nearest(places, p) {
    var out = { hospital: [], police: [], repair: [] };
    places.forEach(function (x) { var k = kindOf(x.tags || {}); if (k) out[k].push(Object.assign({}, x, { d: G.dist(p, x) })); });
    Object.keys(out).forEach(function (k) { out[k] = out[k].sort(function (a, b) { return a.d - b.d; }).slice(0, 2); });
    return out;
  }
  return { numbers: numbers, intl: intl, contacts: contacts, mapLink: mapLink, waLink: waLink, smsLink: smsLink, KINDS: KINDS, RADII: RADII, query: query, nearest: nearest };
});

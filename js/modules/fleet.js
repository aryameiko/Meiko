/*
 * CUMIE — Chat.
 * Every signed-in user joins the public fleet automatically (v1.13.0), so online vessels see each other on a map
 * (name, avatar, COG/SOG, last seen) and can start a private chat. A private group with its own code is optional.
 * No CUMIE server: messages go through public Nostr relays, encrypted with a key derived from the group code
 * (js/core/fleet.js; the public fleet's code is public). Sharing your position is off until you agree.
 * Storage: 'fleet' = { code (private group), joined (in that group), share, shareAsked, publicOff, name, relays },
 * 'fleet:sk' = this device's random signing key,
 * 'fleet:chat:<tag>' = last 100 messages of a group (kept on this device).
 */
(function () {
  'use strict';
  var ui = MEIKO.ui, icon = ui.icon, esc = ui.esc, C = window.MeikoCore;
  /* The public fleet's code comes from MEIKO.auth.fleetKey() (Firestore, signed-in accounts only), not from the code. */
  var PUB = null, pubTry = 0, pubCheck = 0, pubErr = '', KEY = 'fleet', ONLINE_MS = 3 * 60 * 1000, BEAT_MS = 30000, MIN_GAP_MS = 10000;

  /* ======================= session (lives while the app is open) ======================= */
  var st = { guests: {}, greeted: {}, dm: {}, dmName: {}, unread: {}, view: 'group', client: null, tag: null, peers: {}, chat: [], status: { relays: 0, connected: 0 }, fix: null, prevFix: null, lastSent: 0, timer: null, joining: false, code: null };
  var subs = [];
  function cfg() { return Object.assign({ code: '', joined: false, share: false, shareAsked: false, publicOff: false, general: false, blocked: [], name: '', relays: '' }, MEIKO.storage.get(KEY, {})); }
  /** In the public fleet (everyone), not a private group. */
  function isPublic() { return !!PUB && st.code === PUB; }
  function loadPub(force) {
    if (!MEIKO.auth || !MEIKO.auth.fleetKey) return Promise.reject(new Error('The public network needs a CUMIE account.'));
    return MEIKO.auth.fleetKey(force).then(function (k) {
      var c = C.fleet.normCode(k); if (!C.fleet.codeOk(c)) throw new Error('The public network key is not valid. Please tell the app owner.');
      PUB = c; pubErr = ''; pubCheck = Date.now(); return c;
    });
  }
  function joinPublic() {
    pubTry = Date.now();
    return loadPub().then(join, function (e) { pubErr = e.message; emit('all'); throw e; }).then(function (r) {
      if (st.client && banned(st.client.pubkey)) {
        leave(true); saveCfg({ publicOff: true });
        pubErr = 'This device was removed from the public network for breaking the CUMIE Terms of Use.'; emit('all');
        throw new Error(pubErr);
      }
      return r;
    });
  }
  /** Vessels this user blocked: their messages are dropped and they are hidden from the map and list. */
  function blocked(id) { var b = cfg().blocked; return (Array.isArray(b) && b.indexOf(id) >= 0) || banned(id); }
  /** Banned by the CUMIE team after reports (list comes with the network key): hidden for everyone. */
  function banned(id) { var b = MEIKO.auth && MEIKO.auth.banned ? MEIKO.auth.banned() : []; return !!id && b.indexOf(id) >= 0; }
  /**
   * Position sharing needs the person's own clear yes (2.7.0, Google Play "prominent disclosure" and UU PDP
   * explicit consent). SHARE_V is the version of that question; anyone who has not answered it is not shared
   * until they choose, even if an older CUMIE switched sharing on by default.
   */
  var SHARE_V = 2;
  function shareAnswered() { return (cfg().shareV || 0) >= SHARE_V; }
  if (!shareAnswered() && cfg().share) MEIKO.storage.set(KEY, Object.assign(cfg(), { share: false }));
  function setBlocked(id, on) {
    var b = (cfg().blocked || []).filter(function (x) { return x !== id; }); if (on) b.push(id);
    saveCfg({ blocked: b.slice(-500) });
    if (on) { delete st.peers[id]; st.chat = st.chat.filter(function (m) { return m.from !== id; }); if (st.tag) MEIKO.storage.set(chatKey(), st.chat); if (st.view === id) st.view = 'group'; }
    emit('all');
  }
  /** Group chat is visible: always in a private group; in the public fleet only after joining the General Group. */
  function groupOn() { return !isPublic() || !!cfg().general; }
  function saveCfg(p) { MEIKO.storage.set(KEY, Object.assign(cfg(), p)); }
  function emit(what) { subs.forEach(function (fn) { try { fn(what); } catch (e) {} }); }
  function sk() {
    var nc = window.MeikoNostrCrypto, h = MEIKO.storage.get('fleet:sk', null);
    if (!h || !/^[0-9a-f]{64}$/.test(h)) { h = nc.bytesToHex(nc.randomBytes(32)); MEIKO.storage.set('fleet:sk', h); }
    return nc.hexToBytes(h);
  }
  function relayList() {
    var custom = String(cfg().relays || '').split(/[\s,]+/).filter(function (u) { return /^wss:\/\/[^\s]+$/i.test(u) || /^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/\S*)?$/i.test(u); });
    return custom.length ? custom : C.fleet.DEFAULT_RELAYS;
  }
  function me() {
    var v = MEIKO.vessel && MEIKO.vessel.get(), c = cfg();
    var pr = MEIKO.auth && MEIKO.auth.profile && MEIKO.auth.profile();
    var cc = pr && pr.country && pr.country !== 'ZZ' ? pr.country : '', lang = (pr && pr.country === 'ZZ') ? '' : ((pr && pr.lang) || (MEIKO.i18n && MEIKO.i18n.lang()) || '');
    return { name: (c.name || (MEIKO.auth && MEIKO.auth.nickname()) || (v && v.name) || 'CUMIE user').slice(0, 40), callsign: v && v.callsign ? v.callsign.slice(0, 16) : '', cc: cc, lang: lang, v: v ? (v.type === 'animal' ? { type: 'animal', e: v.e, h: v.h } : { type: v.type, h: v.h, s: v.s, a: v.a }) : null };
  }
  /** Flag and spoken language a vessel chose at sign-up (sent with its presence), so others know how to talk to it. */
  function flagOf(x) { var cc = x && (x.cc || (st.peers[x.from] && st.peers[x.from].cc)); return cc && MEIKO.region ? MEIKO.region.flag(cc) + ' ' : ''; }
  function langOf(x) { var i = x && x.lang && MEIKO.i18n.info(x.lang); return i ? i.name : ''; }
  function supported() { return !!(window.WebSocket && window.crypto && window.crypto.subtle && window.MeikoNostrCrypto && C.fleet); }

  function onFix(f) {
    if (!f || !isFinite(f.lat)) return;
    if (st.fix && C.geo.haversine(st.fix.lat, st.fix.lon, f.lat, f.lon) > 30) { st.prevFix = st.fix; st.lastMove = Date.now(); }
    if (!st.lastMove) st.lastMove = Date.now();
    st.fix = f; trackSlow();
    if (cfg().share && (!st.posSent || Date.now() - st.lastSent > MIN_GAP_MS * 1.5)) beat();
    if (cfg().share) emit('status');
  }
  function trackSlow() { var cs = cogSog(); if (cs.sog != null && cs.sog < 0.5) { if (!st.slowSince) st.slowSince = Date.now(); } else if (cs.sog != null) st.slowSince = 0; }
  function cogSog() {
    var f = st.fix, cog = null, sog = null;
    if (f.speed != null && isFinite(f.speed)) sog = f.speed * 1.943844;
    if (f.heading != null && isFinite(f.heading) && (sog == null || sog > 0.5)) cog = (f.heading + 360) % 360;
    if (cog == null && st.prevFix && f.timestamp - st.prevFix.timestamp < 10 * 60 * 1000) {
      var gc = C.geo.greatCircle(st.prevFix.lat, st.prevFix.lon, f.lat, f.lon);
      if (!gc.coincident) { cog = gc.initialBearing; if (sog == null) sog = gc.distanceNM / Math.max(1 / 3600, (f.timestamp - st.prevFix.timestamp) / 3600000); }
    }
    return { cog: cog != null ? Math.round(cog * 10) / 10 : null, sog: sog != null ? Math.min(99, Math.round(sog * 10) / 10) : null };
  }
  function beat() {
    if (!st.client) return;
    // Forget vessels not heard from for 6 hours (the public fleet can see many vessels in a day).
    Object.keys(st.peers).forEach(function (k) { if (Date.now() - st.peers[k].at > 6 * 3600 * 1000) delete st.peers[k]; });
    var p = me(), c = cfg();
    p.k = 'live'; if (c.ns != null) p.ns = c.ns; p.sh = !!c.share;
    /* A phone that does not move (a moored boat, a parked car) often gets no new GPS fixes, so the last one is
       sent for up to 30 minutes (its time goes with it), and a fresh one is asked for when it is older than a minute.
       Before 2.6.3 it was dropped after 5 minutes and others saw "position hidden". */
    if (c.share && (!st.fix || Date.now() - (st.fix.timestamp || 0) > 60 * 1000)) refreshFix();
    if (c.share && st.fix && Date.now() - (st.fix.timestamp || 0) < 30 * 60 * 1000) {
      var cs = cogSog();
      p.pos = { lat: Math.round(st.fix.lat * 1e5) / 1e5, lon: Math.round(st.fix.lon * 1e5) / 1e5, cog: cs.cog, sog: cs.sog, t: st.fix.timestamp, acc: st.fix.accuracy != null ? Math.round(st.fix.accuracy) : null };
    }
    st.lastSent = Date.now(); st.posSent = !!p.pos;
    st.client.sendLive(p).catch(function () {});
  }
  var refreshing = false;
  /*
   * 2.13.1: sharing in the background (start page, Chat, Ibadah…) never makes the phone ASK for location.
   * iPhone (Safari / home-screen CUMIE) asks again on every page load while its setting is "Ask", and the
   * background refresh used to bring that question back again and again. Here the GPS is only used when the
   * permission is already "granted"; the question comes only from a tap (Share my position) or a map page.
   */
  function bgAllowed() {
    if (!MEIKO.gps || !MEIKO.gps.permissionState) return Promise.resolve(false);
    return MEIKO.gps.permissionState().then(function (s) { return s === 'granted'; }, function () { return false; });
  }
  function refreshFix() {
    if (refreshing || !MEIKO.gps || !MEIKO.gps.getPosition) return;
    refreshing = true;
    bgAllowed().then(function (ok) {
      if (!ok) { refreshing = false; return; }
      MEIKO.gps.getPosition({ enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 }).then(function (f) { refreshing = false; onFix(f); }, function () { refreshing = false; });
    });
  }
  /** ask = true only from the person's own tap; otherwise the GPS starts only if location is already allowed. */
  function ensureGps(ask) {
    if (!MEIKO.gps) return;
    var l = MEIKO.gps.last && MEIKO.gps.last(); if (l) onFix(l);
    if (st.gw) return;
    if (ask) return startGw();
    bgAllowed().then(function (ok) { if (ok && !st.gw && cfg().share && st.client) startGw(); });
  }
  function startGw() {
    if (!st.gw) st.gw = MEIKO.gps.watch(function () { st.gpsWarned = false; }, function (e) {
      // Signal loss repeats every 30 s while it lasts: say it once, not every time.
      if (e.code === 2 || e.code === 3) { if (!st.gpsWarned) ui.toast(e.message); st.gpsWarned = true; return; }
      ui.toast(e.message); gpsOff();
    });
  }
  function gpsOff() { if (st.gw) MEIKO.gps.stop(st.gw); st.gw = null; }
  function chatKey() { return 'fleet:chat:' + st.tag; }
  /* Flood guard (the public fleet is open to everyone): at most 8 messages per sender in any minute; more are dropped. */
  var FLOOD_N = 8, FLOOD_MS = 60000, sent = {};
  function flooding(from, at) {
    var a = (sent[from] || []).filter(function (t) { return Math.abs(t - at) < 10 * FLOOD_MS; });
    var n = a.filter(function (t) { return Math.abs(t - at) < FLOOD_MS; }).length;
    if (n >= FLOOD_N) { sent[from] = a; return true; }
    a.push(at); sent[from] = a.slice(-50); return false;
  }
  function addChat(m) {
    if (m.at <= ((st.cleared || {}).group || 0)) return false; // deleted on this phone; relays may send it again
    if (st.chat.some(function (x) { return x.id === m.id; })) return false;
    st.chat.push({ id: m.id, from: m.from, me: m.me, name: m.name, callsign: m.callsign, cc: m.cc || '', lang: m.lang || '', text: m.text, att: m.att || null, at: m.at });
    st.chat.sort(function (a, b) { return a.at - b.at; });
    if (st.chat.length > 100) st.chat = st.chat.slice(-100);
    MEIKO.storage.set(chatKey(), st.chat);
    return true;
  }
  function dmKey() { return 'fleet:dm:' + st.tag; }
  function loadDM() {
    var d = MEIKO.storage.get(dmKey(), null) || {};
    st.dm = d.threads && typeof d.threads === 'object' ? d.threads : {}; st.dmName = d.names || {}; st.unread = d.unread || {}; st.cleared = d.cleared && typeof d.cleared === 'object' ? d.cleared : {};
  }
  function saveDM() { MEIKO.storage.set(dmKey(), { threads: st.dm, names: st.dmName, unread: st.unread, cleared: st.cleared || {} }); }
  function addDM(m) {
    if (m.at <= ((st.cleared || {})[m.peer] || 0)) return false; // chat deleted on this phone; relays may send old messages again
    var t = st.dm[m.peer] || (st.dm[m.peer] = []);
    if (t.some(function (x) { return x.id === m.id; })) return false;
    t.push({ id: m.id, me: !!m.me, from: m.from, name: m.name, text: m.text, att: m.att || null, at: m.at });
    t.sort(function (a, b) { return a.at - b.at; }); if (t.length > 100) st.dm[m.peer] = t.slice(-100);
    if (!m.me && m.name) st.dmName[m.peer] = m.name;
    var viewing = st.view === m.peer && st.chatOpen && document.querySelector('[data-fleet-page]');
    if (!m.me && !viewing) st.unread[m.peer] = (st.unread[m.peer] || 0) + 1;
    saveDM(); return true;
  }
  /**
   * Delete a chat ('group' or a person's key) from this phone only, like WhatsApp: the other side keeps its copy.
   * Messages up to now are ignored if a relay sends them again; new messages still arrive. Meiko, 2026-12-10.
   */
  function clearChat(id) {
    if (!st.tag) return;
    st.cleared = st.cleared || {};
    var list = id === 'group' ? st.chat : (st.dm[id] || []), last = list.length ? list[list.length - 1].at : 0;
    st.cleared[id] = Math.max(Date.now(), last);
    if (id === 'group') { st.chat = []; MEIKO.storage.set(chatKey(), st.chat); }
    else { delete st.dm[id]; delete st.unread[id]; }
    saveDM(); emit('chat');
  }
  /* ---- files: kept in IndexedDB on this device (localStorage is too small) ---- */
  var dbP = null, urls = {};
  function db() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      try { var r = indexedDB.open('meiko-fleet', 1); r.onupgradeneeded = function () { r.result.createObjectStore('files'); }; r.onsuccess = function () { res(r.result); prune(r.result); }; r.onerror = function () { rej(r.error); }; }
      catch (e) { rej(e); }
    });
    return dbP;
  }
  /* Relays drop chat after 3 days; drop the photos, videos and files kept on this phone after the same time, so
     the public fleet cannot fill the phone's storage. */
  var KEEP_FILES_MS = 3 * 86400 * 1000;
  function prune(d) {
    try {
      var tx = d.transaction('files', 'readwrite'), cut = Date.now() - KEEP_FILES_MS;
      tx.objectStore('files').openCursor().onsuccess = function (e) { var c = e.target.result; if (!c) return; if (!c.value || !(c.value.at > cut)) c.delete(); c.continue(); };
    } catch (e) {}
  }
  function putFile(key, rec) { return db().then(function (d) { return new Promise(function (res, rej) { var tx = d.transaction('files', 'readwrite'); tx.objectStore('files').put(rec, key); tx.oncomplete = res; tx.onerror = function () { rej(tx.error); }; }); }); }
  function getFile(key) { return db().then(function (d) { return new Promise(function (res) { var q = d.transaction('files').objectStore('files').get(key); q.onsuccess = function () { res(q.result || null); }; q.onerror = function () { res(null); }; }); }, function () { return null; }); }
  /* A file from another vessel is only shown as a photo or video; anything else is handled as a plain download,
     so a received web page or script can never run inside CUMIE. */
  function safeMime(m) { return /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime|3gpp))$/.test(String(m || '')) ? m : 'application/octet-stream'; }
  function fileURL(key) {
    if (urls[key]) return Promise.resolve(urls[key]);
    return getFile(key).then(function (r) { if (!r) return null; return (urls[key] = { url: URL.createObjectURL(new Blob([r.bytes], { type: safeMime(r.mime) })), rec: r }); });
  }
  st.prog = {};
  function onFile(f) {
    if (blocked(f.from) || (isPublic() && !f.peer && !cfg().general)) return;
    var key = f.from + ':' + f.fid;
    delete st.prog[key];
    putFile(key, { bytes: f.bytes, name: f.meta.name, mime: f.meta.mime, at: Date.now() }).then(function () { emit('file'); }, function () { emit('file'); });
  }
  /** Shrink a photo to at most 1280 px and about 300 KB (JPEG). */
  function compressImage(file) {
    return new Promise(function (res, rej) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(u);
        var max = 1280, q = 0.75, tries = 0;
        (function go() {
          var sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * sc)), h = Math.max(1, Math.round(img.naturalHeight * sc));
          var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
          var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(img, 0, 0, w, h);
          cv.toBlob(function (b) {
            if (!b) return rej(new Error('Could not read this photo.'));
            if (b.size > 300 * 1024 && tries++ < 5) { if (q > 0.5) q -= 0.1; else max = Math.round(max * 0.8); return go(); }
            b.arrayBuffer().then(function (ab) { res({ bytes: new Uint8Array(ab), mime: 'image/jpeg', w: w, h: h }); });
          }, 'image/jpeg', q);
        })();
      };
      img.onerror = function () { URL.revokeObjectURL(u); rej(new Error('This photo format cannot be read here. Try JPEG or PNG.')); };
      img.src = u;
    });
  }
  var MAX_DOC = 512 * 1024, VIDEO_MAX_S = 20, VIDEO_BUDGET = 900 * 1024;
  function isVideo(file) { return /^video\//i.test(file.type || '') || /\.(mp4|m4v|mov|webm|3gp|mkv)$/i.test(file.name || ''); }
  /** Best format this browser can record: MP4/H.264 plays almost everywhere; WebM is the fallback. */
  function videoMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    var c = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (var i = 0; i < c.length; i++) if (MediaRecorder.isTypeSupported(c[i])) return c[i];
    return '';
  }
  /**
   * Re-encode a video clip on the device to a short, small file: long side 480 px, about 24 fps,
   * bitrate chosen so the first VIDEO_MAX_S seconds fit in about 900 KB. Plays the clip into a canvas
   * (silently) and records it with MediaRecorder, so it takes as long as the clip itself.
   * onProgress(fraction). Resolves { bytes, mime, w, h, dur, cut }.
   */
  function compressVideo(file, onProgress) {
    return new Promise(function (res, rej) {
      var mime = videoMime(); if (!mime || !HTMLCanvasElement.prototype.captureStream) return rej(new Error('This browser cannot compress video. Update Chrome or Safari, or send a clip under ' + Math.round(C.fleet.MAX_FILE / 1024) + ' KB.'));
      var u = URL.createObjectURL(file), v = document.createElement('video'), done = false, ac = null, timer = null;
      v.playsInline = true; v.preload = 'auto'; v.muted = false; v.src = u;
      function fin(err, out) {
        if (done) return; done = true; clearInterval(timer);
        try { v.pause(); } catch (e) {} v.removeAttribute('src'); try { v.load(); } catch (e) {} URL.revokeObjectURL(u);
        if (ac) ac.close().catch(function () {});
        err ? rej(err) : res(out);
      }
      v.onerror = function () { fin(new Error('This video format cannot be read on this phone. Try recording with the camera button.')); };
      v.onloadedmetadata = function () {
        var vw = v.videoWidth, vh = v.videoHeight, dur = isFinite(v.duration) ? v.duration : VIDEO_MAX_S;
        if (!vw || !vh) return fin(new Error('This video has no picture that can be read here.'));
        var len = Math.min(dur, VIDEO_MAX_S), sc = Math.min(1, 480 / Math.max(vw, vh));
        var w = Math.max(2, Math.round(vw * sc / 2) * 2), h = Math.max(2, Math.round(vh * sc / 2) * 2);
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h; var cx = cv.getContext('2d');
        var stream = cv.captureStream(24), aBits = 32000;
        try {
          var AC = window.AudioContext || window.webkitAudioContext; ac = new AC();
          var src = ac.createMediaElementSource(v), dst = ac.createMediaStreamDestination(); src.connect(dst);
          dst.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
          if (ac.state === 'suspended') ac.resume().catch(function () {});
        } catch (e) { ac = null; v.muted = true; aBits = 0; }
        var vBits = Math.max(120000, Math.min(500000, Math.floor(VIDEO_BUDGET * 8 / Math.max(len, 1) * 0.92) - aBits));
        var rec, chunks = [];
        try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: vBits, audioBitsPerSecond: aBits || undefined }); }
        catch (e) { return fin(new Error('This browser cannot compress video (' + e.message + ').')); }
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = function () {
          var b = new Blob(chunks, { type: mime.split(';')[0] });
          b.arrayBuffer().then(function (ab) { fin(null, { bytes: new Uint8Array(ab), mime: mime.split(';')[0], w: w, h: h, dur: Math.round(Math.min(v.currentTime || len, len)), cut: dur > VIDEO_MAX_S + 0.5 }); });
        };
        function draw() { try { cx.drawImage(v, 0, 0, w, h); } catch (e) {} }
        function stop() { if (rec.state !== 'inactive') { draw(); rec.stop(); } try { v.pause(); } catch (e) {} }
        v.onended = stop;
        v.onplaying = function () {
          if (rec.state !== 'inactive') return;
          rec.start(1000);
          /* a timer, not requestAnimationFrame, so it keeps drawing if the screen dims */
          timer = setInterval(function () {
            draw(); if (onProgress) onProgress(Math.min(1, v.currentTime / len));
            if (v.currentTime >= len) stop();
          }, 1000 / 24);
        };
        draw();
        var pp = v.play(); if (pp && pp.catch) pp.catch(function () { v.muted = true; v.play().catch(function (e) { fin(new Error('Could not play the video to compress it (' + e.message + ').')); }); });
      };
      setTimeout(function () { if (!done && !v.videoWidth) fin(new Error('This video could not be opened.')); }, 15000);
    });
  }
  /** Send a picked file, photo or video to the current chat (group or a private chat). onPrep(fraction) while a video is compressed. */
  function sendAttachment(to, file, caption, onProgress, onPrep) {
    if (!st.client) return Promise.reject(new Error('Join a group first.'));
    var isImg = /^image\/(jpeg|png|webp|gif|heic|heif)$/i.test(file.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || '');
    var base = (file.name || 'file').replace(/\.[^.]+$/, ''), vid = isVideo(file);
    var prep = vid ? compressVideo(file, onPrep).then(function (r) { r.name = (base === 'file' ? 'video' : base) + (/mp4/.test(r.mime) ? '.mp4' : '.webm'); return r; }, function (er) {
          /* could not re-encode: a clip that is already small enough still goes as it is */
          if (file.size && file.size <= C.fleet.MAX_FILE) return file.arrayBuffer().then(function (ab) { return { bytes: new Uint8Array(ab), mime: file.type || 'video/mp4', name: file.name || 'video.mp4' }; });
          throw er;
        })
      : isImg && !/gif$/i.test(file.type) ? compressImage(file).then(function (r) { r.name = base + '.jpg'; return r; })
      : file.arrayBuffer().then(function (ab) { return { bytes: new Uint8Array(ab), mime: file.type || 'application/octet-stream', name: file.name || 'file' }; });
    return prep.then(function (r) {
      var lim = vid ? C.fleet.MAX_FILE : MAX_DOC;
      if (r.bytes.length > lim) throw new Error((vid ? 'The video is still too large after compression: ' : 'File too large: ') + Math.round(r.bytes.length / 1024) + ' KB. The limit is ' + Math.round(lim / 1024) + ' KB' + (vid ? '. Record a shorter clip (up to ' + VIDEO_MAX_S + ' seconds).' : ' (photos and videos are compressed automatically).'));
      var fid = Array.prototype.map.call(window.MeikoNostrCrypto.randomBytes(8), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      var m = me();
      return putFile(st.client.pubkey + ':' + fid, { bytes: r.bytes, name: r.name, mime: r.mime, at: Date.now() }).catch(function () {}).then(function () {
        return st.client.sendFile(to, r.bytes, { fid: fid, name: r.name, mime: r.mime, w: r.w, h: r.h }, caption, { name: m.name, callsign: m.callsign, cc: m.cc, lang: m.lang, v: m.v }, onProgress);
      }).then(function (out) { out.cut = !!r.cut; out.kb = Math.round(r.bytes.length / 1024); return out; });
    });
  }
  function peerName(id) { return (st.peers[id] && st.peers[id].name) || st.dmName[id] || ('CUMIE ' + C.fleet.shortId(id)); }
  function join(code) {
    if (!supported()) return Promise.reject(new Error('This browser cannot run Chat.'));
    code = C.fleet.normCode(code);
    if (!C.fleet.codeOk(code)) return Promise.reject(new Error('The group code needs at least 8 letters or digits.'));
    leave(true);
    st.joining = true; emit('status');
    var client = C.fleet.createClient({
      relays: relayList(), code: code, sk: sk(), WebSocket: window.WebSocket, nc: window.MeikoNostrCrypto, subtle: window.crypto.subtle,
      greet: C.greet, onGuest: code === PUB && C.greet ? function (g) { if (st.client !== client) return; if (Object.keys(st.guests).length < 300 || st.guests[g.id]) { st.guests[g.id] = g; emit('guests'); } } : null,
      onStatus: function (s) { if (st.client !== client) return; st.status = s; emit('status'); },
      onLive: function (p) {
        if (p.me || blocked(p.from)) return;
        if (p.k === 'bye') { if (st.peers[p.from]) { st.peers[p.from].left = true; st.peers[p.from].at = p.at; } emit('peers'); return; }
        var old = st.peers[p.from] || {};
        st.peers[p.from] = { id: p.from, name: p.name, callsign: p.callsign, cc: p.cc || '', lang: p.lang || '', vessel: p.vessel, ns: p.ns, pos: p.pos || (p.sh !== false && old.pos && Date.now() - old.pos.seen < 2 * 3600 * 1000 ? old.pos : null), sh: p.sh, at: Math.max(p.at, old.at || 0), left: false };
        if (p.pos) st.peers[p.from].pos.seen = p.at;
        emit('peers');
      },
      onChat: function (m) {
        if (blocked(m.from) || (!m.me && st.chat.every(function (x) { return x.id !== m.id; }) && flooding(m.from, m.at)) || !addChat(m)) return;
        emit('chat');
        if (!m.me && groupOn() && Date.now() - m.at < 120000 && !document.querySelector('[data-fleet-page]')) ui.toast('💬 ' + m.name + ': ' + m.text.slice(0, 60));
      },
      onFile: onFile,
      onFileProgress: function (p) { st.prog[(p.from) + ':' + p.fid] = p.got / p.n; emit('prog'); },
      onDM: function (m) {
        if (!st.tag || (!m.me && (blocked(m.peer) || ((st.dm[m.peer] || []).every(function (x) { return x.id !== m.id; }) && flooding(m.peer, m.at)))) || !addDM(m)) return;
        emit('dm');
        if (!m.me && Date.now() - m.at < 120000 && !(st.view === m.peer && document.querySelector('[data-fleet-page]'))) ui.toast('🔒 ' + peerName(m.peer) + ': ' + m.text.slice(0, 60));
      }
    });
    st.client = client; st.since = Date.now();
    return client.start().then(function (tag) {
      if (st.client !== client) return;
      st.tag = tag; st.joining = false; st.code = code;
      if (window.indexedDB) db().catch(function () {}); // opens the file store and drops files older than 3 days
      st.chat = (MEIKO.storage.get(chatKey(), []) || []).filter(function (m) { return m && m.id && typeof m.text === 'string'; });
      loadDM();
      if (code === PUB) saveCfg({ joined: false, publicOff: false }); else saveCfg({ code: code, joined: true });
      if (cfg().share) ensureGps();
      MEIKO.gps && MEIKO.gps.offFix && MEIKO.gps.offFix(onFix); MEIKO.gps && MEIKO.gps.onFix(onFix);
      clearInterval(st.timer); st.timer = setInterval(beat, BEAT_MS);
      setTimeout(beat, 1500);
      emit('all');
    }, function (e) { st.joining = false; st.client = null; emit('status'); throw e; });
  }
  function leave(silent) {
    clearInterval(st.timer); st.timer = null;
    if (st.client) { try { st.client.sendLive({ k: 'bye', name: me().name }); } catch (e) {} var c = st.client; setTimeout(function () { c.stop(); }, 400); }
    var was = st.code;
    st.client = null; st.tag = null; st.code = null; st.guests = {}; st.peers = {}; st.chat = []; st.dm = {}; st.dmName = {}; st.unread = {}; st.cleared = {}; st.view = 'group'; st.status = { relays: 0, connected: 0 };
    if (MEIKO.gps && MEIKO.gps.offFix) MEIKO.gps.offFix(onFix);
    gpsOff();
    if (!silent) { saveCfg(was === PUB ? { publicOff: true } : { joined: false }); emit('all'); }
  }
  function setShare(on) {
    saveCfg({ share: !!on, shareAsked: true, shareV: SHARE_V });
    if (on) ensureGps(true); else gpsOff(); // a tap: may ask for location. Off stops the GPS again (saves battery)
    beat(); emit('status');
  }
  function sendChat(text) {
    text = String(text || '').trim(); if (!text || !st.client || !groupOn()) return Promise.resolve(null);
    var m = me();
    return st.client.sendChat(text, { name: m.name, callsign: m.callsign, cc: m.cc, lang: m.lang, v: m.v });
  }
  function sendDM(peer, text) {
    text = String(text || '').trim(); if (!text || !st.client) return Promise.resolve(null);
    var m = me();
    return st.client.sendDM(peer, text, { name: m.name, callsign: m.callsign });
  }
  function peersSorted() {
    return Object.keys(st.peers).filter(function (k) { return !blocked(k); }).map(function (k) { return st.peers[k]; }).sort(function (a, b) { return b.at - a.at; });
  }
  /** Signed in and past the welcome / consent screens. */
  function gateOpen() {
    if (document.body.classList.contains('onb-open')) return false;
    return !(MEIKO.onboarding && MEIKO.onboarding.required() && !(MEIKO.auth && MEIKO.auth.isComplete()));
  }
  /**
   * Join automatically once the user is signed in: their private group if they are in one, else the public fleet
   * (unless they chose to go offline). Sharing resumes only if it was switched on.
   */
  function autoStart() {
    if (!supported()) return;
    if (!gateOpen()) { if (st.client && MEIKO.onboarding && MEIKO.onboarding.required() && !MEIKO.auth.isComplete()) leave(true); return; }
    if (!st.client) {
      if (st.joining || navigator.onLine === false) return;
      var c = cfg();
      if (c.joined && c.code) join(c.code).catch(function () {});
      else if (!c.publicOff && Date.now() - pubTry > 60000) joinPublic().catch(function () {});
      return;
    }
    /* The owner can change the public key (e.g. if it leaked): check every 6 hours and move to the new one. */
    if (isPublic() && Date.now() - pubCheck > 6 * 3600 * 1000 && navigator.onLine !== false) {
      var old = st.code; pubCheck = Date.now();
      loadPub(true).then(function (code) { if (code !== old && st.code === old) { leave(true); join(code).catch(function () {}); } }, function () {});
    }
    if (!shareAnswered() && !st.shareLater) shareNotice();
  }
  /**
   * Ask once, before anything is sent: share my position with everyone in CUMIE, or not. Nothing is shared until
   * the person taps "Share my position". Closing the sheet without choosing keeps it off and asks again next time.
   */
  function shareNotice() {
    if (st.noticing || document.querySelector('.sheet-backdrop')) return;
    st.noticing = true;
    var chose = false;
    ui.sheet({ title: 'Show your position to other CUMIE users?', html:
      '<p>If you agree, all CUMIE users who are online see your position, direction, speed, nickname, status and avatar on the land and sea maps and in Chat, updated every 30 seconds while CUMIE is open.</p>' +
      '<p>Your position is not shared until you choose. You can still see the others and use Chat if you say no. Do not share it at home if you do not want others to know where you live.</p>' +
      '<p class="small muted">You can change this at any time in Chat → Share my position. Your email is never shown. See the <a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</p>' +
      '<div class="actions"><button class="btn btn-primary" data-ok>' + icon('i-check') + 'Share my position</button><button class="btn btn-ghost" data-hide>Don\'t share</button></div>',
      onMount: function (body, close) {
        ui.$('[data-ok]', body).addEventListener('click', function () { chose = true; close(); setShare(true); ui.toast('Your position is shared. Switch it off in Chat at any time.'); });
        ui.$('[data-hide]', body).addEventListener('click', function () { chose = true; close(); setShare(false); ui.toast('Your position is not shared. You still see the other users.'); });
      },
      onClose: function () { st.noticing = false; if (!chose) st.shareLater = true; } });
  }
  /** Report a person to the CUMIE team (stored in Firestore, read only by the owner). Optionally block them too. */
  var REASONS = [['spam', 'Spam or advertising'], ['harass', 'Harassment or threats'], ['sexual', 'Sexual or indecent content'], ['hate', 'Hate speech (ethnicity, religion, race)'], ['fraud', 'Fraud or scam'], ['fake', 'Pretends to be someone else'], ['child', 'Danger to a child'], ['other', 'Something else']];
  function reportSheet(id, name) {
    if (!/^[0-9a-f]{64}$/.test(String(id || ''))) return;
    name = name || peerName(id);
    var ev = st.chat.filter(function (m) { return m.from === id; }).slice(-5).concat((st.dm[id] || []).filter(function (m) { return !m.me; }).slice(-5))
      .map(function (m) { return new Date(m.at).toISOString().slice(0, 16) + ' ' + (m.text || (m.att ? '[file ' + (m.att.name || '') + ']' : '')); }).join('\n');
    ui.sheet({ title: 'Report this person', html:
      '<p><b translate="no">' + esc(name) + '</b> <small class="muted">ID ' + esc(C.fleet.shortId(id)) + '</small></p>' +
      '<p class="small">The CUMIE team reviews every report within 24 hours. People who break the Terms of Use are removed from Chat and the maps for everyone.</p>' +
      '<div class="form-gap">' + REASONS.map(function (r, i) { return '<label class="legal-check"><input type="radio" name="rp-reason" value="' + r[0] + '"' + (i ? '' : ' checked') + '> <span>' + esc(r[1]) + '</span></label>'; }).join('') + '</div>' +
      '<label class="field"><span>What happened? (optional)</span><textarea data-rp-note rows="3" maxlength="500"></textarea></label>' +
      '<label class="legal-check"><input type="checkbox" data-rp-block checked> <span>Also block this person on this phone</span></label>' +
      '<p class="small muted">The report contains this person\'s ID, name and their last messages you received (text only), plus your account ID so the team can follow up. Your position is not sent. In an emergency call 112.</p>' +
      '<p class="small" data-rp-err hidden></p>' +
      '<div class="actions"><button class="btn btn-primary" data-rp-send>' + icon('i-check') + 'Send report</button><button class="btn btn-ghost" data-close>Cancel</button></div>',
      onMount: function (body, close) {
        var btn = ui.$('[data-rp-send]', body), err = ui.$('[data-rp-err]', body);
        btn.addEventListener('click', function () {
          var r = body.querySelector('input[name="rp-reason"]:checked'), blk = ui.$('[data-rp-block]', body).checked;
          btn.disabled = true; err.hidden = true;
          var send = MEIKO.auth && MEIKO.auth.report ? MEIKO.auth.report({ target: id, name: name, reason: r ? r.value : 'other', note: ui.$('[data-rp-note]', body).value, evidence: ev }) : Promise.reject(new Error('Sign in to send a report.'));
          send.then(function () {
            close(); if (blk) setBlocked(id, true);
            ui.toast('Thank you. Your report was sent to the CUMIE team.');
          }, function (e) {
            btn.disabled = false; err.hidden = false;
            err.innerHTML = esc(e.message) + ' <a href="' + esc(mailURL(id, name)) + '">Report by email instead</a>';
          });
        });
      } });
  }
  function setGeneral(on) {
    saveCfg({ general: !!on });
    if (on && st.view !== 'group') st.view = 'group';
    emit('all');
  }
  setTimeout(autoStart, 1200);
  setInterval(autoStart, 4000);
  /* 2.17.0: tell guests how many people are online: a bare number, signed with a key of this session only (js/core/online.js). */
  var noteKey = null;
  /* 2.17.0: greet a guest who allowed it (js/core/greet.js): ready greetings only, no free text. */
  function guestRow(g) {
    var done = Date.now() - (st.greeted[g.id] || 0) < C.greet.GAP_MS;
    return '<div class="fleet-peer"><span class="fp-btn">' + MEIKO.guest.avHTML() + '<span class="fp-main"><b><span>Guest</span> <span translate="no">' + (g.num || '') + '</span></b><small>Without an account. They can read your greeting.</small></span></span>' +
      '<button type="button" class="btn btn-ghost btn-sm fp-dm" data-greet="' + esc(g.id) + '"' + (done ? ' disabled' : '') + '>' + (done ? 'Greeted' : 'Greet') + '</button></div>';
  }
  function greetSheet(id) {
    ui.sheet({ title: 'Greet this guest', html: '<p class="small">Your nickname goes with the greeting. The guest can answer after creating an account.</p><div class="greet-words">' +
      C.greet.WORDS.map(function (w, i) { return '<button type="button" class="btn btn-ghost" data-word="' + i + '">' + esc(w) + '</button>'; }).join('') + '</div>',
      onMount: function (body, close) { body.addEventListener('click', function (e) {
        var b = e.target.closest('[data-word]'); if (!b) return; close();
        if (!st.client || !st.status.connected) { ui.toast('Not connected yet. Try again in a moment.'); return; }
        C.greet.hello(window.MeikoNostrCrypto, window.crypto.subtle, sk(), id, +b.dataset.word, me().name).then(function (ev) { st.client.sendNote(ev); st.greeted[id] = Date.now(); ui.toast('Greeting sent'); emit('guests'); }, function () { ui.toast('Not sent. Please try again.'); });
      }); } });
  }
  function tellCount() {
    var O = C.online, nc = window.MeikoNostrCrypto; if (!O || !st.client || !isPublic() || !st.status.connected || document.hidden) return;
    var n = 1 + peersSorted().filter(online).length; if (!O.myTurn(n)) return;
    if (!noteKey) noteKey = nc.randomBytes(32);
    st.client.sendNote(C.fleet.signEvent(nc, noteKey, O.note(n)));
  }
  setTimeout(tellCount, 45000); setInterval(tellCount, 120000);
  function wake() {
    if (navigator.onLine === false) return;
    if (!st.client) { autoStart(); return; }
    if (st.client.reconnect) st.client.reconnect();
    setTimeout(beat, 3000);
  }
  window.addEventListener('online', wake);
  // Phones close the connections while CUMIE is in the background: reconnect as soon as it is opened again.
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') wake(); });

  MEIKO.fleet = { report: reportSheet, banned: banned, driveWarning: driveWarning, movingKmh: movingKmh, attachMap: attachMap, isPublic: isPublic, setGeneral: setGeneral, setBlocked: setBlocked, join: join, leave: leave, setShare: setShare, sendChat: sendChat, sendDM: sendDM, clearChat: clearChat, sendAttachment: sendAttachment, fileURL: fileURL, state: st, cfg: cfg, subscribe: function (fn) { subs.push(fn); return function () { subs = subs.filter(function (x) { return x !== fn; }); }; } };

  /* ======================= page ======================= */
  function ago(ms) {
    var s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago';
  }
  function vesselOf(p) { return p.vessel && MEIKO.vessel ? MEIKO.vessel.normalize(p.vessel) : null; }
  function online(p) { return !p.left && Date.now() - p.at < ONLINE_MS; }
  function nsOptions() {
    function opt(x) { return '<option value="' + x.code + '">' + x.icon + '  ' + esc(x.label) + '</option>'; }
    var all = C.fleet.NAV_STATUS;
    return '<optgroup label="On land">' + all.filter(function (x) { return x.land; }).map(opt).join('') + '</optgroup>' +
      '<optgroup label="At sea">' + all.filter(function (x) { return !x.land; }).map(opt).join('') + '</optgroup>';
  }
  function nsBadge(p) { var x = p.ns != null && C.fleet.navStatus(p.ns); return x ? '<span class="ns-badge ns-' + x.code + '">' + x.icon + ' ' + esc(x.short) + '</span>' : ''; }
  /** Markers for the other vessels on a CUMIE map controller (Fleet page or the main Map). Tap → onTap(id). */
  function markerLayer(fm, onTap) {
    var markers = {};
    function paint(fit) {
      var L = fm.L, keep = {}, pts = [], added = false;
      peersSorted().forEach(function (p) {
        if (!p.pos) return;
        keep[p.id] = 1;
        var v = vesselOf(p), moving = p.pos.sog == null || p.pos.sog > 0.5, hdg = moving ? p.pos.cog : null;
        var sz = v && MEIKO.vessel.markerSize(v, hdg);
        var icon = v ? L.divIcon({ className: 'mk vsl-mk' + (online(p) ? '' : ' stale'), html: MEIKO.vessel.markerHTML(v, hdg), iconSize: sz.size, iconAnchor: sz.anchor })
          : L.divIcon({ className: 'mk pm-dot fleet-dot' + (online(p) ? '' : ' stale'), iconSize: [16, 16], iconAnchor: [8, 8] });
        var tip = '<b translate="no">' + flagOf(p) + esc(p.name) + '</b> ' + nsBadge(p) + ' · ' + (online(p) ? 'online' : ago(p.pos.seen || p.at)) + '<br>' + dirSpd(p.pos);
        var ll = [p.pos.lat, p.pos.lon]; pts.push(ll);
        if (!markers[p.id]) added = markers[p.id] = L.marker(ll, { icon: icon, keyboard: false, title: p.name }).bindTooltip(tip, { permanent: true, direction: 'top', offset: [0, -10], className: 'pm-label fleet-label', interactive: true })
          .on('click', (function (pid) { return function (e) { L.DomEvent.stop(e); onTap(pid); }; })(p.id)).addTo(fm.map);
        else { markers[p.id].setLatLng(ll).setIcon(icon); markers[p.id].setTooltipContent(tip); }
      });
      Object.keys(markers).forEach(function (k) { if (!keep[k]) { fm.map.removeLayer(markers[k]); delete markers[k]; } });
      if ((fit || added) && fit !== false && pts.length) { var mf = st.fix || (MEIKO.gps && MEIKO.gps.last && MEIKO.gps.last()); if (mf && isFinite(mf.lat)) pts.push([mf.lat, mf.lon]); fm.map.invalidateSize(); if (pts.length > 1) fm.map.fitBounds(pts, { padding: [50, 50], maxZoom: 12 }); else fm.map.setView(pts[0], 10); }
    }
    function clear() { Object.keys(markers).forEach(function (k) { try { fm.map.removeLayer(markers[k]); } catch (e) {} }); markers = {}; }
    return { paint: paint, clear: clear };
  }
  /** Tap a vessel (map icon or list): its data, plus Chat and (optionally) Show on map. */
  function vesselSheet(id, opts) {
    var p = st.peers[id] || (/^[0-9a-f]{64}$/.test(id) ? { id: id, name: peerName(id), at: 0, left: true } : null); if (!p) return;
    var v = vesselOf(p), rows = [];
    var nsx = p.ns != null && C.fleet.navStatus(p.ns);
    rows.push(['Status', nsx ? '<span class="ns-badge ns-' + nsx.code + '">' + nsx.icon + ' ' + esc(nsx.label) + '</span>' : 'Not set']);
    rows.push(['Online', online(p) ? '<span class="dot ok"></span> online' : p.at ? (p.left ? 'left · ' : 'last seen ') + ago(p.at) : 'not seen yet']);
    if (p.cc) rows.push(['Country', '<span translate="no">' + flagOf(p) + esc(MEIKO.region.name(p.cc)) + '</span>']);
    if (langOf(p)) rows.push(['Speaks', '<span translate="no">' + esc(langOf(p)) + '</span>']);
    rows.push(['ID', C.fleet.shortId(id)]);
    if (v) rows.push([v.type === 'animal' ? 'Avatar' : 'Vessel type', esc(MEIKO.vessel.label(v))]);
    if (p.callsign) rows.push(['Call sign', esc(p.callsign)]);
    if (p.pos) {
      rows.push(['Position', esc(ui.coord(p.pos.lat, 'lat')) + '<br>' + esc(ui.coord(p.pos.lon, 'lon'))]);
      rows.push(['Direction / speed', (p.pos.cog == null ? '—' : ui.bearing(p.pos.cog)) + ' · ' + spd(p.pos.sog)]);
      var mf = st.fix || (MEIKO.gps && MEIKO.gps.last && MEIKO.gps.last());
      if (mf && isFinite(mf.lat)) { var g = C.geo.greatCircle(mf.lat, mf.lon, p.pos.lat, p.pos.lon); rows.push(['From you', ui.num(g.distanceNM, g.distanceNM < 10 ? 2 : 1) + ' NM · ' + ui.bearing(g.initialBearing) + ' T']); }
      rows.push(['Position time', ago(p.pos.t || p.pos.seen || p.at)]);
    } else rows.push(['Position', 'Not shared']);
    ui.sheet({ title: p.name, rawTitle: true, html: '<div class="fleet-sheet">' + (v ? '<div class="fs-art">' + MEIKO.vessel.side(v.type, v) + '</div>' : '') + ui.kv(rows) +
      '<div class="actions"><button class="btn btn-primary" data-chatnow>' + icon('i-chat') + 'Chat' + (st.unread[id] ? ' <span class="badge-n">' + st.unread[id] + '</span>' : '') + '</button>' +
      (p.pos && opts.onMap ? '<button class="btn btn-ghost" data-mapnow>' + icon('i-map') + 'Show on map</button>' : '') + '</div>' +
      '<div class="actions fs-mod"><button class="btn btn-ghost btn-sm" data-block>' + icon('i-x') + 'Block</button><button class="btn btn-ghost btn-sm" data-report>' + icon('i-info') + 'Report</button></div>' +
      '<small class="muted">Block hides this person and their messages on this phone. Report sends their ID and recent messages to the CUMIE team, who can remove them for everyone.</small></div>',
      onMount: function (body, close) {
        ui.$('[data-block]', body).addEventListener('click', function () { close(); setBlocked(id, true); ui.toast(p.name + ' blocked'); });
        ui.$('[data-report]', body).addEventListener('click', function () { close(); setTimeout(function () { reportSheet(id, p.name); }, 250); });
        ui.$('[data-chatnow]', body).addEventListener('click', function () { close(); opts.onChat(id); });
        var m = ui.$('[data-mapnow]', body); if (m) m.addEventListener('click', function () { close(); opts.onMap(p); });
      } });
  }
  /** Fallback when the in-app report cannot be sent: an email to the CUMIE team (no GitHub account needed). */
  function mailURL(id, name) {
    return 'mailto:cumie296@gmail.com?subject=' + encodeURIComponent('Laporan pengguna CUMIE ' + C.fleet.shortId(id)) + '&body=' + encodeURIComponent('ID pengguna: ' + id + '\nNama yang terlihat: ' + name + '\nApa yang terjadi:\n');
  }
  /** Show the other online vessels on the main Map too. Tap one → its data and Chat (opens Chat). */
  function attachMap(ctl) {
    if (!ctl || !ctl.map || !ctl.L) return { destroy: function () {} };
    var lay = markerLayer(ctl, function (id) {
      vesselSheet(id, { onChat: function (pid) { st.view = pid; st.focusChat = true; location.hash = '#/t/fleet'; } });
    });
    /* A small button on the map: how many vessels are online; tap it to zoom to them. */
    var L = ctl.L, btn = null, Ctl = L.Control.extend({ options: { position: 'topright' }, onAdd: function () {
      btn = L.DomUtil.create('button', 'fleet-count'); btn.type = 'button'; btn.hidden = true;
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', function () { lay.paint(true); });
      return btn;
    } });
    var ctrl = new Ctl().addTo(ctl.map);
    function paint() {
      lay.paint(false);
      var n = peersSorted().filter(function (p) { return p.pos && online(p); }).length;
      if (btn) { btn.hidden = !n; btn.innerHTML = icon('i-chat') + n + ' online'; btn.title = 'Show the other CUMIE users online'; }
    }
    paint();
    var off = MEIKO.fleet.subscribe(function (w) { if (w === 'peers' || w === 'all') paint(); });
    var t = setInterval(paint, 20000);
    return { destroy: function () { off(); clearInterval(t); lay.clear(); try { ctrl.remove(); } catch (e) {} } };
  }
  function kn(v) { return v == null ? '—' : ui.num(v, 1) + ' kn'; }
  function deg(v) { return v == null ? '—' : ui.bearing(v) + ' T'; }
  /** Speed in the unit chosen in Settings (network speeds are knots). */
  function spd(v) {
    if (v == null) return '—';
    var u = MEIKO.settings && MEIKO.settings.get('speedUnit') || 'kn';
    if (u === 'kmh') return ui.num(v * 1.852, 0) + ' km/h';
    if (u === 'ms') return ui.num(v * 0.514444, 1) + ' m/s';
    if (u === 'mph') return ui.num(v * 1.150779, 0) + ' mph';
    return ui.num(v, 1) + ' kn';
  }
  /** "Direction 123° · Speed 40 km/h" with each label in its own node so it is translated. */
  function dirSpd(pos) { return '<span>Direction</span> ' + (pos.cog == null ? '—' : ui.bearing(pos.cog)) + ' · <span>Speed</span> ' + spd(pos.sog); }

  /*
   * Driving safety (Meiko, 2026-12-10): when Chat is opened while the phone moves at driving speed, remind the user
   * that using a phone while driving is against the law. It only warns: typing and sending are never blocked, and
   * "I'm a passenger" stops the reminder for 3 hours. At most once every 30 minutes.
   */
  var DRIVE_KMH = 15;
  function movingKmh() {
    var best = null, f = MEIKO.gps && MEIKO.gps.last && MEIKO.gps.last();
    if (f && f.speed != null && isFinite(f.speed) && Date.now() - (f.timestamp || 0) < 60000) best = f.speed * 3.6;
    if (st.fix && st.fix.speed != null && isFinite(st.fix.speed) && Date.now() - (st.fix.timestamp || 0) < 60000) best = Math.max(best || 0, st.fix.speed * 3.6);
    if (st.handSpd && Date.now() - st.handSpd.at < 60000) best = Math.max(best || 0, st.handSpd.kmh);
    if (best == null && st.fix && st.prevFix && Date.now() - (st.fix.timestamp || 0) < 60000) { var cs = cogSog(); if (cs.sog != null) best = cs.sog * 1.852; }
    return best;
  }
  function driveWarning() {
    var v = movingKmh();
    if (v == null || v < DRIVE_KMH) return false;
    var now = Date.now(), seen = +(sessionStorage.getItem('cumie:drivewarn') || 0), pass = +(MEIKO.storage.get('passengerUntil', 0) || 0);
    if (now < pass || now - seen < 30 * 60000 || document.querySelector('.drive-warn')) return false;
    try { sessionStorage.setItem('cumie:drivewarn', String(now)); } catch (e) {}
    ui.sheet({ title: "Don't use your phone while driving", html:
      '<div class="drive-warn">' + ui.notice('warn', '<span>Your vehicle is moving:</span> <b translate="no">±' + Math.round(v) + ' km/h</b><br><span>For your safety and that of others, do not read or type chat messages while driving. Pull over in a safe place first.</span>') +
      '<p class="small">Using a phone while driving breaks Law No. 22 of 2009 (UU LLAJ), Article 106(1): drivers must drive properly and with full concentration. The penalty (Article 283) is up to 3 months\' detention or a fine of up to Rp750,000.</p>' +
      '<p class="small muted">CUMIE only reminds you and does not block Chat. If you keep using it while driving, the risk is your own responsibility.</p>' +
      '<div class="actions"><button type="button" class="btn btn-primary" data-dw-ok>' + icon('i-check') + 'I understand</button><button type="button" class="btn btn-ghost" data-dw-pass>I\'m a passenger</button></div></div>',
      onMount: function (body, close) {
        ui.$('[data-dw-ok]', body).addEventListener('click', close);
        ui.$('[data-dw-pass]', body).addEventListener('click', function () { MEIKO.storage.set('passengerUntil', Date.now() + 3 * 3600000); close(); });
      } });
    return true;
  }

  MEIKO.features.register({
    id: 'fleet', cat: 'chat', order: 4, icon: 'i-chat', title: 'Chat',
    desc: 'Group chat and private messages with everyone on CUMIE, on land and at sea', keywords: 'chat obrolan fleet group armada kapal lain posisi teman pesan message darat laut',
    lead: 'One chat for all of CUMIE: CUMIE Darat and CUMIE Laut users see each other on the maps and talk here. No code needed. Only your nickname and avatar are shown, never your email.',
    render: function (view) {
      var c = cfg(), handover = null, pendingName = '';
      try { handover = JSON.parse(sessionStorage.getItem('cumie:chat') || 'null'); sessionStorage.removeItem('cumie:chat'); } catch (e) {}
      /* "Report" tapped in CUMIE Darat: open the report form here (it needs the account). */
      var rpt = null; try { rpt = JSON.parse(sessionStorage.getItem('cumie:report') || 'null'); sessionStorage.removeItem('cumie:report'); } catch (e) {}
      if (rpt && /^[0-9a-f]{64}$/.test(String(rpt.id || ''))) setTimeout(function () { reportSheet(rpt.id, typeof rpt.name === 'string' ? rpt.name.slice(0, 40) : ''); }, 600);
      if (handover && typeof handover.to === 'string' && /^[0-9a-f]{64}$/.test(handover.to)) {
        st.view = handover.to; st.focusChat = true;
        /* The person may not have reached this page's peer list yet: show the name CUMIE Darat knew. */
        if (typeof handover.name === 'string' && handover.name) pendingName = handover.name.slice(0, 40);
      }
      else if (handover && handover.to === 'group') st.view = 'group';
      if (handover && typeof handover.spd === 'number' && isFinite(handover.spd) && typeof handover.at === 'number' && Date.now() - handover.at < 60000) st.handSpd = { kmh: handover.spd, at: handover.at };
      /* Opened from CUMIE Darat: closing the chat goes straight back to the map. */
      var backTo = handover && handover.from === 'darat' ? 'darat/' : null;
      var setup = '<div class="card card-pad form-gap" data-setup>' +
        '<div data-pubjoin-box><p class="small">You are not in the public network. Join it to see all CUMIE users who are online.</p><p class="small" data-puberr hidden></p><div class="actions"><button type="button" class="btn btn-primary" data-pubjoin>' + icon('i-check') + 'Join the public network</button></div></div>' +
        '<div class="card-title" data-setup-title>' + icon('i-lock') + 'Private group (optional)</div>' +
        '<p class="small muted">Only people who enter the same code see each other there; you leave the public network while you are in a group.</p>' +
        '<label class="field"><span>Your name on the map</span><input data-name maxlength="40" placeholder="' + esc(me().name) + '" value="' + esc(c.name || '') + '"></label>' +
        '<label class="field"><span>Group code</span><input data-code autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="e.g. CUMIE-7KQP-29XD" value="' + esc(c.code || '') + '"><small class="hint">Everyone who uses the same code is in the same group. Treat it like a password.</small></label>' +
        '<div class="actions"><button type="button" class="btn btn-primary" data-join>' + icon('i-check') + 'Join group</button><button type="button" class="btn btn-ghost" data-new>' + icon('i-plus') + 'New code</button></div>' +
        '<div data-offline-note></div></div>';
      var live = '<div class="card card-pad form-gap fleet-live" data-live hidden>' +
        '<div class="fleet-head"><div><div class="label" data-codelabel>Group</div><b class="fleet-code" data-codeview></b></div><button type="button" class="btn btn-ghost btn-sm" data-share-code>' + icon('i-copy') + 'Share code</button></div>' +
        '<div class="fleet-status" data-status></div>' +
        '<div data-convs-slot></div>' +
        '<label class="fleet-switch"><input type="checkbox" data-share> <span><b>Share my position</b><small data-share-hint></small></span></label>' +
        '<label class="field"><span>My status</span><select data-ns><option value="">— not set —</option>' + nsOptions() + '</select><small class="hint">Shown next to your avatar on the maps.</small></label>' +
        '<div data-ns-suggest></div>' +
        '<div class="port-map-wrap"><div class="map-box port-map fleet-map" data-fmap></div></div>' +
        '<div data-peers></div><div data-guests-near></div>' +
        '<div class="fleet-chat"><div class="label">Chat</div><div class="conv-list" data-convs></div></div>' +
        '<div class="actions"><button type="button" class="btn btn-ghost" data-leave>' + icon('i-x') + '<span data-leave-label>Leave group</span></button></div></div>';
      view.innerHTML = ui.pageHead(this) + '<div data-fleet-page class="fleet-page">' + live + setup +
        ui.notice('warn', '<b>Not a safety system.</b> Chat needs internet on both sides and uses free public relays that can be slow or down. In an emergency call 112 on land, or use VHF (Ch 16 / DSC) and AIS at sea.') +
        ui.help('How it works and privacy', '<p><b>Public network.</b> Everyone signed in to CUMIE joins it automatically, so people who are online see each other without a code, on land and at sea. Anyone using CUMIE can see the nickname, avatar, status and (only if you share it) position of the people in it. Your position is shared only if you switch on <b>Share my position</b>. <b>General Group</b> is one chat room for everyone, no code: join it under Chat. It is not private. Rude words are hidden automatically; tap a name to <b>Block</b> or <b>Report</b> someone. The CUMIE team reviews reports within 24 hours and removes people who break the rules.</p>' +
          '<p>CUMIE has no server of its own. Messages travel through free public <b>Nostr relays</b>, encrypted, so the relays see only scrambled data. In a <b>private group</b> the key is made from the group code: anyone who knows the code can read the group, so share it only with people you trust. The public network\'s key is given only to signed-in CUMIE accounts (it is not in the app\'s code), so people without a CUMIE account cannot read positions or General Group. Anyone who creates a CUMIE account can.</p>' +
          '<p>Your position is sent only while <b>Share my position</b> is on, every 30 seconds, and only while CUMIE is open. Phones pause web apps in the background, so others may see you as offline. <b>Private chat</b>: tap a person on the map or in the list, then <b>Chat</b>. No extra code is needed. It is encrypted a second time with a key only your device and theirs can compute, so nobody else, including other CUMIE users, can read it. For very sensitive information you can optionally compare the number under <i>Verify</i> by VHF or phone. Relays and group members can still see <i>that</i> you sent a private message and when, but not to whom or what it says. Anyone who gets hold of an unlocked phone can read its messages.</p><p>Positions are not stored by the relays; recent chat (up to 2 days) is, so people who join later can read it. The last 100 messages are also kept on this device.</p><p><b>Photos and files</b> (the paperclip) are encrypted like messages (private ones end-to-end) and sent in small parts of 16 KB, because public relays refuse large messages. Photos are compressed to about 300 KB; other files can be up to 512 KB. A 300 KB photo takes about 20 parts and roughly 6–10 seconds; keep CUMIE open until it says sent. Some relays limit how fast you may send, so a large file can arrive incomplete. Received files are kept in this browser\'s storage for 3 days.</p>' +
          '<p>People show as online if they sent something in the last 3 minutes; otherwise you see when they were last seen.</p>' +
          '<p><button type="button" class="btn btn-ghost btn-sm" data-unblock>Unblock everyone</button></p>' +
          '<label class="field"><span>Relays (advanced)</span><textarea data-relays rows="3" placeholder="' + esc(C.fleet.DEFAULT_RELAYS.join('\n')) + '">' + esc(c.relays || '') + '</textarea><small class="hint">Leave empty for the defaults. One wss:// address per line. Everyone in a group needs at least one relay in common.</small></label>') + '</div>';

      var old = document.querySelector('.chat-full'); if (old) old.remove();
      var chatEl = document.createElement('div');
      chatEl.className = 'chat-full'; chatEl.hidden = true; chatEl.setAttribute('role', 'dialog'); chatEl.setAttribute('aria-modal', 'true');
      chatEl.innerHTML = '<div class="chat-top"><button type="button" class="icon-btn" data-chatclose aria-label="Close chat">' + icon('i-back') + '</button>' +
        '<span class="ct-av" data-chatav></span><div class="ct-title"><b data-chattitle></b><small data-chatsub></small></div>' +
        '<button type="button" class="icon-btn ct-del" data-chatdel aria-label="Delete chat" title="Delete chat">' + icon('i-trash') + '</button></div>' +
        '<div class="chat-body"><div data-dmhead></div><div class="chat-list" data-chat aria-live="polite"></div></div>' +
        '<div class="send-prog small muted" data-sendprog hidden></div>' +
        '<form class="chat-form" data-chatform><button type="button" class="btn btn-ghost att-btn" data-attach aria-label="Send a photo or file">' + icon('i-clip') + '</button>' +
        '<input type="file" accept="image/*" capture="environment" data-pick="camera" hidden><input type="file" accept="image/*" data-pick="gallery" hidden><input type="file" accept="video/*" capture="environment" data-pick="vcam" hidden><input type="file" accept="video/*" data-pick="vgallery" hidden><input type="file" data-pick="file" hidden>' +
        '<input class="input" data-msg maxlength="500" placeholder="Type a message" autocomplete="off" enterkeyhint="send"><button class="btn btn-primary" type="submit">Send</button></form>';
      document.body.appendChild(chatEl);
      var $ = function (s) { return ui.$(s, view) || ui.$(s, chatEl); };
      /* Keep the window above the on-screen keyboard (iOS shrinks only the visual viewport). */
      function fitVV() {
        var vv = window.visualViewport; if (!vv || chatEl.hidden) return;
        chatEl.style.height = vv.height + 'px'; chatEl.style.top = vv.offsetTop + 'px';
        var box = $('[data-chat]'); if (box && box.dataset.stick) box.scrollTop = box.scrollHeight;
      }
      if (window.visualViewport) { window.visualViewport.addEventListener('resize', fitVV); window.visualViewport.addEventListener('scroll', fitVV); }
      function showChat(on) {
        st.chatOpen = !!on; chatEl.hidden = !on; document.body.classList.toggle('chat-open', !!on);
        if (on) { fitVV(); } else { chatEl.style.height = ''; chatEl.style.top = ''; paintConvs(); }
      }
      function openChat(id) {
        driveWarning();
        st.view = id;
        if (!st.chatOpen) { try { history.pushState({ cumieChat: 1 }, ''); } catch (e) {} }
        showChat(true); paintChat();
        var box = $('[data-chat]'); box.scrollTop = box.scrollHeight; box.dataset.stick = '1';
        if (id !== 'group' || groupOn()) setTimeout(function () { var m = $('[data-msg]'); if (m && !('ontouchstart' in window)) m.focus({ preventScroll: true }); }, 50);
      }
      function closeChat() { if (!st.chatOpen) return; if (history.state && history.state.cumieChat) history.back(); else { showChat(false); goBackTo(); } }
      function goBackTo() { if (!backTo) return; var to = backTo; backTo = null; location.href = to; }
      function onPop(e) { if (st.chatOpen) { showChat(false); if (e && e.type === 'popstate') goBackTo(); else backTo = null; } if (!page.isConnected) cleanup(); }
      window.addEventListener('popstate', onPop);
      window.addEventListener('hashchange', onPop);
      function cleanup() {
        window.removeEventListener('popstate', onPop); window.removeEventListener('hashchange', onPop);
        if (window.visualViewport) { window.visualViewport.removeEventListener('resize', fitVV); window.visualViewport.removeEventListener('scroll', fitVV); }
        if (fm) { try { fm.destroy(); } catch (e) {} fm = null; lay = null; } // a map stayed in memory after every visit (2.18.1)
        VIEW_EV.forEach(function (x) { view.removeEventListener(x[0], x[1]); }); clearInterval(tick); unsub();
        st.chatOpen = false; document.body.classList.remove('chat-open'); chatEl.remove();
      }
      chatEl.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeChat(); });
      var fm = null, lay = null;
      function alive() { return document.body.contains(view) && $('[data-fleet-page]'); }
      /* #view stays the same element when the user leaves and comes back, so a click listener added on an
       * earlier visit must ignore clicks once its own page is gone (otherwise one tap opens two sheets). */
      var page = $('[data-fleet-page]');
      (function () { var slot = $('[data-convs-slot]'), fc = ui.$('.fleet-chat', view); if (slot && fc) slot.replaceWith(fc); })();
      /* Delete a chat: press and hold it in the list (or right-click), or the bin in the open chat. */
      var held = false, holdT = null;
      function askDelete(id) {
        var grp = id === 'group', name = grp ? (isPublic() ? 'General Group' : 'Group') : peerName(id);
        if (grp ? !st.chat.length : !(st.dm[id] || []).length) { ui.toast('No messages to delete.'); return; }
        ui.sheet({ title: 'Delete this chat?', html: '<p><b' + (grp ? '' : ' translate="no"') + '>' + esc(name) + '</b></p>' +
          '<p>' + (grp ? 'The messages are deleted from this phone only. Others still see them, and new messages will still arrive.' : 'The messages are deleted from this phone only. The other person keeps their copy, and new messages will still arrive.') + '</p>' +
          '<div class="actions"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-danger" data-del>' + icon('i-trash') + 'Delete</button></div>',
          onMount: function (body, close) {
            ui.$('[data-del]', body).addEventListener('click', function () {
              close(); MEIKO.fleet.clearChat(id);
              if (st.chatOpen && st.view === id) { if (grp) paintChat(); else closeChat(); }
              paintConvs(); paintPeers(); ui.toast('Chat deleted');
            });
          } });
      }
      function holdStart(e) {
        var row = e.target.closest('[data-open]'); if (!row || !page.isConnected) return; // not once more for every earlier visit (2.18.1)
        clearTimeout(holdT); held = false;
        holdT = setTimeout(function () { held = true; if (navigator.vibrate) try { navigator.vibrate(15); } catch (x) {} askDelete(row.dataset.open); }, 550);
      }
      function holdEnd() { clearTimeout(holdT); }
      var VIEW_EV = []; // #view stays: its listeners go when this page goes
      function onView(ev, fn) { VIEW_EV.push([ev, fn]); view.addEventListener(ev, fn, { passive: ev !== 'contextmenu' && ev !== 'click' }); }
      onView('touchstart', holdStart); onView('mousedown', holdStart);
      ['touchend', 'touchmove', 'touchcancel', 'mouseup', 'mouseleave', 'scroll'].forEach(function (ev) { onView(ev, holdEnd); });
      onView('contextmenu', function (e) { var row = e.target.closest('[data-open]'); if (!row || !page.isConnected) return; e.preventDefault(); clearTimeout(holdT); if (!held) askDelete(row.dataset.open); held = false; });
      function onClick(fn) { var f = function (e) { if (page.isConnected) fn(e); }; onView('click', f); chatEl.addEventListener('click', f); }
      function paintMode() {
        var joined = !!st.client;
        var pub = isPublic();
        $('[data-setup]').hidden = joined && !pub; $('[data-live]').hidden = !joined;
        $('[data-pubjoin-box]').hidden = joined || st.joining;
        var pe = $('[data-puberr]'); pe.hidden = !pubErr || joined; pe.textContent = pubErr;
        $('[data-offline-note]').innerHTML = navigator.onLine === false ? ui.notice('warn', 'You are offline. Chat needs an internet connection.', 'i-wifi-off') : '';
        if (joined) {
          $('[data-codelabel]').textContent = pub ? 'Public network' : 'Private group';
          $('[data-codeview]').textContent = pub ? 'All CUMIE users online' : st.code;
          $('[data-share-code]').hidden = pub;
          $('[data-leave-label]').textContent = pub ? 'Go offline (leave the public network)' : cfg().publicOff ? 'Leave group' : 'Leave group (back to the public network)';
          initMap();
        }
        paintStatus(); paintPeers(); paintChat();
      }
      function paintStatus() {
        if (!st.client) return;
        var s = st.status, n = peersSorted().filter(online).length, sh = cfg().share;
        $('[data-status]').innerHTML = '<span class="dot ' + (s.connected ? 'ok' : 'bad') + '"></span><span>' +
          (st.joining ? 'Connecting…' : s.connected ? 'Connected (' + s.connected + '/' + s.relays + ' relays)' : navigator.onLine === false ? 'Offline: waiting for internet' : 'Connecting to relays…') +
          ' · ' + n + ' <span>other users online</span></span>' + (!s.connected && !st.joining && navigator.onLine !== false && st.since && Date.now() - st.since > 20000 ? '<br><small>No relay answers. Some mobile networks or Wi-Fi block them; try another network.</small>' : '');
        $('[data-share]').checked = sh;
        var nsSel = $('[data-ns]'), cns = cfg().ns; if (document.activeElement !== nsSel) nsSel.value = cns == null ? '' : String(cns);
        var sug = '', cs = st.fix && sh && cns != null && cns < 20 ? cogSog() : null; // AIS suggestions only for people using a sea status
        if (cs) {
          var still = cs.sog != null ? cs.sog < 0.5 && st.slowSince && Date.now() - st.slowSince > 5 * 60 * 1000 : st.lastMove && Date.now() - st.lastMove > 5 * 60 * 1000;
          if (still && (cns == null || cns === 0 || cns === 8)) sug = '<div class="ns-sug">You have not moved for a while. Set status to <button type="button" class="chip" data-setns="1">⚓ At anchor</button> <button type="button" class="chip" data-setns="5">⛓ Moored</button></div>';
          else if (cs.sog != null && cs.sog > 2 && (cns === 1 || cns === 5 || cns === 6)) sug = '<div class="ns-sug">You are moving (' + spd(cs.sog) + '). Set status to <button type="button" class="chip" data-setns="0">▶ Under way</button> <button type="button" class="chip" data-setns="8">⛵ Sailing</button></div>';
        }
        $('[data-ns-suggest]').innerHTML = sug;
        var who = isPublic() ? 'All CUMIE users online' : 'Others in this group';
        $('[data-share-hint]').textContent = sh ? (st.fix ? 'On. ' + who + ' see your position, direction and speed.' : 'On. Waiting for a GPS fix…') : 'Off. Others see your name only, not where you are. You are not on their map.';
      }
      function peerRow(p) {
        var dist = '';
        if (p.pos && st.fix) { var g = C.geo.greatCircle(st.fix.lat, st.fix.lon, p.pos.lat, p.pos.lon); dist = ui.num(g.distanceNM, g.distanceNM < 10 ? 2 : 1) + ' NM · ' + ui.bearing(g.initialBearing) + ' T'; }
        return '<div class="fleet-peer' + (online(p) ? '' : ' off') + '"><button type="button" class="fp-btn" data-peer="' + esc(p.id) + '">' +
          '<span class="dot ' + (online(p) ? 'ok' : '') + '"></span><span class="fp-main"><b><span translate="no">' + flagOf(p) + esc(p.name) + '</span> ' + nsBadge(p) + (p.callsign ? ' <small translate="no">' + esc(p.callsign) + '</small>' : '') + (langOf(p) ? ' <small class="fp-lang" translate="no">' + esc(langOf(p)) + '</small>' : '') + '</b>' +
          '<small>' + (p.pos ? dirSpd(p.pos) + (dist ? ' · ' + dist : '') : p.sh === true ? 'Waiting for their GPS…' : 'Position not shared') + '</small></span>' +
          '<small class="fp-seen">' + (p.left ? 'left · ' : '') + (online(p) ? 'online' : ago(p.at)) + '<br><span class="fp-id">ID ' + C.fleet.shortId(p.id) + '</span></small></button>' +
          '<button type="button" class="btn btn-ghost btn-sm fp-dm" data-dm="' + esc(p.id) + '" aria-label="Chat">' + icon('i-chat') + 'Chat' + (st.unread[p.id] ? ' <span class="badge-n">' + st.unread[p.id] + '</span>' : '') + '</button></div>';
      }
      function paintPeers() {
        if (!st.client) return;
        var list = peersSorted();
        $('[data-peers]').innerHTML = list.length ? '<div class="label">' + (isPublic() ? 'People online' : 'People in this group') + '</div><div class="fleet-peers">' + list.map(peerRow).join('') + '</div>' :
          '<p class="small muted">' + (isPublic() ? 'No one else is online right now. People appear here as soon as someone else opens CUMIE; they are on the map when they share their position.' : 'No one else yet. Share the group code; people appear here as soon as they join.') + '</p>';
        paintMarkers(); paintGuests();
      }
      function paintGuests() {
        var l = st.client && isPublic() && C.greet ? C.greet.present(st.guests) : [];
        $('[data-guests-near]').innerHTML = l.length ? '<div class="label">Guests you can greet</div><div class="fleet-peers">' + l.map(guestRow).join('') + '</div>' : '';
      }
      function lastOf(list) { return list && list.length ? list[list.length - 1] : null; }
      function preview(m) { return !m ? '' : (m.me ? 'You: ' : '') + (m.text || (m.att ? '📎 ' + (m.att.name || 'file') : '')); }
      function convRow(id, title, sub, last, n, avHTML) {
        return '<button type="button" class="conv' + (n ? ' unread' : '') + '" data-open="' + esc(id) + '"><span class="conv-av">' + avHTML + '</span>' +
          '<span class="conv-main"><b>' + title + '</b><small' + (last ? ' translate="no"' : '') + '>' + (last ? esc(preview(last)) : sub) + '</small></span>' +
          '<span class="conv-side">' + (last ? '<small>' + esc(ui.time(last.at)) + '</small>' : '') + (n ? '<span class="badge-n">' + n + '</span>' : '') + '</span></button>';
      }
      function paintConvs() {
        var el = $('[data-convs]'); if (!el) return;
        var ids = Object.keys(st.dm).filter(function (k) { return st.dm[k].length && !blocked(k); });
        ids.sort(function (x, y) { return lastOf(st.dm[y]).at - lastOf(st.dm[x]).at; });
        var gl = groupOn() ? lastOf(st.chat.filter(function (m) { return !blocked(m.from); })) : null;
        var html = convRow('group', isPublic() ? 'General Group' : 'Group', groupOn() ? 'No messages yet.' : 'Tap to join', gl, 0, icon('i-chat')) +
          ids.map(function (id) {
            var p = st.peers[id], v = p && vesselOf(p);
            var av = v && v.type === 'animal' ? '<span class="conv-emoji" style="background:' + esc(v.h || '#1A3863') + '">' + esc(v.e || '🐟') + '</span>' : icon('i-lock');
            return convRow(id, '<span translate="no">' + flagOf(p || {}) + esc(peerName(id)) + '</span>', '', lastOf(st.dm[id]), st.unread[id] || 0, av);
          }).join('');
        el.innerHTML = html + '<p class="small muted conv-hint">' + (ids.length ? 'Press and hold a chat to delete it.' : 'Start a private chat: tap Chat next to a person above.') + '</p>';
      }
      function attHTML(m) {
        var a = m.att; if (!a || !m.from) return '';
        var key = m.from + ':' + a.fid, pr = st.prog[key], mt = safeMime(a.mime), img = /^image\//.test(mt), vid = /^video\//.test(mt), med = img || vid;
        var ratio = med && a.w && a.h ? ' style="aspect-ratio:' + a.w + '/' + a.h + '"' : '';
        return '<div class="att' + (img ? ' att-img' : vid ? ' att-img att-vid' : ' att-file') + '" data-att="' + esc(key) + '" data-name="' + esc(a.name) + '" data-mime="' + esc(mt) + '"' + ratio + '>' +
          (vid ? '<span class="att-vlabel">' + icon('i-video') + Math.max(1, Math.round(a.size / 1024)) + ' KB</span>' : img ? '' : icon('i-file') + '<span><b translate="no">' + esc(a.name) + '</b><small>' + Math.max(1, Math.round(a.size / 1024)) + ' KB</small></span>') +
          '<small class="att-state">' + (pr != null ? 'Receiving… ' + Math.round(pr * 100) + '%' : 'Loading…') + '</small></div>';
      }
      function msgHTML(m, showName) {
        return '<div class="msg' + (m.me ? ' me' : '') + '"><div class="msg-meta">' + (m.me ? 'You' : (m.from ? '<button type="button" class="msg-who" translate="no" data-who="' + esc(m.from) + '">' + flagOf(m) + esc(m.name) + '</button>' : esc(m.name)) + (showName && m.from ? ' · ID ' + C.fleet.shortId(m.from) : '')) + ' · ' + esc(ui.time(m.at)) + (Date.now() - m.at > 86400000 ? ' · ' + esc(ui.date(m.at)) : '') + '</div>' + attHTML(m) + (m.text ? '<div class="msg-text" translate="no">' + esc(m.text) + '</div>' : '') + '</div>';
      }
      function hydrate() {
        ui.$$('[data-att]', chatEl).forEach(function (el) {
          if (el.dataset.ready) return;
          MEIKO.fleet.fileURL(el.dataset.att).then(function (f) {
            if (!f) { var p = st.prog[el.dataset.att]; el.querySelector('.att-state').textContent = p != null ? 'Receiving… ' + Math.round(p * 100) + '%' : 'Waiting for the file… (needs the sender or a relay that kept it)'; return; }
            el.dataset.ready = '1';
            var md = /^(image|video)\//.test(el.dataset.mime);
            if (/^image\//.test(el.dataset.mime)) { el.innerHTML = '<img alt="' + esc(el.dataset.name) + '" src="' + f.url + '">'; el.querySelector('img').addEventListener('load', function () { var box = $('[data-chat]'); if (box.dataset.stick) box.scrollTop = box.scrollHeight; }); }
            else if (/^video\//.test(el.dataset.mime)) el.innerHTML = '<video controls playsinline preload="metadata" src="' + f.url + '#t=0.1" aria-label="' + esc(el.dataset.name) + '"></video>';
            el.insertAdjacentHTML('beforeend', '<a class="att-dl" href="' + f.url + '" download="' + esc(el.dataset.name) + '"' + (md ? '' : ' data-warn="1"') + '>' + icon('i-download') + (md ? '' : 'Save') + '</a>');
            var st0 = el.querySelector('.att-state'); if (st0) st0.remove();
          });
        });
      }
      function paintChat() {
        if (!st.client) return;
        paintConvs();
        var box = $('[data-chat]'), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40, list, dm = st.view !== 'group';
        if (dm) {
          if (st.chatOpen && st.unread[st.view]) { delete st.unread[st.view]; saveDM(); paintConvs(); paintPeers(); }
          var myPub = st.client.pubkey, code = C.fleet.safetyCode(window.MeikoNostrCrypto, myPub, st.view);
          $('[data-chattitle]').setAttribute('translate', 'no'); $('[data-chattitle]').innerHTML = flagOf(st.peers[st.view] || {}) + esc(peerName(st.view));
          $('[data-chatsub]').textContent = 'Private · end-to-end encrypted';
          $('[data-dmhead]').innerHTML = '<details class="dm-verify"><summary>' + icon('i-lock') + '<span>Verify (optional)</span></summary><small>For very sensitive information you can check that you are talking to the right device: both phones show the same number <b class="sc">' + code + '</b> (ID ' + C.fleet.shortId(st.view) + '). Compare it by VHF or phone.</small></details>';
          list = st.dm[st.view] || [];
          $('[data-msg]').placeholder = 'Private message';
          var pv = st.peers[st.view] && vesselOf(st.peers[st.view]);
          $('[data-chatav]').innerHTML = pv && pv.type === 'animal' ? '<span class="conv-emoji" style="background:' + esc(pv.h || '#1A3863') + '">' + esc(pv.e || '🐟') + '</span>' : icon('i-lock');
        } else {
          list = st.chat.filter(function (m) { return !blocked(m.from); });
          $('[data-chattitle]').removeAttribute('translate'); $('[data-chattitle]').textContent = isPublic() ? 'General Group' : 'Group';
          $('[data-chatsub]').textContent = isPublic() ? 'Everyone online can read it' : st.code;
          $('[data-chatav]').innerHTML = icon('i-chat');
          $('[data-msg]').placeholder = isPublic() ? 'Message to everyone in General Group' : 'Message to the whole group';
          $('[data-dmhead]').innerHTML = isPublic() && cfg().general ? '<div class="dm-head gen-head">' + icon('i-chat') + '<div><b>General Group</b><small>Open to every CUMIE user, no code. Not private: be polite. Tap a name to block or report someone; the CUMIE team reviews reports within 24 hours.</small> <button type="button" class="btn btn-ghost btn-sm" data-genleave>Leave General Group</button></div></div>' : '';
        }
        var noGroup = !dm && !groupOn();
        $('[data-chatform]').hidden = noGroup;
        box.classList.toggle('dm', dm);
        if (noGroup) { box.innerHTML = '<div class="gen-join"><p><b>General Group</b>: one chat room for every CUMIE user, no code needed. Anyone online can read what is written there.</p><p class="small muted">For a private chat, tap a person on the map or in the list, then <b>Chat</b>.</p><button type="button" class="btn btn-primary" data-genjoin>' + icon('i-check') + 'Join General Group</button></div>'; return; }
        box.innerHTML = list.length ? list.map(function (m) { return msgHTML(m, !dm); }).join('') : '<p class="small muted">' + (dm ? 'No private messages yet.' : 'No messages yet.') + '</p>';
        if (atBottom || list.length && list[list.length - 1].me) { box.scrollTop = box.scrollHeight; box.dataset.stick = '1'; } else delete box.dataset.stick;
        hydrate();
      }
      function openDM(id) { openChat(id); }
      function initMap() {
        if (fm || !MEIKO.map || !window.L) return;
        var f = st.fix || (MEIKO.gps && MEIKO.gps.last && MEIKO.gps.last());
        fm = MEIKO.map.create($('[data-fmap]'), { markers: false, noRemember: true, center: f ? [f.lat, f.lon] : [-2.5, 118], zoom: f ? 9 : 4 });
        if (fm) { lay = markerLayer(fm, tapVessel); paintMarkers(true); }
      }
      function paintMarkers(fit) { if (lay) lay.paint(fit); }

      var unsub = MEIKO.fleet.subscribe(function (what) {
        if (!alive()) { unsub(); cleanup(); return; }
        if (what === 'all') { paintMode(); openPending(); return; }
        if (what === 'status') { paintStatus(); return; }
        if (what === 'guests') { paintGuests(); return; }
        if (what === 'peers') { paintPeers(); paintStatus(); return; }
        if (what === 'chat' || what === 'file') paintChat();
        if (what === 'prog') ui.$$('[data-att]:not([data-ready])', chatEl).forEach(function (el) { var p = st.prog[el.dataset.att], s0 = el.querySelector('.att-state'); if (p != null && s0) s0.textContent = 'Receiving… ' + Math.round(p * 100) + '%'; });
        if (what === 'dm') { paintChat(); paintPeers(); }
      });
      var tick = setInterval(function () { if (!alive()) { clearInterval(tick); return; } paintPeers(); paintStatus(); }, 20000);

      onClick(function (e) {
        if (e.target.closest('[data-genjoin]')) { setGeneral(true); return; }
        if (e.target.closest('[data-unblock]')) { saveCfg({ blocked: [] }); ui.toast('Everyone unblocked'); return; }
        if (e.target.closest('[data-genleave]')) { setGeneral(false); return; }
        var w = e.target.closest('[data-who]'); if (w) tapVessel(w.dataset.who);
      });
      $('[data-pubjoin]').addEventListener('click', function () { saveCfg({ publicOff: false, joined: false }); joinPublic().catch(function (er) { ui.toast(er.message); }); });
      $('[data-new]').addEventListener('click', function () { $('[data-code]').value = C.fleet.newCode(window.MeikoNostrCrypto.randomBytes); });
      $('[data-name]').addEventListener('input', function (e) { saveCfg({ name: e.target.value.trim() }); });
      $('[data-relays]').addEventListener('change', function (e) { saveCfg({ relays: e.target.value.trim() }); if (st.client) join(isPublic() ? PUB : cfg().code).catch(function (er) { ui.toast(er.message); }); });
      $('[data-join]').addEventListener('click', function () {
        if (!supported()) { ui.toast('This browser cannot run Chat.'); return; }
        var btn = this; btn.disabled = true;
        join($('[data-code]').value).then(function () { btn.disabled = false; }, function (e) { btn.disabled = false; ui.toast(e.message); });
      });
      $('[data-leave]').addEventListener('click', function () { if (fm) { try { fm.destroy(); } catch (e) {} } fm = null; lay = null; leave(); });
      $('[data-ns]').addEventListener('change', function (e) { setNS(e.target.value === '' ? null : +e.target.value); });
      onClick(function (e) { var b = e.target.closest('[data-setns]'); if (b) { setNS(+b.dataset.setns); st.slowSince = 0; st.lastMove = Date.now(); } });
      function setNS(v) { saveCfg({ ns: v }); beat(); paintStatus(); var x = v != null && C.fleet.navStatus(v); ui.toast(x ? 'Status: ' + x.label : 'Status cleared'); }
      $('[data-share]').addEventListener('change', function (e) { setShare(e.target.checked); });
      $('[data-share-code]').addEventListener('click', function () {
        var code = cfg().code, text = 'Join my CUMIE group: open Chat at ' + location.origin + location.pathname + ' and enter the code ' + code;
        if (navigator.share) navigator.share({ title: 'CUMIE group', text: text }).catch(function () {}); else ui.copy(code);
      });
      $('[data-chatform]').addEventListener('submit', function (e) {
        e.preventDefault(); var inp = $('[data-msg]'), t = inp.value;
        if (!t.trim()) return;
        inp.value = ''; // at once: a second tap must not send it twice, and what is typed next must stay (2.14.0)
        (st.view === 'group' ? sendChat(t) : sendDM(st.view, t)).then(function (r) { if (r && !r.sent) ui.toast('Not connected to any relay yet; the message was not delivered.'); }, function (er) { if (!inp.value) inp.value = t; ui.toast(er.message); });
      });
      /* ---- attachments: camera / gallery / document, with permission guidance ---- */
      function permHelp(what) {
        return '<p>Your browser blocked access to the ' + what + ' for CUMIE. To allow it:</p><ul class="small">' +
          '<li><b>Android (Chrome):</b> tap the icon left of the address bar → Permissions → ' + (what === 'camera' ? 'Camera' : 'Files and media') + ' → Allow. If CUMIE is installed, also check Android Settings → Apps → Chrome → Permissions.</li>' +
          '<li><b>iPhone / iPad (Safari):</b> Settings → Safari → ' + (what === 'camera' ? 'Camera' : 'Photos') + ' → Ask or Allow, and Settings → Privacy & Security → ' + (what === 'camera' ? 'Camera' : 'Photos') + '.</li></ul>';
      }
      function pick(kind) {
        var inp = $('[data-pick="' + kind + '"]');
        if ((kind === 'camera' || kind === 'vcam') && navigator.permissions && navigator.permissions.query) {
          navigator.permissions.query({ name: 'camera' }).then(function (r) {
            if (r.state === 'denied') ui.sheet({ title: 'Camera blocked', html: permHelp('camera') + '<div class="actions"><button class="btn btn-ghost" data-close>OK</button></div>' });
            else inp.click();
          }, function () { inp.click(); });
          return;
        }
        inp.click();
      }
      $('[data-attach]').addEventListener('click', function () {
        if (!st.client) return;
        var where = st.view === 'group' ? 'everyone in this group' : peerName(st.view) + ' only (private, end-to-end encrypted)';
        ui.sheet({ title: 'Send a photo, video or file', html:
          '<p class="small muted">To: <b>' + esc(where) + '</b>. Your phone may ask for permission to use the camera or your files. Choose <b>Allow</b>; CUMIE only reads the photo, video or file you pick.</p>' +
          '<div class="att-pick"><button class="btn btn-primary" data-k="camera">' + icon('i-camera') + 'Take photo</button><button class="btn btn-primary" data-k="vcam">' + icon('i-video') + 'Record video</button><button class="btn btn-ghost" data-k="gallery">' + icon('i-image') + 'Photo from gallery</button><button class="btn btn-ghost" data-k="vgallery">' + icon('i-video') + 'Video from gallery</button><button class="btn btn-ghost" data-k="file">' + icon('i-file') + 'Document / file</button></div>' +
          '<p class="small muted mt-12">Photos are compressed to about 300 KB. Videos are cut to the first ' + VIDEO_MAX_S + ' seconds and compressed on this phone to under 1 MB (480p); compressing takes as long as the clip. Other files: up to ' + Math.round(MAX_DOC / 1024) + ' KB. Text typed in the message box is sent as the caption.</p>',
          onMount: function (body, close) { ui.$$('[data-k]', body).forEach(function (b) { b.addEventListener('click', function () { close(); pick(b.dataset.k); }); }); } });
      });
      ui.$$('[data-pick]', chatEl).forEach(function (inp) {
        inp.addEventListener('change', function () {
          var f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
          var to = st.view, msg = $('[data-msg]'), cap = msg.value.trim(), pr = $('[data-sendprog]'), att = $('[data-attach]');
          msg.value = ''; pr.hidden = false; pr.textContent = 'Preparing ' + (f.name || 'file') + '…'; att.disabled = true;
          sendAttachment(to, f, cap, function (i, n) { pr.textContent = 'Sending… ' + Math.round(i / n * 100) + '% (' + i + '/' + n + ' parts). Keep CUMIE open.'; },
            function (x) { pr.textContent = 'Compressing video… ' + Math.round(x * 100) + '%. Keep CUMIE open.'; })
            .then(function (r) { pr.hidden = true; att.disabled = false; if (!r.sent) ui.toast('Not connected to any relay; the file was not delivered.'); else if (r.cut) ui.toast('Video sent (first ' + VIDEO_MAX_S + ' seconds, ' + r.kb + ' KB).'); paintChat(); },
              function (er) { if (!msg.value) msg.value = cap; pr.hidden = true; att.disabled = false; ui.sheet({ title: 'Could not send', html: '<p>' + esc(er.message) + '</p><div class="actions"><button class="btn btn-ghost" data-close>OK</button></div>' }); });
        });
      });
      onClick(function (e) {
        var dl = e.target.closest('a.att-dl[data-warn]');
        if (dl && !dl.dataset.ok) { e.preventDefault(); fileWarning(dl); return; }
        var im = e.target.closest('.att-img img'); if (im) { ui.sheet({ title: im.alt || 'Photo', html: '<img class="att-full" src="' + im.src + '" alt="">' }); return; }
        if (held) { held = false; return; } // the tap that ended a long press
        var op = e.target.closest('[data-open]'); if (op) { openChat(op.dataset.open); return; }
        if (e.target.closest('[data-chatdel]')) { askDelete(st.view); return; }
        if (e.target.closest('[data-chatclose]')) { closeChat(); return; }
        var gr = e.target.closest('[data-greet]'); if (gr) { greetSheet(gr.dataset.greet); return; }
        var d = e.target.closest('[data-dm]'); if (d) { openDM(d.dataset.dm); return; }
        var b = e.target.closest('[data-peer]'); if (b) tapVessel(b.dataset.peer);
      });
      /* Files other than photos and videos can carry viruses (an Android app, a document with macros, a web
       * page). CUMIE cannot scan them, so the user confirms before saving, with a stronger warning for
       * file types that run code. */
      function fileWarning(a) {
        var name = a.getAttribute('download') || 'file', ext = (name.match(/\.([a-z0-9]{1,8})$/i) || [])[1] || '';
        var danger = /^(apk|xapk|apks|aab|exe|msi|bat|cmd|com|scr|pif|vbs|vbe|js|jse|jar|wsf|ps1|sh|bin|run|dmg|pkg|app|ipa|deb|rpm|html?|xhtml|svg|hta|lnk|reg|dll|docm|xlsm|pptm|iso|img)$/i.test(ext);
        ui.sheet({ title: danger ? 'Dangerous file type' : 'Save this file?', html:
          ui.notice(danger ? 'err' : 'warn', '<b>' + esc(name) + '</b><br>' + (danger
            ? 'This kind of file can install or run a program on your phone or computer. It can be a virus that steals your data or accounts. Do not open it unless you know the sender in person and expected exactly this file.'
            : 'Files from other people can contain harmful content. CUMIE does not check files for viruses. Open it only if you know and trust the sender.')) +
          '<div class="actions"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn ' + (danger ? 'btn-ghost' : 'btn-primary') + '" data-save>' + icon('i-download') + (danger ? 'Save anyway' : 'Save') + '</button></div>',
          onMount: function (body, close) { ui.$('[data-save]', body).addEventListener('click', function () { close(); a.dataset.ok = '1'; a.click(); delete a.dataset.ok; }); } });
      }
      function tapVessel(id) {
        vesselSheet(id, { onChat: openDM, onMap: function (p) { if (fm) { fm.map.setView([p.pos.lat, p.pos.lon], Math.max(fm.map.getZoom(), 11)); $('[data-fmap]').scrollIntoView({ behavior: 'smooth', block: 'center' }); } } });
      }
      paintMode();
      /*
       * A chat asked for from another screen (a person on the CUMIE Darat map, a sheet) opens as soon as Chat is
       * connected. Coming from Darat the page loads fresh and joins the network a moment later, so wait for it
       * instead of dropping the request (bug before 2.6.0: the chat list showed and the person's chat never opened).
       */
      var pendingOpen = st.focusChat || handover ? st.view : null;
      function openPending() {
        if (pendingOpen == null || !st.client || !st.tag || !alive()) return;
        var id = pendingOpen; pendingOpen = null; st.focusChat = false;
        if (pendingName && id !== 'group' && !(st.peers[id] && st.peers[id].name) && !st.dmName[id]) st.dmName[id] = pendingName;
        setTimeout(function () { if (alive()) openChat(id); }, 150);
      }
      openPending();
      if (handover && typeof handover.text === 'string' && handover.text) setTimeout(function () { var m = alive() && $('[data-msg]'); if (m && !m.value) { m.value = handover.text.slice(0, 500); } }, 260);
      return cleanup;
    }
  });
})();

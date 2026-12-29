/*
 * CUMIE — account / registration layer (pluggable).
 * Today: provider 'local' — the email is checked for format and stored on this device only (no server,
 * no verification email). Later a provider such as Firebase Auth can replace `register` / `verify`
 * without touching the onboarding screens: they only call MEIKO.auth.register(email) and read profile().
 * Storage: 'profile' = { email, nickname, provider, verified, uid, createdAt, updatedAt }.
 * The email is never sent over Chat.
 */
(function () {
  'use strict';
  var KEY = 'profile';
  var EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
  function profile() { var p = MEIKO.storage.get(KEY, null); return p && p.email ? p : null; }
  function save(p) { var cur = profile() || {}; var n = Object.assign({}, cur, p, { updatedAt: Date.now() }); MEIKO.storage.set(KEY, n); return n; }
  function uid() { var a = new Uint8Array(8); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; }); return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }

  var providers = {
    local: {
      id: 'local', label: 'This device only', verifies: false,
      register: function (email) { return Promise.resolve({ email: email, verified: false, uid: (profile() && profile().uid) || uid() }); }
    }
  };
  var active = 'local';

  /* ---- Firebase Auth: email + password (no email confirmation) or a Google account ---- */
  var fbAuth = null, appCheck = null;
  function fbErr(e) {
    var c = (e && e.code) || '';
    var map = {
      'auth/email-already-in-use': 'This email is already registered. Choose "I already have an account" and sign in.',
      'auth/invalid-email': 'Enter a valid email address, e.g. name@example.com',
      'auth/weak-password': 'Password too weak: use at least 8 characters.',
      'auth/invalid-credential': 'Wrong email or password.', 'auth/wrong-password': 'Wrong email or password.', 'auth/user-not-found': 'No account with this email. Choose "Create account".',
      'auth/firebase-app-check-token-is-invalid': 'CUMIE could not confirm this is a real person using the app (bot check). Reload the page and try again; turn off ad or tracker blockers for this site if it keeps happening.',
      'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
      'auth/network-request-failed': 'No internet connection. The first sign-in needs internet; after that CUMIE works offline.',
      'auth/unauthorized-domain': 'This web address is not allowed in Firebase (add it under Authentication → Settings → Authorized domains).',
      'auth/operation-not-allowed': 'Email/Password sign-in is not enabled in Firebase yet.',
      'auth/configuration-not-found': 'Registration is not switched on yet (Firebase Authentication not set up). Please tell the app owner.'
    };
    if (/api-key-not-valid|invalid-api-key/.test(c)) return new Error('CUMIE\'s Firebase settings are not valid. Please tell the app owner.');
    return new Error(map[c] || (e && e.message) || 'Something went wrong.');
  }
  function initFirebase() {
    var F = window.MeikoFirebase, cfg = MEIKO.FIREBASE_CONFIG;
    if (!F || !cfg || !cfg.apiKey) return false;
    try {
      var app = F.initializeApp(cfg);
      /* Firebase App Check with reCAPTCHA Enterprise (Google Cloud Fraud Defense; reCAPTCHA v3 "classic" is deprecated): proves requests come from the real CUMIE page used by a person,
       * not a bot calling Firebase directly. Enforced per service in the Firebase console (Authentication,
       * Cloud Firestore). Must start before Auth so Auth attaches its token. Off while appCheckSiteKey is empty. */
      if (cfg.appCheckSiteKey && F.initializeAppCheck) {
        try { var Prov = cfg.appCheckProvider === 'v3' ? F.ReCaptchaV3Provider : F.ReCaptchaEnterpriseProvider; appCheck = F.initializeAppCheck(app, { provider: new Prov(cfg.appCheckSiteKey), isTokenAutoRefreshEnabled: true }); document.documentElement.classList.add('has-recaptcha'); }
        catch (e) { console.warn('App Check init failed', e); }
      }
      fbAuth = F.initializeAuth(app, { persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence], popupRedirectResolver: F.browserPopupRedirectResolver });
      try { fbAuth.languageCode = 'id'; } catch (e) {}
      F.onAuthStateChanged(fbAuth, function (u) {
        var p = profile();
        if (u && p && p.uid === u.uid && !!u.emailVerified !== !!p.verified) save({ verified: !!u.emailVerified });
      });
    } catch (e) { console.warn('Firebase init failed', e); return false; }
    function asProfile(u) { return { email: u.email, verified: !!u.emailVerified, uid: u.uid, name: u.displayName || '', via: (u.providerData || []).some(function (x) { return x && x.providerId === 'google.com'; }) ? 'google' : 'password' }; }
    function iosStandalone() {
      var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      return ios && (navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
    }
    function google() { var g = new F.GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' }); return g; }
    /* A Google redirect sign-in (used when a popup is blocked) finishes after the page reloads. */
    var redirected = F.getRedirectResult(fbAuth).then(function (c) { return c && c.user ? asProfile(c.user) : null; }, function (e) { console.warn('Google redirect', e && e.code); return null; });
    providers.firebase = {
      id: 'firebase', label: 'Firebase', verifies: false, passwords: true, google: true,
      signUp: function (email, pw) { return F.createUserWithEmailAndPassword(fbAuth, email, pw).then(function (c) { return asProfile(c.user); }, function (e) { throw fbErr(e); }); },
      signIn: function (email, pw) { return F.signInWithEmailAndPassword(fbAuth, email, pw).then(function (c) { return asProfile(c.user); }, function (e) { throw fbErr(e); }); },
      signInGoogle: function () {
        /* iPhone/iPad Home Screen app: a popup opens in a separate sheet whose result never comes back to the app,
         * so go straight to a full-page redirect. Works because authDomain is this site (self-hosted /__/auth/ helper). */
        if (iosStandalone()) return F.signInWithRedirect(fbAuth, google()).then(function () { return new Promise(function () {}); }, function (e) { throw fbErr(e); });
        return F.signInWithPopup(fbAuth, google()).then(function (c) { return asProfile(c.user); }, function (e) {
          var c = (e && e.code) || '';
          if (/popup-blocked|operation-not-supported-in-this-environment/.test(c)) return F.signInWithRedirect(fbAuth, google()).then(function () { return new Promise(function () {}); });
          if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(c)) { var x = new Error('Google sign-in was cancelled.'); x.cancelled = true; throw x; }
          if (/operation-not-allowed/.test(c)) throw new Error('Google sign-in is not switched on yet. Please use email and password for now.');
          if (/account-exists-with-different-credential/.test(c)) throw new Error('This email already has a CUMIE account with a password. Sign in with email and password.');
          throw fbErr(e);
        });
      },
      redirected: function () { return redirected; },
      /** ID token of the signed-in Firebase user (proves to Firestore that this is a CUMIE account), or null. */
      /** App Check token for direct REST calls (Firestore), or '' when App Check is off or unavailable. */
      appCheckToken: function () { return appCheck && F.getAppCheckToken ? F.getAppCheckToken(appCheck, false).then(function (r) { return r && r.token || ''; }, function () { return ''; }) : Promise.resolve(''); },
      idToken: function () {
        return Promise.resolve(fbAuth.authStateReady ? fbAuth.authStateReady() : null).then(function () { var u = fbAuth.currentUser; return u ? u.getIdToken() : null; });
      },
      reset: function (email) { return F.sendPasswordResetEmail(fbAuth, email).catch(function (e) { throw fbErr(e); }); },
      signOut: function () { return F.signOut(fbAuth).catch(function () {}); },
      /** Delete the Firebase account. Firebase wants a recent sign-in, so confirm with the password or Google first. */
      deleteAccount: function (pw) {
        return Promise.resolve(fbAuth.authStateReady ? fbAuth.authStateReady() : null).then(function () {
          var u = fbAuth.currentUser;
          if (!u) throw new Error('Not signed in on this device. Sign in again (internet needed), then delete the account.');
          var google = (u.providerData || []).some(function (x) { return x && x.providerId === 'google.com'; });
          var re = google ? F.reauthenticateWithPopup(u, google_()) : F.reauthenticateWithCredential(u, F.EmailAuthProvider.credential(u.email, pw || ''));
          return re.then(function () { return F.deleteUser(u); });
        }).catch(function (e) {
          var c = (e && e.code) || '';
          if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(c)) { var x = new Error('Cancelled. Your account was not deleted.'); x.cancelled = true; throw x; }
          if (/missing-password/.test(c)) throw new Error('Enter your password.');
          if (/user-mismatch/.test(c)) throw new Error('Choose the same Google account you signed in with.');
          throw e && e.code ? fbErr(e) : e;
        });
      }
    };
    function google_() { return google(); }
    active = 'firebase';
    return true;
  }
  function saveAccount(r) { var pv = providers[active]; return save({ email: r.email, verified: !!r.verified, uid: r.uid, via: r.via || 'password', provider: pv.id, createdAt: (profile() && profile().createdAt) || Date.now() }); }
  /* Nicknames are remembered per account on this device, so signing out and back in does not ask for it again. */
  function rememberNick(p) { if (!p || !p.uid || !p.nickname) return; var m = MEIKO.storage.get('nicks', {}) || {}; m[p.uid] = p.nickname; MEIKO.storage.set('nicks', m); }
  function switchTo(r) {
    var old = profile(); if (old && old.uid !== r.uid) MEIKO.storage.remove(KEY);
    var p = saveAccount(r), known = (MEIKO.storage.get('nicks', {}) || {})[r.uid];
    if (!p.nickname && known) p = save({ nickname: known });
    if (!p.nickname && r.name) p = save({ suggestedNick: r.name.slice(0, 24) });
    return p;
  }

  MEIKO.auth = {
    EMAIL_RE: EMAIL_RE,
    validEmail: function (e) { return EMAIL_RE.test(String(e || '').trim()) && String(e).length <= 254; },
    /** Register (or re-register) with an email. Resolves with the saved profile. */
    register: function (email) {
      email = String(email || '').trim().toLowerCase();
      if (!MEIKO.auth.validEmail(email)) return Promise.reject(new Error('Enter a valid email address, e.g. name@example.com'));
      var pv = providers[active];
      return pv.register(email).then(function (r) { return save({ email: r.email, verified: !!r.verified, uid: r.uid, provider: pv.id, createdAt: (profile() && profile().createdAt) || Date.now() }); });
    },
    setNickname: function (n) { var p = save({ nickname: String(n || '').trim().slice(0, 24) }); rememberNick(p); return p; },
    profile: profile,
    nickname: function () { var p = profile(); return p && p.nickname ? p.nickname : ''; },
    isComplete: function () { var p = profile(); return !!(p && p.email && p.nickname && MEIKO.vessel && MEIKO.vessel.get()); },
    /** Firebase only: create an account (no email confirmation) / sign in with email + password or Google. */
    signUp: function (email, pw) { email = String(email || '').trim().toLowerCase(); return providers[active].signUp(email, pw).then(switchTo); },
    signIn: function (email, pw) { email = String(email || '').trim().toLowerCase(); return providers[active].signIn(email, pw).then(switchTo); },
    signInGoogle: function () { return providers[active].signInGoogle().then(switchTo); },
    /** Resolves the profile when the page was opened by a finished Google redirect sign-in, else null. */
    googleRedirect: function () { var pv = providers[active]; return pv.redirected ? pv.redirected().then(function (r) { return r ? switchTo(r) : null; }) : Promise.resolve(null); },
    resetPassword: function (email) { return providers[active].reset(String(email || '').trim().toLowerCase()); },
    signOut: function () { var pv = providers[active]; MEIKO.storage.remove(KEY); MEIKO.storage.remove('fleetKey'); return pv.signOut ? pv.signOut() : Promise.resolve(); },
    /**
     * Key of the public fleet. It is not in CUMIE's code (anyone can download that); it is kept in Firestore
     * (config/fleet, field "key") where the security rules let only signed-in CUMIE accounts read it, so people
     * without a CUMIE account cannot read the positions in the public fleet. Kept on this device for offline
     * restarts and refreshed every 6 hours (force = refresh now). Resolves the key or rejects.
     */
    fleetKey: function (force) {
      var p = profile(), c = MEIKO.storage.get('fleetKey', null), cfg = MEIKO.FIREBASE_CONFIG, pv = providers[active];
      var mine = c && p && c.uid === p.uid && typeof c.k === 'string' ? c.k : null;
      if (mine && !force && Date.now() - (c.at || 0) < 6 * 3600 * 1000) return Promise.resolve(mine);
      if (!pv.idToken || !cfg || !cfg.projectId) return mine ? Promise.resolve(mine) : Promise.reject(new Error('The public network needs a CUMIE account.'));
      return Promise.all([pv.idToken(), pv.appCheckToken ? pv.appCheckToken() : '']).then(function (t) {
        if (!t[0]) throw new Error('Sign in again (internet needed) to join the public network.');
        var h = { Authorization: 'Bearer ' + t[0] }; if (t[1]) h['X-Firebase-AppCheck'] = t[1];
        return fetch('https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(cfg.projectId) + '/databases/(default)/documents/config/fleet', { headers: h, cache: 'no-store', credentials: 'omit' });
      }).then(function (r) {
        if (r.status === 403 || r.status === 404) throw new Error('The public network is not set up yet. Please tell the app owner.');
        if (!r.ok) throw new Error('Could not load the public network (HTTP ' + r.status + ').');
        return r.json();
      }).then(function (d) {
        var k = d && d.fields && d.fields.key && d.fields.key.stringValue;
        if (typeof k !== 'string' || k.length < 16) throw new Error('The public network is not set up yet. Please tell the app owner.');
        MEIKO.storage.set('fleetKey', { k: k, uid: p && p.uid, at: Date.now() });
        /* Moderation (2.7.0): device IDs the CUMIE team banned after reports (field "banned", a list of 64-hex
           device IDs). Every CUMIE app hides their positions and messages; a banned device cannot join. */
        var b = d.fields.banned && d.fields.banned.arrayValue && d.fields.banned.arrayValue.values;
        MEIKO.storage.set('fleetBanned', { ids: (Array.isArray(b) ? b : []).map(function (x) { return x && x.stringValue; }).filter(function (x) { return /^[0-9a-f]{64}$/.test(x || ''); }).slice(0, 5000), at: Date.now() });
        return k;
      }).catch(function (e) {
        /* An account the team disabled (Firebase console) loses the key on this device too. */
        if (e && /user-disabled|user-not-found|USER_DISABLED/i.test((e.code || '') + ' ' + (e.message || ''))) { MEIKO.storage.remove('fleetKey'); throw new Error('This CUMIE account has been disabled for breaking the Terms of Use.'); }
        if (mine) return mine; // offline or a hiccup: keep using the last key
        throw e && e.message && !/Failed to fetch|NetworkError|Load failed/i.test(e.message) ? e : new Error('No internet connection: the public network needs internet the first time.');
      });
    },
    /**
     * Country and app language chosen at registration (Settings → Account to change). Kept in the profile on
     * this device and in Firestore users/{uid} = { country, language, createdAt, updatedAt } so the owner can
     * see where CUMIE is used. The security rules let each account write only its own document. If the write
     * fails (offline) it is retried by syncRegion() when CUMIE opens or comes back online.
     */
    setRegion: function (country, language) {
      var p = profile(); if (!p) return Promise.resolve(null);
      save({ country: country, lang: language, regionSynced: false });
      return syncRegion();
    },
    syncRegion: syncRegion,
    /** After signing in on a new device: take the country/language already saved for this account, if any. */
    loadRegion: function () {
      var p = profile(); if (!p || !p.uid || active !== 'firebase') return Promise.resolve(null);
      return fsFetch('users/' + encodeURIComponent(p.uid), { method: 'GET' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        var f = d && d.fields, c = f && f.country && f.country.stringValue, l = f && f.language && f.language.stringValue;
        if (!c || !MEIKO.region || !MEIKO.region.valid(c)) return null;
        if (l && !(MEIKO.i18n && MEIKO.i18n.info(l))) l = '';
        save({ country: c, lang: l || p.lang || '', regionSynced: true });
        return { country: c, language: l };
      }).catch(function () { return null; });
    },
    /** Owner only (the Firestore rules decide): all users/{uid} documents, or rejects with status 403. */
    listUsers: function () {
      var out = [];
      function page(token, n) {
        return fsFetch('users?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''), { method: 'GET' }).then(function (r) {
          if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
          return r.json();
        }).then(function (d) {
          (d.documents || []).forEach(function (doc) {
            var f = doc.fields || {}, v = function (k) { return f[k] ? (f[k].stringValue || f[k].timestampValue || '') : ''; };
            out.push({ country: v('country'), language: v('language'), createdAt: v('createdAt'), updatedAt: v('updatedAt') });
          });
          return d.nextPageToken && n < 20 ? page(d.nextPageToken, n + 1) : out;
        });
      }
      return page('', 0);
    },
    /** Owner only (the rules decide): a Firestore query over the whole database, e.g. ":runAggregationQuery". */
    ownerFetch: function (op, body) { return fsFetch(op, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); },
    /** Device IDs banned by the CUMIE team (from config/fleet, refreshed with the network key). */
    banned: function () { var b = MEIKO.storage.get('fleetBanned', null); return b && Array.isArray(b.ids) ? b.ids : []; },
    /**
     * Report a person in Chat to the CUMIE team (2.7.0, Google Play UGC / App Store 1.2 / Permenkominfo 5/2020).
     * Writes a new document in Firestore reports/ that only the owner can read (security rules). r = { target
     * (64-hex device ID), name, reason, note, evidence (recent messages of that person, text only) }.
     */
    report: function (r) {
      var p = profile(); if (!p || !p.uid || active !== 'firebase') return Promise.reject(new Error('Sign in to send a report.'));
      var s = function (v, n) { return { stringValue: String(v || '').slice(0, n) }; };
      var body = { fields: {
        reporter: s(p.uid, 128), target: s(r.target, 64), targetName: s(r.name, 40), reason: s(r.reason, 20), note: s(r.note, 500),
        evidence: s(r.evidence, 3000), app: s(MEIKO.VERSION || '', 20), createdAt: { timestampValue: new Date().toISOString() }
      } };
      var slow = new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, 25000); });
      return Promise.race([fsFetch('reports', { method: 'POST', body: JSON.stringify(body) }), slow]).then(function (res) {
        if (!res.ok) throw new Error(res.status === 403 || res.status === 404 ? 'Reports cannot be received yet. Please try again later.' : 'The report could not be sent (HTTP ' + res.status + ').');
        return true;
      }, function (e) { throw new Error(/Failed to fetch|NetworkError|Load failed/i.test(e && e.message || '') ? 'No internet connection. Try again when you are online.' : (e && e.message === 'signed-out' ? 'Sign in to send a report.' : 'The report could not be sent.')); });
    },
    /** Record agreement to the Privacy Policy and Terms ({ v, at, age18 }). */
    setConsent: function (c) { return save({ consent: c }); },
    /** True when deleting needs the password (email + password accounts on Firebase). */
    deleteNeedsPassword: function () { var p = profile(); return active === 'firebase' && !(p && p.via === 'google'); },
    /** Delete the account on the server (Firebase), then remove the profile from this device. */
    deleteAccount: function (pw) {
      var pv = providers[active];
      // The users/{uid} document goes first: once the account is deleted it can no longer be removed by its owner.
      return deleteRegionDoc().then(function () { return pv.deleteAccount ? pv.deleteAccount(pw) : null; }).catch(function (e) { save({ regionSynced: false }); throw e; }).then(function () { MEIKO.storage.remove(KEY); MEIKO.storage.remove('fleetKey'); return pv.signOut ? pv.signOut() : null; });
    },
    /** Plug in another provider (e.g. Firebase) later: { id, label, verifies, register(email) → Promise<{email, verified, uid}> }. */
    use: function (p) { providers[p.id] = p; active = p.id; },
    provider: function () { return providers[active]; },
    usesFirebase: function () { return active === 'firebase'; }
  };
  /** fetch() to the Firestore REST API as the signed-in account (path below /documents/). */
  function fsFetch(path, opts) {
    var cfg = MEIKO.FIREBASE_CONFIG, pv = providers[active];
    if (!pv.idToken || !cfg || !cfg.projectId) return Promise.reject(new Error('no-firebase'));
    return Promise.all([pv.idToken(), pv.appCheckToken ? pv.appCheckToken() : '']).then(function (t) {
      if (!t[0]) throw new Error('signed-out');
      var h = { Authorization: 'Bearer ' + t[0] }; if (t[1]) h['X-Firebase-AppCheck'] = t[1];
      if (opts.body) h['Content-Type'] = 'application/json';
      return fetch('https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(cfg.projectId) + '/databases/(default)/documents' + (path.charAt(0) === ':' ? '' : '/') + path,
        { method: opts.method, headers: h, body: opts.body, cache: 'no-store', credentials: 'omit' });
    });
  }
  var syncing = null;
  function syncRegion() {
    var p = profile();
    if (!p || !p.uid || !p.country || p.regionSynced || active !== 'firebase') return Promise.resolve(false);
    if (navigator.onLine === false) return Promise.resolve(false);
    if (syncing) return syncing;
    var iso = function (ms) { return new Date(ms || Date.now()).toISOString(); };
    var body = { fields: {
      country: { stringValue: String(p.country).slice(0, 2) }, language: { stringValue: String(p.lang || 'en').slice(0, 5) },
      createdAt: { timestampValue: iso(p.createdAt) }, updatedAt: { timestampValue: iso() }
    } };
    var mask = ['country', 'language', 'createdAt', 'updatedAt'].map(function (f) { return 'updateMask.fieldPaths=' + f; }).join('&');
    syncing = fsFetch('users/' + encodeURIComponent(p.uid) + '?' + mask, { method: 'PATCH', body: JSON.stringify(body) }).then(function (r) {
      syncing = null;
      if (!r.ok) return false;
      var now = profile(); if (now && now.uid === p.uid && now.country === p.country && now.lang === p.lang) save({ regionSynced: true });
      return true;
    }, function () { syncing = null; return false; });
    return syncing;
  }
  function deleteRegionDoc() {
    var p = profile(); if (!p || !p.uid || active !== 'firebase') return Promise.resolve();
    // Must succeed (or the document must already be gone): otherwise the account would be deleted and the
    // document left behind with no one able to remove it.
    return fsFetch('users/' + encodeURIComponent(p.uid), { method: 'DELETE' }).then(function (r) {
      if (!r.ok && r.status !== 404) throw new Error('Could not delete your data on the server. Check the internet connection and try again.');
    }, function (e) {
      if (e && (e.message === 'no-firebase' || e.message === 'signed-out')) return;
      throw new Error('Could not delete your data on the server. Check the internet connection and try again.');
    });
  }
  initFirebase();
  /*
   * Trips from CUMIE Darat (2.13.0): sent only while the person keeps "Simpan rute perjalanan saya" on
   * (localStorage cd:tripShare, asked with Ya/Tidak in Darat). Each trip is already cut 300 m at both ends there and
   * carries no name, account or device ID: the document holds only the line, mode, length, date and app version.
   * Firestore trips/ can be created by signed-in accounts and read only by the owner (security rules).
   */
  var tripSending = false;
  function uploadTrips() {
    var Q = 'meiko:v1:tripQueue', on = false, q = [];
    try { on = localStorage.getItem('cd:tripShare') === 'true'; q = JSON.parse(localStorage.getItem(Q)) || []; } catch (e) { return; }
    if (!on) { try { localStorage.removeItem(Q); localStorage.removeItem('meiko:v1:tripSeen'); } catch (e) {} return; }
    var p = profile();
    if (!Array.isArray(q) || !q.length || tripSending || !p || !p.uid || active !== 'firebase' || navigator.onLine === false) return;
    var lim = Date.now() - 30 * 86400000; q = q.filter(function (x) { return x && typeof x.line === 'string' && x.at > lim; });
    tripSending = true;
    (function next() {
      var x = q[0];
      if (!x) { tripSending = false; try { localStorage.removeItem(Q); } catch (e) {} return; }
      var body = { fields: {
        line: { stringValue: String(x.line).slice(0, 20000) }, mode: { stringValue: ['car', 'moto', 'bike', 'foot'].indexOf(x.mode) >= 0 ? x.mode : 'car' },
        km: { doubleValue: Math.min(1999, Math.max(0, +x.km || 0)) }, day: { stringValue: /^\d{4}-\d{2}-\d{2}$/.test(x.day) ? x.day : new Date().toISOString().slice(0, 10) },
        fresh: { stringValue: /^[\d,-]*$/.test(x.fresh || '') ? String(x.fresh || '').slice(0, 2000) : '' }, todo: { booleanValue: true }, // 2.15.0, for tools/roads
        v: { stringValue: String(MEIKO.VERSION || '').slice(0, 10) }, createdAt: { timestampValue: new Date().toISOString() }
      } };
      fsFetch('trips', { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
        if (r.ok || r.status === 400) { q.shift(); try { localStorage.setItem(Q, JSON.stringify(q)); } catch (e) {} return next(); } // 400: a bad trip is dropped
        tripSending = false; // 403 until the owner adds the trips rules, or offline: kept for later
      }, function () { tripSending = false; });
    })();
  }
  /*
   * Road data learned from everyone's trips (2.15.0, tools/roads): one Firestore document, roads/all = { rev, j }, read
   * by signed-in accounts. Kept in meiko:v1:roads for CUMIE Darat, which has no Firebase of its own. The small `rev` is
   * asked first (at most every 10 minutes); the roads are fetched only when it changed.
   */
  var roadsAt = 0;
  function syncRoads() {
    var p = profile();
    if (!p || !p.uid || active !== 'firebase' || navigator.onLine === false || Date.now() - roadsAt < 600000) return Promise.resolve(false);
    roadsAt = Date.now();
    var json = function (r) { if (r.status === 404) return { fields: { rev: { integerValue: '0' }, j: { stringValue: '[]' } } }; if (!r.ok) throw new Error('roads ' + r.status); return r.json(); };
    var rev = function (d) { return +(d.fields && d.fields.rev && d.fields.rev.integerValue) || 0; }, have = null;
    try { have = JSON.parse(localStorage.getItem('meiko:v1:roads')); } catch (e) {}
    return fsFetch('roads/all?mask.fieldPaths=rev', { method: 'GET' }).then(json).then(function (d) {
      if (have && have.rev === rev(d)) return false;
      return fsFetch('roads/all', { method: 'GET' }).then(json).then(function (f) {
        var list = JSON.parse(f.fields.j.stringValue); if (!Array.isArray(list)) return false;
        localStorage.setItem('meiko:v1:roads', JSON.stringify({ rev: rev(f), list: list })); return true;
      });
    }).catch(function () { return false; }); // 403 until the owner adds the roads rules, or offline: the old list stays
  }
  function syncAll() { syncRegion(); uploadTrips(); syncRoads(); }
  window.addEventListener('online', syncAll);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') syncRoads(); });
  setTimeout(syncAll, 4000);
  setInterval(syncRoads, 610000);
})();

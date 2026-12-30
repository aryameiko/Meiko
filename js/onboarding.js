/*
 * CUMIE — first-run onboarding: Welcome (language) → Account → Nickname → Country & language → Vessel avatar → Done.
 * With Firebase configured (js/firebase-config.js) the account step offers a Google account or email +
 * password (no email confirmation), and onboarding is REQUIRED before the app can be used. Without a config
 * it is a device-only preview (?welcome or #/welcome).
 * Offline: once the profile is complete, the gate only reads the profile saved on this device, so CUMIE
 * opens without internet.
 */
(function () {
  'use strict';
  var ui = MEIKO.ui, esc = ui.esc, icon = ui.icon;
  var FB = MEIKO.auth.usesFirebase();
  var GOOGLE_G = '<svg class="g-logo" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  var REQUIRED = FB;
  var el = null, step = 0, draft = {}, mode = 'new', reconsent = false, regionOnly = false;
  var STEPS = ['welcome', 'account', 'nick', 'region', 'avatar', 'done'];
  var FIRST = 1, LAST = STEPS.length - 2; // steps with dots / back button

  function wants() {
    var preview = /[?&]welcome\b/.test(location.search) || location.hash === '#/welcome';
    return preview || (REQUIRED && !MEIKO.auth.isComplete() && !guest()) || needsConsent() || needsRegion();
  }
  /** Using CUMIE without an account (js/guest.js): the welcome pages open only when the guest asks for them. */
  function guest() { return !!(MEIKO.guest && MEIKO.guest.active()); }
  /** Accounts made before v1.14 have no country yet: they are asked once. */
  function needsRegion() { var p = MEIKO.auth.profile(); return REQUIRED && MEIKO.auth.isComplete() && !(p && p.country); }
  /** Signed-in users who have not yet agreed to the current Privacy Policy / Terms are asked once. */
  function needsConsent() { return REQUIRED && MEIKO.auth.isComplete() && !MEIKO.legal.consent(); }
  function consentCheck() { return '<div class="onb-consent">' + MEIKO.legal.checkboxHTML(draft.agreed) + '</div>'; }
  function agreed() {
    var c = el.querySelector('[data-consent]'); draft.agreed = !!(c && c.checked);
    if (!draft.agreed) { err('Please tick the box to agree to the Privacy Policy and Terms of Use first.'); if (c) c.focus(); }
    return draft.agreed;
  }
  function resumeStep() {
    var p = MEIKO.auth.profile();
    if (!p || !p.email) return 0;
    if (!p.nickname) return STEPS.indexOf('nick');
    if (!p.country) return STEPS.indexOf('region');
    if (!MEIKO.vessel.get()) return STEPS.indexOf('avatar');
    return 0;
  }
  function open() {
    if (el) return;
    var p = MEIKO.auth.profile() || {}, v = MEIKO.vessel.get();
    var t0 = v ? v.type : 'fishing', def = (MEIKO.vessel.types.filter(function (x) { return x.id === t0; })[0] || MEIKO.vessel.types[6]).def;
    draft = { email: p.email || '', nick: p.nickname || '', vname: v ? v.name : '', type: t0, e: v && v.e, h: v ? v.h : def.h, s: v ? v.s : def.s, a: v ? v.a : def.a, country: p.country || MEIKO.region.guess() };
    step = resumeStep();
    reconsent = needsConsent();
    regionOnly = needsRegion();
    if (guest()) { step = STEPS.indexOf('account'); mode = 'new'; } // a guest who wants an account: straight to it
    if (regionOnly) step = STEPS.indexOf('region');
    el = document.createElement('div'); el.className = 'onb'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Welcome to CUMIE');
    document.body.appendChild(el); document.body.classList.add('onb-open');
    MEIKO.legal.wireLinks(el); // once: el stays while the steps repaint
    paint();
    if (FB) MEIKO.auth.googleRedirect().then(function (p) { if (p && el) afterSignIn(p); });
  }
  function close() {
    if (!el) return;
    if (REQUIRED && !MEIKO.auth.isComplete() && !guest()) return;
    if (needsConsent() || needsRegion()) return;
    if (MEIKO.hero3d) MEIKO.hero3d.release();
    el.remove(); el = null; document.body.classList.remove('onb-open');
    if (location.hash === '#/welcome') location.hash = '#/';
    if (/[?&]welcome\b/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
    if (MEIKO.guest) MEIKO.guest.sync(); // signed up: the guest number is deleted
    try { if (guest()) sessionStorage.removeItem('cumie:chat'); else if (MEIKO.auth.isComplete() && sessionStorage.getItem('cumie:chat')) location.hash = '#/t/fleet'; } catch (e) {} // signed up to answer a greeting
    MEIKO.app.rerender();
  }
  function dots() { var n = LAST - FIRST + 1, out = ''; for (var i = 0; i < n; i++) out += '<span class="' + (FIRST + i <= step ? 'on' : '') + '"></span>'; return '<div class="onb-dots">' + out + '</div>'; }
  function head(title, sub) {
    var mid = step >= FIRST && step <= LAST && !regionOnly;
    return '<div class="onb-top">' + (mid ? '<button type="button" class="onb-back" data-back aria-label="Back">' + icon('i-back') + '</button>' : '<span></span>') + (mid ? dots() : '') + '<span></span></div>' +
      '<h1>' + title + '</h1>' + (sub ? '<p class="onb-sub">' + sub + '</p>' : '');
  }
  function art() { return '<div class="onb-art">' + MEIKO.vessel.side(draft.type, draft) + '</div>'; }
  function offlineNote() { return navigator.onLine === false ? '<p class="small onb-warn">' + icon('i-wifi-off') + ' You are offline. Creating an account or signing in needs internet once; after that CUMIE works offline.</p>' : ''; }

  /** Guests agree by tapping the button; the sentence above it says to what (the same documents as at sign-up). */
  function guestHTML() {
    if (!MEIKO.guest) return '';
    if (guest()) return '<button type="button" class="btn btn-ghost onb-alt" data-guest>Keep using CUMIE as a guest</button>';
    return '<div class="onb-or"><span>or</span></div><button type="button" class="btn btn-ghost onb-alt" data-guest>Try without an account</button>' +
      '<p class="small muted onb-guest"><span>Maps, routes and all tools work without an account. By tapping “Try without an account” you confirm that you are 18 or older and agree to the</span> <a href="privacy.html" data-legal="privacy">Privacy Policy</a> <span>and</span> <a href="terms.html" data-legal="terms">Terms of Use</a>.</p>';
  }
  function paint() {
    var s = STEPS[step], h = '';
    if (reconsent) {
      s = 'consent';
      h = '<div class="onb-hero"><img class="onb-logo" src="assets/icons/logo.webp" alt="CUMIE" width="160" height="160"></div>' +
        '<h1>Privacy &amp; Terms</h1><p class="onb-sub">The CUMIE Privacy Policy and Terms have been updated. New: CUMIE Darat (road map, place search and routes from Photon and FOSSGIS servers), sea-animal avatars, and one network where land and sea users see each other on the maps and in Chat. Please read and agree to continue.</p>' +
        consentCheck() + '<small class="hint" data-err></small>' +
        '<button class="btn btn-primary onb-next" data-agree>Agree &amp; continue</button>';
    } else if (s === 'welcome') {
      h = '<label class="onb-lang"><span>' + icon('i-globe') + '<span class="sr-only">Language</span></span><select data-lang aria-label="Language">' + MEIKO.region.langOptions(MEIKO.i18n.lang()) + '</select></label>' +
        '<div class="onb-hero"><img class="onb-logo" src="assets/icons/logo.webp" alt="CUMIE" width="160" height="160"><div class="onb-tag">' + esc(MEIKO.t('tagline')) + '</div></div>' +
        '<h1>Welcome aboard</h1><p class="onb-sub">Register with your email, then choose a nickname and your avatar. Other CUMIE users see your nickname and avatar on the maps and in Chat, never your email.</p>' +
        '<button class="btn btn-primary onb-next" data-next>Get started</button>' +
        (FB ? '<button class="btn btn-ghost onb-alt" data-signin>I already have an account</button>' + guestHTML() : '');
    } else if (s === 'account') {
      if (FB) {
        var isNew = mode === 'new';
        h = head(isNew ? 'Create your account' : 'Sign in', isNew ? 'Use your Google account, or an email and a password.' : 'Use your Google account, or the email and password you registered with.') +
          consentCheck() +
          '<button type="button" class="btn btn-ghost onb-google" data-google>' + GOOGLE_G + (isNew ? 'Continue with Google' : 'Sign in with Google') + '</button>' +
          '<div class="onb-or"><span>or with email</span></div>' +
          '<div class="onb-seg" role="tablist"><button type="button" role="tab" class="' + (isNew ? 'on' : '') + '" data-mode="new">Create account</button><button type="button" role="tab" class="' + (isNew ? '' : 'on') + '" data-mode="old">I have an account</button></div>' +
          '<label class="field"><span>Email</span><input type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" data-email placeholder="name@example.com" value="' + esc(draft.email) + '"></label>' +
          '<label class="field"><span>Password</span><input type="password" data-pw autocomplete="' + (isNew ? 'new-password' : 'current-password') + '" minlength="8" placeholder="' + (isNew ? 'At least 8 characters' : 'Your password') + '"></label>' +
          (isNew ? '<label class="field"><span>Repeat password</span><input type="password" data-pw2 autocomplete="new-password" placeholder="Type it again"></label>' : '') +
          '<small class="hint" data-err></small>' + offlineNote() +
          '<button class="btn btn-primary onb-next" data-next>' + (isNew ? 'Create account' : 'Sign in') + '</button>' +
          (isNew ? '' : '<button type="button" class="btn btn-ghost onb-alt" data-forgot>Forgot password?</button>') +
          (guest() ? '<button type="button" class="btn btn-ghost onb-alt" data-guest>Keep using CUMIE as a guest</button>' : '') +
          (MEIKO.FIREBASE_CONFIG && MEIKO.FIREBASE_CONFIG.appCheckSiteKey ? '<p class="small muted onb-recaptcha">Protected from bots by reCAPTCHA. The Google <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Privacy Policy</a> and <a href="https://policies.google.com/terms" target="_blank" rel="noopener">Terms of Service</a> apply.</p>' : '');
      } else {
        h = head('Your email', 'Used to register you in CUMIE.') +
          '<label class="field"><span>Email</span><input type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" data-email placeholder="name@example.com" value="' + esc(draft.email) + '"><small class="hint" data-err></small></label>' +
          '<p class="small muted">' + icon('i-info') + ' Preview: the email is kept on this device only; no verification email is sent.</p>' + consentCheck() +
          '<button class="btn btn-primary onb-next" data-next>Continue</button>';
      }
    } else if (s === 'nick') {
      h = head('Your nickname', 'This is how other users see you on the map and in chat.') +
        '<label class="field"><span>Nickname</span><input data-nick maxlength="24" autocomplete="nickname" placeholder="e.g. Kapten Arya" value="' + esc(draft.nick) + '"><small class="hint" data-err></small></label>' +
        '<button class="btn btn-primary onb-next" data-next>Continue</button>';
    } else if (s === 'region') {
      h = head('Country &amp; language', regionOnly ? 'One more thing: choose your country and your language. Other users see your flag and language, so you know which language to use with each other.' : 'Where are you from? Other users see your flag and language, so you know which language to use with each other.') +
        '<label class="field"><span>Country</span><select data-country>' + MEIKO.region.options(draft.country) + '</select><small class="hint" data-err></small></label>' +
        '<label class="field"><span>App language</span><select data-lang>' + MEIKO.region.langOptions(MEIKO.i18n.lang()) + '</select></label>' +
        '<button class="btn btn-primary onb-next" data-next>' + (regionOnly ? 'Save &amp; continue' : 'Continue') + '</button>';
    } else if (s === 'avatar') {
      h = head('Your avatar', 'Pick a vessel or a sea animal. Other users see it on the land and sea maps and in Chat.') + art() +
        '<div data-onb-picker></div>' +
        '<label class="field"><span>Avatar name (optional)</span><input data-vname maxlength="40" placeholder="e.g. KM Bahari" value="' + esc(draft.vname) + '"></label>' +
        '<button class="btn btn-primary onb-next" data-next>Finish</button>';
    } else {
      h = '<div class="onb-done">' + art() + '<h1>All set, ' + esc(draft.nick) + '!</h1><p class="onb-sub">' + esc(draft.vname || draft.nick) + ' is ready. You can change your avatar any time under Settings → My Avatar, and your account under Settings → Account.</p>' +
        '<div class="kv onb-kv"><div class="k">Email</div><div class="v">' + esc(draft.email) + (FB && MEIKO.auth.profile() && MEIKO.auth.profile().via === 'google' ? ' <small>· Google</small>' : '') + '</div><div class="k">Nickname</div><div class="v">' + esc(draft.nick) + '</div>' +
        (draft.country ? '<div class="k">Country</div><div class="v" translate="no">' + MEIKO.region.flag(draft.country) + ' ' + esc(MEIKO.region.name(draft.country)) + '</div>' : '') + '</div></div>' +
        '<button class="btn btn-primary onb-next" data-next>Open CUMIE</button>';
    }
    if (MEIKO.hero3d) MEIKO.hero3d.release();
    el.innerHTML = '<div class="onb-card onb-step-' + s + '">' + h + '</div>';
    if (MEIKO.hero3d) MEIKO.hero3d.attach(el.querySelector('.onb-hero'), { view: 'welcome' });
    var pk = el.querySelector('[data-onb-picker]');
    if (pk) MEIKO.vessel.picker(pk, draft, function () { var a = el.querySelector('.onb-art'); if (a) a.innerHTML = MEIKO.vessel.side(draft.type, draft); });
    bind();
    var f = el.querySelector('input:not([type=checkbox])'); if (f && matchMedia('(pointer:fine)').matches) f.focus();
  }
  function err(msg, ok) {
    var e = el.querySelector('[data-err]'); if (e) { e.textContent = msg; e.classList.toggle('err', !ok); e.classList.toggle('ok', !!ok); }
    if (!ok) { var i = el.querySelector('input:not([type=checkbox])'); if (i && !/tick the box/.test(msg)) { i.classList.add('invalid'); i.focus(); } }
  }
  function busy(on) { el.querySelectorAll('button').forEach(function (b) { b.disabled = on; }); }
  /** After any sign-in: keep the email, prefill the nickname, and skip the steps already done. */
  function signedIn(p) {
    if (draft.agreed || MEIKO.storage.get('consent:pending', false)) { MEIKO.legal.recordConsent(); p = MEIKO.auth.profile() || p; }
    MEIKO.storage.remove('consent:pending');
    draft.email = p.email || draft.email;
    if (p.nickname) draft.nick = p.nickname; else if (!draft.nick && p.suggestedNick) draft.nick = p.suggestedNick;
    if (p.country) draft.country = p.country;
    if (p.nickname && p.country && MEIKO.vessel.get()) { step = STEPS.indexOf('done'); var v = MEIKO.vessel.get(); draft.vname = v.name || ''; draft.type = v.type; draft.e = v.e; draft.h = v.h; draft.s = v.s; draft.a = v.a; }
    else step = STEPS.indexOf(p.nickname && !p.country ? 'region' : 'nick');
    paint();
  }
  /** Signed in on a new device: use the country already saved for the account (if any), then go on. */
  function afterSignIn(p) {
    if (p && p.country) return signedIn(p);
    return MEIKO.auth.loadRegion().then(function () { signedIn(MEIKO.auth.profile() || p); });
  }
  function next() {
    var nb = el && el.querySelector('[data-next]'); if (nb && nb.disabled) return; // Enter pressed again while signing in (2.18.1)
    var s = STEPS[step];
    if (s === 'account') {
      var em = el.querySelector('[data-email]').value.trim();
      if (!agreed()) return;
      if (!MEIKO.auth.validEmail(em)) return err('Enter a valid email address, e.g. name@example.com');
      draft.email = em.toLowerCase();
      if (!FB) { busy(true); return MEIKO.auth.register(em).then(function (p) { MEIKO.legal.recordConsent(); draft.email = p.email; step++; paint(); }, function (e) { busy(false); err(e.message); }); }
      var pw = el.querySelector('[data-pw]').value;
      if (mode === 'new') {
        if (pw.length < 8) return err('Password: at least 8 characters.');
        if (pw !== el.querySelector('[data-pw2]').value) return err('The two passwords are not the same.');
        busy(true);
        return MEIKO.auth.signUp(em, pw).then(afterSignIn, function (e) { busy(false); err(e.message); });
      }
      if (!pw) return err('Enter your password.');
      busy(true);
      return MEIKO.auth.signIn(em, pw).then(afterSignIn, function (e) { busy(false); err(e.message); });
    }
    if (s === 'nick') {
      var n = el.querySelector('[data-nick]').value.trim().replace(/\s+/g, ' ');
      if (n.length < 2) return err('At least 2 characters.');
      draft.nick = n; MEIKO.auth.setNickname(n);
    }
    if (s === 'region') {
      var c = el.querySelector('[data-country]').value;
      if (!MEIKO.region.valid(c)) { var ce = el.querySelector('[data-country]'); err('Choose your country (or “Prefer not to say”).'); ce.focus(); return; }
      draft.country = c;
      MEIKO.settings.set('lang', MEIKO.i18n.lang());
      MEIKO.auth.setRegion(c, MEIKO.i18n.lang());
      if (regionOnly) { regionOnly = false; return close(); }
    }
    if (s === 'avatar') {
      draft.vname = el.querySelector('[data-vname]').value.trim();
      var old = MEIKO.storage.get('vessel', null) || {};
      MEIKO.vessel.set(Object.assign({}, old, MEIKO.vessel.clean(Object.assign({}, draft, { name: draft.vname || old.name || draft.nick, showOnMap: old.showOnMap !== false, callsign: old.callsign, port: old.port }))));
    }
    if (s === 'done') return close();
    step++; paint();
  }
  function back() {
    keep();
    var s = STEPS[step];
    if (s === 'nick' && FB) { step = STEPS.indexOf('account'); paint(); return; }
    step--; paint();
  }
  function bind() {
    var b = el.querySelector('[data-next]'); if (b) b.addEventListener('click', next);
    el.querySelectorAll('input').forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); next(); } }); i.addEventListener('input', function () { i.classList.remove('invalid'); var e = el.querySelector('[data-err]'); if (e) e.textContent = ''; }); });
    var bk = el.querySelector('[data-back]'); if (bk) bk.addEventListener('click', back);
    var ag = el.querySelector('[data-agree]'); if (ag) ag.addEventListener('click', function () { if (!agreed()) return; MEIKO.legal.recordConsent(); reconsent = false; if (needsRegion()) { step = STEPS.indexOf('region'); paint(); } else close(); });
    var lg = el.querySelector('[data-lang]'); if (lg) lg.addEventListener('change', function () { keep(); MEIKO.settings.set('lang', lg.value); paint(); });
    var cb = el.querySelector('[data-consent]'); if (cb) cb.addEventListener('change', function () { draft.agreed = cb.checked; var e = el.querySelector('[data-err]'); if (e && cb.checked) e.textContent = ''; });
    var gu = el.querySelector('[data-guest]'); if (gu) gu.addEventListener('click', function () { if (!guest()) MEIKO.guest.start(); close(); });
    var si = el.querySelector('[data-signin]'); if (si) si.addEventListener('click', function () { mode = 'old'; step = STEPS.indexOf('account'); paint(); });
    el.querySelectorAll('[data-mode]').forEach(function (x) { x.addEventListener('click', function () { keep(); mode = x.dataset.mode; paint(); }); });
    var fg = el.querySelector('[data-forgot]'); if (fg) fg.addEventListener('click', function () {
      var em = el.querySelector('[data-email]').value.trim();
      if (!MEIKO.auth.validEmail(em)) return err('Type your email above first, then tap "Forgot password?".');
      busy(true); MEIKO.auth.resetPassword(em).then(function () { busy(false); err('A password reset link was sent to ' + em + '.', true); }, function (e) { busy(false); err(e.message); });
    });
    var gg = el.querySelector('[data-google]'); if (gg) gg.addEventListener('click', function () {
      if (!agreed()) return;
      MEIKO.storage.set('consent:pending', true); // survives the redirect fallback
      busy(true); MEIKO.auth.signInGoogle().then(afterSignIn, function (e) { busy(false); MEIKO.storage.remove('consent:pending'); if (!e.cancelled) err(e.message); });
    });
    var ot = el.querySelector('[data-other]'); if (ot) ot.addEventListener('click', function () { MEIKO.auth.signOut(); draft.email = ''; mode = 'new'; step = STEPS.indexOf('account'); paint(); });
    el.querySelectorAll('[data-type]').forEach(function (x) { x.addEventListener('click', function () { keep(); var t = MEIKO.vessel.types.filter(function (y) { return y.id === x.dataset.type; })[0]; draft.type = t.id; draft.h = t.def.h; draft.s = t.def.s; draft.a = t.def.a; paint(); }); });
    el.querySelectorAll('[data-hull]').forEach(function (x) { x.addEventListener('click', function () { keep(); draft.h = x.dataset.hull; paint(); }); });
  }
  function keep() { // remember typed values when moving between steps
    var e = el.querySelector('[data-email]'); if (e) draft.email = e.value.trim();
    var n = el.querySelector('[data-nick]'); if (n) draft.nick = n.value.trim();
    var c = el.querySelector('[data-consent]'); if (c) draft.agreed = c.checked;
    var v = el.querySelector('[data-vname]'); if (v) draft.vname = v.value.trim();
    var co = el.querySelector('[data-country]'); if (co) draft.country = co.value;
  }
  /* Going on/offline only updates the note: repainting would wipe a typed password and re-enable buttons mid sign-in. */
  function netNote() {
    if (!el) return;
    var card = el.querySelector('.onb-card'), cur = el.querySelector('.onb-warn');
    if (cur) cur.remove();
    if (!card || STEPS[step] !== 'account' || navigator.onLine !== false) return;
    var at = card.querySelector('[data-next]'); if (at) at.insertAdjacentHTML('beforebegin', offlineNote());
  }
  window.addEventListener('online', netNote);
  window.addEventListener('offline', netNote);
  MEIKO.onboarding = { open: open, close: close, required: function () { return REQUIRED; } };
  window.addEventListener('hashchange', function () { if (location.hash === '#/welcome') open(); });
  if (wants()) open();
})();

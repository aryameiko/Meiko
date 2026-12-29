/*
 * CUMIE — CUMIE Darat uses the CUMIE account. Sign-up and sign-in happen on the CUMIE start page
 * (../, js/auth.js + js/onboarding.js, Firebase). This page only reads the profile that page saved on this
 * device (localStorage 'meiko:v1:profile', same origin), so it also opens offline once signed in.
 * Not signed in, or not yet agreed to the current Privacy Policy and Terms → back to the start page. window.CUMIE_ACCOUNT = { nickname, guest? } | false.
 */
(function () {
  'use strict';
  function read(k) { try { return JSON.parse(localStorage.getItem('meiko:v1:' + k)); } catch (e) { return null; } }
  /* Same version as LEGAL VERSION in ../../js/modules/legal.js (a test checks that they match). When the Privacy Policy
     or Terms change, the person agrees again on the start page before CUMIE Darat opens (2.12.1). */
  var LEGAL_VERSION = '2026-12-10.1';
  var p = read('profile');
  if (p && p.email && p.nickname && p.consent && p.consent.v === LEGAL_VERSION) { window.CUMIE_ACCOUNT = { nickname: String(p.nickname).slice(0, 30) }; return; }
  /* Guests (2.17.0, ../js/guest.js): map and routes without an account, after agreeing on the start page. */
  var g = read('guest');
  if (!(p && p.email) && g && g.v === LEGAL_VERSION && g.age18) { window.CUMIE_ACCOUNT = { nickname: '', guest: true }; return; }
  window.CUMIE_ACCOUNT = false;
  document.documentElement.style.visibility = 'hidden';
  location.replace('../#/');
})();

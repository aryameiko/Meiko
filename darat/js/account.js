/*
 * CUMIE — Navigasi Darat uses the CUMIE account. Sign-up and sign-in happen on the CUMIE start page
 * (../, js/auth.js + js/onboarding.js, Firebase). This page only reads the profile that page saved on this
 * device (localStorage 'meiko:v1:profile', same origin), so it also opens offline once signed in.
 * Not signed in → back to the start page. window.CUMIE_ACCOUNT = { nickname } | false.
 */
(function () {
  'use strict';
  function read(k) { try { return JSON.parse(localStorage.getItem('meiko:v1:' + k)); } catch (e) { return null; } }
  var p = read('profile');
  if (p && p.email && p.nickname) { window.CUMIE_ACCOUNT = { nickname: String(p.nickname).slice(0, 30) }; return; }
  window.CUMIE_ACCOUNT = false;
  document.documentElement.style.visibility = 'hidden';
  location.replace('../#/');
})();

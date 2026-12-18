/*
 * CUMIE — Firebase web config (from Firebase console → Project settings → Your apps → Web app).
 * These values identify the project; they are not secrets. Access is controlled by Firebase Auth
 * settings (Email/Password enabled, authorized domain aryameiko.github.io).
 * While this is null, CUMIE uses the device-only email step and registration is not mandatory.
 */
window.MEIKO = window.MEIKO || {};
MEIKO.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDyrItkHzz8QSdig4Q818YpFY_lWRvtT5k',
  /* Sign-in helper is self-hosted at https://aryameiko.github.io/__/auth/ (repo aryameiko.github.io), so Google sign-in
   * stays on the app's own domain (needed by iPhone Home Screen apps). Old value: 'meiko-33002.firebaseapp.com'. */
  authDomain: 'aryameiko.github.io',
  projectId: 'meiko-33002',
  storageBucket: 'meiko-33002.firebasestorage.app',
  messagingSenderId: '130685004974',
  appId: '1:130685004974:web:a8eec9e5bb5fcb2a43d13f',
  /* Firebase App Check (bot protection): reCAPTCHA Enterprise / Fraud Defense key ID from Google Cloud console.
   * Public by design; empty = App Check off. appCheckProvider: 'enterprise' (default) or 'v3' (classic, deprecated). */
  appCheckSiteKey: '6LexCjEuAAAAAJKsomsCNVRZ3X-si1wLWM3EPB19',
  appCheckProvider: 'enterprise'
};

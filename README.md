# CUMIE — CUMIE Darat • CUMIE Laut • Ibadah • Chat

CUMIE is one installable PWA with four choices on its start page (`#/`):

| Choice | What | Where in the code |
|---|---|---|
| **CUMIE Darat** | Road map (MapLibre + OpenFreeMap), place search (Photon), routes (Valhalla, OSRM fallback), turn-by-turn, toll estimate, speed and rest warnings, everyone online on the map | `darat/` (its own page and service worker, scope `darat/`; formerly the Cumie Darat app) |
| **CUMIE Laut** | Sea tools: sea map, track planner, live nav, ports, distance, rhumb line, GPS, coordinates, astronomy (merpass, sun), calculator, converter | `#/laut`, `js/modules/*` |
| **Ibadah** | Qibla finder (compass) and Maghrib time on one page | `#/t/ibadah`, `js/modules/ibadah.js` |
| **Chat** | One chat for everyone (public network, General Group, private E2E messages, private groups) | `#/t/fleet`, `js/modules/fleet.js` |

- **One account** (Firebase, sign-up on the start page) and **one avatar**: a vessel or a sea animal (`js/core/avatar.js`, editor `#/t/vessel`).
  `darat/js/account.js` reads the account saved by the start page (same origin, `localStorage` prefix `meiko:v1:`) and sends
  signed-out users to `../#/`.
- **One position network**: CUMIE Darat uses the same encrypted relay network as CUMIE Laut (`js/core/fleet.js`, public key
  from the account, same device key `fleet:sk`), so land and sea users see each other on both maps. Speeds travel in knots.
- Removed in 2.0: Star Photo, Sky Chart, Star Sight Reduction, ETA calculator, Speed·Distance·Time, Course & Bearing.
- Storage keys and the public fleet code keep their CUMIE names (`meiko:v1:*`, caches `meiko-*`) so existing users keep their data.
- Tests: `node tests/run-tests.js`, `node tests/fleet-tests.js`, `node darat/tests/run-tests.js`.

Maritime navigation (CUMIE Laut) notes follow.

## Run it

Any static web server works. Location, compass and offline mode need **https** or **localhost**.

```bash
cd meiko
python3 -m http.server 8080      # then open http://localhost:8080
node tests/run-tests.js           # 63 calculation tests
```

To use it on a tablet, host the folder on any static https host (GitHub Pages, Netlify Drop, Cloudflare Pages),
open it in Safari/Chrome, then **Add to Home Screen** / **Install app**. After the first visit it works offline.

## Tools

| Category | Tools |
|---|---|
| Navigation | Distance (great circle + WGS-84 Vincenty), Port-to-Port, Rhumb Line, Coordinate Converter (DD/DDM/DMS, also LU/LS/BT/BB) |
| Calculator | Everyday calculator with %, parentheses, history, keyboard support |
| Unit Converter | Maritime, speed, length, time, angle, temperature |
| Astronomy | Merpass / Local Apparent Noon (with EoT, declination, noon altitude), Sunrise & Sunset (+ civil/nautical twilight) |
| Prayer Tools | Maghrib (Kemenag, MWL, Umm al-Qura, ISNA, Egypt, Jafari, Tehran, custom), Qibla Finder with live compass |
| Position & GPS | Phone/tablet GPS **or an external GPS receiver** (NMEA 0183), accuracy, satellites/HDOP, tracking, NMEA monitor, copy in 3 formats, saved positions |
| Settings | Theme, units, time format, coordinate format, time zone, saved locations, install, about |

## GPS sources (v1.2)

Choose under **Settings → GPS source** or on **Position & GPS**: *Auto* (external receiver when connected and fixed, otherwise phone), *Phone / tablet*, or *External receiver*. Every tool's GPS button uses the selected source.

| Source | How | Works in |
|---|---|---|
| Phone / tablet GPS | Geolocation API. Also covers external receivers the OS already uses (receivers that feed iOS Location Services; Android "mock location" apps fed by a Bluetooth GPS). | All modern browsers |
| USB / serial receiver | Web Serial, NMEA 0183 (GGA, RMC, GLL, VTG), 4800–115200 baud | Chrome / Edge (desktop, Chromebook; Android depends on Chrome version) |
| Bluetooth LE receiver | Web Bluetooth, Nordic UART Service (NUS) | Chrome / Edge on Android and desktop |
| Network (Wi-Fi) | WebSocket from a Signal K server (`wss://host:3443/signalk/v1/stream?subscribe=self`) or a gateway sending NMEA lines. Must be **wss://** when CUMIE runs on https. | All browsers, **including Safari on iPhone/iPad** |
| NMEA test input | Paste sentences, replayed every second | All browsers |

Not supported directly: USB/Bluetooth in Safari/iOS and Firefox (Apple and Mozilla do not implement Web Serial / Web Bluetooth),
classic Bluetooth SPP receivers (use the phone-GPS route), and raw NMEA over TCP/UDP (browsers cannot open raw sockets; use a WebSocket/Signal K bridge).

**iPad / iPhone:** use a receiver that supports iOS Location Services (e.g. Bad Elf, Garmin GLO 2, Dual XGPS — check the maker's iOS support)
with GPS source on Auto/Phone, or the Network (Wi-Fi) source. Wi-Fi-only iPads have no GPS chip.
The **Location permission** panel (Position & GPS and Settings) shows the permission state, asks for access, and gives step-by-step
instructions for iOS (Settings → Privacy & Security → Location Services → Safari Websites), Android and desktop when access is blocked.
External accuracy is estimated as HDOP × 5 m. Checksums are verified; bad sentences are shown as rejected in the NMEA monitor.

## Map (v1.3)

`js/modules/map.js` uses Leaflet 1.9.4, bundled in `assets/vendor/leaflet/`, with no API key.

- **Layers:**
  - Street map: OpenStreetMap
  - Satellite: EOxCloudless 2016 (Copernicus Sentinel-2 mosaic, CC BY 4.0); no place-name overlay
  - Sea marks: OpenSeaMap
  - Offline: a world outline that ships with the app (Natural Earth 1:50m, public domain; via world-atlas, rendered with topojson-client)
- **Picking a point:** tap the map to see the point in DD, DDM and DMS. From there you can copy it, save it, open it in Google Maps or Google Earth (links only), or send it to Distance, Rhumb, Course, Coordinates, Qibla, Sun, Merpass or Maghrib. Every coordinate field also has a **Map** chip that opens a picker sheet.
- **Route mode:** tap waypoints to see each leg's great-circle distance and initial course, plus the total.
- **GPS:** shows the current fix with its accuracy circle. It uses the same sources as the rest of the app: phone or external receiver.
- **Offline:**
  - The service worker keeps tiles as you view them (`tiles-seen-v1`, newest ~2000).
  - *Save visible area* downloads the visible satellite area (plus sea marks if on) into `tiles-saved-v1` and keeps it until it is deleted. It saves a few zoom levels, capped at zoom 16 and 4000 tiles, two requests at a time. Since v1.12 the OpenStreetMap street map is never bulk-saved, because the OSMF tile usage policy forbids "download for offline" on tile.openstreetmap.org; OSM tiles saved by older versions are purged once.
  - With no signal the built-in outline is always available.
- **Provider hook:** `MEIKO.map.addBaseLayer({ id, label, create(L) })` adds another base layer, for example Google Map Tiles once a key exists.
- **Terms (v1.16):** only openly licensed sources. OSM tiles: viewing only, no bulk download (OSMF tile policy). EOX: free WMTS, CC BY 4.0 for 2016; offline copies are a paid EOX product, so no "save area". Self-hosted tiles would be needed for heavy traffic.

## Track planner (v1.4)

The Track planner is the `track` tool in Navigation, which is also the Map's **Track** mode. The UI is in `js/modules/track.js` and the maths and GPX handling are in `js/core/track.js`.

- **Waypoints:**
  - Add them by tapping the map, typing coordinates, using the GPS fix, or with "Add to track" from Pick point.
  - Drag them on the map.
  - Rename, edit, move up or down, insert, delete, or reverse the order.
- **Per leg:**
  - Shows the true course, magnetic course, distance, time and ETA from speed and departure.
  - Legs are rhumb lines (constant course, the default) or great circles, which show the initial and final course.
  - Leg labels are drawn on the map.
- **Magnetic variation:**
  - By default it comes from the World Magnetic Model 2025 (`js/core/wmm.js`, NOAA/BGS coefficients, valid 2025–2029). It is checked against the official WMM2025 test values to within 0.005°.
  - It can also be entered by hand from a chart.
  - Deviation and local anomalies are not included.
- **Storage:**
  - Saved tracks are stored on the device under `tracks`, and the track being edited is kept as a draft under `track:draft`. Both work offline.
  - GPX 1.1 export uses `<rte>`. GPX import reads routes, tracks (thinned to 500 points) and waypoints.

## My Vessel (v1.5)

The vessel avatar is in `js/modules/vessel.js`, in the Settings category. Users choose from 8 vessel types: sailboat, pinisi, speedboat, passenger ship, container ship, tanker, fishing boat and tug. The drawings are original flat SVGs in two views: a side profile and a top view used as the map marker.

- **Customising:** hull, superstructure or sails, and accent colours, from a palette or a custom colour picker. Users also set a name, and optionally a call sign and home port.
- **Storage:** saved on the device only, under the storage key `vessel`.
- **Dashboard:** the hero shows the avatar and name, or a "Create your vessel" link if none is set.
- **Map:** the vessel is the own-ship GPS marker, rotated to course over ground when the fix has a heading and the speed is above 0.5 m/s. Otherwise it shows a side-view badge.

## Live navigation (v1.6)

The live navigation panel sits under the map, on both the Map page and the Track Planner. The UI is `js/modules/livenav.js` and the maths is `js/core/livenav.js`, which has unit tests.

- **Start GPS:** continuous GPS from the phone or an external receiver, with the screen kept awake (Wake Lock) where supported. It shows:
  - COG and SOG in knots, smoothed over about 5 s. COG is a speed-weighted vector average, so it handles the 359°/001° wrap and is held when stopped.
  - The position.
  - If the fix has no speed or course, they are derived from consecutive fixes.
- **Following a track:** start it with *Navigate* in the Track Planner, or *Follow a track* in the panel. It shows:
  - Next waypoint, BRG, DTW, and XTE (+ means right of track), with steering hints.
  - VMG.
  - ETA to the next and the last waypoint, from live SOG, or the planned speed when SOG is under 0.5 kn.
  - Distance to the end.
- **Waypoint advance:** automatic on arrival, inside the arrival radius (default 0.05 NM) or once past the perpendicular at the waypoint, with a toast and a vibration. There are also manual previous/next buttons.
- **Signal loss:** the panel keeps showing the last fix and keeps trying.
- **Saved state:** the route being followed is stored under `nav:active`, so it survives reloads and works offline.

## Registration with Firebase (v1.9.7)

Paste the Firebase web config into `js/firebase-config.js` (`MEIKO.FIREBASE_CONFIG = {...}`). With a config present, onboarding becomes **mandatory**: create an account with email + password (Firebase sends a verification link) or sign in, confirm the email, then nickname and vessel avatar. Firebase Auth (app + auth only) is bundled in `js/vendor/firebase-auth.js`, so no CDN is used. Sign-in needs internet once; afterwards the gate only checks the profile saved on the device, so CUMIE opens offline. *Settings → Account* shows the email, lets users change their nickname and sign out. Without a config the screens stay a device-only preview.

## First-run onboarding (v1.9.6, preview)

`js/onboarding.js` adds Welcome → Email → Nickname → Vessel avatar → Done. It is **not mandatory yet** (`REQUIRED = false`) while the login method is decided; preview it with `?welcome` or `#/welcome`. Registration goes through `js/auth.js` (`MEIKO.auth`): today the `local` provider only checks the email format and stores it on the device (no verification email); a provider such as Firebase Auth can be plugged in with `MEIKO.auth.use({...})` without changing the screens. The nickname is used as the name in Chat; the email is never shared there.

## Chat (v1.9.0)

**Chat** (Navigation menu) lets vessels that enter the same group code see each other on a map (name, vessel avatar, COG/SOG, last seen) and chat. There is no CUMIE server and no account: messages go through free public Nostr relays (`wss://relay.damus.io`, `nos.lol`, `relay.primal.net`, `offchain.pub`; editable under *How it works*).

- **Privacy.** A key is derived from the group code (PBKDF2-SHA-256) and everything is encrypted with AES-GCM, so relays only see a random-looking tag and ciphertext. Anyone with the code can read the group. Position sharing is off until the user switches it on.
- **Private chat (v1.9.1, simplified in v1.9.4).** Tap a vessel icon on the map (or its row in the list) to see its data (type, call sign, position, COG/SOG, distance and bearing from you, last seen) with a **Chat** button that opens the one-to-one chat; no extra code is needed. The text is encrypted again with a key only those two devices can compute (secp256k1 ECDH of the device keys → HKDF-SHA-256 → AES-GCM) and then wrapped in the group layer. The recipient is not written in the message; each device tries the key it shares with the sender, so other members cannot read it or see who it is for. An optional *Verify* number (identical on both phones) can be compared by VHF or phone for very sensitive information. Limits: relays and members can see that someone sent a private message and when; there is no forward secrecy (the device key does not rotate); an unlocked phone shows its messages.
- **Navigational status (v1.9.5).** Each user sets *My status* (AIS codes: under way using engine, under way sailing, at anchor, moored/in port, engaged in fishing, restricted manoeuvrability, constrained by draught, not under command, aground). It is sent with every live message and shown as a coloured badge on the map label, in the vessel list and in the vessel sheet. While sharing, CUMIE suggests *At anchor / Moored* after 5 minutes without moving, and *Under way / Sailing* when moving above 2 kn with a stationary status; it never changes the status by itself.
- **Photos and files (v1.9.2).** The paperclip offers *Take photo* (camera), *Photo from gallery* and *Document / file*; the phone's own permission prompt appears, and a blocked camera shows how to re-allow it. Photos are compressed to ≤1280 px / about 300 KB JPEG; other files up to 512 KB. Files are sent as 16 KB encrypted parts (group key, or the private key for private chats), so every relay event stays under about 40 KB; the receiver checks size and order and keeps the file in IndexedDB. Relays may rate-limit or drop parts, so large files are less reliable than text.
- **Behaviour.** Positions are sent every 30 s while CUMIE is open and are not stored by relays. Chat is stored by relays for up to 2 days (NIP-40 expiry) so late joiners can read it, and the last 100 messages stay on the device. Online = heard from in the last 3 minutes.
- **Limits.** Both sides need internet; public relays can be slow or down; phones pause web apps in the background. It is not a safety or distress system: use VHF/DSC and AIS. A commercial version with guaranteed delivery and history would need a proper backend (for example Firebase or Supabase under the owner's account).
- **Code.** Protocol and crypto in `js/core/fleet.js` (tests in `tests/fleet-tests.js` with an in-memory relay), UI in `js/modules/fleet.js`, signing library bundled in `js/vendor/nostr-crypto.js` (@noble/curves + @noble/hashes, MIT).

## Languages, country & language at sign-up (v1.14.0)
- UI in Bahasa Indonesia, English, Bahasa Melayu, Filipino, Tiếng Việt, ไทย and 简体中文. The language is picked on the welcome screen or in Settings → Appearance (default: the phone's language).
- The code stays in English; `js/i18n.js` translates the page text as it is drawn. Translations live in `i18n/en.txt` (English, one string per line) and `i18n/translations.txt` (`n|id|ms|tl|vi|th|zh`, empty = keep English). Run `node tools/i18n-build.js` to regenerate `js/lang/*.js`, then bump `CACHE_VERSION`.
- Privacy Policy and Terms stay in Indonesian (the official version); other languages show a note.
- v1.15.0: other vessels see each vessel's flag and language in Chat (list, map label, vessel details, chat). They travel with the encrypted presence/chat messages (`cc`, `lang`); "Prefer not to say" sends neither.
- Sign-up asks for country (or "Prefer not to say") and language. They are saved on the device and in Firestore `users/{uid}` (country, language, createdAt, updatedAt only). Existing accounts are asked once. Each user writes only their own document; the owner sees "Users by country" in Settings → Account once the Firestore rules allow it.

## Public fleet (v1.13.0)

- **Online vessels see each other without a code.** After sign-in CUMIE joins the *public fleet* automatically (`PUBLIC_CODE` in `js/core/fleet.js`, same relays and protocol). Other online vessels show in Chat **and on the main Map**; tap one for its data and **Chat** (private, end-to-end encrypted as before).
- **Position shared by default** (owner's choice). The first time, a notice *"Kapal Anda terlihat di peta"* says so, with *Sembunyikan posisi saya*. *Go offline* leaves the public fleet (`publicOff`).
- **General Group**: the public fleet's group chat, opt-in (`cfg.general`, *Join General Group*). Not private (public key), not moderated: tap a name → **Block** (`cfg.blocked`, hides vessel and messages on this phone) or **Report** (prefilled GitHub issue with the vessel ID). Private groups with a code still exist.
- Privacy Policy and Terms updated (version `2026-11-24.2`); signed-in users are asked to agree once more.

## Security (v1.13.2)

- **Content-Security-Policy** in `index.html` (and the legal pages): scripts only from CUMIE itself and Google sign-in (`apis.google.com`, `www.google.com`, `www.gstatic.com`), no inline scripts (the theme pre-paint script moved to `js/theme-boot.js`), no plugins, no `<base>` change. Images/tiles only from the map hosts, `data:` and `blob:`; network only to Firebase Auth, the map hosts and `ws:`/`wss:` (Nostr relays, network GPS). When you add a new outside service, add its host to the policy or it is blocked.
- **Service worker:** only a good copy of the app page itself is kept as the offline page (before, opening `privacy.html` or getting an error page could replace it). Only same-origin, successful responses are cached.
- **Chat:** names and file names lose invisible direction / zero-width characters (they could disguise `photo\u202Egpj.apk` as `photokpa.jpg`); events with a non-numeric time are ignored. Saving a received file that is not a photo or video asks first, with a strong warning for program files (`.apk`, `.exe`, `.html`, `.svg`, …): CUMIE cannot scan files for viruses.
- Fleet page: a tap no longer opens two sheets after you leave and return to Chat (click listeners from earlier visits now ignore clicks).
- **Public fleet key only for CUMIE accounts.** The public fleet's key is no longer in the code (anyone can download that). After sign-in the app reads it from Firestore (`config/fleet`, field `key`, REST call with the user's Firebase ID token, `MEIKO.auth.fleetKey`), keeps it on the device for offline restarts and checks for a new one every 6 hours. Firestore rules: `match /config/fleet { allow read: if request.auth != null; allow write: if false; }`. To change the key (e.g. if it leaked), edit the field in the Firebase console; apps move to the new key within 6 hours. Without a key the app does not join the public fleet and shows why. `PUBLIC_CODE` in `js/core/fleet.js` is now used only by the tests.
- **Bot protection (Firebase App Check + reCAPTCHA Enterprise / Google Cloud Fraud Defense).** `js/vendor/firebase-auth.js` now also bundles `firebase/app-check` (firebase@11.10.0, esbuild). Set `appCheckSiteKey` in `js/firebase-config.js` to the reCAPTCHA Enterprise key ID (Google Cloud console → Security → reCAPTCHA, project meiko-33002, score-based web key for aryameiko.github.io) to switch it on; `appCheckProvider: 'v3'` would use the deprecated classic v3. Free without billing up to 10,000 assessments a month (then requests fail until the next month, which would block sign-in while enforced); Auth then sends App Check tokens automatically and the Firestore key request sends `X-Firebase-AppCheck`. Enforcement is switched on per service in the Firebase console (App Check → APIs → Authentication, Cloud Firestore), only after the new version is live. The reCAPTCHA badge is hidden and the sign-in screen shows Google's notice instead. Terms forbid bots/automated accounts; Privacy Policy lists reCAPTCHA/App Check and Firestore (legal version `2026-11-25.1`, users agree once more).
- Vendor files checked against npm: `leaflet@1.9.4` (js, css) and `topojson-client@3.1.0` are byte-identical to the official packages.

## Fixes (v1.13.1)

- **Fleet flood guard:** the public fleet is open to everyone, so at most 8 messages per vessel per minute are accepted (group and private); more are dropped.
- **Storage:** photos, videos and files received in Chat are deleted from the phone after 3 days (the relays drop chat after the same time). Vessels not heard from for 6 hours are removed from the list.

## Fixes (v1.12.1)

- **GPS source Auto:** a running GPS watch (live navigation, *Track*, Fleet sharing) now moves to an external receiver when it is connected, and falls back to the phone GPS when the receiver is unplugged, instead of stopping. Changing the GPS source in Settings restarts a running watch on the new source.
- **My Position → Track** keeps tracking through a short loss of GPS signal (like live navigation), instead of stopping on the first timeout.
- **Chat:** reconnects to the relays as soon as CUMIE is opened again after the phone slept (before, it could wait up to a minute); a lost GPS signal is reported once instead of every 30 s; files received from other vessels are only shown as photo or video when they really are one, anything else is a plain download (a received web page can never run inside CUMIE).
- **Sign-in:** after signing out and back in with the same account, the nickname is remembered on this device. Going online or offline on the sign-in screen no longer clears the typed password.
- **Settings → Clear all local data** now also signs out and returns to the welcome screen (it deleted the registration but left the app open).

## Fixes (v1.9.3)

- **GPS shared between tools.** Several tools can now watch the GPS at once. Before, pressing *Stop GPS* in live navigation, or leaving *My Position*, switched the GPS off for everyone, so Chat position sharing silently stopped. Sharing off now also switches the GPS off again.
- **Live navigation:** the *Planned speed* and *Arrival radius* fields no longer reset while you type (the panel was redrawn on every GPS fix).
- **Qibla live compass:** if the variation field is empty, the magnetic Qibla uses the built-in World Magnetic Model 2025 (works offline). The permission message now covers Chrome as well as Safari.
- **Map:** leaving the map while *Save visible area* was still downloading no longer causes an error.

## Port sea distances (v1.16: computed, no third-party tables)

**Port-to-Port** shows an estimated sea distance computed by CUMIE itself. `tools/sea-distances.js` rasterises the Natural Earth 1:10m land polygons (public domain, via the world-atlas package) on a 0.5′ grid, finds the shortest water path between every pair of ports with Dijkstra (16 neighbours, true cos-latitude scale) and writes `js/data/distance-tables.js`. Ports are snapped to the nearest open-sea cell and the snap distance is added; river ports are measured from the nearest coast, so their figures are rough. The figures ignore depth, reefs, traffic separation schemes and islands missing at 1:10m. Compared with published tables they come out a few percent shorter on average, because real routes follow fairways. Regenerate after changing ports: `npm pack world-atlas@2.0.2`, then `node tools/sea-distances.js package/land-10m.json` (about 6 minutes). The distance tables used up to v1.15 were removed because their publication rights were unclear. Lookup and routing code is in `js/core/seadist.js`; the straight-line distance and bearings are shown alongside.

- **Port positions (v1.16).** 36 of the 62 positions come from the NGA World Port Index (Pub. 150, public domain, 1′ precision; CSV supplied by the owner, an older 1,477-port edition). The other 22 still come from the Kemenhub/Dephub port point datasets (18) and the SMDG Terminal Code List (4), because that WPI file does not list them; Ranai, Teluk Ratai, Miangas and Dili remain CUMIE estimates (`source: null`). Each record's `source` names where its position came from. A test checks that no port lies more than 4 km inland of the Natural Earth 10 m coastline (river ports are exempt). After changing positions, regenerate the sea distances.

## Bug check (v2.18.1)

No new features. Darat: a long press no longer ends navigation, lost GPS is announced (after 12 s) instead of showing an old speed, the
route comes by itself when GPS is late, positions rougher than 100 m do not cause a new route, and the driving time starts again after
a stop with CUMIE closed. Weak signal: both service workers open the stored page after 4 s, and Darat takes the files of its own
version from the phone. The number after `?v=` in `darat/index.html` must therefore equal `CACHE_VERSION` (a test checks it).
Main app: Chat gives its maps back, the Track form keeps what you type, the screen lock is asked for again, and no reload while you
write, sign up or navigate.

## Effects and rain (v2.18.0)

The 3D scenes use effects from Meiko's list of 120 video effects, chosen for a navigation app: contact shading, sea mist, glow of
lamps, light shafts, colours of the hour, cloth flag, glints, leaping fish, lighthouse beam, camera easing, squash and stretch,
wind lines, dust or spray, light trails, weight of the vehicle, and a ring with sparks on arrival. Not used on purpose: fighting,
weapons, explosions, screen flashes, camera shake, and anything that covers the road ahead. List: `tools/scene3d/README.md`.

Rain appears when MET Norway forecasts at least 0.3 mm for this hour at the last known position (`js/core/weather.js`). It is a
forecast, not a radar. Only the position rounded to 0.1 degree is sent, at most twice an hour, and no location permission is asked.
Switch: Settings > Rain in the 3D view; in Darat the rain forecast setting.

## Many users (v2.17.0)

- **Spare servers** (`darat/js/core/servers.js`): map OpenFreeMap, then OpenStreetMap picture tiles; routes Valhalla, then OSRM; search Photon, then Nominatim. A server that misses twice while the next one does answer rests for 3 to 30 minutes. OpenStreetMap tiles are only viewed, never saved ahead, and Nominatim is asked only after Enter or a tap, once per second at most: both are rules of those services.
- **Without signal** (`darat/js/core/offline.js`): when navigation starts, the route and a strip of map along it (900 tiles; 20 MB on mobile data, 45 MB on Wi-Fi) go into the cache `cdmap-v1`, read by `darat/service-worker.js`. OpenFreeMap allows 3,000 tiles and 50 MB per download, 4 at a time. After CUMIE was closed on the way it offers to continue. Full offline areas stay reserved for CUMIE Plus.
- **Guests** (`js/guest.js`): maps, routes and tools without an account. Counted with a random number in Firestore `guests/`, at most one write a day. Names run in order (Tamu 1, Tamu 2, ...): `guestNo/counter` and the new guest are written in one step, so no number is given twice. Signing up deletes it. The owner sees the counts under Settings → Account.
- **Greeting a guest** (`js/core/greet.js`): guests never get the key of the public network, because it shows positions. A guest who switches on "Let members greet me" (off by default) sends a note every minute with a random daily key (kind 20778, `cumie-guest-v1`); members answer with one of five ready greetings, encrypted for that guest. No free text. A guest cannot check that a sender really has an account.
- **How many are online** (`js/core/online.js`): guests cannot read the public network, so signed-in apps put a bare number on the relays (kind 30078, `cumie-online-v1`), about 2 notes per 2 minutes in all. Anyone could write such a note, so guests take the middle value; treat it as an indication.
- **3D by phone** (`js/core/device.js`): the first level comes from the graphics chip, memory and cores; on slow frames it only gets lighter, for 30 days. Low battery: about half the pictures per second.

## On the road (v2.16.0)

CUMIE Darat features for during a trip. Screens in `darat/js/road.js`, calculations in `darat/js/core/`, all without an account or key at a new service:

- **Search along the route** (`along.js`): fuel, rest areas, tyre repair, mosques and food near the road ahead (Overpass, Photon as fallback), with the extra minutes from a Valhalla time matrix. A tap makes it a stop (3 at most).
- **Share this trip** (`share.js`, page `darat/ikuti.html`): a link with position and arrival time. Encrypted on the Nostr relays, key only in the link, ends on arrival, on Selesai, or after 12 hours. Positions are sent only while CUMIE is open on the screen.
- **Emergency** (`sos.js`): 112 plus 110/119/113/115 in Indonesia, own contacts by WhatsApp or SMS, nearest hospital, police and workshop.
- **Limit of the road** (`limits.js`): OpenStreetMap `maxspeed` through Valhalla `trace_attributes`; nothing is shown on roads without data.
- **Rain ahead** (`rain.js`): MET Norway forecast, a point every 15 km at the time of passing. A forecast, not a radar.
- **Trip summary** (`summary.js`): distance, time and a picture to share, without the first and last 300 m.

## Road data from users (v2.15.0)

Trips shared with a "Ya" become road data for everyone: `tools/roads` (GitHub Actions) compares them with OpenStreetMap and
publishes stretches driven by enough different phones to Firestore `roads/all`; CUMIE Darat offers them as an extra route.
Setup, limits and owner switches: [tools/roads/README.md](tools/roads/README.md). Tests: `node tools/roads/test.js`.

## 3D graphics (v2.14.0)

Captain CUMIE in 3D, drawn with WebGL 2 (`js/scene3d.js`, built from `tools/scene3d`, see its README). One switch for all of it: Settings → Appearance → 3D graphics (Auto, On, Off); CUMIE Darat has the same switch in its own settings.

- **Home, CUMIE Laut, Ibadah, Chat, tool pages, Settings, welcome page:** `js/hero3d.js` keeps one scene and moves it to the open screen. It loads after the page and pauses when hidden or untouched (20 to 90 seconds). The Qibla page and the chat window stay plain so the compass and messages are easy to read.
- **CUMIE Laut, live navigation:** a view over the bow with the real heading, speed, sun and the next four waypoints as buoys (`seaView` in `js/modules/livenav.js`). Distances are squeezed: it is an illustration, not a chart. After 3 minutes without a touch it only redraws on a GPS fix.
- **CUMIE Darat, navigation:** the vehicle of the profile (car, truck, motorcycle, bicycle, on foot) on the MapLibre map with sky, shadow and a 3D destination pin (`g3*` in `darat/js/app.js`).

Slow phones step down to a lighter picture, then to a still one; without WebGL 2 or with data saver the pages look as before.

## Privacy, terms and licences (v1.12)

- `privacy.html` (Kebijakan Privasi, written against UU PDP No. 27/2022) and `terms.html` (Syarat Penggunaan) are plain public pages, so they can be linked from the Google OAuth consent screen. The app shows the same text from those files (`js/modules/legal.js`, tools `privacy`, `terms`, `licenses` under Settings). Both are in Bahasa Indonesia.
- Onboarding requires a consent tick (age 18+ or parental consent, policy, terms, storage in Firebase outside Indonesia) before Google or email sign-up. It is saved in the profile as `consent: { v, at, age18 }`. When `MEIKO.legal.VERSION` changes, signed-in users must agree again.
- Settings → Account → **Delete account** re-authenticates (password or Google), deletes the Firebase user (`deleteUser`), and wipes local storage, the Fleet file store and saved map tiles. The Firebase bundle now also exports `deleteUser`, `reauthenticateWithCredential`, `reauthenticateWithPopup` and `EmailAuthProvider`.
- Not legal advice. Owner actions still open: PSE registration (Komdigi/OSS) if required, a contact email in the policy, the policy URL in the Google OAuth consent screen. Since v1.16 the satellite layer is EOxCloudless 2016 (CC BY 4.0) and the sea distances are computed by CUMIE, so no third-party map or distance licence is outstanding; the source of the port positions is still to be settled.

## Accuracy & data status

- **Port coordinates: sample / unverified.** Approximate harbour positions; each record has `verified: false`. Verify against official charts / port authority data, then set `verified: true` and `source`.
- **Kemenag RI parameters: unverified.** Maghrib = sunset + 2 min ihtiyat (commonly cited). Not yet checked against an official Kemenag publication.
- Kaaba: 21.4225° N, 39.8262° E (approximate, as specified).
- Solar: NOAA/Meeus equations, solved iteratively. Sunrise/sunset ±1 min (lat < 72°); merpass within seconds. Use the Nautical Almanac for celestial navigation.
- Distances are straight-line geographic distances, **not** navigable routes.

CUMIE is a calculation aid. It does not replace official nautical charts, approved navigation systems,
official nautical publications or professional navigational judgement.

## Structure

```
index.html  manifest.json  service-worker.js
css/style.css
assets/icons/            SVG logo + PNG app icons
js/core/                 pure, tested maths (geo, coords, units, navcalc, solar, prayer, qibla, calc, nmea)
js/data/ports-data.js    port database (easy to extend)
js/i18n.js storage.js settings.js features.js ui.js gps.js app.js
js/modules/              one file per feature area (UI only)
tests/run-tests.js       node tests for the core modules
```

## Ready for later

- `features.js`: every tool has a `tier`; `entitlements.canUse()` is the single hook for a future Pro version.
- `i18n.js`: English + Indonesian category labels; add strings and a language selector to localise.
- `storage.js`: namespaced, versioned keys and a change listener for future cloud sync.
- Core maths is DOM-free and runs in Node, so it can be reused for PDF export or a server.

When you change any file, bump `CACHE_VERSION` in `service-worker.js` so installed copies update.

## Logo

The CUMIE logo (squid captain) was designed by the app owner with an AI image tool and is owned by them. It is not covered by the code licence; do not reuse it in other apps.

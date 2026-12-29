/*
 * CUMIE 3D home scene: Captain CUMIE in his boat. Loaded on demand by js/hero3d.js.
 * window.CumieScene.create({ hour, still, strict, onSlow }) -> { canvas, mount, play, pause, setHour, frame, info }
 *
 * Skeletal animation  squid.js        Texture / normal mapping  textures.js + world.js (boat, sand, sea)
 * Sky dome            createSky       Planar reflection         createSea
 * Alpha cutout        palm leaves     Light baking              bake.mjs -> island ground
 * Camera projection   createMountains Sprite animation          gulls, splashes
 * Shadow mapping      the sun light   Parallax                  camera + cloud layers
 * Post processing     lens.js: depth of field, contact shading, mist, glow, light shafts, colours of the hour
 * Effects             effects.js: flag, burst, ring, rain, fish, lighthouse beam
 */
import * as THREE from 'three';
import { createSquid } from './squid.js';
import { createSky, createSea, createBoat, createIsland, createMountains, createClouds, createCourse, spriteSheet } from './world.js';
import { createLens } from './lens.js';
import { createBurst, createRain, createFish } from './effects.js';
import { createDrive } from './drive.js';
import { createVehicle } from './vehicles.js';
import { sunAt } from './sun.js';
import { ISLAND } from './island.js';
import { gullSheet, GULL_FRAMES, splashSheet, SPLASH_FRAMES } from './textures.js';

const C = h => new THREE.Color(h), V = (x, y, z) => new THREE.Vector3(x, y, z);
/** Colours by height of the sun: night, sunrise/sunset, warm low sun, day. */
const MOODS = [
  { at: -0.22, zenith: C('#050d24'), horizon: C('#1b3a66'), glow: C('#9db8e8'), sun: C('#9fbdf5'), key: 1.1, sky: C('#5b7fc0'), fill: 0.75, deep: C('#06203c'), shallow: C('#0f4a63'), light: 0.42, night: 1, gain: C('#e9f0ff'), sat: 1.06, mist: 0.34, rays: 0 },
  { at: 0.02, zenith: C('#2b4a86'), horizon: C('#ff9d62'), glow: C('#ffb45e'), sun: C('#ffb070'), key: 2.6, sky: C('#f0b59a'), fill: 1.0, deep: C('#123c62'), shallow: C('#2c8a8e'), light: 0.8, night: 0.12, gain: C('#fff4ea'), sat: 1.12, mist: 0.6, rays: 0.5 },
  { at: 0.2, zenith: C('#2f79c6'), horizon: C('#ffd8a6'), glow: C('#ffd894'), sun: C('#ffd9a6'), key: 3, sky: C('#dcd6d8'), fill: 1.2, deep: C('#0f4f84'), shallow: C('#2ea5ad'), light: 0.98, night: 0, gain: C('#fffaf2'), sat: 1.1, mist: 0.42, rays: 0.34 },
  { at: 0.45, zenith: C('#1467c8'), horizon: C('#a9d8f2'), glow: C('#fff0c4'), sun: C('#fff1d6'), key: 3.2, sky: C('#bfe0ff'), fill: 1.35, deep: C('#0c5a96'), shallow: C('#2fb7bd'), light: 1.05, night: 0, gain: C('#ffffff'), sat: 1.08, mist: 0.16, rays: 0.12 }
];
/**
 * Where the camera stands on each screen. x / y: place of the boat in the picture (-1..1), dist: distance.
 * home and nav have their own camera in pose().
 */
const VIEWS = {
  home: { pose: 'sail' }, nav: { pose: 'sail' },
  welcome: { pose: 'sail', x: 0, y: -0.12, dist: 7.6, up: 1.5 },
  laut: { pose: 'sail', x: 0.5, y: 0.34, dist: 13, up: 1.9 },
  tool: { pose: 'sail', x: 0.62, y: -0.05, dist: 8.6, up: 1.5 },
  pray: { pose: 'pray', x: 0.6, y: -0.05, dist: 8, up: 1.4, calm: true },
  chat: { pose: 'phone', x: 0.6, y: -0.05, dist: 7.6, up: 1.5 }
};
const TIERS = [ // what a slower phone gives up, step by step
  { dpr: 2, mirror: 1, blur: 1, shadow: 1024, gap: 30, glow: 1, ao: 1, rain: 1 }, { dpr: 1.5, mirror: 2, blur: 1, shadow: 1024, gap: 30, glow: 1, ao: 0, rain: 0.7 }, { dpr: 1.25, mirror: 2, blur: 0, shadow: 512, gap: 30, glow: 1, ao: 0, rain: 0.5 }, { dpr: 1, mirror: 3, blur: 0, shadow: 512, gap: 40, glow: 0, ao: 0, rain: 0.35 }
];

function create(opt = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: !!opt.strict });
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1.6, 0.5, 90);

  const u = { uTime: { value: 0 }, uZenith: { value: C(0) }, uHorizon: { value: C(0) }, uGlow: { value: C(0) }, uSunDir: { value: V(0, 0, -1) }, uMoonDir: { value: V(-0.17, 0.17, -1).normalize() }, uNight: { value: 0 }, uDeep: { value: C(0) }, uShallow: { value: C(0) }, uLight: { value: 1 }, uIsland: { value: V(ISLAND.x, ISLAND.z, ISLAND.r * 0.93) }, uHull: { value: V(0.35, 0, 0.42) }, uWorld: { value: V(0, 0, 0) }, uWake: { value: 0 }, uRain: { value: 0 }, uRing: { value: new THREE.Vector4(0, 0, 0, 0) } };
  const sky = createSky(u), sea = createSea(u, 512), boat = createBoat(), island = createIsland(() => { if (!playing && host) frame(clock); }), mountains = createMountains(u), clouds = createClouds();
  scene.add(sky, sea, boat.group, island.group, mountains, clouds);
  boat.group.position.set(0.35, 0.06, 0);
  const crew = {}; let squid = null, course = null, view = 'home', V0 = VIEWS.home;
  const sail = { hdg: 0, show: 0, kn: 0, points: [], labels: [] }; // live navigation
  function captain(pose) {
    if (!crew[pose]) { const q = crew[pose] = createSquid(pose); q.group.position.set(0, 0.02, 0); q.group.scale.setScalar(0.98); boat.group.add(q.group); }
    for (const k in crew) crew[k].group.visible = k === pose;
    return crew[pose];
  }
  function setView(name) {
    view = VIEWS[name] ? name : 'home'; V0 = VIEWS[view]; squid = captain(V0.pose);
    const nav = view === 'nav'; if (nav && !course) { course = createCourse(); scene.add(course.group); }
    if (course) course.group.visible = nav;
    island.group.visible = mountains.visible = !nav; u.uIsland.value.x = nav ? 900 : ISLAND.x;
    squid.group.rotation.y = nav ? -0.62 : 0.3;
    boat.group.position.x = nav ? 0 : 0.35; u.uHull.value.set(boat.group.position.x, 0, nav ? -Math.PI / 2 : 0.42);
    u.uWorld.value.set(0, 0, 0); u.uWake.value = 0; camera.layers.enable(1);
    resize();
  }

  const fish = createFish(), burst = createBurst(), rain = createRain(420, [9, 6, 7]); fish.mesh.position.set(-0.6, 0, -2.6); scene.add(fish.mesh, burst.points, rain.mesh);
  burst.points.layers.set(1); rain.mesh.layers.set(1); rain.mesh.renderOrder = 5; burst.points.renderOrder = 6; burst.points.scale.setScalar(0.55); // layer 1: not in the mirror
  let mood = 0, ringAge = 9, ringBig = 0, hop = 9, intro = 0; const wet = { k: 0, to: 0, wind: 0 };
  const sheet = gullSheet(), gulls = [[0.2, 0.9, -4, 0.8], [2.1, 1.5, -7, 0.85], [4, 0.9, -10, 0.95]].map(([p, r, z, s]) => { const g = spriteSheet(sheet, GULL_FRAMES, s, s); g.userData.p = p; g.userData.r = r; g.userData.z = z; scene.add(g); return g; });
  const drops = splashSheet(), splashes = [[2.0, 0.62], [1.5, 1.02]].map(([x, z], i) => { const s = spriteSheet(drops, SPLASH_FRAMES, 0.75, 0.75); s.position.set(x, 0.24, z); s.userData.p = i * 0.47; scene.add(s); return s; });

  // the sun casts real shadows (shadow map) on the boat, the captain and the island
  const sun = new THREE.DirectionalLight('#fff', 3); sun.castShadow = true; sun.position.set(-3.2, 5.2, 7); sun.target.position.set(1.2, 0, -1.6); scene.add(sun, sun.target);
  sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 4, bottom: -4, near: 1, far: 18 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3;
  const fill = new THREE.HemisphereLight('#fff', '#2a4a55', 1), rim = new THREE.DirectionalLight('#9fd0ff', 1.1); rim.position.set(3, 3, -5); scene.add(fill, rim);

  const post = createLens(camera), aim = { x: 0, y: 0 }, cam = { x: 0, y: 0 };
  let onFrame = null, tier = opt.tier || 0, host = null, playing = false, raf = 0, last = 0, clock = 0, frames = 0, slow = 0, saver = false, w = 1, h = 1, wide = 0;

  function setHour(hr) {
    const e = Math.sin((hr - 6) / 12 * Math.PI) * 0.95; // height of the sun: 0 at 06:00 and 18:00
    u.uSunDir.value.set(hr < 12 ? 0.3 : -0.2, Math.max(-0.2, e * 0.95 + 0.07), -0.9).normalize(); setMood(e);
  }
  /** The real sun, seen from the boat: it stands left or right of the bow as it does outside. */
  function setSun(s) { const a = s.az - sail.show * Math.PI / 180; u.uSunDir.value.set(Math.sin(a) * Math.cos(s.alt), Math.sin(s.alt), -Math.cos(a) * Math.cos(s.alt)); }
  function setMood(e) {
    mood = e; const R = wet.k;
    let i = 0; while (i < MOODS.length - 2 && e >= MOODS[i + 1].at) i++;
    const a = MOODS[i], b = MOODS[i + 1], k = THREE.MathUtils.smoothstep(e, a.at, b.at), mix = n => a[n] + (b[n] - a[n]) * k, col = (t, n) => t.copy(a[n]).lerp(b[n], k);
    col(u.uZenith.value, 'zenith'); col(u.uHorizon.value, 'horizon'); col(u.uGlow.value, 'glow'); col(u.uDeep.value, 'deep'); col(u.uShallow.value, 'shallow');
    u.uLight.value = mix('light'); u.uNight.value = mix('night');
    const U = post.mat.uniforms, dim = 1 - 0.45 * R, cover = C('#8fa0ad').multiplyScalar(1 - 0.82 * mix('night')); // rain: grey, darker, softer, no sun
    col(U.uGain.value, 'gain'); U.uSat.value = mix('sat') * (1 - 0.22 * R); U.uMist.value = Math.max(mix('mist'), 0.55 * R) * (view === 'nav' ? 0.4 : 1); post.rays = mix('rays') * (1 - R); U.uRayC.value.copy(u.uGlow.value);
    u.uRain.value = R; u.uZenith.value.lerp(cover, R * 0.6); u.uHorizon.value.lerp(cover, R * 0.75); u.uGlow.value.multiplyScalar(1 - 0.7 * R); u.uDeep.value.lerp(cover, R * 0.25); u.uShallow.value.lerp(cover, R * 0.35); u.uLight.value *= 1 - 0.12 * R;
    U.uMistC.value.copy(u.uHorizon.value).lerp(C('#ffffff'), 0.12 * (1 - u.uNight.value)); if (U.uMist.value < 0.02) U.uMist.value = 0;
    col(sun.color, 'sun'); sun.intensity = mix('key') * (1 - 0.6 * R); col(fill.color, 'sky'); fill.intensity = mix('fill') * (1 + 0.1 * R); rim.intensity = (0.6 + 0.6 * mix('light')) * dim;
    const n = u.uNight.value; island.ground.material.lightMapIntensity = n * 6; const lit = Math.max(n, R * 0.6); island.beacon.emissiveIntensity = lit * 2.2; boat.glow.emissiveIntensity = lit * 2.4; boat.lamp.intensity = lit * 6; island.beam.set(Math.max(n * 0.9, R * 0.35)); // lamps glow at night and in the rain
    rain.set(R * TIERS[tier].rain, 0.06 + Math.min(0.3, wet.wind * 0.02), n);
    clouds.children.forEach(c => { c.material.color.copy(u.uHorizon.value).lerp(C('#ffffff'), 0.65 * (1 - n) * (1 - R * 0.8)).multiplyScalar((1 - n * 0.35) * (1 - R * 0.2)); c.material.opacity = 0.9 - n * 0.5; });
    gulls.forEach(g => { g.visible = n < 0.6 && R < 0.3; g.material.color.setScalar(0.55 + 0.45 * u.uLight.value); });
    splashes.forEach(s => s.material.color.setScalar(Math.min(1, 0.3 + u.uLight.value * 0.7)));
  }
  function resize() {
    if (!host) return;
    w = Math.max(1, host.clientWidth); h = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, TIERS[tier].dpr)); renderer.setSize(w, h, false);
    if (sun.shadow.mapSize.x !== TIERS[tier].shadow) { sun.shadow.mapSize.setScalar(TIERS[tier].shadow); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    const p = renderer.getDrawingBufferSize(new THREE.Vector2()); post.setSize(p.x, p.y); post.fx.glow = !!TIERS[tier].glow; post.fx.ao = !!TIERS[tier].ao; burst.size(p.y * 0.034);
    post.mat.uniforms.uMax.value = TIERS[tier].blur && view !== 'nav' ? Math.min(p.y, 700) * 0.0135 : 0;
    rain.set(wet.k * TIERS[tier].rain, 0.06 + Math.min(0.3, wet.wind * 0.02), u.uNight.value);
    camera.aspect = w / h; wide = Math.min(1, Math.max(0, (camera.aspect - 1.5) / 2)); camera.updateProjectionMatrix();
  }
  function pose(t, dt) {
    u.uTime.value = t;
    const nav = view === 'nav', roll = Math.sin(t * 0.9) * 0.035;
    boat.group.position.y = 0.06 + Math.sin(t * 1.15) * 0.035; boat.group.rotation.set(nav ? roll : Math.sin(t * 0.8 + 1) * 0.03, nav ? Math.PI / 2 : -0.42, nav ? Math.sin(t * 0.8 + 1) * 0.03 : roll);
    if (wet.k !== wet.to) { wet.k += Math.sign(wet.to - wet.k) * Math.min(Math.abs(wet.to - wet.k), dt * 0.35); setMood(mood); } // the rain comes and goes softly
    // hop: down (gets ready), up (stretched), down (squashed), still. The water answers with a ring.
    if (hop < 9) { hop += dt; const H = hop, a = H < 0.16 ? -Math.sin(H / 0.16 * Math.PI) * 0.09 : H < 0.62 ? Math.sin((H - 0.16) / 0.46 * Math.PI) * 0.12 : -Math.sin(Math.min(1, (H - 0.62) / 0.7) * Math.PI * 3) * Math.exp(-(H - 0.62) * 5) * 0.08; squid.group.scale.set(0.98 * (1 - a * 0.55), 0.98 * (1 + a), 0.98 * (1 - a * 0.55)); boat.group.position.y += H < 0.62 ? a * 0.25 : a * 0.6; if (H > 1.4) { hop = 9; squid.group.scale.setScalar(0.98); } }
    if (ringAge < 9) { ringAge += dt; const k = ringAge / 1.9; u.uRing.value.z = 0.9 + ringBig * (1 - (1 - Math.min(1, k)) ** 2); u.uRing.value.w = Math.max(0, 1 - k) * 0.9; if (k >= 1) { ringAge = 9; u.uRing.value.w = 0; } }
    burst.update(dt); rain.update(t); island.beam.update(t); fish.mesh.visible = !nav && !V0.calm; if (fish.mesh.visible) fish.update(t);
    boat.flag.update(t, nav ? Math.min(1, 0.25 + sail.kn / 25 + wet.wind / 20) : 0.35 + wet.wind / 20);
    if (intro > 0) intro = Math.max(0, intro - dt / 2.4); const near = intro * intro * (3 - 2 * intro); // camera eases back when the page opens
    boat.wheel.rotation.z = Math.sin(t * 0.7) * 0.5;
    squid.update(t, dt, aim);
    island.crowns.forEach((c, i) => c.rotation.set(Math.sin(t * 1.1 + i) * 0.04, 0, Math.sin(t * 0.9 + i * 2) * 0.05));
    clouds.children.forEach(c => { c.position.x = (c.userData.x + t * c.userData.v + 20) % 40 - 20; });
    gulls.forEach(g => { const k = t * 0.16 + g.userData.p; g.position.set(Math.sin(k) * (3 + g.userData.r * 1.4) + 0.6, 2.5 + g.userData.r * 0.5 + Math.sin(k * 2.3) * 0.25, g.userData.z); g.userData.show(Math.sin(k * 3) > 0.75 ? 2 : t * 9 + g.userData.p * 3); });
    splashes.forEach(s => { const k = (t * 0.55 + s.userData.p) % 1; s.visible = k < 0.6 && !nav && !V0.calm; s.userData.show(Math.min(SPLASH_FRAMES - 1, k / 0.6 * SPLASH_FRAMES)); });
    // parallax: the camera slides with the finger, the tilt of the phone and the page scroll
    cam.x += (aim.x - cam.x) * Math.min(1, dt * 3); cam.y += (aim.y - cam.y) * Math.min(1, dt * 3);
    if (nav) {
      const turn = ((sail.hdg - sail.show + 540) % 360) - 180; sail.show = (sail.show + turn * Math.min(1, dt * 1.5) + 360) % 360;
      const h = sail.show * Math.PI / 180, W = u.uWorld.value, v = Math.min(30, sail.kn) * 0.12 * dt;
      W.set(W.x + Math.sin(h) * v, W.y - Math.cos(h) * v, h); u.uWake.value = Math.min(1, sail.kn / 8);
      course.group.rotation.y = h; course.set(sail.points, t); course.animate(t);
      if (sail.sun) setSun(sail.sun);
      camera.position.set(3.4 + cam.x * 1.4, 4.0 - cam.y * 0.8, 7.2); camera.lookAt(0.55, 0.95, -2.2);
      post.mat.uniforms.uFocus.value = 8; rain.mesh.position.set(1.4, 2.2, 0.6); camera.updateMatrixWorld();
      sail.labels = course.buoys.map((b, i) => { if (!b.visible) return null; const p = b.getWorldPosition(V(0, 0, 0)); p.y += 1.75 * b.scale.x; p.project(camera); return p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05 ? { i, x: (p.x + 1) / 2, y: (1 - p.y) / 2 } : null; }).filter(Boolean);
      return;
    }
    if (view !== 'home') {
      const hh = Math.tan(camera.fov * Math.PI / 360) * V0.dist, lx = 0.35 - V0.x * hh * camera.aspect, ly = 1.05 - V0.y * hh;
      camera.position.set(lx + cam.x * 0.6 + Math.sin(t * 0.25) * 0.1, Math.max(0.5, V0.up - cam.y * 0.3 - near * 0.35), V0.dist * (1 - near * 0.2)); camera.lookAt(lx, ly, 0);
      post.mat.uniforms.uFocus.value = V0.dist; rain.mesh.position.set(lx, 1.4, V0.dist - 6.2); camera.updateMatrixWorld(); return;
    }
    camera.position.set(-0.35 + cam.x * 0.75 + Math.sin(t * 0.25) * 0.1, 1.5 - cam.y * 0.4 - near * 0.5, (7.5 - wide * 1.3) * (1 - near * 0.24));
    camera.lookAt(-0.3 - wide * 1.35, 1.06 + wide * 0.05, 0);
    post.mat.uniforms.uFocus.value = camera.position.distanceTo(V(0.35, 0.9, 0.3)); rain.mesh.position.set(-0.3, 1.6, 1); camera.updateMatrixWorld();
  }
  sea.getReflectionCamera(camera).layers.set(0); // compass letters, rain, sparks and the light beam are not mirrored
  const mirror = sea.onBeforeRender;
  sea.onBeforeRender = function (...a) { if (frames % TIERS[tier].mirror === 0) mirror.apply(sea, a); };
  function frame(t, dt = 0) {
    pose(t, dt);
    renderer.setRenderTarget(post.rt); renderer.render(scene, camera);
    post.draw(renderer, { time: t, sunDir: u.uSunDir.value, rays: post.rays, ao: 0.6, glow: 0.55 });
    frames++;
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const gap = now - last, want = saver ? 62 : TIERS[tier].gap; if (gap < want) return; // about 30 pictures a second is enough and saves battery (15 when the battery is low)
    last = now; const dt = Math.min(0.1, gap / 1000); clock += dt;
    if (gap < 500) slow = slow * 0.95 + (gap > want + 22 ? 0.05 : 0);
    if (slow > 0.6) { slow = 0; if (tier < TIERS.length - 1) { tier++; resize(); if (opt.onSlow) opt.onSlow(tier); } else { pause(); if (opt.onSlow) opt.onSlow(-1); return; } }
    frame(clock, dt); if (onFrame) onFrame();
  }
  /** Something was reached: ring on the water, sparks, a hop and a wave. Used for waypoints and the destination. */
  function cheer(big = 1) { ringAge = 0; ringBig = 2.2 + big; u.uRing.value.set(boat.group.position.x, 0, 0.9, 0.9); burst.points.position.set(boat.group.position.x, 1.5, -0.3); burst.fire(); hop = 0; squid.greet(); }
  function play() { if (playing || !host) return; playing = true; last = performance.now(); raf = requestAnimationFrame(loop); }
  function pause() { playing = false; cancelAnimationFrame(raf); }

  setHour(opt.hour == null ? 12 : opt.hour); setView(opt.view || 'home');
  const ray = new THREE.Raycaster();
  return {
    canvas, setSaver(on) { saver = !!on; }, setHour, setView, play, pause, resize,
    ready: () => renderer.compileAsync ? renderer.compileAsync(scene, camera).catch(() => {}) : Promise.resolve(),
    mount(el) { host = el; el.appendChild(canvas); resize(); frame(clock); },
    unmount() { pause(); host = null; canvas.remove(); },
    dispose() { pause(); post.dispose(); renderer.dispose(); renderer.forceContextLoss(); },
    redraw(dt = 0) { if (host) { frame(clock, dt); if (onFrame) onFrame(); } },
    frame, pose, aim(x, y) { aim.x = Math.max(-1, Math.min(1, x)); aim.y = Math.max(-1, Math.min(1, y)); },
    /** Live navigation: { hdg, kn, points: [{ brg, nm }], at: { lat, lon } }; labels() = screen places of the buoys. */
    setSail(p) { const first = !sail.set; Object.assign(sail, p, { set: true }); if (first) sail.show = sail.hdg; if (p.at) sail.sun = p.sun = sunAt(Date.now(), p.at.lat, p.at.lon); if (p.sun) { setSun(p.sun); setMood(Math.sin(p.sun.alt)); } },
    cheer,
    /** Weather outside: { k (0..1 strength of the rain), wind (m/s) }. now: without the soft change (still picture). */
    setRain(k, wind = 0, now = false) { wet.to = Math.max(0, Math.min(1, k || 0)); wet.wind = wind || 0; if (now || !playing) { wet.k = wet.to; setMood(mood); } },
    /** The camera eases back once when the page opens; call before mount. */
    intro() { intro = 1; },
    labels: () => sail.labels, onFrame(f) { onFrame = f; }, heading: () => sail.show,
    /** Tap: the captain waves when he is hit. */
    tap(x, y) { ray.setFromCamera(new THREE.Vector2(x, y), camera); if (ray.ray.distanceSqToPoint(V(0.35, 1.05, 0)) < 1.1) { if (hop >= 9 && !V0.calm) { hop = 0; ringAge = 0; ringBig = 1.3; u.uRing.value.set(boat.group.position.x, 0, 0.9, 0.9); } squid.greet(); return true; } return false; },
    info: () => ({ tier, rain: wet.k, ring: u.uRing.value.w, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, view, bones: squid.bones, lost: renderer.getContext().isContextLost() })
  };
}
window.CumieScene = { create, drive: createDrive, vehicle: createVehicle, sunAt };

/*
 * CUMIE 3D home scene: Captain CUMIE in his boat. Loaded on demand by js/hero3d.js.
 * window.CumieScene.create({ hour, still, strict, onSlow }) -> { canvas, mount, play, pause, setHour, frame, info }
 *
 * Skeletal animation  squid.js        Texture / normal mapping  textures.js + world.js (boat, sand, sea)
 * Sky dome            createSky       Planar reflection         createSea
 * Alpha cutout        palm leaves     Light baking              bake.mjs -> island ground
 * Camera projection   createMountains Sprite animation          gulls, splashes
 * Shadow mapping      the sun light   Parallax                  camera + cloud layers
 * Depth of field      lens() below
 */
import * as THREE from 'three';
import { createSquid } from './squid.js';
import { createSky, createSea, createBoat, createIsland, createMountains, createClouds, spriteSheet } from './world.js';
import { gullSheet, GULL_FRAMES, splashSheet, SPLASH_FRAMES } from './textures.js';

const C = h => new THREE.Color(h), V = (x, y, z) => new THREE.Vector3(x, y, z);
/** Colours by height of the sun: night, sunrise/sunset, warm low sun, day. */
const MOODS = [
  { at: -0.22, zenith: C('#050d24'), horizon: C('#1b3a66'), glow: C('#9db8e8'), sun: C('#9fbdf5'), key: 1.1, sky: C('#5b7fc0'), fill: 0.75, deep: C('#06203c'), shallow: C('#0f4a63'), light: 0.42, night: 1 },
  { at: 0.02, zenith: C('#2b4a86'), horizon: C('#ff9d62'), glow: C('#ffb45e'), sun: C('#ffb070'), key: 2.6, sky: C('#f0b59a'), fill: 1.0, deep: C('#123c62'), shallow: C('#2c8a8e'), light: 0.8, night: 0.12 },
  { at: 0.2, zenith: C('#2f79c6'), horizon: C('#ffd8a6'), glow: C('#ffd894'), sun: C('#ffd9a6'), key: 3, sky: C('#dcd6d8'), fill: 1.2, deep: C('#0f4f84'), shallow: C('#2ea5ad'), light: 0.98, night: 0 },
  { at: 0.45, zenith: C('#1467c8'), horizon: C('#a9d8f2'), glow: C('#fff0c4'), sun: C('#fff1d6'), key: 3.2, sky: C('#bfe0ff'), fill: 1.35, deep: C('#0c5a96'), shallow: C('#2fb7bd'), light: 1.05, night: 0 }
];
const TIERS = [ // what a slower phone gives up, step by step
  { dpr: 2, mirror: 1, blur: 1 }, { dpr: 1.5, mirror: 2, blur: 1 }, { dpr: 1.25, mirror: 2, blur: 0 }, { dpr: 1, mirror: 3, blur: 0 }
];

/** Depth of field: the finished picture is blurred by how far each pixel is from the focus distance. */
function lens(camera) {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture }, uPx: { value: new THREE.Vector2() }, uFocus: { value: 6 }, uMax: { value: 0 }, uNear: { value: camera.near }, uFar: { value: camera.far } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D tColor, tDepth; uniform vec2 uPx; uniform float uFocus, uMax, uNear, uFar; varying vec2 vUv;
      float dist(vec2 u){ float z = texture2D(tDepth, u).x * 2. - 1.; return 2. * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
      float coc(float d){ float k = abs(d - uFocus) - .9; return clamp(k / d * 1.5, 0., 1.) * uMax * step(d, 52.); }
      void main(){
        float d0 = dist(vUv), c0 = coc(d0); vec3 sum = texture2D(tColor, vUv).rgb; float w = 1.;
        if (uMax > 0.) for (int i = 1; i < 28; i++) {
          float r = sqrt(float(i) / 28.) * uMax, a = float(i) * 2.399963; vec2 u = vUv + vec2(cos(a), sin(a)) * r * uPx;
          float d = dist(u), c = coc(d); if (d > d0) c = min(c, c0 * 1.5); // a sharp thing in front keeps its edge
          float k = smoothstep(r - 1., r + 1., c); sum += min(texture2D(tColor, u).rgb, vec3(3.)) * k; w += k;
        }
        gl_FragColor = vec4(sum / w, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad);
  return { rt, mat, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
}

function create(opt = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: !!opt.strict });
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1.6, 0.5, 90);

  const u = { uTime: { value: 0 }, uZenith: { value: C(0) }, uHorizon: { value: C(0) }, uGlow: { value: C(0) }, uSunDir: { value: V(0, 0, -1) }, uMoonDir: { value: V(-0.17, 0.17, -1).normalize() }, uNight: { value: 0 }, uDeep: { value: C(0) }, uShallow: { value: C(0) }, uLight: { value: 1 } };
  const sky = createSky(u), sea = createSea(u, 512), boat = createBoat(), squid = createSquid(), island = createIsland(() => { if (!playing && host) frame(clock); }), mountains = createMountains(u), clouds = createClouds();
  scene.add(sky, sea, boat.group, island.group, mountains, clouds);
  boat.group.position.set(0.35, 0.06, 0); boat.group.rotation.y = -0.42;
  squid.group.position.set(0, 0.02, 0); squid.group.rotation.y = 0.42 - 0.12; squid.group.scale.setScalar(0.98); boat.group.add(squid.group);

  const sheet = gullSheet(), gulls = [[0.2, 0.9, -4, 0.8], [2.1, 1.5, -7, 0.85], [4, 0.9, -10, 0.95]].map(([p, r, z, s]) => { const g = spriteSheet(sheet, GULL_FRAMES, s, s); g.userData.p = p; g.userData.r = r; g.userData.z = z; scene.add(g); return g; });
  const wet = splashSheet(), splashes = [[2.0, 0.62], [1.5, 1.02]].map(([x, z], i) => { const s = spriteSheet(wet, SPLASH_FRAMES, 0.75, 0.75); s.position.set(x, 0.24, z); s.userData.p = i * 0.47; scene.add(s); return s; });

  // the sun casts real shadows (shadow map) on the boat, the captain and the island
  const sun = new THREE.DirectionalLight('#fff', 3); sun.castShadow = true; sun.position.set(-3.2, 5.2, 7); sun.target.position.set(1.2, 0, -1.6); scene.add(sun, sun.target);
  sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 4, bottom: -4, near: 1, far: 18 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3;
  const fill = new THREE.HemisphereLight('#fff', '#2a4a55', 1), rim = new THREE.DirectionalLight('#9fd0ff', 1.1); rim.position.set(3, 3, -5); scene.add(fill, rim);

  const post = lens(camera), aim = { x: 0, y: 0 }, cam = { x: 0, y: 0 };
  let tier = opt.tier || 0, host = null, playing = false, raf = 0, last = 0, clock = 0, frames = 0, slow = 0, w = 1, h = 1, wide = 0;

  function setHour(hr) {
    const e = Math.sin((hr - 6) / 12 * Math.PI) * 0.95; // height of the sun: 0 at 06:00 and 18:00
    let i = 0; while (i < MOODS.length - 2 && e >= MOODS[i + 1].at) i++;
    const a = MOODS[i], b = MOODS[i + 1], k = THREE.MathUtils.smoothstep(e, a.at, b.at), mix = n => a[n] + (b[n] - a[n]) * k, col = (t, n) => t.copy(a[n]).lerp(b[n], k);
    col(u.uZenith.value, 'zenith'); col(u.uHorizon.value, 'horizon'); col(u.uGlow.value, 'glow'); col(u.uDeep.value, 'deep'); col(u.uShallow.value, 'shallow');
    u.uLight.value = mix('light'); u.uNight.value = mix('night');
    u.uSunDir.value.set(hr < 12 ? 0.3 : -0.2, Math.max(-0.2, e * 0.95 + 0.07), -0.9).normalize();
    col(sun.color, 'sun'); sun.intensity = mix('key'); col(fill.color, 'sky'); fill.intensity = mix('fill'); rim.intensity = 0.6 + 0.6 * mix('light');
    const n = u.uNight.value; island.ground.material.lightMapIntensity = n * 6; island.beacon.emissiveIntensity = n * 1.1; boat.glow.emissiveIntensity = n * 1.1; boat.lamp.intensity = n * 6;
    clouds.children.forEach(c => { c.material.color.copy(u.uHorizon.value).lerp(C('#ffffff'), 0.65 * (1 - n)).multiplyScalar(1 - n * 0.35); c.material.opacity = 0.9 - n * 0.5; });
    gulls.forEach(g => { g.visible = n < 0.6; g.material.color.setScalar(0.55 + 0.45 * u.uLight.value); });
    splashes.forEach(s => s.material.color.setScalar(Math.min(1, 0.3 + u.uLight.value * 0.7)));
  }
  function resize() {
    if (!host) return;
    w = Math.max(1, host.clientWidth); h = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, TIERS[tier].dpr)); renderer.setSize(w, h, false);
    const p = renderer.getDrawingBufferSize(new THREE.Vector2()); post.rt.setSize(p.x, p.y); post.mat.uniforms.uPx.value.set(1 / p.x, 1 / p.y);
    post.mat.uniforms.uMax.value = TIERS[tier].blur ? p.y * 0.0135 : 0;
    camera.aspect = w / h; wide = Math.min(1, Math.max(0, (camera.aspect - 1.5) / 2)); camera.updateProjectionMatrix();
  }
  function pose(t, dt) {
    u.uTime.value = t;
    const roll = Math.sin(t * 0.9) * 0.035;
    boat.group.position.y = 0.06 + Math.sin(t * 1.15) * 0.035; boat.group.rotation.set(Math.sin(t * 0.8 + 1) * 0.03, -0.42, roll);
    boat.wheel.rotation.z = Math.sin(t * 0.7) * 0.5;
    squid.update(t, dt, aim);
    island.crowns.forEach((c, i) => c.rotation.set(Math.sin(t * 1.1 + i) * 0.04, 0, Math.sin(t * 0.9 + i * 2) * 0.05));
    clouds.children.forEach(c => { c.position.x = (c.userData.x + t * c.userData.v + 20) % 40 - 20; });
    gulls.forEach(g => { const k = t * 0.16 + g.userData.p; g.position.set(Math.sin(k) * (3 + g.userData.r * 1.4) + 0.6, 2.5 + g.userData.r * 0.5 + Math.sin(k * 2.3) * 0.25, g.userData.z); g.userData.show(Math.sin(k * 3) > 0.75 ? 2 : t * 9 + g.userData.p * 3); });
    splashes.forEach(s => { const k = (t * 0.55 + s.userData.p) % 1; s.visible = k < 0.6; s.userData.show(Math.min(SPLASH_FRAMES - 1, k / 0.6 * SPLASH_FRAMES)); });
    // parallax: the camera slides with the finger, the tilt of the phone and the page scroll
    cam.x += (aim.x - cam.x) * Math.min(1, dt * 3); cam.y += (aim.y - cam.y) * Math.min(1, dt * 3);
    camera.position.set(-0.35 + cam.x * 0.75 + Math.sin(t * 0.25) * 0.1, 1.5 - cam.y * 0.4, 7.5 - wide * 1.3);
    camera.lookAt(-0.3 - wide * 1.35, 1.06 + wide * 0.05, 0);
    post.mat.uniforms.uFocus.value = camera.position.distanceTo(V(0.35, 0.9, 0.3));
  }
  const mirror = sea.onBeforeRender;
  sea.onBeforeRender = function (...a) { if (frames % TIERS[tier].mirror === 0) mirror.apply(sea, a); };
  function frame(t, dt = 0) {
    pose(t, dt);
    renderer.setRenderTarget(post.rt); renderer.render(scene, camera);
    renderer.setRenderTarget(null); renderer.render(post.scene, post.camera);
    frames++;
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const gap = now - last; if (gap < 30) return; // about 30 pictures a second is enough and saves battery
    last = now; const dt = Math.min(0.1, gap / 1000); clock += dt;
    if (gap < 500) slow = slow * 0.95 + (gap > 52 ? 0.05 : 0);
    if (slow > 0.6) { slow = 0; if (tier < TIERS.length - 1) { tier++; resize(); if (opt.onSlow) opt.onSlow(tier); } else { pause(); if (opt.onSlow) opt.onSlow(-1); return; } }
    frame(clock, dt);
  }
  function play() { if (playing || !host) return; playing = true; last = performance.now(); raf = requestAnimationFrame(loop); }
  function pause() { playing = false; cancelAnimationFrame(raf); }

  setHour(opt.hour == null ? 12 : opt.hour);
  const ray = new THREE.Raycaster();
  return {
    canvas, setHour, play, pause, resize,
    ready: () => renderer.compileAsync ? renderer.compileAsync(scene, camera).catch(() => {}) : Promise.resolve(),
    mount(el) { host = el; el.appendChild(canvas); resize(); frame(clock); },
    unmount() { pause(); host = null; canvas.remove(); },
    dispose() { pause(); post.rt.dispose(); renderer.dispose(); renderer.forceContextLoss(); },
    redraw() { if (host) frame(clock); },
    frame, pose, aim(x, y) { aim.x = Math.max(-1, Math.min(1, x)); aim.y = Math.max(-1, Math.min(1, y)); },
    /** Tap: the captain waves when he is hit. */
    tap(x, y) { ray.setFromCamera(new THREE.Vector2(x, y), camera); if (ray.ray.distanceSqToPoint(V(0.35, 1.05, 0)) < 1.1) { squid.greet(); return true; } return false; },
    info: () => ({ tier, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, bones: squid.bones, lost: renderer.getContext().isContextLost() })
  };
}
window.CumieScene = { create };

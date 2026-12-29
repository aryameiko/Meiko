/*
 * CUMIE Darat: a MapLibre custom layer that draws Captain CUMIE's vehicle and the destination pin in 3D on
 * the map, with their own shadow (shadow map). Sizes are in screen pixels so they stay readable at every zoom.
 * Effects (2.18.0) stay beside and behind the vehicle or in the sky, never on the road ahead: wind lines from 45 km/h, dust
 * or spray, light trails of the tail lamps at night, weight in curves, when braking and when setting off, rain.
 * drive.set({ lng, lat, hdg, speed, kind }) for the vehicle, drive.dest(lng, lat | null) for the pin.
 */
import * as THREE from 'three';
import { createVehicle, createPin, vehicleLights } from './vehicles.js';
import { beam } from './textures.js';
import { createBurst, createRing, createWind, createDust, createRain } from './effects.js';
import { sunAt } from './sun.js';

const TIERS = [{ shadow: 512, wait: 40, fx: 1, rain: 1 }, { shadow: 256, wait: 50, fx: 1, rain: 0.6 }, { shadow: 0, wait: 66, fx: 0, rain: 0.35 }]; // lighter step by step on slower phones
const VEHICLE_PX = 92, PIN_PX = 58;

export function createDrive(map, opt = {}) {
  let tier = Math.min(TIERS.length - 1, Math.max(0, opt.tier || 0)), saver = false;
  let renderer = null, gl = null, on = false, timer = 0, last = 0, clock = 0, night = 0, slow = 0, prevDraw = 0, run = 0;
  const car = { lng: 0, lat: 0, hdg: null, show: 0, speed: 0, kind: '', has: false }, dest = { lng: 0, lat: 0, on: false };
  const kinds = {}, scene = new THREE.Scene(), camera = new THREE.Camera(), aim = { x: 0, y: 0 };
  const carBox = new THREE.Group(), pinBox = new THREE.Group(); scene.add(carBox, pinBox);
  pinBox.add(createPin());
  const sun = new THREE.DirectionalLight('#fff', 2.8), fill = new THREE.HemisphereLight('#fff', '#8a8f96', 1.7);
  sun.castShadow = true; sun.shadow.mapSize.set(512, 512); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 }); sun.shadow.normalBias = 0.03; sun.shadow.bias = -0.001; sun.shadow.radius = 4;
  scene.add(sun, sun.target, fill);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.38 })); floor.receiveShadow = true; floor.position.y = 0.01; scene.add(floor);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(1.5, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22, depthWrite: false })); blob.position.y = 0.01; scene.add(blob); // the cheap shadow of the lightest level
  function setTier(n) {
    tier = n; const s = TIERS[n].shadow; sun.castShadow = floor.visible = s > 0; blob.visible = !s;
    if (s && sun.shadow.mapSize.x !== s) { sun.shadow.mapSize.set(s, s); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  }
  setTier(tier);
  const light = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 4.6).rotateX(-Math.PI / 2).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: beam(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); light.position.set(0, 0.03, 3.7); carBox.add(light);

  const wind = createWind(), dust = createDust(), trail = lightTrails(), burst = createBurst(80, 20), ring = createRing(), rain = createRain(170, [1, 2.2, 1], 0.17, 0.006, true);
  carBox.add(wind.mesh, dust.points, trail.mesh); scene.add(burst.points, ring.mesh);
  const sky = new THREE.Scene(), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, -2, 2); sky.add(rain.mesh); rain.mesh.material.depthTest = false; let wet = 0, wetTo = 0, party = 0, was = 0, acc = 0, lean = 0, leanV = 0, hop = 9, stood = true, end = null;

  const merc = (lng, lat) => [(lng + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2];
  function vehicle() {
    const k = car.kind || 'car';
    if (!kinds[k]) { kinds[k] = createVehicle(k); carBox.add(kinds[k].group); kinds[k].squid.greet(); }
    for (const n in kinds) kinds[n].group.visible = n === k;
    return kinds[k];
  }
  function daylight() {
    const s = sunAt(opt.now ? opt.now() : Date.now(), car.lat, car.lng), up = Math.sin(s.alt);
    night = 1 - THREE.MathUtils.smoothstep(up, -0.12, 0.12);
    const h = Math.max(0.55, up), f = Math.sqrt(1 - h * h * 0.8); // low sun: keep the shadow under the vehicle
    sun.position.set(Math.sin(s.az) * f, h * 1.3, -Math.cos(s.az) * f).multiplyScalar(8);
    sun.color.set(night > 0.5 ? '#a9c0f0' : up < 0.35 ? '#ffd9ac' : '#ffffff'); sun.intensity = 2.8 - night * 1.5; fill.intensity = 1.7 - night * 0.2;
    const dusk = Math.max(night, wetTo * 0.6); vehicleLights(dusk); light.material.opacity = Math.max(night * 0.85, wetTo * 0.3);
    sun.intensity *= 1 - 0.55 * wetTo; const grey = c => '#' + new THREE.Color(c).lerp(new THREE.Color('#8d9ba6').lerp(new THREE.Color('#131d2b'), night), wetTo * 0.85).getHexString();
    const mix = (a, b, c) => '#' + new THREE.Color(up > 0.3 ? a : b).lerp(new THREE.Color(c), night).getHexString();
    return { sky: grey(mix('#4b9be6', '#7d9fd0', '#0a1a38')), horizon: grey(mix('#cfe8f8', '#ffcf9e', '#243f66')), fog: grey(mix('#e6f0f5', '#f7e0c8', '#1d3150')), night, az: s.az * 180 / Math.PI, polar: Math.min(80, 90 - Math.max(12, s.alt * 180 / Math.PI)) };
  }

  /** Draw the scene with its origin at a place on the map; one unit = px screen pixels, size kept at every zoom. */
  function drawAt(matrix, lng, lat, px) {
    const [x, y] = merc(lng, lat), s = px / (512 * Math.pow(2, map.getZoom()));
    const model = new THREE.Matrix4().makeTranslation(x, y, 0).scale(new THREE.Vector3(s, -s, s)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    const full = new THREE.Matrix4().fromArray(matrix).multiply(model);
    // a real eye position, so highlights fall on the right side
    const p = map.getPitch() * Math.PI / 180, b = map.getBearing() * Math.PI / 180, far = 20;
    camera.position.set(-Math.sin(b) * Math.sin(p) * far, Math.cos(p) * far + 0.01, Math.cos(b) * Math.sin(p) * far); camera.up.set(Math.sin(b), 0.001, -Math.cos(b)); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    camera.projectionMatrix.multiplyMatrices(full, camera.matrixWorld); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.resetState(); renderer.clearDepth(); // the vehicle is drawn larger than life: buildings must not hide it
    renderer.render(scene, camera);
  }
  const layer = {
    id: 'cumie-3d', type: 'custom', renderingMode: '3d',
    onAdd(m, context) {
      gl = context;
      renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false; renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
      scene.traverse(o => { o.frustumCulled = false; });
    },
    onRemove() { if (renderer) renderer.dispose(); renderer = null; },
    render(_, args) {
      if (!on || !renderer || !car.has) return;
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; clock += dt;
      const v = vehicle(), matrix = args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args;
      const want = car.hdg == null ? car.show : car.hdg; let turn = ((want - car.show + 540) % 360) - 180;
      car.show = (car.show + turn * Math.min(1, dt * 4) + 360) % 360;
      const moving = car.speed > 2, bend = moving ? THREE.MathUtils.clamp(turn / 35, -1, 1) : 0;
      v.group.traverse(o => { o.frustumCulled = false; });
      aim.x = bend; v.update(clock, dt, moving ? Math.min(14, car.speed / 3.6) * dt * 0.7 : 0, bend, aim);
      motion(v, dt, bend, moving);
      carBox.rotation.y = Math.PI - car.show * Math.PI / 180;
      const size = map.getCanvas(); renderer.setViewport(0, 0, size.width, size.height);
      if (dest.on) {
        const up = Math.abs(Math.sin(clock * 2.2)), sq = Math.max(0, 0.22 - up) * 0.5; // the pin squashes a little when it lands
        const b = burst.points.visible, c = ring.mesh.visible; carBox.visible = burst.points.visible = ring.mesh.visible = false; pinBox.visible = true; pinBox.rotation.y = clock * 1.4; pinBox.position.y = 0.12 + up * 0.25; pinBox.scale.set(1 + sq, 1 - sq, 1 + sq);
        drawAt(matrix, dest.lng, dest.lat, PIN_PX / 2); burst.points.visible = b; ring.mesh.visible = c;
      }
      carBox.visible = true; pinBox.visible = false;
      burst.size(size.height * 0.013); burst.update(dt); ring.update(dt);
      drawAt(matrix, car.lng, car.lat, VEHICLE_PX / 3.2);
      if (wet > 0.01) { // falling in the upper part of the picture; the road and the banner stay readable
        rain.set(wet * TIERS[tier].rain, 0.1, 0, 0.7); rain.update(clock * 0.9); flat.left = -size.width / size.height; flat.right = -flat.left; flat.updateProjectionMatrix(); rain.wide(flat.right * 2.2);
        rain.mesh.position.y = 0.45; renderer.resetState(); renderer.render(sky, flat);
      }
      renderer.resetState();
    }
  };
  /** Weight: nose up when it speeds up, nose down when it brakes; a small squash and stretch when it sets off. */
  function motion(v, dt, bend, moving) {
    if (dt > 0) acc += ((car.speed - was) / 3.6 / Math.max(dt, 0.001) - acc) * Math.min(1, dt * 1.6); was = car.speed;
    const want = THREE.MathUtils.clamp(-acc * 0.03, -0.09, 0.09); leanV += ((want - lean) * 60 - leanV * 9) * Math.min(dt, 0.05); lean += leanV * Math.min(dt, 0.05); v.group.rotation.x = lean;
    if (moving && stood && hop >= 9) hop = 0; if (moving) stood = false; else if (car.speed < 1) stood = true;
    let a = 0; if (hop < 9) { hop += dt; a = hop < 0.18 ? -Math.sin(hop / 0.18 * Math.PI) * 0.1 : Math.sin((hop - 0.18) * 9) * Math.exp(-(hop - 0.18) * 4) * 0.1; if (hop > 1.6) hop = 9; }
    v.group.scale.set(1 - a * 0.5, 1 + a, 1 - a * 0.5);
    if (wet !== wetTo) wet += Math.sign(wetTo - wet) * Math.min(Math.abs(wetTo - wet), dt * 0.3);
    const fast = THREE.MathUtils.smoothstep(car.speed, 45, 110), fx = TIERS[tier].fx && moving ? 1 : 0, foot = car.kind === 'foot';
    wind.update(dt, foot ? 0 : fast * fx * 0.8); dust.set(v.length * 0.46, map.getCanvas().height * 0.028); dust.update(dt, foot ? 0 : fx * Math.min(1, car.speed / 40) * (wet > 0.2 ? 1 : 0.7), wet);
    trail.update(clock, foot ? 0 : fx * Math.max(night, wet * 0.5) * Math.min(1, car.speed / 50), v.length * 0.5, car.kind === 'moto' || car.kind === 'bike' ? 0 : 0.5);
    if (party > 0) { party -= dt; if (party <= 0 && end) { const f = end; end = null; setTimeout(f, 0); } }
  }
  const wait = () => saver && !(party > 0) ? 80 : TIERS[tier].wait;
  function tick(mine = run) { // moving: about 24 pictures a second; standing still: slower, to save battery
    if (!on || mine !== run) return; // one loop, also after a quick stop and start
    const now = performance.now(), gap = now - prevDraw; prevDraw = now;
    if (!document.hidden) {
      map.triggerRepaint();
      if (car.speed > 2 && gap < 1000) {
        slow = slow * 0.96 + (gap > 90 + wait() ? 0.04 : 0);
        if (slow > 0.7) { slow = 0; if (tier < TIERS.length - 1) { setTier(tier + 1); if (opt.onSlow) opt.onSlow(tier); } else if (opt.onSlow) opt.onSlow(-1); }
      }
    }
    timer = setTimeout(() => requestAnimationFrame(() => tick(mine)), car.speed > 2 || party > 0 ? wait() : wet > 0.01 || wetTo > 0 ? Math.max(66, wait()) : 160);
  }
  return {
    layer, daylight, setSaver(on) { saver = !!on; },
    start() { if (on) return; on = true; run++; slow = 0; prevDraw = last = performance.now(); if (car.hdg != null) car.show = car.hdg; for (const k in kinds) kinds[k].squid.greet(); tick(); },
    /** Rain outside, 0..1 (js/core/weather.js). */
    setRain(k) { wetTo = Math.max(0, Math.min(1, k || 0)); if (!on) wet = wetTo; },
    /** Arrived: a ring on the ground, sparks and a wave. done() is called when it is over (about 3 seconds). */
    cheer(done) { party = 3; dest.on = false; end = done || null; ring.fire(3.2); burst.points.position.y = 1; burst.fire(); hop = 0; vehicle().squid.greet(); },
    stop() { on = false; party = 0; end = null; clearTimeout(timer); map.triggerRepaint(); },
    set(p) { const first = !car.has || car.hdg == null; Object.assign(car, p); if (p.lng != null) car.has = true; if (first && p.hdg != null) car.show = p.hdg; },
    dest(lng, lat) { dest.on = lng != null; if (dest.on) { dest.lng = lng; dest.lat = lat; } },
    info: () => ({ on, tier, rain: wet, party, lean, kind: car.kind, night, heading: car.show, glError: gl ? gl.getError() : null })
  };
}

/** Two red ribbons of light on the road behind the tail lamps. */
function lightTrails() {
  const g = new THREE.PlaneGeometry(0.16, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), u = { uK: { value: 0 }, uT: { value: 0 } };
  const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float uK; varying vec2 vUv; void main(){ float a = smoothstep(.5, .1, abs(vUv.x - .5)); gl_FragColor = vec4(1., .13, .07, a * (1. - vUv.y) * (1. - vUv.y) * uK * .75); }' }), 2);
  mesh.frustumCulled = false; const o = new THREE.Object3D();
  return { mesh, update(t, k, back, half) { u.uK.value = k; mesh.visible = k > 0.02; if (!mesh.visible) return; for (let i = 0; i < 2; i++) { o.position.set((i ? 1 : -1) * half, 0.05, -back); o.scale.set(1, 1, 1 + k * 2.6); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); } mesh.instanceMatrix.needsUpdate = true; } };
}

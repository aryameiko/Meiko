/*
 * Effects shared by the scenes (2.18.0): cloth flag, wind lines, particle burst, ring, rain, leaping fish, lighthouse beam.
 * Rules: every effect belongs to something that happens (speed, arrival, tap, weather), nothing flashes or blinks fast, and
 * nothing covers the captain's face or the road ahead.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as T from './textures.js';

const C = h => new THREE.Color(h), rnd = (i, k) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); }; // the same numbers every time
const dot = () => T.texture(T.canvas(64, 64, g => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.45, 'rgba(255,255,255,.75)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }), { srgb: false });

/** Cloth: a flag with the CUMIE badge; the waves grow towards the free end. Flies towards -x of its group. */
export function createFlag(w = 0.62, h = 0.4) {
  const map = T.texture(T.canvas(256, 160, g => { g.fillStyle = '#16305c'; g.fillRect(0, 0, 256, 160); g.fillStyle = '#f2b632'; g.fillRect(0, 0, 256, 12); g.fillRect(0, 148, 256, 12); g.drawImage(T.badge().image, 74, 26, 108, 108); }));
  const u = { uT: { value: 0 }, uWind: { value: 0.4 } }, mat = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.75 });
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    const wave = 'float cl(float x){ return sin(x * 9. + uT * (4. + uWind * 7.)) * .09 + sin(x * 17. + uT * (6. + uWind * 9.)) * .03; }';
    s.vertexShader = 'uniform float uT, uWind;\n' + wave + '\n' + s.vertexShader
      .replace('#include <beginnormal_vertex>', 'float fk = 1. - uv.x; float fd = (cl(fk + .02) * (fk + .02) - cl(fk - .02) * (fk - .02)) / .04; vec3 objectNormal = normalize(vec3(fd * .9, 0., 1.));')
      .replace('#include <begin_vertex>', 'vec3 transformed = position; transformed.z += cl(fk) * fk; transformed.y -= fk * fk * (1. - uWind) * .28;');
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 18, 6).translate(-w / 2, 0, 0), mat); mesh.castShadow = true;
  return { mesh, update(t, wind) { u.uT.value = t; u.uWind.value += (THREE.MathUtils.clamp(wind, 0.15, 1) - u.uWind.value) * 0.05; } };
}

/** Particles that fly up and out once, then fall: gold, white, red. fire() starts, update(dt) moves. */
export function createBurst(n = 70, size = 26) {
  const g = new THREE.BufferGeometry(), dir = [], col = [], seed = [], pal = ['#ffd257', '#ffffff', '#ff6a3c', '#7fd6ff'].map(C);
  for (let i = 0; i < n; i++) { const a = i * 2.39996, k = 0.3 + 0.7 * rnd(i, 1); dir.push(Math.cos(a) * k * 3.4, 1.6 + 3.4 * rnd(i, 2), Math.sin(a) * k * 3.4); const c = pal[i % 4]; col.push(c.r, c.g, c.b); seed.push(rnd(i, 3)); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(dir, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
  const u = { uAge: { value: 9 }, uSize: { value: size }, uDot: { value: dot() } };
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: 'attribute vec3 color; attribute float seed; uniform float uAge, uSize; varying vec3 vC; varying float vA; void main(){ float a = uAge * (.85 + seed * .3); vC = color; vA = smoothstep(2., 1.1, a) * step(0.001, a); vec3 q = position * (1. - exp(-a * 3.)) * .7; q.y -= a * a * .55; gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); gl_PointSize = uSize * (.5 + seed * .6) * smoothstep(0., .12, a); }',
    fragmentShader: 'uniform sampler2D uDot; varying vec3 vC; varying float vA; void main(){ float a = texture2D(uDot, gl_PointCoord).a * vA; if (a < .01) discard; gl_FragColor = vec4(vC, a); }'
  }));
  p.frustumCulled = false; p.visible = false;
  return { points: p, size(px) { u.uSize.value = px; }, fire() { u.uAge.value = 0; p.visible = true; }, update(dt) { if (!p.visible) return; u.uAge.value += dt; if (u.uAge.value > 2.4) p.visible = false; } };
}

/** A ring that opens once on the ground. */
export function createRing(color = '#ffd257') {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  m.visible = false; m.frustumCulled = false; let age = 9, big = 3;
  return { mesh: m, fire(r = 3) { age = 0; big = r; m.visible = true; }, update(dt) { if (!m.visible) return; age += dt; const k = Math.min(1, age / 1.3), e = 1 - (1 - k) ** 3; m.scale.setScalar(0.3 + big * e); m.material.opacity = (1 - k) * 0.85; if (k >= 1) m.visible = false; } };
}

/** Lines of wind that pass a moving vehicle, beside and behind it (it drives towards +z). */
export function createWind(n = 14) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.035, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uA: { value: 0 } },
    vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying float vY; uniform float uA; void main(){ gl_FragColor = vec4(vec3(1.), uA * sin(vY * 3.1416)); }'
  }), n);
  mesh.frustumCulled = false; const o = new THREE.Object3D(); let run = 0;
  return { mesh, update(dt, k) { // k 0..1
    mesh.visible = k > 0.02; if (!mesh.visible) return;
    run += dt * (1.2 + k * 1.6); mesh.material.uniforms.uA.value = 0.5 * k;
    for (let i = 0; i < n; i++) { const p = (run + i * 0.618) % 1, s = i % 2 ? 1 : -1; o.position.set(s * (1.0 + (i * 0.37) % 0.55), 0.25 + (i * 0.53) % 1.3, 1.4 - p * 5.4); o.scale.set(1, 1, 0.7 + k * 1.3); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }
    mesh.instanceMatrix.needsUpdate = true;
  } };
}

/** Soft puffs of dust (or spray on a wet road) low behind the wheels. */
export function createDust(n = 12) {
  const g = new THREE.BufferGeometry(), id = new Float32Array(n).map((_, i) => i);
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('id', new THREE.BufferAttribute(id, 1));
  const u = { uT: { value: 0 }, uK: { value: 0 }, uWet: { value: 0 }, uPx: { value: 30 }, uBack: { value: 1.4 }, uDot: { value: dot() }, uC: { value: C('#cfc6b6') } };
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: 'attribute float id; uniform float uT, uK, uPx, uBack, uWet; varying float vA; void main(){ float p = fract(uT * 1.1 + id * .618), s = mod(id, 2.) * 2. - 1.; vec3 q = vec3(s * (.5 + p * .35), .08 + p * (.25 + uWet * .3), -uBack - p * (1. + uK * 1.3)); vA = sin(p * 3.1416) * uK * (.26 + uWet * .2); gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); gl_PointSize = uPx * (.35 + p); }',
    fragmentShader: 'uniform sampler2D uDot; uniform vec3 uC; varying float vA; void main(){ float a = texture2D(uDot, gl_PointCoord).a * vA; if (a < .01) discard; gl_FragColor = vec4(uC, a); }'
  }));
  p.frustumCulled = false;
  return { points: p, set(back, px) { u.uBack.value = back; u.uPx.value = px; }, update(dt, k, wet) { u.uK.value += (k - u.uK.value) * Math.min(1, dt * 3); u.uT.value += dt; u.uWet.value = wet; u.uC.value.set(wet > 0 ? '#dfeaf2' : '#cfc6b6'); p.visible = u.uK.value > 0.02; } };
}

/** Falling rain in a box in front of the camera. Every drop is one thin instanced streak. */
export function createRain(n, box, len = 0.55, width = 0.011, road = false) {
  const geo = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1), s = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { s[i * 3] = (i * 0.618034) % 1; s[i * 3 + 1] = rnd(i, 4); s[i * 3 + 2] = rnd(i, 5); }
  geo.index = q.index; geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv); geo.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 3)); geo.instanceCount = 0;
  const u = { uT: { value: 0 }, uBox: { value: new THREE.Vector3(...box) }, uSize: { value: new THREE.Vector2(width, len) }, uLean: { value: 0.1 }, uA: { value: 0 }, uC: { value: C(road ? '#86a9c6' : '#e6f1fa') }, uRoad: { value: road ? 1 : 0 } };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 seed; uniform float uT, uLean; uniform vec3 uBox; uniform vec2 uSize; uniform float uRoad; varying vec2 vUv; varying float vK;
      void main(){ vUv = uv; float y = fract(seed.y - uT * (1.25 + seed.z * .35)); vec3 q = vec3((seed.x - .5) * uBox.x, y * uBox.y, (seed.z - .5) * uBox.z);
        q.x += position.x * uSize.x + position.y * uSize.y * uLean + (y - .5) * uBox.y * uLean; q.y += position.y * uSize.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.);
        vec2 s = gl_Position.xy / gl_Position.w; vK = mix(1., max(smoothstep(.45, .6, s.y), smoothstep(.3, .6, abs(s.x)) * smoothstep(-.45, .1, s.y) * .8), uRoad); } // on the map: the sky and the sides, not the road ahead
`,
    fragmentShader: 'uniform float uA; uniform vec3 uC; varying vec2 vUv; varying float vK; void main(){ gl_FragColor = vec4(uC, uA * vK * vUv.y * smoothstep(.5, .15, abs(vUv.x - .5))); }'
  }));
  mesh.frustumCulled = false; mesh.visible = false;
  return { mesh, set(k, lean, night, alpha = 0.5) { mesh.visible = k > 0.01; geo.instanceCount = Math.round(n * k); u.uLean.value = lean; u.uA.value = alpha * (0.55 + 0.45 * k); if (!road) u.uC.value.set('#e6f1fa').multiplyScalar(1 - night * 0.45); }, wide(x) { u.uBox.value.x = x; }, update(t) { u.uT.value = t; } };
}

/** A small school of fish that leaps out of the water now and then. */
export function createFish(n = 6) {
  const body = new THREE.SphereGeometry(0.11, 14, 10).scale(1.7, 0.75, 0.5), tail = new THREE.ConeGeometry(0.07, 0.13, 8).scale(1, 1, 0.3).rotateZ(-Math.PI / 2).translate(-0.24, 0, 0), g = mergeGeometries([body, tail]);
  const P = g.attributes.position, col = [], a = C('#2c6f9e'), b = C('#f4f8fb'), c = new THREE.Color(); for (let i = 0; i < P.count; i++) { c.copy(b).lerp(a, THREE.MathUtils.smoothstep(P.getY(i), -0.02, 0.05)); col.push(c.r, c.g, c.b); } g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.2 }), n), o = new THREE.Object3D(); mesh.frustumCulled = false; mesh.castShadow = true;
  return { mesh, update(t) {
    for (let i = 0; i < n; i++) {
      const k = ((t + 7 - i * 0.24) % 11) / 1.15, up = k < 1 ? Math.sin(k * Math.PI) : -1; // one leap in 11 seconds, one after the other
      o.position.set(-1.6 + k * 1.7 - (i % 3) * 0.32, up > 0 ? up * (0.62 + (i % 2) * 0.16) - 0.08 : -2, -(i % 3) * 0.3); o.rotation.set(0, 0, k < 1 ? Math.cos(k * Math.PI) * 0.95 : 0); o.scale.setScalar(k < 1 ? 1 : 0.001); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  } };
}

/** The light of the lighthouse at night: two soft cones that turn slowly (one turn in 16 seconds). */
export function createLightBeam() {
  const g = new THREE.CylinderGeometry(0.1, 1.15, 7, 28, 1, true).translate(0, -3.5, 0).rotateZ(Math.PI / 2), u = { uK: { value: 0 } };
  const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying float vL; varying vec3 vN, vE; void main(){ vL = uv.y; vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vE = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform float uK; varying float vL; varying vec3 vN, vE; void main(){ float e = abs(dot(normalize(vN), normalize(vE))); gl_FragColor = vec4(vec3(1., .86, .55) * uK * pow(vL, 2.2) * smoothstep(.0, .9, e) * .42, 1.); }' });
  const group = new THREE.Group(); for (const r of [0, Math.PI]) { const o = new THREE.Mesh(g, m); o.rotation.y = r; group.add(o); }
  return { group, set(k) { u.uK.value = k; group.visible = k > 0.05; }, update(t) { group.rotation.y = t * Math.PI / 8; } };
}

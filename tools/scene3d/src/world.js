/* Everything around the captain: sky, sea, boat, island, far mountains, clouds, gulls. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import * as T from './textures.js';
import { ISLAND, PALMS, TOWER, LAMP, groundHeight } from './island.js';
import { createFlag, createLightBeam } from './effects.js';
import skyBake from './baked/sky.png';
import lampBake from './baked/lamp.png';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const NOISE = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }`;

/* ---------- Sky dome: the inside of a large ball, coloured for the time of day ---------- */
export function createSky(u) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 40, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: u,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vDir; uniform vec3 uZenith, uHorizon, uGlow, uSunDir, uMoonDir; uniform float uNight, uTime, uRain;${NOISE}
      void main(){
        vec3 d = normalize(vDir); float h = max(d.y, 0.);
        vec3 c = mix(uHorizon, uZenith, pow(smoothstep(0., .62, h), .65));
        float s = max(dot(d, uSunDir), 0.) * (1. - uRain * .25);
        c += uGlow * (pow(s, 6.) * .35 + pow(s, 60.) * .5) * (1. - uNight);
        c += uGlow * smoothstep(.9988, .9993, s) * 5. * (1. - uNight);
        if (uRain > 0.) { // a closed, slowly moving cover of rain clouds
          vec2 q = d.xz / (h + .16) * 1.1 + vec2(uTime * .02, 0.); float n = vnoise(q * 1.3) * .6 + vnoise(q * 3.1 + 5.) * .4;
          vec3 grey = mix(vec3(.30, .35, .41), vec3(.60, .66, .71), n) * mix(1., .16, uNight);
          c = mix(c, mix(uHorizon, grey, smoothstep(0., .22, h)), uRain * .92);
        }
        float dark = smoothstep(.35, 1., uNight) * max(0., 1. - uRain * 1.4);
        if (dark > .01) {
          vec2 g = vec2(atan(d.z, d.x) * 60., d.y * 70.); vec2 id = floor(g); float r = hash(id);
          vec2 o = fract(g) - .5 - (vec2(hash(id + 7.), hash(id + 13.)) - .5) * .6;
          float tw = .65 + .35 * sin(uTime * (1. + r * 3.) + r * 40.);
          c += dark * step(.86, r) * smoothstep(.2, .0, length(o)) * tw * smoothstep(.03, .25, d.y) * 1.4;
          float m = dot(d, uMoonDir);
          float disc = smoothstep(.9986, .9989, m), bite = smoothstep(.9985, .9990, dot(d, normalize(uMoonDir + vec3(.026, .014, 0.))));
          c += dark * vec3(1., .95, .8) * (max(disc - bite, 0.) * 1.6 + pow(max(m, 0.), 90.) * .16);
        }
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder = -10;
  return sky;
}

/* ---------- Sea: planar reflection (the scene drawn once more, upside down), bent by a moving normal map ---------- */
export function createSea(u, size) {
  const sea = new Reflector(new THREE.PlaneGeometry(120, 120), {
    textureWidth: size, textureHeight: size, clipBias: 0.002, multisample: 0,
    shader: {
      name: 'CumieSea',
      uniforms: Object.assign({ color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } }, { uWaves: { value: null }, uTime: { value: 0 }, uDeep: { value: null }, uShallow: { value: null }, uHorizon: { value: null }, uGlow: { value: null }, uSunDir: { value: null }, uLight: { value: 1 }, uIsland: { value: null }, uHull: { value: null }, uWorld: { value: null }, uWake: { value: 0 } }),
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vUv = textureMatrix * vec4(position, 1.); vW = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D tDiffuse, uWaves; uniform vec3 uDeep, uShallow, uHorizon, uGlow, uSunDir; uniform vec3 uIsland, uHull, uWorld; uniform float uTime, uLight, uWake, uNight, uRain; uniform vec4 uRing; varying vec4 vUv; varying vec3 vW;${NOISE}
        void main(){
          vec2 p = vW.xz, l = p; float t = uTime;
          p = mat2(cos(uWorld.z), sin(uWorld.z), -sin(uWorld.z), cos(uWorld.z)) * p + uWorld.xy; // place on the sea while the boat sails
          vec3 a = texture2D(uWaves, p * .16 + vec2(t * .018, t * .011)).xyz * 2. - 1.;
          vec3 b = texture2D(uWaves, p * .37 + vec2(-t * .026, t * .02)).xyz * 2. - 1.;
          vec3 c = texture2D(uWaves, p * .9 + vec2(t * .05, -t * .035)).xyz * 2. - 1.;
          vec3 eye = cameraPosition - vW; float dist = length(eye); eye /= dist;
          float calm = 1. / (1. + dist * .05);
          vec3 n = normalize(vec3((a.xy + b.xy * .8 + c.xy * .45) * .42 * calm, 1.)).xzy;
          vec2 uv = vUv.xy / vUv.w + n.xz * vec2(.075, .11) * (.35 + calm);
          vec3 mirror = texture2D(tDiffuse, uv).rgb;
          float fres = .08 + .8 * pow(1. - max(dot(eye, n), 0.), 3.2);
          float isl = length((l - uIsland.xy) * vec2(1., 1.15)) - uIsland.z;
          vec3 water = mix(uShallow, uDeep, smoothstep(-.3, 2.4, isl));
          water *= .8 + .6 * max(n.x * .8 + n.z * .6 + .25, 0.);
          if (uRain > 0.) { // rings of raindrops
            vec2 rp = p * 2.6, ri = floor(rp), rf = fract(rp) - .5; float rs = hash(ri), ra = fract(t * .9 + rs), rd = length(rf - (vec2(hash(ri + 3.), hash(ri + 9.)) - .5) * .4);
            float rr = smoothstep(.05, .0, abs(rd - ra * .42)) * (1. - ra) * step(rs, uRain) * calm * smoothstep(22., 6., dist);
            n = normalize(n + vec3(rf.x, 0., rf.y) * rr * 2.); water += vec3(.10) * rr;
          }
          vec3 col = mix(water * uLight, mirror, clamp(fres, 0., .92));
          vec3 hv = normalize(eye + uSunDir);
          col += uGlow * pow(max(dot(n, hv), 0.), 260.) * 1.5 * (1. - uRain);
          // glints: small facets that catch the light and fade slowly
          vec2 gp = p * 7., gi = floor(gp); float gs = hash(gi), gl = smoothstep(.26, .0, length(fract(gp) - .5)) * pow(max(sin(t * (.7 + gs) + gs * 40.), 0.), 6.);
          col += uGlow * gl * step(.72, gs) * pow(max(dot(n, hv), 0.), 22.) * 1.6 * (1. - uRain) * (1. - uNight * .8) * smoothstep(20., 7., dist);
          // foam: around the hull and on the beach
          vec2 q = mat2(cos(uHull.z), sin(uHull.z), -sin(uHull.z), cos(uHull.z)) * (l - uHull.xy);
          float hull = length(q / vec2(1.72, .78)) - 1.;
          float f = vnoise(p * 9. + t * .7) * .6 + vnoise(p * 21. - t) * .4;
          float foam = smoothstep(.34, .0, abs(hull - .05)) * smoothstep(.42, .7, f);
          if (uWake > 0.) { // V of foam behind a sailing boat (bow towards -z)
            float zb = l.y - 1.1, arm = .3 + .3 * zb, x = abs(l.x);
            foam += uWake * step(0., zb) * exp(-zb * .22) * (smoothstep(.18 + zb * .06, 0., abs(x - arm)) + .7 * smoothstep(arm, 0., x)) * smoothstep(.3, .72, f);
          }
          if (uRing.w > 0.) foam += uRing.w * smoothstep(.16, 0., abs(length(l - uRing.xy) - uRing.z)) * smoothstep(.1, .5, f + .25);
          foam += smoothstep(.2, 0., abs(isl + .22 + sin(t * .8 + p.x * 2.) * .07)) * smoothstep(.3, .62, f);
          col = mix(col, vec3(.95, .98, 1.) * (uLight * .8 + .1), clamp(foam, 0., 1.) * .8);
          col += vec3(.05, .55, .62) * clamp(foam, 0., 1.) * smoothstep(.6, 1., uNight) * .55; // sea sparkle: the foam glows a little at night
          col = mix(col, uHorizon, smoothstep(14., 48., dist));
          gl_FragColor = vec4(col, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }
  });
  const su = sea.material.uniforms;
  for (const k of ['uTime', 'uDeep', 'uShallow', 'uHorizon', 'uGlow', 'uSunDir', 'uLight', 'uIsland', 'uHull', 'uWorld', 'uWake', 'uNight', 'uRain', 'uRing']) su[k] = u[k];
  su.uWaves.value = T.waveNormals();
  sea.rotation.x = -Math.PI / 2;
  return sea;
}

/* ---------- Boat: wood picture (texture mapping) and plank grooves (normal mapping) ---------- */
export function createBoat() {
  const boat = new THREE.Group(), L = 1.75;
  const width = s => 0.76 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 2.5)), 0.62), rim = s => 0.36 + 0.3 * s * s + 0.1 * Math.max(0, s) ** 3, keel = s => -0.3 + 0.32 * Math.pow(Math.abs(s), 4);
  const hull = (inset) => {
    const pos = [], uv = [], index = [], S = 48, A = 20;
    for (let i = 0; i <= S; i++) for (let j = 0; j <= A; j++) {
      const s = i / S * 2 - 1, a = j / A * 2 - 1, k = Math.abs(a), w = Math.max(0, width(s) - inset);
      pos.push(s * (L - inset * 1.2), keel(s) + inset + (rim(s) - keel(s) - inset) * (1 - Math.cos(k * Math.PI / 2)), Math.sign(a) * w * Math.pow(Math.sin(k * Math.PI / 2), 0.75));
      uv.push(s * 1.5, k * 1.1);
      if (i < S && j < A) { const n = i * (A + 1) + j; if (inset) index.push(n, n + 1, n + A + 1, n + 1, n + A + 2, n + A + 1); else index.push(n, n + A + 1, n + 1, n + 1, n + A + 1, n + A + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals(); return g;
  };
  const map = T.woodColor(), normalMap = T.woodNormals();
  const wood = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.62, side: THREE.DoubleSide });
  const rail = new THREE.MeshStandardMaterial({ color: '#7a4522', roughness: 0.5 }), gold = new THREE.MeshStandardMaterial({ color: '#f2b632', roughness: 0.3, metalness: 0.35 });
  const add = (g, m, parent = boat) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
  add(hull(0), wood); add(hull(0.05), wood);
  for (const z of [-1, 1]) add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => { const s = i / 12 - 1; return V(s * L, rim(s), z * width(s)); })), 60, 0.045, 8), rail);
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(L - 0.25, -0.2, 0), V(L - 0.02, 0.2, 0), V(L + 0.06, 0.6, 0), V(L + 0.05, 0.92, 0)]), 16, 0.055, 8), rail);
  const seat = add(new THREE.BoxGeometry(0.3, 0.05, 0.92), wood); seat.position.set(-0.95, 0.3, 0);

  // steering wheel on a post
  const helm = new THREE.Group(); helm.position.set(0.98, 0.62, 0.02); helm.rotation.y = 0.75; boat.add(helm);
  const wheel = new THREE.Group(); helm.add(wheel);
  add(new THREE.TorusGeometry(0.24, 0.03, 10, 36), rail, wheel);
  add(new THREE.CylinderGeometry(0.055, 0.055, 0.08, 16).rotateX(Math.PI / 2), gold, wheel);
  for (let i = 0; i < 8; i++) { const g = new THREE.CylinderGeometry(0.014, 0.02, 0.35, 6).translate(0, 0.175, 0).rotateZ(i * Math.PI / 4); add(g, rail, wheel); }
  const post = add(new THREE.CylinderGeometry(0.05, 0.07, 0.8, 10), rail, helm); post.position.set(0, -0.35, -0.08);

  // lantern on the bow, lit at night
  const glow = new THREE.MeshStandardMaterial({ color: '#ffe2a0', emissive: '#ffb347', emissiveIntensity: 0 });
  const lantern = new THREE.Group(); lantern.position.set(L + 0.05, 1.02, 0); boat.add(lantern);
  add(new THREE.CylinderGeometry(0.06, 0.075, 0.15, 10), glow, lantern).castShadow = false;
  add(new THREE.ConeGeometry(0.1, 0.09, 10).translate(0, 0.12, 0), rail, lantern);
  const lamp = new THREE.PointLight('#ffb866', 0, 7, 1.6); lamp.position.set(0.05, 0.1, 0.35); lantern.add(lamp);
  // the CUMIE flag at the stern
  const mast = add(new THREE.CylinderGeometry(0.018, 0.026, 1.5, 8), rail); mast.position.set(-L + 0.12, 1.3, 0); const knob = add(new THREE.SphereGeometry(0.04, 10, 8), gold); knob.position.set(-L + 0.12, 2.07, 0);
  const flag = createFlag(); flag.mesh.position.set(-L + 0.1, 1.83, 0); boat.add(flag.mesh);
  return { group: boat, wheel, glow, lamp, flag };
}

/* ---------- Island: baked light on the ground, alpha-cutout palm leaves ---------- */
export function createIsland(loaded) {
  const isl = new THREE.Group(); isl.position.set(ISLAND.x, 0, ISLAND.z);
  const N = 64, R = ISLAND.r, g = new THREE.PlaneGeometry(R * 2, R * 2, N, N).rotateX(-Math.PI / 2), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) P.setY(i, groundHeight(P.getX(i), P.getZ(i)));
  g.computeVertexNormals();
  const load = src => { const t = new THREE.Texture(), im = new Image(); im.onload = () => { t.needsUpdate = true; loaded(); }; im.src = src; t.image = im; return t; };
  const lightMap = load(lampBake), aoMap = load(skyBake); lightMap.colorSpace = THREE.SRGBColorSpace;
  const nm = T.sandNormals(); nm.repeat.set(3, 3);
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    map: T.islandColor((u, v) => groundHeight((u * 2 - 1) * R, (v * 2 - 1) * R)), normalMap: nm, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95,
    lightMap, lightMapIntensity: 0, aoMap, aoMapIntensity: 1
  }));
  ground.receiveShadow = true; isl.add(ground);

  const bark = new THREE.MeshStandardMaterial({ map: T.barkColor(), roughness: 0.9 });
  bark.map.repeat.set(1, 3);
  // alphaTest throws away every transparent pixel: a leaf outline without cutting any geometry
  const leaf = new THREE.MeshStandardMaterial({ map: T.palmLeaf(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7 });
  const frond = new THREE.PlaneGeometry(1.15, 0.5, 8, 2).rotateX(-Math.PI / 2).translate(0.575, 0, 0), F = frond.attributes.position;
  for (let i = 0; i < F.count; i++) { const x = F.getX(i); F.setY(i, 0.34 * x - 0.62 * x * x - Math.abs(F.getZ(i)) * 0.35); }
  frond.computeVertexNormals();
  const crowns = PALMS.map((p, n) => {
    const y = groundHeight(p.x, p.z), curve = new THREE.CatmullRomCurve3([0, 0.33, 0.66, 1].map(k => V(p.x + p.lx * k * k, y - 0.05 + p.h * k, p.z + p.lz * k * k)));
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.05, 7), bark); trunk.castShadow = true; isl.add(trunk);
    const leaves = []; for (let i = 0; i < 10; i++) leaves.push(frond.clone().rotateZ(i % 2 ? 0.28 : -0.08).rotateY(i * Math.PI * 0.2 + n));
    const crown = new THREE.Mesh(mergeGeometries(leaves), leaf); crown.position.copy(curve.getPoint(1)); crown.castShadow = true; isl.add(crown);
    const nuts = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), bark); nuts.position.copy(crown.position).add(V(0.06, -0.06, 0.05)); isl.add(nuts);
    return crown;
  });

  const base = groundHeight(TOWER.x, TOWER.z) - 0.05, lathe = (pts, m) => { const o = new THREE.Mesh(new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[0], q[1])), 28), m); o.position.set(TOWER.x, base, TOWER.z); o.castShadow = true; isl.add(o); return o; };
  lathe([[TOWER.r, 0], [0.24, 0.8], [0.19, 1.65]], new THREE.MeshStandardMaterial({ map: T.towerColor(), roughness: 0.6 })).rotation.y = -1.2;
  const navy = new THREE.MeshStandardMaterial({ color: '#1a3863', roughness: 0.5 }), beacon = new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffd36b', emissiveIntensity: 0 });
  lathe([[0, 1.65], [0.27, 1.65], [0.27, 1.71], [0, 1.71]], navy); lathe([[0.13, 1.71], [0.13, 1.95]], beacon); lathe([[0.2, 1.94], [0.12, 2.08], [0, 2.16]], navy);
  // beach lamp whose light is baked into the ground
  const ly = groundHeight(LAMP.x, LAMP.z), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, LAMP.h, 6), navy); pole.position.set(LAMP.x, ly + LAMP.h / 2, LAMP.z); isl.add(pole);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), beacon); bulb.position.set(LAMP.x, ly + LAMP.h, LAMP.z); isl.add(bulb);
  const beam = createLightBeam(); beam.group.position.set(TOWER.x, base + 1.83, TOWER.z); beam.group.traverse(o => o.layers.set(1)); isl.add(beam.group);
  return { group: isl, ground, crowns, beacon, beam };
}

/* ---------- Far mountains: camera projection. One painting is projected from a fixed point onto plain shapes ---------- */
export function createMountains(u) {
  const from = new THREE.PerspectiveCamera(11, 4.6, 1, 80); from.position.set(0, 1.4, 7.5); from.lookAt(0, 3.05, -30); from.updateMatrixWorld();
  const parts = []; // three curved walls at different depths catch the picture
  for (const [z, h, bend] of [[-32, 8, 0.012], [-27, 5, 0.01], [-23, 3, 0.008]]) {
    const g = new THREE.PlaneGeometry(130, h, 122, 1).translate(0, h / 2 - 0.2, z), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) P.setZ(i, z + P.getX(i) ** 2 * bend / (1 + (P.getX(i) / 34) ** 2) + Math.sin(P.getX(i) * 1.3) * 0.5);
    parts.push(g);
  }
  const uniforms = { uPaint: { value: T.mountainPainting() }, uProjector: { value: new THREE.Matrix4().multiplyMatrices(from.projectionMatrix, from.matrixWorldInverse) }, uHorizon: u.uHorizon, uLight: u.uLight };
  uniforms.uPaint.value.wrapS = THREE.MirroredRepeatWrapping;
  const m = new THREE.Mesh(mergeGeometries(parts), new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide,
    vertexShader: 'uniform mat4 uProjector; varying vec4 vP; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = uProjector * w; vD = -w.z; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D uPaint; uniform vec3 uHorizon; uniform float uLight; varying vec4 vP; varying float vD;
      void main(){ vec2 uv = vP.xy / vP.w * .5 + .5; if (uv.y > 1. || uv.y < 0.) discard; vec4 c = texture2D(uPaint, uv); if (c.a < .5) discard;
        gl_FragColor = vec4(mix(c.rgb * uLight, uHorizon, .26), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  return m;
}

/* ---------- Clouds in layers (parallax) and gulls / splashes (sprite animation) ---------- */
export function createClouds() {
  const g = new THREE.Group(), tex = [1, 5, 9].map(T.cloud);
  [[-9, 6.6, -26, 9], [3, 8, -30, 12], [11, 6, -24, 8], [-3, 5, -20, 5], [6.5, 5.3, -18, 5.2], [-15, 8.4, -30, 12]].forEach(([x, y, z, s], i) => {
    const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex[i % 3], transparent: true, depthWrite: false, opacity: 0.9 }));
    o.position.set(x, y, z); o.scale.set(s, s * 0.5, 1); o.userData = { x, v: 0.5 * 20 / -z * 0.35 }; g.add(o);
  });
  return g;
}
export function spriteSheet(tex, frames, w, h) {
  const t = tex.clone(); t.repeat.set(1 / frames, 1); t.needsUpdate = true;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(w, h, 1);
  s.userData.show = f => { t.offset.x = (Math.floor(f) % frames) / frames; };
  return s;
}

/* ---------- Live navigation at sea: compass on the horizon, waypoint buoys, arrows on the water ---------- */
export function createCourse() {
  const world = new THREE.Group(); // turned by the heading, so north stays north
  const flag = (w, h, draw) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.texture(T.canvas(w, h, draw)), transparent: true, depthWrite: false, fog: false })); return s; };
  const marks = [];
  ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].forEach((n, i) => {
    const big = i % 2 === 0, s = flag(128, 96, g => {
      g.font = '800 ' + (big ? 72 : 46) + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 10; g.strokeStyle = 'rgba(6,20,42,.75)'; g.strokeText(n, 64, 48); g.fillStyle = n === 'N' ? '#ff6a55' : '#ffffff'; g.fillText(n, 64, 48);
    }), a = i * Math.PI / 4;
    s.position.set(Math.sin(a) * 30, 1.5, -Math.cos(a) * 30); s.scale.set(3.4, 2.55, 1); s.layers.set(1); world.add(s); marks.push(s); // layer 1: not in the mirror
  });
  const ticks = []; for (let d = 0; d < 360; d += 15) if (d % 45) { const a = d * Math.PI / 180; ticks.push(new THREE.BoxGeometry(0.07, 0.6, 0.07).translate(Math.sin(a) * 30, 0.5, -Math.cos(a) * 30)); }
  world.add(new THREE.Mesh(mergeGeometries(ticks), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 })));

  const red = new THREE.MeshStandardMaterial({ color: '#e5231b', roughness: 0.4 }), gold = new THREE.MeshStandardMaterial({ color: '#f2b632', roughness: 0.4 }), white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 });
  const shape = [[0, -0.2], [0.42, -0.15], [0.46, 0.12], [0.36, 0.24], [0.15, 0.9], [0.1, 1.2], [0, 1.2]].map(p => new THREE.Vector2(p[0], p[1]));
  const buoys = Array.from({ length: 4 }, () => {
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.LatheGeometry(shape, 28), red), ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.06, 10, 28).rotateX(Math.PI / 2), white), top = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), new THREE.MeshStandardMaterial({ color: '#fff2c0', emissive: '#ffd257', emissiveIntensity: 1 }));
    ring.position.y = 0.5; top.position.y = 1.3; body.castShadow = true; g.add(body, ring, top); g.visible = false; world.add(g); g.userData = { body, top };
    return g;
  });
  const chev = new THREE.Shape([[-0.2, -0.14], [0, 0.06], [0.2, -0.14], [0.2, 0.02], [0, 0.22], [-0.2, 0.02]].map(p => new THREE.Vector2(p[0], p[1])));
  const arrows = new THREE.InstancedMesh(new THREE.ShapeGeometry(chev).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd257', transparent: true, opacity: 0.9, depthWrite: false }), 90); arrows.count = 0; arrows.frustumCulled = false; world.add(arrows);
  const o = new THREE.Object3D();
  return {
    group: world, buoys,
    /** points: [{ brg, nm }] from the boat, the active waypoint first. Distances are squeezed: this is not a chart. */
    set(points, t) {
      const at = points.slice(0, buoys.length).map(p => { const a = p.brg * Math.PI / 180, d = 3.4 + 15 * (1 - Math.exp(-p.nm / 1.6)); return V(Math.sin(a) * d, 0, -Math.cos(a) * d); });
      buoys.forEach((b, i) => { b.visible = i < at.length; if (!b.visible) return; b.position.copy(at[i]); b.userData.body.material = i ? gold : red; b.scale.setScalar(i ? 0.75 : 1); });
      marks.forEach((s, i) => { s.visible = !points.slice(0, buoys.length).some(p => Math.abs((p.brg - i * 45 + 540) % 360 - 180) < 11); });
      let n = 0, from = V(0, 0, 0);
      at.forEach(to => {
        const len = from.distanceTo(to), dir = to.clone().sub(from).normalize(), a = Math.atan2(-dir.x, -dir.z);
        for (let s = (from.lengthSq() ? 0.8 : 2.2) + (t * 0.7) % 0.75; s < len - 0.6 && n < 90; s += 0.75) { o.position.copy(from).addScaledVector(dir, s); o.position.y = 0.05; o.rotation.set(0, a, 0); o.updateMatrix(); arrows.setMatrixAt(n++, o.matrix); }
        from = to;
      });
      arrows.count = n; arrows.instanceMatrix.needsUpdate = true;
    },
    animate(t) { buoys.forEach((b, i) => { b.rotation.set(Math.sin(t * 1.3 + i) * 0.12, 0, Math.cos(t * 1.1 + i * 2) * 0.12); b.position.y = Math.sin(t * 1.2 + i) * 0.05; b.userData.top.material.emissiveIntensity = i ? 0.3 : 0.4 + 1.2 * Math.max(0, Math.sin(t * 3)); }); }
  };
}

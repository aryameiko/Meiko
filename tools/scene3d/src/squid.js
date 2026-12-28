/*
 * Captain CUMIE: one skinned mesh on a skeleton (skeletal animation). The body has 4 bones and every
 * arm has 6. Bones turn a little each frame and the skin follows them.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { badge, compassFace, phoneScreen } from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SKIN = new THREE.Color('#ff5a28'), DARK = new THREE.Color('#ea4418'), PINK = new THREE.Color('#ffb39c');
const ARM_BONES = 6;
/** Arms: path in rest pose, radius at the root, side the suckers show on. */
const SAIL = [
  { name: 'wave', r: 0.15, face: V(-0.5, 0.4, 1), p: [V(0.26, 0.5, 0.1), V(0.62, 0.52, 0.28), V(0.95, 0.72, 0.34), V(1.12, 1.05, 0.3), V(1.14, 1.4, 0.26), V(1.02, 1.62, 0.28), V(0.88, 1.58, 0.32)] },
  { name: 'rest', r: 0.15, face: V(0.5, 0.3, 1), p: [V(-0.26, 0.5, 0.1), V(-0.62, 0.54, 0.3), V(-0.95, 0.62, 0.4), V(-1.22, 0.82, 0.38), V(-1.3, 1.08, 0.34), V(-1.17, 1.24, 0.36), V(-1.04, 1.15, 0.4)] },
  { name: 'd1', r: 0.15, face: V(0.4, 0, 1), p: [V(-0.24, 0.42, 0.18), V(-0.4, 0.5, 0.46), V(-0.55, 0.46, 0.76), V(-0.64, 0.2, 0.9), V(-0.74, -0.02, 0.92), V(-0.88, -0.08, 0.96), V(-0.95, 0.03, 1)] },
  { name: 'd2', r: 0.16, face: V(-0.4, 0, 1), p: [V(-0.08, 0.4, 0.24), V(-0.1, 0.5, 0.5), V(-0.14, 0.47, 0.8), V(-0.16, 0.18, 0.93), V(-0.12, -0.06, 0.94), V(0, -0.13, 0.98), V(0.09, -0.04, 1.02)] },
  { name: 'd3', r: 0.15, face: V(-0.4, 0, 1), p: [V(0.12, 0.4, 0.22), V(0.24, 0.5, 0.5), V(0.36, 0.46, 0.78), V(0.42, 0.2, 0.92), V(0.5, -0.02, 0.92), V(0.63, -0.09, 0.96), V(0.72, 0.02, 1)] },
  { name: 'back', r: 0.13, face: V(0, 1, 0), p: [V(-0.12, 0.42, -0.16), V(-0.5, 0.46, -0.3), V(-0.9, 0.55, -0.4), V(-1.2, 0.8, -0.42), V(-1.5, 0.92, -0.4), V(-1.66, 1.12, -0.36), V(-1.55, 1.24, -0.34)] }
];
const mirror = (a, name) => ({ name, r: a.r, face: V(-a.face.x, a.face.y, a.face.z), p: a.p.map(q => V(-q.x, q.y, q.z)) });
/** Both arms on a steering wheel or handlebar in front, two short legs. */
const WHEEL = { name: 'wave', r: 0.14, face: V(-0.3, -0.6, 0.6), p: [V(0.26, 0.5, 0.1), V(0.58, 0.48, 0.24), V(0.64, 0.48, 0.52), V(0.46, 0.52, 0.72), V(0.33, 0.62, 0.78), V(0.23, 0.7, 0.72), V(0.2, 0.62, 0.66)] };
const LEG = { name: 'd1', r: 0.14, face: V(0.2, 0, 1), p: [V(-0.17, 0.4, 0.16), V(-0.3, 0.36, 0.34), V(-0.37, 0.18, 0.46), V(-0.4, 0, 0.48), V(-0.42, -0.14, 0.55), V(-0.44, -0.16, 0.68), V(-0.45, -0.1, 0.76)] };
/** Arms folded in front of the chest. */
const FOLD = { name: 'wave', r: 0.14, face: V(-0.6, 0.2, 0.5), p: [V(0.26, 0.5, 0.1), V(0.6, 0.38, 0.26), V(0.6, 0.34, 0.58), V(0.34, 0.36, 0.82), V(0.14, 0.44, 0.9), V(0.075, 0.6, 0.9), V(0.06, 0.74, 0.86)] };
/** Arm that holds up a phone. */
const HOLD = { name: 'rest', r: 0.15, face: V(0.5, 0.3, 1), p: [V(-0.26, 0.5, 0.1), V(-0.6, 0.46, 0.3), V(-0.86, 0.5, 0.52), V(-0.98, 0.72, 0.62), V(-0.92, 0.92, 0.62), V(-0.78, 0.98, 0.64), V(-0.72, 0.9, 0.68)] };
const drape = SAIL.slice(2);
const POSES = {
  sail: SAIL,
  drive: [WHEEL, mirror(WHEEL, 'rest'), LEG, mirror(LEG, 'd3')],
  pray: [FOLD, mirror(FOLD, 'rest'), SAIL[2], SAIL[4]],
  phone: [SAIL[0], HOLD, ...drape]
};
const BODY = { p: [V(0, 0.28, 0.02), V(0, 0.55, 0.03), V(0, 0.98, 0.04), V(-0.05, 1.36, -0.04), V(-0.3, 1.62, -0.24), V(-0.62, 1.8, -0.4)], r: [0.26, 0.45, 0.62, 0.5, 0.33, 0.03] };

const smooth = (a, x) => { // values a[] spread evenly over 0..1, eased between
  const f = Math.min(0.9999, Math.max(0, x)) * (a.length - 1), i = Math.floor(f), t = f - i;
  const p = k => a[Math.min(a.length - 1, Math.max(0, k))];
  return 0.5 * (2 * p(i) + (p(i + 1) - p(i - 1)) * t + (2 * p(i - 1) - 5 * p(i) + 4 * p(i + 1) - p(i + 2)) * t * t + (3 * p(i) - p(i - 1) - 3 * p(i + 1) + p(i + 2)) * t * t * t);
};
/** Skin weights: a point at place t (0..1) along a chain is shared by its two nearest bones. */
function weights(n, t, first, count) {
  const f = Math.min(count - 1, Math.max(0, t * count - 0.5)), i = Math.floor(f), w = f - i, idx = [], wt = [];
  for (let k = 0; k < n; k++) { idx.push(first + i, first + Math.min(count - 1, i + 1), 0, 0); wt.push(1 - w, w, 0, 0); }
  return { idx, wt };
}
function finish(g, idx, wt, col) {
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wt, 4));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}
/** A soft tube along a path, with skin weights for the bones first..first+count-1. */
function tube(curve, radius, seg, rad, first, count, paint) {
  const fr = curve.computeFrenetFrames(seg), pos = [], index = [], idx = [], wt = [], col = [], c = new THREE.Color(), v = V(0, 0, 0);
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, p = curve.getPointAt(t), r = Math.max(0.004, radius(t)), w = weights(rad + 1, t, first, count);
    idx.push(...w.idx); wt.push(...w.wt);
    for (let j = 0; j <= rad; j++) {
      const a = j / rad * Math.PI * 2;
      v.copy(fr.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a));
      pos.push(p.x + v.x * r, p.y + v.y * r, p.z + v.z * r);
      paint(c, t, v); col.push(c.r, c.g, c.b);
      if (i < seg && j < rad) { const k = i * (rad + 1) + j; index.push(k, k + 1, k + rad + 1, k + 1, k + rad + 2, k + rad + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(index); g.computeVertexNormals();
  // close the seam so no line is visible where the tube meets itself
  const n = g.attributes.normal;
  for (let i = 0; i <= seg; i++) { const a = i * (rad + 1), b = a + rad; v.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
  g.userData.frames = fr;
  return finish(g, idx, wt, col);
}
function blob(geo, matrix, color, bone) {
  const g = geo.clone().applyMatrix4(matrix), n = g.attributes.position.count, idx = [], wt = [], col = [];
  for (let i = 0; i < n; i++) { idx.push(...bone.idx); wt.push(...bone.wt); col.push(color.r, color.g, color.b); }
  return finish(g, idx, wt, col);
}

export function createSquid(pose = 'sail') {
  const ARMS = POSES[pose];
  const root = new THREE.Group(), bones = [], parts = [];
  const chain = (points, parent) => points.map((p, i) => {
    const b = new THREE.Bone(), from = i ? points[i - 1] : parent ? parent.userData.at : V(0, 0, 0);
    b.position.copy(p).sub(from); b.userData.at = p; (i ? bones[bones.length - 1] : parent || root).add(b); bones.push(b);
    return b;
  });

  // body
  const bodyCurve = new THREE.CatmullRomCurve3(BODY.p), at = t => bodyCurve.getPointAt(t);
  const body = chain([at(0.02), at(0.28), at(0.55), at(0.8)]);
  parts.push(tube(bodyCurve, t => smooth(BODY.r, t), 40, 36, 0, 4, (c, t, n) => c.copy(SKIN).lerp(DARK, Math.max(0, t - 0.55) * 0.7 + Math.max(0, -n.z) * 0.3).lerp(PINK, Math.max(0, n.z - 0.45) * 0.28 * (1 - t))));
  const fin = new THREE.SphereGeometry(1, 20, 12), m = new THREE.Matrix4();
  for (const s of [-1, 1]) {
    m.compose(V(-0.47 + s * 0.17, 1.72 + s * 0.13, -0.32), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, 0.1, s > 0 ? -0.55 : 2.0)), V(0.27, 0.17, 0.055));
    parts.push(blob(fin, m, DARK.clone().lerp(SKIN, 0.4), { idx: [3, 0, 0, 0], wt: [1, 0, 0, 0] }));
  }

  // arms and their suckers
  const arms = {}, cup = new THREE.SphereGeometry(1, 8, 6), up = V(0, 0, 1), q = new THREE.Quaternion();
  for (const a of ARMS) {
    const first = bones.length, curve = new THREE.CatmullRomCurve3(a.p), radius = t => a.r * Math.pow(1 - t, 0.75) * 0.92 + 0.028 * Math.min(1, (1 - t) * 12);
    arms[a.name] = chain(Array.from({ length: ARM_BONES }, (_, i) => curve.getPointAt(i / ARM_BONES)), body[0]);
    const face = a.face.clone().normalize();
    const g = tube(curve, radius, 40, 14, first, ARM_BONES, (c, t, n) => c.copy(SKIN).lerp(PINK, THREE.MathUtils.smoothstep(n.dot(face), 0.5, 0.85) * 0.85).lerp(DARK, Math.max(0, -n.y) * 0.25));
    parts.push(g);
    for (let i = 4; i < 38; i += 2) {
      const t = i / 40, p = curve.getPointAt(t), tan = curve.getTangentAt(t), n = face.clone().addScaledVector(tan, -face.dot(tan)).normalize(), side = tan.clone().cross(n), r = radius(t), w = weights(1, t, first, ARM_BONES);
      for (const s of [-1, 1]) {
        const d = n.clone().multiplyScalar(0.92).addScaledVector(side, s * 0.42).normalize(), k = r * 0.27;
        m.compose(p.clone().addScaledVector(d, r * 0.98), q.setFromUnitVectors(up, d), V(k, k, k * 0.45));
        parts.push(blob(cup, m, PINK.clone().offsetHSL(0, 0, 0.06), w));
      }
    }
  }

  const geo = mergeGeometries(parts);
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 }));
  root.add(mesh); root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;

  // face and clothes hang on the head bone
  const head = body[1], face = new THREE.Group(); face.position.copy(head.userData.at).negate(); head.add(face);
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...o });
  const add = (g, mat, x, y, z, parent = face) => { const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const ball = new THREE.SphereGeometry(1, 28, 20), ray = new THREE.Raycaster();
  const skinMesh = new THREE.Mesh(parts[0]);
  const onFace = (x, y) => { ray.set(V(x, y, 3), V(0, 0, -1)); const h = ray.intersectObject(skinMesh)[0]; return h ? h.point.z : 0.5; };
  const eyes = [-1, 1].map(s => {
    const x = s * 0.235 + 0.03, y = 1.04, e = new THREE.Group(); e.position.set(x, y, onFace(x, y) - 0.035); e.rotation.y = s * 0.32; face.add(e);
    add(ball, std('#ffffff', { roughness: 0.18 }), 0, 0, 0, e).scale.set(0.15, 0.19, 0.075);
    const pupil = new THREE.Group(); e.add(pupil);
    add(ball, std('#140f14', { roughness: 0.1 }), 0, -0.005, 0.038, pupil).scale.set(0.108, 0.145, 0.046);
    const shine = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    add(ball, shine, -0.034, 0.056, 0.08, pupil).scale.set(0.036, 0.043, 0.01);
    add(ball, shine, 0.038, -0.055, 0.08, pupil).scale.setScalar(0.014);
    return { e, pupil };
  });
  if (pose === 'pray') for (const s of [-1, 1]) { // closed eyes
    eyes[s < 0 ? 0 : 1].e.visible = false;
    const lid = Array.from({ length: 7 }, (_, i) => { const a = i / 6 * Math.PI, x = 0.03 + s * 0.235 - Math.cos(a) * 0.12, y = 1.05 - Math.sin(a) * 0.06; return V(x, y, onFace(x, y) + 0.012); });
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lid), 16, 0.02, 8), std('#4a1009'), 0, 0, 0);
  }
  // smiling mouth, laid on the curve of the face
  const patch = (pts, color, lift) => {
    const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), 1), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) P.setZ(i, onFace(P.getX(i), P.getY(i)) + lift);
    g.computeVertexNormals();
    const o = add(g, std(color, { side: THREE.DoubleSide, roughness: 0.7 }), 0, 0, 0); o.castShadow = false; return o;
  };
  const arc = (cx, cy, rx, ry, a, b, n = 18) => Array.from({ length: n + 1 }, (_, i) => { const t = a + (b - a) * i / n; return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]; });
  patch(arc(0.03, 0.845, 0.135, 0.16, Math.PI, Math.PI * 2).concat(arc(0.03, 0.845, 0.135, 0.03, 0, -Math.PI)), '#5c1018', 0.012);
  patch(arc(0.035, 0.735, 0.07, 0.045, 0, Math.PI * 2), '#ff7f76', 0.018);
  for (const s of [-1, 1]) {
    const cheek = new THREE.RingGeometry(0, 1, 20, 4), Q = cheek.attributes.position;
    for (let i = 0; i < Q.count; i++) { const x = 0.03 + s * 0.36 + Q.getX(i) * 0.07, y = 0.85 + Q.getY(i) * 0.038; Q.setXYZ(i, x, y, onFace(x, y) + 0.008); }
    cheek.computeVertexNormals();
    add(cheek, std('#ff9a80', { transparent: true, opacity: 0.6, roughness: 0.7 }), 0, 0, 0).castShadow = false;
    const brow = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([-0.075, 0, 0.075].map((d, i) => { const x = 0.03 + s * 0.22 + d, y = 1.285 + (i === 1 ? 0.03 : 0); return V(x, y, onFace(x, y) + 0.012); })), 10, 0.017, 8);
    add(brow, std('#8f1f10'), 0, 0, 0);
  }

  // captain's cap
  const cap = new THREE.Group(); cap.position.set(0.0, 1.41, 0.02); cap.rotation.set(-0.1, 0, -0.12); cap.scale.setScalar(0.96); face.add(cap);
  const lathe = (pts, mat) => add(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 40), mat, 0, 0, 0, cap);
  const white = std('#ffffff', { roughness: 0.7 }), navy = std('#16305c', { roughness: 0.4, side: THREE.DoubleSide }), gold = std('#f2b632', { roughness: 0.3, metalness: 0.35 });
  lathe([[0.52, 0.06], [0.55, 0.16], [0.63, 0.27], [0.645, 0.33], [0.59, 0.39], [0.36, 0.45], [0, 0.47]], white);
  lathe([[0.54, -0.05], [0.55, 0.0], [0.545, 0.1], [0.52, 0.13]], navy);
  const band = add(new THREE.TorusGeometry(0.553, 0.024, 10, 48), gold, 0, 0.045, 0, cap); band.rotation.x = Math.PI / 2;
  // visor: a curved, drooping half ring in front
  const vp = [], vi = [], A = 24, B = 6;
  for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) {
    const a = (i / A - 0.5) * 2.5, k = j / B, reach = 0.27 * Math.cos(a * 0.62 * 1.0) * k, r = 0.54 + reach;
    vp.push(Math.sin(a) * r, 0.0 - 0.13 * k * k - 0.02 * k, Math.cos(a) * r);
    if (i < A && j < B) { const n = j * (A + 1) + i; vi.push(n, n + A + 1, n + 1, n + 1, n + A + 1, n + A + 2); }
  }
  const visor = new THREE.BufferGeometry(); visor.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3)); visor.setIndex(vi); visor.computeVertexNormals();
  add(visor, navy, 0, 0, 0, cap);
  const pin = add(new THREE.CircleGeometry(0.115, 32), std('#ffffff', { map: badge(), roughness: 0.4 }), 0, 0.215, 0.605, cap); pin.rotation.x = 0.62; pin.castShadow = false;

  // compass on a ribbon
  const med = new THREE.Group(); med.position.set(0.02, 0.5, onFace(0.02, 0.5) + 0.05); med.rotation.x = -0.1; face.add(med);
  add(new THREE.TorusGeometry(0.1, 0.022, 10, 32), gold, 0, 0, 0, med);
  add(new THREE.CircleGeometry(0.1, 32), std('#ffffff', { map: compassFace(), roughness: 0.25 }), 0, 0, 0.006, med);

  if (pose === 'phone') {
    const phone = new THREE.Group(); phone.position.set(-0.84, 0.98, 0.76).sub(arms.rest[4].userData.at); phone.rotation.set(-0.12, 0.35, 0.1); arms.rest[4].add(phone);
    add(new THREE.BoxGeometry(0.34, 0.58, 0.04), std('#1b2230', { roughness: 0.3 }), 0, 0, 0, phone);
    const screen = add(new THREE.PlaneGeometry(0.29, 0.51), new THREE.MeshBasicMaterial({ map: phoneScreen() }), 0, 0, 0.022, phone); screen.castShadow = false;
  }

  const rest = bones.map(b => b.rotation.clone());
  let hello = 0, blink = 2, look = { x: 0, y: 0 };
  return {
    group: root, bones: bones.length,
    /** Wave quickly (when tapped). */
    greet() { hello = 1; },
    update(t, dt, aim) {
      hello = Math.max(0, hello - dt * 0.4);
      const h = THREE.MathUtils.smoothstep(hello, 0, 0.3);
      const calm = pose === 'drive' || pose === 'pray' ? 0.12 : 1; // hands stay on the wheel, or folded
      const turn = (b, x, y, z, arm) => { if (arm && (pose !== 'phone' || arm === 'rest')) { const c = pose === 'phone' ? 0.3 : calm; x *= c; y *= c; z *= c; } const r = rest[bones.indexOf(b)]; b.rotation.set(r.x + x, r.y + y, r.z + z); };
      const br = Math.sin(t * 1.8);
      body[0].scale.set(1 + br * 0.008, 1 - br * 0.012 + h * 0.05 * Math.sin(t * 10), 1 + br * 0.008);
      turn(body[0], 0, 0, Math.sin(t * 0.9) * 0.03);
      turn(body[1], look.y * 0.12, look.x * 0.22, Math.sin(t * 0.9 + 0.7) * 0.035 + h * Math.sin(t * 7) * 0.05);
      turn(body[2], Math.sin(t * 1.3) * 0.04, 0, Math.sin(t * 1.1) * 0.06);
      turn(body[3], Math.sin(t * 1.3 - 0.6) * 0.09, 0, Math.sin(t * 1.1 - 0.7) * 0.12);
      arms.wave.forEach((b, i) => turn(b, 0, Math.sin(t * 1.4 - i * 0.5) * 0.03, Math.sin(t * (2.2 + h * 0) - i * 0.55) * (0.035 + i * 0.018) + h * Math.sin(t * 9 - i * 0.6) * (i > 0 ? 0.13 : 0.03), 'wave'));
      arms.rest.forEach((b, i) => turn(b, 0, Math.sin(t * 1.1 - i * 0.5) * 0.04, Math.sin(t * 1.5 - i * 0.6 + 1) * (0.02 + i * 0.022), 'rest'));
      if (arms.back) arms.back.forEach((b, i) => turn(b, Math.sin(t * 1.2 - i * 0.6) * 0.04, 0, Math.sin(t * 1.3 - i * 0.65 + 2) * (0.03 + i * 0.026)));
      ['d1', 'd2', 'd3'].forEach((n, k) => arms[n] && arms[n].forEach((b, i) => { if (i > 1) turn(b, Math.sin(t * 1.4 - i * 0.7 + k) * 0.035, 0, Math.sin(t * 1.6 - i * 0.7 + k * 1.7) * 0.05 * (i - 1)); }));
      look.x += (aim.x - look.x) * Math.min(1, dt * 4); look.y += (aim.y - look.y) * Math.min(1, dt * 4);
      blink -= dt; if (blink < -0.16) blink = 2 + Math.random() * 3.5;
      const open = blink < 0 ? Math.max(0.08, Math.abs(blink + 0.08) / 0.08) : 1;
      eyes.forEach(o => { o.e.scale.y = open; o.pupil.position.set(look.x * 0.026, -look.y * 0.024, 0); });
      med.rotation.z = Math.sin(t * 1.6) * 0.08;
    }
  };
}

/* Vehicles of Captain CUMIE for CUMIE Darat. Every one drives towards +z, wheels on y = 0, about 3 units long. */
import * as THREE from 'three';
import * as T from './textures.js';
import { createSquid } from './squid.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
let M = null;
function materials() {
  if (M) return M;
  const leather = T.leatherNormals();
  M = {
    red: new THREE.MeshPhysicalMaterial({ color: '#e0261c', roughness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.15 }),
    blue: new THREE.MeshPhysicalMaterial({ color: '#1f5fc4', roughness: 0.4, clearcoat: 0.5 }),
    cream: new THREE.MeshStandardMaterial({ color: '#f6f1e4', roughness: 0.55 }),
    seat: new THREE.MeshStandardMaterial({ color: '#7a4a2b', roughness: 0.7, normalMap: leather }),
    tyre: new THREE.MeshStandardMaterial({ color: '#23262b', roughness: 0.9, normalMap: T.tyreNormals(), normalScale: new THREE.Vector2(1.4, 1.4) }),
    hub: new THREE.MeshStandardMaterial({ map: T.hubColor(), roughness: 0.4 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.6 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#d6dde4', roughness: 0.25, metalness: 0.5 }),
    glass: new THREE.MeshStandardMaterial({ color: '#bfe3ff', roughness: 0.1, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#ffe9a8', emissiveIntensity: 0.2 }),
    tail: new THREE.MeshStandardMaterial({ color: '#8c1410', emissive: '#ff2a1a', emissiveIntensity: 0.25 }),
    badge: new THREE.MeshStandardMaterial({ map: T.badge(), roughness: 0.4 })
  };
  return M;
}

/** kind: car | truck | moto | bike | foot */
export function createVehicle(kind) {
  const m = materials(), g = new THREE.Group(), wheels = [];
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = g) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
  const rod = (a, b, r, mat, parent = g) => add(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, r, 10), mat, 0, 0, 0, parent);
  const wheel = (x, z, r, w) => {
    const o = new THREE.Group(); o.position.set(x, r, z); g.add(o); wheels.push({ o, r });
    add(new THREE.TorusGeometry(r - w * 0.42, w * 0.5, 14, 32).rotateY(Math.PI / 2).scale(w > 0.15 ? 1.15 : 1, 1, 1), m.tyre, 0, 0, 0, o);
    add(new THREE.CylinderGeometry(r - w * 0.7, r - w * 0.7, w * 0.9, 28).rotateZ(Math.PI / 2), m.hub, 0, 0, 0, o);
    return o;
  };
  /** Side view (z along, y up) pulled out to the given width, with soft edges. */
  const slab = (pts, width, mat, bevel = 0.1) => {
    const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); s.splineThru(pts.slice(1).concat([pts[0]]).map(p => new THREE.Vector2(p[0], p[1])));
    const geo = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 40 }).translate(0, 0, -width / 2 + bevel).rotateY(-Math.PI / 2);
    return add(geo, mat);
  };
  const lamp = (x, y, z, r, mat = m.lamp) => add(new THREE.SphereGeometry(r, 16, 12).scale(1, 1, 0.5), mat, x, y, z);
  const driver = (y, z, s, pose = 'drive') => { const q = createSquid(pose); q.group.position.set(0, y, z); q.group.scale.setScalar(s); g.add(q.group); return q; };
  let squid, length = 3.2, steer = null;

  if (kind === 'car') {
    slab([[-1.42, 0.42], [-1.45, 0.78], [-1.05, 0.95], [-0.62, 0.84], [-0.1, 0.7], [0.35, 0.86], [0.8, 0.9], [1.3, 0.76], [1.46, 0.48], [1.3, 0.3], [0, 0.26], [-1.25, 0.28]], 1.42, m.red, 0.14);
    for (const x of [-0.72, 0.72]) for (const z of [-0.92, 0.95]) { wheel(x, z, 0.36, 0.26); add(new THREE.SphereGeometry(0.5, 24, 12, 0, 7, 0, Math.PI * 0.42).scale(0.42, 0.98, 1.02), m.red, x * 0.97, 0.36, z); }
    add(new THREE.BoxGeometry(1.0, 0.62, 0.16, 6, 6, 1), m.seat, 0, 0.95, -0.72).rotation.x = -0.18;
    const frame = new THREE.CatmullRomCurve3([V(-0.62, 0.84, 0.52), V(-0.56, 1.22, 0.36), V(0, 1.3, 0.36), V(0.56, 1.22, 0.36), V(0.62, 0.84, 0.52)]);
    add(new THREE.TubeGeometry(frame, 30, 0.03, 8), m.chrome);
    const gl = add(new THREE.PlaneGeometry(1.1, 0.42), m.glass, 0, 1.04, 0.45); gl.rotation.x = -0.38; gl.castShadow = false;
    for (const s of [-1, 1]) { lamp(s * 0.46, 0.66, 1.57, 0.15); lamp(s * 0.5, 0.68, -1.6, 0.1, m.tail); add(new THREE.SphereGeometry(0.08, 12, 8), m.chrome, s * 0.8, 1.0, 0.45); }
    rod(V(-0.62, 0.42, 1.5), V(0.62, 0.42, 1.5), 0.055, m.chrome); rod(V(-0.62, 0.42, -1.5), V(0.62, 0.42, -1.5), 0.055, m.chrome);
    add(new THREE.CircleGeometry(0.17, 28).rotateX(-1.35), m.badge, 0, 1.045, 0.86);
    steer = add(new THREE.TorusGeometry(0.2, 0.025, 8, 24), m.dark, 0, 1.0, 0.16); steer.rotation.x = -0.5;
    squid = driver(0.42, -0.34, 0.86);
  } else if (kind === 'truck') {
    length = 3.9;
    slab([[0.62, 0.4], [0.6, 1.3], [0.78, 1.42], [1.3, 1.38], [1.52, 0.95], [1.8, 0.82], [1.84, 0.45]], 1.4, m.blue, 0.12);
    add(new THREE.BoxGeometry(1.0, 0.16, 3.4), m.dark, 0, 0.42, 0);
    add(new THREE.BoxGeometry(1.5, 1.25, 2.2), m.cream, 0, 1.15, -0.72);
    for (const s of [-1, 1]) { add(new THREE.CircleGeometry(0.42, 40).rotateY(s * Math.PI / 2), m.badge, s * 0.756, 1.2, -0.72).castShadow = false; lamp(s * 0.45, 0.68, 1.97, 0.13); lamp(s * 0.6, 0.62, -1.84, 0.09, m.tail); for (const z of [-1.25, 1.2]) wheel(s * 0.66, z, 0.4, 0.28); }
    const gl = add(new THREE.PlaneGeometry(1.1, 0.4), m.dark, 0, 1.2, 1.53); gl.rotation.x = -0.5;
    add(new THREE.BoxGeometry(1.52, 0.1, 2.22), m.red, 0, 0.6, -0.72); add(new THREE.CircleGeometry(0.4, 40).rotateY(Math.PI), m.badge, 0, 1.2, -1.825).castShadow = false;
    squid = driver(1.18, 0.86, 0.82); // looks out through the roof, like in a cartoon
  } else if (kind === 'moto') {
    length = 2.5;
    wheel(0, 0.98, 0.36, 0.2); wheel(0, -0.85, 0.36, 0.22);
    slab([[-1.18, 0.62], [-1.0, 0.9], [-0.3, 0.86], [-0.12, 0.5], [0.45, 0.42], [0.62, 0.95], [0.72, 0.95], [0.68, 0.32], [0, 0.26], [-0.9, 0.44]], 0.5, m.red, 0.1);
    add(new THREE.CapsuleGeometry(0.17, 0.6, 8, 18).rotateX(Math.PI / 2).scale(1.25, 0.6, 1), m.seat, 0, 1.0, -0.62);
    rod(V(0, 0.36, 0.98), V(0, 1.2, 0.62), 0.05, m.chrome); rod(V(-0.4, 1.24, 0.55), V(0.4, 1.24, 0.55), 0.035, m.dark);
    add(new THREE.SphereGeometry(0.42, 20, 8, 0, 7, 0, Math.PI * 0.36).scale(0.36, 1, 1), m.red, 0, 0.38, 0.98);
    lamp(0, 1.05, 0.76, 0.15); lamp(0, 0.78, -1.25, 0.08, m.tail); add(new THREE.CircleGeometry(0.14, 24), m.badge, 0, 0.72, 0.8).rotation.x = -0.1;
    squid = driver(0.62, -0.5, 0.86);
  } else if (kind === 'bike') {
    length = 2.5;
    for (const z of [0.85, -0.85]) { const o = new THREE.Group(); o.position.set(0, 0.5, z); g.add(o); wheels.push({ o, r: 0.5 }); add(new THREE.TorusGeometry(0.46, 0.045, 10, 40).rotateY(Math.PI / 2), m.tyre, 0, 0, 0, o); for (let i = 0; i < 6; i++) rod(V(0, Math.cos(i * 0.5236) * 0.44, Math.sin(i * 0.5236) * 0.44), V(0, -Math.cos(i * 0.5236) * 0.44, -Math.sin(i * 0.5236) * 0.44), 0.01, m.chrome, o); }
    const P = { bb: V(0, 0.45, -0.08), seat: V(0, 0.98, -0.32), head: V(0, 1.05, 0.58), rear: V(0, 0.5, -0.85), front: V(0, 0.5, 0.85) };
    [[P.bb, P.seat], [P.bb, P.head], [P.seat, P.head], [P.rear, P.bb], [P.rear, P.seat], [P.front, V(0, 1.25, 0.5)]].forEach(([a, b]) => rod(a, b, 0.04, m.red));
    rod(V(-0.36, 1.27, 0.46), V(0.36, 1.27, 0.46), 0.03, m.dark); add(new THREE.SphereGeometry(0.16, 16, 10).scale(1, 0.45, 1.4), m.seat, 0, 1.03, -0.34); lamp(0, 1.12, 0.66, 0.08);
    squid = driver(0.76, -0.4, 0.8);
  } else { length = 1.9; squid = driver(0.18, 0, 1, 'sail'); }

  return {
    group: g, length, squid,
    /** dist = metres of road rolled since the last frame (in model units), bend = steering -1..1 */
    update(t, dt, roll, bend, aim) {
      wheels.forEach(w => { w.o.rotation.x += roll / w.r; });
      if (steer) steer.rotation.z = -bend * 0.8;
      const bump = Math.min(1, Math.abs(roll) * 8);
      g.position.y = Math.sin(t * 17) * 0.012 * bump + (kind === 'foot' ? Math.abs(Math.sin(t * 5)) * 0.1 * bump : 0);
      g.rotation.z = (kind === 'moto' || kind === 'bike' ? -0.35 : 0.07) * bend;
      squid.update(t, dt, aim);
    }
  };
}
export function vehicleLights(night) { const m = materials(); m.lamp.emissiveIntensity = 0.2 + night * 1.2; m.tail.emissiveIntensity = 0.25 + night * 1.1; }

/** Destination: the red map pin of the CUMIE logo. */
export function createPin() {
  const g = new THREE.Group(), red = new THREE.MeshPhysicalMaterial({ color: '#e5231b', roughness: 0.3, clearcoat: 0.8 });
  const pts = [[0, 0], [0.09, 0.22], [0.3, 0.66], [0.52, 1.06], [0.6, 1.4], [0.52, 1.74], [0.3, 1.95], [0, 2.02]].map(p => new THREE.Vector2(p[0], p[1]));
  const body = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(40), 36), red); body.castShadow = true; body.scale.z = 0.62; g.add(body);
  for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.CircleGeometry(0.34, 32), materials().badge); b.position.set(0, 1.4, s * 0.385); if (s < 0) b.rotation.y = Math.PI; g.add(b); }
  return g;
}

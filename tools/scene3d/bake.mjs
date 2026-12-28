/*
 * Light baking for the island. For every texel of the ground it traces rays and stores
 *   sky.png  - how much of the sky is visible (soft shade below palms, around the lighthouse)
 *   lamp.png - warm light from the beach lamp and the lighthouse window, with shadows
 * The result never changes, so the phone only reads two small pictures. Run: npm run bake
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { ISLAND, PALMS, TOWER, LAMP, groundHeight } from './src/island.js';

const N = 128, RAYS = 220, half = ISLAND.r;
const crown = PALMS.map(p => ({ x: p.x + p.lx, z: p.z + p.lz, y: groundHeight(p.x, p.z) + p.h, r: 0.85 }));

// heights are read from a table: computing them for every step of every ray would take minutes
const M = 384, table = new Float32Array(M * M);
for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) table[j * M + i] = groundHeight((i / (M - 1) * 2 - 1) * half, (j / (M - 1) * 2 - 1) * half);
const top = table.reduce((a, b) => Math.max(a, b)), towerFoot = groundHeight(TOWER.x, TOWER.z), palmFoot = PALMS.map(p => groundHeight(p.x, p.z));
const ground = (x, z) => { const i = Math.round((x / half + 1) / 2 * (M - 1)), j = Math.round((z / half + 1) / 2 * (M - 1)); return i < 0 || j < 0 || i >= M || j >= M ? -1 : table[j * M + i]; };

/** Part of the light that gets through from o along d, up to distance max. */
function trace(o, d, max) {
  let light = 1;
  // palm crowns: flat discs that let some light through
  for (const c of crown) {
    if (d[1] <= 0.01) continue;
    const t = (c.y - o[1]) / d[1]; if (t <= 0 || t > max) continue;
    const q = Math.hypot(o[0] + d[0] * t - c.x, o[2] + d[2] * t - c.z) / c.r;
    if (q < 1) light *= 0.3 + 0.5 * q * q;
  }
  for (let t = 0.04; t < Math.min(max, 5); t += 0.045) {
    const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
    if (y > 4) break;
    if (y < top && y < ground(x, z)) return 0;
    if (Math.hypot(x - TOWER.x, z - TOWER.z) < TOWER.r && y < towerFoot + TOWER.h) return 0;
    for (let q = 0; q < PALMS.length; q++) {
      const p = PALMS[q], g = palmFoot[q], k = (y - g) / p.h;
      if (k > 0 && k < 1 && Math.hypot(x - p.x - p.lx * k * k, z - p.z - p.lz * k * k) < 0.055) return 0;
    }
  }
  return light;
}
const lamps = [
  { p: [LAMP.x, groundHeight(LAMP.x, LAMP.z) + LAMP.h, LAMP.z], c: [1, 0.62, 0.26], k: 0.34 },
  { p: [TOWER.x - 0.2, groundHeight(TOWER.x, TOWER.z) + 0.75, TOWER.z + 0.5], c: [1, 0.7, 0.36], k: 0.16 }
];
const sky = new Uint8Array(N * N), lamp = new Uint8Array(N * N * 3);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = ((i + 0.5) / N * 2 - 1) * half, z = ((j + 0.5) / N * 2 - 1) * half, e = 0.03;
  const y = groundHeight(x, z);
  if (y < -0.09) { sky[j * N + i] = 255; continue; } // under water, never seen
  let n = [groundHeight(x - e, z) - groundHeight(x + e, z), 2 * e, groundHeight(x, z - e) - groundHeight(x, z + e)];
  const l = Math.hypot(...n); n = n.map(v => v / l);
  const o = [x + n[0] * 0.02, y + n[1] * 0.02, z + n[2] * 0.02];
  let sum = 0;
  for (let r = 0; r < RAYS; r++) { // cosine-weighted directions (golden spiral) around the normal
    const u = (r + 0.5) / RAYS, a = r * 2.399963 + i * 1.7 + j * 2.3, s = Math.sqrt(u);
    const h = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let t = [n[1] * h[2] - n[2] * h[1], n[2] * h[0] - n[0] * h[2], n[0] * h[1] - n[1] * h[0]];
    const tl = Math.hypot(...t); t = t.map(v => v / tl);
    const b = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
    const c = Math.sqrt(1 - u);
    sum += trace(o, [0, 1, 2].map(k => t[k] * Math.cos(a) * s + b[k] * Math.sin(a) * s + n[k] * c), 9);
  }
  sky[j * N + i] = Math.round(255 * sum / RAYS);
  const rgb = [0, 0, 0];
  for (const L of lamps) {
    const v = L.p.map((q, k) => q - o[k]), dist = Math.hypot(...v), d = v.map(q => q / dist);
    const cos = Math.max(0, d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
    if (!cos) continue;
    const e2 = L.k * cos * trace(o, d, dist) / (dist * dist + 0.05);
    for (let k = 0; k < 3; k++) rgb[k] += e2 * L.c[k];
  }
  for (let k = 0; k < 3; k++) lamp[(j * N + i) * 3 + k] = Math.round(255 * Math.min(1, rgb[k]) ** (1 / 2.2));
}

function png(file, data, ch) {
  const crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xEDB88320 : 0); } return ~c >>> 0; };
  const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(N); head.writeUInt32BE(N, 4); head[8] = 8; head[9] = ch === 3 ? 2 : 0;
  const raw = Buffer.alloc(N * (N * ch + 1));
  for (let y = 0; y < N; y++) Buffer.from(data.buffer, y * N * ch, N * ch).copy(raw, y * (N * ch + 1) + 1);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
  console.log(file, fs.statSync(file).size, 'bytes');
}
fs.mkdirSync('src/baked', { recursive: true });
png('src/baked/sky.png', sky, 1);
png('src/baked/lamp.png', lamp, 3);

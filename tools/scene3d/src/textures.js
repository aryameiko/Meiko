/* Every picture in the scene is drawn here at start, so nothing extra has to be downloaded. */
import * as THREE from 'three';
import { noise } from './island.js';

export function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
export function texture(c, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
/** Tileable noise with a few octaves, 0..1; u/v in 0..1. */
function tile(u, v, f, oct = 4) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) {
    const x = u * f, y = v * f, bx = u, by = v, k = o * 17;
    s += a * ((noise(x + k, y + k) * (1 - bx) + noise(x - f + k, y + k) * bx) * (1 - by) + (noise(x + k, y - f + k) * (1 - bx) + noise(x - f + k, y - f + k) * bx) * by);
    n += a; a *= 0.5; f *= 2;
  }
  return s / n;
}
/** Normal map: turns a height function (u,v -> 0..1) into the direction every pixel faces. */
export function normalMap(size, strength, height) {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = height(x / size, y / size);
  return texture(canvas(size, size, g => {
    const im = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const at = (i, j) => H[((j + size) % size) * size + (i + size) % size];
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), p = (y * size + x) * 4;
      im.data[p] = (dx / l * 0.5 + 0.5) * 255; im.data[p + 1] = (dy / l * 0.5 + 0.5) * 255; im.data[p + 2] = (1 / l * 0.5 + 0.5) * 255; im.data[p + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }), { srgb: false, repeat: true });
}
export const waveNormals = () => normalMap(256, 7, (u, v) => tile(u, v, 6, 4));
export const sandNormals = () => normalMap(256, 5, (u, v) => tile(u, v, 10, 4) * 0.8 + 0.2 * Math.sin((v * 14 + tile(u, v, 4, 2) * 2) * Math.PI * 2));

const PLANKS = 5;
function plankHeight(u, v) {
  const p = v * PLANKS, f = p - Math.floor(p), row = Math.floor(p);
  const edge = Math.min(1, Math.min(f, 1 - f) * 14);              // groove between two planks
  const joint = Math.abs(((u * 2 + row * 0.37) % 1) - 0.5) < 0.006 ? 0 : 1; // end of a plank
  const grain = 0.5 + 0.5 * Math.sin((f * 5 + noise(u * 14, row * 9 + f * 3) * 2.6) * 6.28);
  return Math.min(edge, joint) * 0.8 + grain * 0.12;
}
export const woodNormals = () => normalMap(256, 3, plankHeight);
export const woodColor = () => texture(canvas(256, 256, (g, w, h) => {
  const im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h, row = Math.floor(v * PLANKS), k = (0.42 + 0.58 * plankHeight(u, v)) * (0.86 + 0.2 * noise(row * 7.3, 3)) * (0.9 + 0.2 * noise(u * 30, v * 60));
    const p = (y * w + x) * 4;
    im.data[p] = 246 * k; im.data[p + 1] = 160 * k; im.data[p + 2] = 88 * k; im.data[p + 3] = 255;
  }
  g.putImageData(im, 0, 0);
}), { repeat: true });

/** Sand at the shore, grass on top. h = ground height per u/v. */
export const islandColor = h => texture(canvas(256, 256, (g, w) => {
  const im = g.createImageData(w, w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const n = noise(x / 9, y / 9) * 0.6 + noise(x / 3, y / 3) * 0.4, top = Math.min(1, Math.max(0, (h(x / w, y / w) - 0.24 + (n - 0.5) * 0.16) / 0.07));
    const s = 0.88 + n * 0.2, wet = Math.min(1, Math.max(0.62, h(x / w, y / w) * 6 + 0.55)), p = (y * w + x) * 4;
    const sand = [240 * s * wet, 212 * s * wet, 152 * s * wet], grass = [92 * s + 24 * n, 158 * s, 62 * s];
    for (let k = 0; k < 3; k++) im.data[p + k] = sand[k] * (1 - top) + grass[k] * top;
    im.data[p + 3] = 255;
  }
  g.putImageData(im, 0, 0);
}));

/** Alpha cutout: one palm leaf. Everything outside the leaflets is transparent and is cut away. */
export const palmLeaf = () => texture(canvas(256, 128, (g, w, h) => {
  const mid = h / 2;
  g.lineCap = 'round';
  for (let i = 0; i < 34; i++) for (const s of [-1, 1]) {
    const t = i / 34, x = 8 + t * (w - 30), len = mid * 0.96 * Math.pow(Math.sin(Math.PI * (0.12 + t * 0.84)), 0.6);
    g.beginPath(); g.moveTo(x, mid); g.quadraticCurveTo(x + 10, mid + s * len * 0.6, x + 24, mid + s * len);
    g.strokeStyle = `hsl(${104 - t * 22} ${55 + (i % 3) * 5}% ${27 + (i % 4) * 4 + (s > 0 ? 4 : 0)}%)`; g.lineWidth = 5.4 - t * 1.6; g.stroke();
  }
  g.strokeStyle = '#b6b45a'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, mid); g.lineTo(w - 12, mid); g.stroke();
}));
export const barkColor = () => texture(canvas(32, 128, (g, w, h) => {
  for (let y = 0; y < h; y++) { const k = y % 16 / 16; g.fillStyle = `hsl(31 32% ${30 + k * 22}%)`; g.fillRect(0, y, w, 1); }
}), { repeat: true });
export const towerColor = () => texture(canvas(64, 256, (g, w, h) => {
  g.fillStyle = '#f6f3ec'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#d8372c'; for (const y of [0.1, 0.42, 0.74]) g.fillRect(0, y * h, w, h * 0.16);
  g.fillStyle = '#23405f'; g.fillRect(42, h * 0.62, 9, 20); g.fillRect(42, h * 0.3, 9, 16); g.fillRect(41, h * 0.91, 12, 24);
}));

/** Camera projection: a painted view of far mountains. The scene throws it, like a slide projector, onto simple shapes. */
export const mountainPainting = () => texture(canvas(1024, 256, (g, w, h) => {
  const ridge = (base, amp, f, seed) => x => h - (base + amp * (noise(x / w * f + seed, seed) * 0.62 + noise(x / w * f * 2.7 + seed, seed) * 0.27 + noise(x / w * f * 8 + seed, seed) * 0.11));
  const layer = (r, top, bottom, trees) => {
    g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 2) g.lineTo(x, r(x)); g.lineTo(w, h); g.closePath();
    const gr = g.createLinearGradient(0, h * 0.1, 0, h); gr.addColorStop(0, top); gr.addColorStop(1, bottom); g.fillStyle = gr; g.fill();
    if (trees) for (let i = 0; i < trees; i++) { const x = noise(i * 3.7, 2) * w, y0 = r(x), y = y0 + noise(i, 8) * (h - y0); g.fillStyle = `rgba(${20 + i % 30},${70 + i % 50},${60},.35)`; g.beginPath(); g.ellipse(x, y, 7, 4, 0, 0, 7); g.fill(); }
  };
  const a = ridge(40, 210, 5, 3);
  layer(a, '#7f9fc4', '#b9cfe2');
  g.save(); g.globalCompositeOperation = 'source-atop'; g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 3; // light on the ridges
  for (let x = 0; x < w; x += 13) { const y = a(x); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 14 + noise(x, 1) * 20, y + 20 + noise(x, 5) * 46); g.stroke(); }
  g.restore();
  layer(ridge(16, 130, 9, 11), '#4f8089', '#8fb7bd', 260);
  layer(ridge(4, 62, 15, 23), '#33705c', '#6fa58f', 500);
}));
export const cloud = seed => texture(canvas(256, 128, (g, w, h) => {
  for (let i = 0; i < 26; i++) {
    const t = noise(i * 1.7 + seed, seed), x = w * (0.2 + 0.6 * t), r = 14 + 26 * Math.sin(Math.PI * t) * noise(i, seed + 4) + 8, y = h * 0.66 - r * 0.6 * noise(i + 3, seed);
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}));

/** Sprite animation: 8 drawings of a flying gull in a row; the scene shows them one after another. */
export const GULL_FRAMES = 8;
export const gullSheet = () => texture(canvas(128 * GULL_FRAMES, 128, g => {
  for (let i = 0; i < GULL_FRAMES; i++) {
    const a = Math.cos(i / GULL_FRAMES * Math.PI * 2), cx = i * 128 + 64, cy = 66 - a * 4;
    const wing = (s, col) => {
      const mx = cx + s * 26, my = cy - 16 * a - 8, tx = cx + s * 56, ty = cy - 34 * a + 2;
      g.beginPath(); g.moveTo(cx, cy - 6); g.quadraticCurveTo(mx, my - 9, tx, ty); g.quadraticCurveTo(mx, my + 7, cx, cy + 6); g.closePath(); g.fillStyle = col; g.fill();
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx - s * 13, ty + a * 8 - 5); g.lineTo(tx - s * 12, ty + a * 8 + 3); g.closePath(); g.fillStyle = '#39424f'; g.fill();
    };
    wing(-1, '#dfe6ee'); wing(1, '#f7fafc');
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx, cy + 1, 9, 13, 0, 0, 7); g.fill();
    g.fillStyle = '#f4a62a'; g.beginPath(); g.moveTo(cx - 3, cy + 11); g.lineTo(cx + 3, cy + 11); g.lineTo(cx, cy + 20); g.fill();
  }
}));
/** Sprite animation: water splash at the bow, 8 drawings. */
export const SPLASH_FRAMES = 8;
export const splashSheet = () => texture(canvas(128 * SPLASH_FRAMES, 128, g => {
  for (let i = 0; i < SPLASH_FRAMES; i++) {
    const t = 0.16 + 0.84 * i / (SPLASH_FRAMES - 1), fade = Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1));
    g.save(); g.beginPath(); g.rect(i * 128, 0, 128, 128); g.clip();
    for (let d = 0; d < 26; d++) {
      const a = Math.PI * (0.12 + 0.76 * noise(d * 2.3, 5)), sp = 60 + 75 * noise(d, 9), x = i * 128 + 64 + Math.cos(a) * sp * t * 0.75, y = 112 - Math.sin(a) * sp * t * 1.5 + 95 * t * t;
      g.fillStyle = `rgba(255,255,255,${0.85 * fade})`; g.beginPath(); g.arc(x, y, (1 - t * 0.6) * (3 + 5 * noise(d, 2)), 0, 7); g.fill();
    }
    g.fillStyle = `rgba(255,255,255,${0.5 * fade})`; g.beginPath(); g.ellipse(i * 128 + 64, 112, 20 + 36 * t, 9 * (1 - t * 0.5), 0, 0, 7); g.fill();
    g.restore();
  }
}));

export const badge = () => texture(canvas(128, 128, g => {
  g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 64, 0, 7); g.fill();
  g.fillStyle = '#1f5fc4'; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 52, 25, Math.PI * 0.85, Math.PI * 2.15); g.quadraticCurveTo(80, 82, 64, 104); g.quadraticCurveTo(48, 82, 41, 63); g.fill();
  g.fillStyle = '#1f5fc4'; g.beginPath(); g.arc(64, 52, 10, 0, 7); g.fill();
}));
export const compassFace = () => texture(canvas(128, 128, g => {
  g.fillStyle = '#12294a'; g.fillRect(0, 0, 128, 128); g.translate(64, 64); g.strokeStyle = '#e9d18a'; g.lineWidth = 4;
  for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.beginPath(); g.moveTo(0, -56); g.lineTo(0, i % 3 ? -48 : -42); g.stroke(); }
  g.rotate(0.7); g.fillStyle = '#ff5a3c'; g.beginPath(); g.moveTo(0, -42); g.lineTo(11, 0); g.lineTo(-11, 0); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, 42); g.lineTo(11, 0); g.lineTo(-11, 0); g.fill();
}));

export const phoneScreen = () => texture(canvas(128, 224, (g, w, h) => {
  g.fillStyle = '#e9f0f4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1a3863'; g.fillRect(0, 0, w, 34);
  const bubble = (x, y, bw, c) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, bw, 26, 11); g.fill(); g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(x + 12, y + 11, bw - 24, 4); };
  bubble(10, 48, 74, '#8fa3b8'); bubble(38, 84, 80, '#f2662f'); bubble(10, 120, 60, '#8fa3b8'); bubble(48, 156, 70, '#f2662f'); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(8, 194, 112, 22, 11); g.fill();
}));

/* ---------- vehicles ---------- */
export const tyreNormals = () => { const t = normalMap(128, 4, (u, v) => (Math.abs((u * 24 + Math.abs(v - 0.5) * 3) % 1 - 0.5) < 0.17 ? 0 : 1) * (Math.abs(v - 0.5) < 0.04 ? 0.2 : 1)); return t; };
export const hubColor = () => texture(canvas(128, 128, g => {
  g.fillStyle = '#20252c'; g.fillRect(0, 0, 128, 128); g.translate(64, 64);
  g.fillStyle = '#e8edf2'; g.beginPath(); g.arc(0, 0, 44, 0, 7); g.fill(); g.fillStyle = '#59636f';
  for (let i = 0; i < 5; i++) { g.rotate(Math.PI * 0.4); g.beginPath(); g.ellipse(0, -26, 7, 12, 0, 0, 7); g.fill(); }
  g.fillStyle = '#d8372c'; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill();
}));
export const leatherNormals = () => normalMap(128, 3, (u, v) => { const x = (u * 6) % 1 - 0.5, y = (v * 6) % 1 - 0.5; return Math.min(1, 1.6 - Math.max(Math.abs(x + y), Math.abs(x - y)) * 1.7) * 0.8 + noise(u * 40, v * 40) * 0.12; });
/** Light of the head lamps on the road. */
export const beam = () => texture(canvas(64, 128, (g, w, h) => {
  for (let y = 0; y < h; y++) { const k = y / h, half = w * (0.12 + 0.36 * (1 - k)), a = Math.pow(k, 1.6) * 0.8, gr = g.createLinearGradient(w / 2 - half, 0, w / 2 + half, 0); gr.addColorStop(0, 'rgba(255,236,190,0)'); gr.addColorStop(0.5, `rgba(255,236,190,${a})`); gr.addColorStop(1, 'rgba(255,236,190,0)'); g.fillStyle = gr; g.fillRect(0, y, w, 1); }
}));

/* Shape of the island. Shared by the scene and by bake.mjs, so the baked light always fits the ground. */
export const ISLAND = { x: 3.1, z: -5.2, r: 2.7 };
/** Palm trees: foot x/z (island space), lean x/z, height. */
export const PALMS = [
  { x: -1.25, z: 0.75, lx: -0.55, lz: 0.25, h: 1.9 },
  { x: -0.55, z: 0.25, lx: 0.2, lz: 0.3, h: 2.35 },
  { x: 1.55, z: 0.55, lx: 0.55, lz: 0.15, h: 1.75 }
];
export const TOWER = { x: 0.55, z: -0.35, r: 0.3, h: 2.1 };
export const LAMP = { x: -0.2, z: 1.15, h: 0.5 };

function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), f = x - xi, g = y - yi;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) + (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v;
}
/** Ground height at island-space x/z; below 0 is under water. */
export function groundHeight(x, z) {
  const d = Math.hypot(x, z * 1.15) / ISLAND.r;
  const base = 0.62 * Math.pow(Math.max(0, 1 - d * d), 0.9);
  const hill = 0.38 * Math.exp(-((x - 0.55) ** 2 + (z + 0.45) ** 2) / 0.7);
  return base + hill + (noise(x * 2.3 + 9, z * 2.3 + 4) - 0.5) * 0.14 * Math.min(1, base * 4) - 0.1;
}

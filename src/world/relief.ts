/** The shapes the ground's made from. */

/** 0 up to `a`, 1 from `b` on, and an easy curve between. */
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Smooth value noise, about −1..1. */
export function noise(x: number, z: number): number {
  const hash = (i: number, j: number) => {
    let h = (i * 374761393 + j * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) & 0xffff) / 0x8000 - 1;
  };
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u;
  const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
  return a + (b - a) * v;
}

export const fbm = (x: number, z: number) => noise(x / 180, z / 180) * 0.6 + noise(x / 70, z / 70) * 0.3 + noise(x / 25, z / 25) * 0.1;

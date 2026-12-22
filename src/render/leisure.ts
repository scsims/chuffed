import type { Park } from '../world';
import { blockFramer, box, type Key, type MeshBuilder } from './cityMesh';
import type { V3 } from './kit';

/**
 * The rest of what there was to do of a fine afternoon: bowling greens and
 * tennis courts in the parks, cricket grounds, and at the resorts an
 * open-air pool and a funfair.
 */

type Build = (k: Key) => MeshBuilder;
type Place = (x: number, y: number, z: number) => V3;
type Paint = readonly [number, number, number];

const WHITE: Paint = [0.82, 0.8, 0.74];
const CREAM: Paint = [0.75, 0.66, 0.46];
const RED: Paint = [0.42, 0.05, 0.04];
const GREEN: Paint = [0.05, 0.2, 0.11];
const BLUE: Paint = [0.06, 0.16, 0.34];
const YELLOW: Paint = [0.66, 0.42, 0.06];
const TIMBER: Paint = [0.32, 0.25, 0.17];
const COLOURS = [RED, YELLOW, GREEN, BLUE];

const flat = (m: MeshBuilder, P: Place, x0: number, x1: number, z0: number, z1: number, y: number, tint = 1) => m.quad(P(x0, y, z0), P(x0, y, z1), P(x1, y, z1), P(x1, y, z0), [0, 0, 1, 1], tint);

/** Paintwork of a colour. */
const painted = (b: Build, c: Paint): MeshBuilder => {
  const m = b('paintwork');
  m.wash = c;
  return m;
};

/** An upright drum or cone, in `n` flat sides, each in the next of the colours. */
function drum(b: Build, P: Place, x: number, y: number, z: number, r0: number, r1: number, h: number, n: number, colours: Paint[]): void {
  for (let i = 0; i < n; i++) {
    const [a, c] = [(i / n) * 2 * Math.PI, ((i + 1) / n) * 2 * Math.PI];
    const at = (k: number, r: number, up: number) => P(x + Math.cos(k) * r, y + up, z + Math.sin(k) * r);
    painted(b, colours[i % colours.length]!).quad(at(c, r0, 0), at(a, r0, 0), at(a, r1, h), at(c, r1, h), [0, 0, 1, 1], 1);
  }
}

/** A thin bar between two points. */
function bar(m: MeshBuilder, P: Place, p: V3, q: V3, w: number): void {
  const [dx, dy, dz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const len = Math.hypot(dx, dy, dz) || 1;
  // Two ways square to it.
  const u: V3 = Math.abs(dy) > 0.9 * len ? [1, 0, 0] : [-dz / Math.hypot(dx, dz), 0, dx / Math.hypot(dx, dz)];
  const v: V3 = [(dy * u[2] - dz * u[1]) / len, (dz * u[0] - dx * u[2]) / len, (dx * u[1] - dy * u[0]) / len];
  const at = (e: V3, i: number, j: number) => P(e[0] + ((u[0] * i + v[0] * j) * w) / 2, e[1] + ((u[1] * i + v[1] * j) * w) / 2, e[2] + ((u[2] * i + v[2] * j) * w) / 2);
  for (const [i, j, k, l] of [[1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1], [1, -1, 1, 1]] as const) m.quad(at(p, i, j), at(q, i, j), at(q, k, l), at(p, k, l), [0, 0, 1, 1], 1);
}

/** A hut or pavilion with a pitched roof along it. */
function hut(b: Build, P: Place, x: number, z: number, w: number, h: number, d: number, walls: Paint, roof: Key = 'slate'): void {
  box(painted(b, walls), P, x, 0, z, w, h, d, 1);
  const [l, e, top] = [w / 2 + 0.4, d / 2 + 0.4, h + d * 0.36];
  const s = b(roof);
  s.quad(P(x - l, h, z + e), P(x + l, h, z + e), P(x + l, top, z), P(x - l, top, z), [0, 0, 1, 1], 1);
  s.quad(P(x + l, h, z - e), P(x - l, h, z - e), P(x - l, top, z), P(x + l, top, z), [0, 0, 1, 1], 1);
  for (const k of [-1, 1]) painted(b, walls).tri(P(x + (k * w) / 2, h, z + d / 2), P(x + (k * w) / 2, h, z - d / 2), P(x + (k * w) / 2, h + d * 0.33, z), [0, 0, 1, 0, 0.5, 1], 0.95);
}

const sizes = (park: Park) => {
  const [p, q, r] = park.corners;
  return { L: Math.hypot(q.x - p.x, q.z - p.z), D: Math.hypot(r.x - q.x, r.z - q.z) };
};

/** A bowling green, dead level and shaved close, in its ditch; or a tennis court, of grass, with its net. */
export function addGame(b: Build, park: Park, { kind, x, z, length, depth }: NonNullable<Park['games']>[number]): void {
  const P0 = blockFramer(park.corners, park.angle);
  const P: Place = (u, y, v) => P0(x + u, 0.17 + y, z + v);
  const [l, d] = [length / 2, depth / 2];
  if (kind === 'bowls') {
    // (The ditch and its path as four strips, not to lie under the green.)
    for (const s of [-1, 1]) {
      flat(b('gravel'), P, -l - 1.6, l + 1.6, s > 0 ? d : -d - 1.6, s > 0 ? d + 1.6 : -d, 0.01, 0.95);
      flat(b('gravel'), P, s > 0 ? l : -l - 1.6, s > 0 ? l + 1.6 : -l, -d, d, 0.01, 0.95);
    }
    // Mown both ways, in checks.
    const n = 8;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) flat(b('grass'), P, -l + (i * length) / n, -l + ((i + 1) * length) / n, -d + (j * depth) / n, -d + ((j + 1) * depth) / n, 0.05, (i + j) % 2 ? 1.5 : 1.32);
    // The bowls of a game in hand, and benches to watch it from.
    for (let i = 0; i < 7; i++) box(painted(b, i ? [0.03, 0.025, 0.02] : WHITE), P, l * 0.35 + ((i * 7) % 5) * 0.35, 0.05, ((i * 11) % 7) * 0.3 - 1, 0.13, 0.13, 0.13, 1);
    for (const s of [-1, 1]) for (const u of [-0.5, 0.5]) box(painted(b, GREEN), P, u * l, 0, s * (d + 1.2), 1.8, 0.45, 0.5, 1);
    hut(b, P, 0, d + 3.2, 5, 2.3, 2.4, CREAM);
    return;
  }
  flat(b('grass'), P, -l, l, -d, d, 0.03, 1.25);
  const w = 0.05;
  const line = (x0: number, z0: number, x1: number, z1: number) => flat(b('chalk'), P, Math.min(x0, x1) - w, Math.max(x0, x1) + w, Math.min(z0, z1) - w, Math.max(z0, z1) + w, 0.05);
  const [bl, dw, sw, sv] = [11.89, 5.49, 4.12, 6.4];
  for (const s of [-1, 1]) {
    line(-bl, s * dw, bl, s * dw);
    line(-bl, s * sw, bl, s * sw);
    line(s * bl, -dw, s * bl, dw);
    line(s * sv, -sw, s * sv, sw);
    box(painted(b, GREEN), P, 0, 0, s * 6.4, 0.1, 1.07, 0.1, 1);
  }
  line(-sv, 0, sv, 0);
  box(painted(b, [0.12, 0.13, 0.12]), P, 0, 0.1, 0, 0.02, 0.8, 12.8, 1);
  box(painted(b, WHITE), P, 0, 0.9, 0, 0.05, 0.07, 12.8, 1);
  // Netting on posts, behind the ends.
  for (const s of [-1, 1]) {
    for (let v = -d; v <= d; v += d / 2) box(b('railings'), P, s * l, 0, v, 0.07, 2.7, 0.07, 1);
    for (const y of [1.3, 2.65]) box(b('railings'), P, s * l, y, 0, 0.04, 0.04, 2 * d, 1);
  }
}

/** A cricket ground: a rope round the boundary, the square and its wicket in the middle, a pavilion, and sight screens. */
export function addCricket(b: Build, park: Park): void {
  const P0 = blockFramer(park.corners, park.angle);
  const P: Place = (x, y, z) => P0(x, (park.y ?? 0.14) + y, z);
  const { L, D } = sizes(park);
  const [rx, rz] = [L / 2 - 5, D / 2 - (park.y ? 4 : 8)];
  const green = (x0: number, x1: number, z0: number, z1: number, y: number, tint: number) => flat(b('grass'), P, x0, x1, z0, z1, y, tint);
  if (!park.y) green(-L / 2 + 0.6, L / 2 - 0.6, -D / 2 + 0.6, D / 2 - 0.6, 0, 1);
  // The outfield, mown in stripes as far as the boundary; the square finer, and the pitch in use bare and pale.
  const n = 14;
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [-rx + (i * 2 * rx) / n, -rx + ((i + 1) * 2 * rx) / n];
    const h = (x: number) => rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
    b('grass').quad(P(x0, 0.03, -h(x0)), P(x0, 0.03, h(x0)), P(x1, 0.03, h(x1)), P(x1, 0.03, -h(x1)), [0, 0, 1, 1], i % 2 ? 1.14 : 1.04);
  }
  green(-11.5, 11.5, -9, 9, 0.05, 1.35);
  flat(b('chalk'), P, -10.6, 10.6, -1.5, 1.5, 0.06, 0.62);
  for (const s of [-1, 1]) {
    flat(b('chalk'), P, s * 8.85 - 0.04, s * 8.85 + 0.04, -1.83, 1.83, 0.07);
    for (const z of [-0.11, 0, 0.11]) box(painted(b, TIMBER), P, s * 10.06, 0.05, z, 0.04, 0.72, 0.04, 1.6);
    // The sight screen, on its wheels.
    const x = s * (rx + 1.5);
    box(painted(b, WHITE), P, x, 0.5, 0, 0.12, 3.4, 7, 1);
    for (const z of [-2.8, 2.8]) box(painted(b, TIMBER), P, x + s * 0.5, 0, z, 1.2, 0.5, 0.15, 1);
  }
  for (let i = 0; i < 40; i++) {
    const at = (k: number): V3 => [Math.cos((k / 40) * 2 * Math.PI) * rx, 0.12, Math.sin((k / 40) * 2 * Math.PI) * rz];
    bar(painted(b, WHITE), P, at(i), at(i + 1), 0.06);
  }
  // The pavilion: white boards and a verandah looking over the ground, and a clock in its gable. The score board by it.
  const small = !!park.y;
  const [w, d] = small ? [10, 4.5] : [18, 6.5];
  // (In the corner of a village's green; and in a town's, along the side.)
  const [px, pz] = small ? [-rx + 6, rz - 1] : [rx * 0.35, D / 2 - d / 2 - 1.4];
  hut(b, P, px, pz, w, 3, d, WHITE);
  for (let x = -w / 2; x <= w / 2; x += w / 6) box(painted(b, GREEN), P, px + x, 0, pz - d / 2 - 1.8, 0.12, 2.6, 0.12, 1);
  b('slate').quad(P(px + w / 2 + 0.3, 2.5, pz - d / 2 - 2.1), P(px - w / 2 - 0.3, 2.5, pz - d / 2 - 2.1), P(px - w / 2 - 0.3, 3.1, pz - d / 2 + 0.1), P(px + w / 2 + 0.3, 3.1, pz - d / 2 + 0.1), [0, 0, 1, 1], 1);
  for (let x = -w / 2 + 1.5; x < w / 2 - 1; x += 2.6) box(b('glass'), P, px + x + 0.4, 1, pz - d / 2 - 0.03, 1.2, 1.2, 0.06, 1);
  if (!small) {
    box(painted(b, WHITE), P, px, 3.4, pz - d / 2 + 0.6, 2, 2.6, 1.6, 1);
    drum(b, P, px, 6, pz - d / 2 + 0.6, 1.5, 0, 1.4, 4, [GREEN]);
  }
  const bx = small ? px + 10 : px - 18;
  box(painted(b, [0.03, 0.03, 0.03]), P, bx, 0.8, pz, 3.4, 2.4, 0.2, 1);
  for (const x of [-1, 0, 1]) box(painted(b, WHITE), P, bx + x, 1.8, pz - 0.13, 0.5, 0.8, 0.05, 1);
  if (small) return;
  // Palings all round.
  for (const s of [-1, 1]) {
    box(painted(b, WHITE), P, 0, 0, s * (D / 2 - 0.5), L - 1, 1.05, 0.06, 0.92);
    box(painted(b, WHITE), P, s * (L / 2 - 0.5), 0, 0, 0.06, 1.05, D - 1, 0.92);
  }
}

/** The open-air pool: blue water in a white surround, terraces to lie about on, boxes to change in, a diving stage and a fountain. */
export function addPool(b: Build, park: Park): void {
  const P0 = blockFramer(park.corners, park.angle);
  const P: Place = (x, y, z) => P0(x, 0.14 + y, z);
  const { L, D } = sizes(park);
  const [pl, pd] = [Math.min(50, L - 40) / 2, Math.min(20, D - 22) / 2];
  // The rim, and the water a little under it.
  for (const s of [-1, 1]) {
    box(painted(b, WHITE), P, 0, 0, s * (pd + 0.4), 2 * pl + 1.6, 0.4, 0.8, 1);
    box(painted(b, WHITE), P, s * (pl + 0.4), 0, 0, 0.8, 0.4, 2 * pd, 1);
  }
  flat(b('pool'), P, -pl, pl, -pd, pd, 0.24, 1);
  // Broad steps down to it, both sides, facing the sun.
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) box(painted(b, i % 2 ? CREAM : WHITE), P, 0, 0, s * (pd + 4 + i * 1.1), 2 * pl, 0.35 * (i + 1), 1.1, 0.95);
  // The diving stage, at the deep end: three boards, one over another.
  const x = pl + 2.4;
  for (const [y, z] of [[1.1, -3], [3.1, 0], [5.1, 3]] as const) {
    box(painted(b, WHITE), P, x - 1.4, y, z, 5.4, 0.16, 1.3, 1);
    for (const u of [0, 1.2]) box(painted(b, WHITE), P, x + u, 0, z, 0.22, y, 0.22, 0.95);
    for (const k of [-0.6, 0.6]) box(painted(b, BLUE), P, x + 0.4, y + 0.9, z + k, 1.8, 0.06, 0.06, 1);
  }
  // The fountain, at the shallow one, in tiers.
  for (const [r, y] of [[2.6, 0], [1.7, 0.7], [0.9, 1.4]] as const) {
    drum(b, P, -pl - 4.4, y, 0, r, r, 0.7, 14, [WHITE]);
    drum(b, P, -pl - 4.4, y + 0.7, 0, r, 0, 0.02, 14, [CREAM]);
  }
  // The entrance in the middle of the street side, with its flagstaffs, and the changing boxes either side of it, their doors all colours.
  const back = D / 2 - 2.4;
  box(painted(b, WHITE), P, 0, 0, back, 12, 5, 4, 1);
  box(painted(b, BLUE), P, 0, 5, back, 12.6, 0.4, 4.6, 1);
  for (const s of [-1, 1]) {
    const w = L / 2 - 9;
    box(painted(b, WHITE), P, s * (6 + w / 2), 0, back + 0.4, w, 2.6, 3, 1);
    box(painted(b, BLUE), P, s * (6 + w / 2), 2.6, back + 0.4, w + 0.3, 0.2, 3.4, 1);
    for (let i = 0; i * 1.7 < w - 2; i++) box(painted(b, COLOURS[i % 4]!), P, s * (7.4 + i * 1.7), 0, back - 1.14, 0.8, 2, 0.06, 1.3);
    box(painted(b, WHITE), P, s * 7, 0, back - 2.6, 0.12, 9, 0.12, 1);
    box(painted(b, s > 0 ? RED : BLUE), P, s * 7 + 0.9, 7.9, back - 2.6, 1.7, 1, 0.04, 1.2);
    // A wall round the rest, to keep the wind off, and the eyes.
    box(painted(b, WHITE), P, s * (L / 2 - 0.7), 0, 0, 0.3, 2.4, D - 1.4, 0.95);
  }
  box(painted(b, WHITE), P, 0, 0, -D / 2 + 0.7, L - 1.4, 2.4, 0.3, 0.95);
}

/** The funfair: a switchback along the back, a big wheel, a helter-skelter, the gallopers, swing boats, and a row of stalls. */
export function addFair(b: Build, park: Park): void {
  const P0 = blockFramer(park.corners, park.angle);
  const P: Place = (x, y, z) => P0(x, 0.14 + y, z);
  const { L, D } = sizes(park);

  // The switchback: out along the back and home beside it, up and down on timber trestles.
  const run = L / 2 - 7;
  const rows = [-D / 2 + 3.5, -D / 2 + 9.5];
  const height = (s: number, k: number) => 2.2 + (k ? 6.5 - 4.5 * s : 6.5 + 4.5 * (1 - s)) * (0.5 + 0.5 * Math.cos(s * Math.PI * (k ? 6 : 5)));
  for (const [k, z] of rows.entries()) {
    const n = 44;
    for (let i = 0; i < n; i++) {
      const at = (j: number): V3 => [-run + (2 * run * j) / n, height(j / n, k), z];
      const [p, q] = [at(i), at(i + 1)];
      for (const s of [-0.8, 0.8]) bar(painted(b, WHITE), P, [p[0], p[1], z + s], [q[0], q[1], z + s], 0.22);
      if (i % 2) continue;
      for (const s of [-1.1, 1.1]) bar(painted(b, WHITE), P, [p[0], 0, z + s], [p[0], p[1], z + s], 0.16);
      bar(painted(b, WHITE), P, [p[0], 0.4, z - 1.1], [p[0], p[1] - 0.3, z + 1.1], 0.1);
      const next = at(i + 2 > n ? n : i + 2);
      bar(painted(b, WHITE), P, [p[0], 0.4, z + 1.1], [next[0], next[1] - 0.3, z + 1.1], 0.1);
    }
  }
  // Round at each end.
  for (const s of [-1, 1]) {
    const y = [height(s > 0 ? 1 : 0, 0), height(s > 0 ? 1 : 0, 1)];
    const mid = (rows[0]! + rows[1]!) / 2;
    for (let i = 0; i < 8; i++) {
      const at = (j: number): V3 => {
        const a = -Math.PI / 2 + (j / 8) * Math.PI;
        return [s * (run + Math.cos(a) * 3), y[0]! + ((y[1]! - y[0]!) * j) / 8, mid + Math.sin(a) * 3];
      };
      bar(painted(b, WHITE), P, at(i), at(i + 1), 0.4);
      const p = at(i);
      bar(painted(b, WHITE), P, [p[0], 0, p[2]], p, 0.16);
    }
  }
  // A train of cars on it, nearly at the top.
  for (let i = 0; i < 3; i++) {
    const s = 0.05 + i * 0.026;
    box(painted(b, RED), P, -run + 2 * run * s, height(s, 0) + 0.2, rows[0]!, 1.9, 0.9, 1.3, 1.3);
  }

  // The big wheel, its cars hung round it.
  const [wx, wz, wr] = [L / 2 - 17, D / 2 - 14, 9.5];
  const hub = wr + 1.8;
  for (const z of [-1.1, 1.1]) {
    for (let i = 0; i < 12; i++) {
      const at = (j: number): V3 => [wx + Math.cos((j / 12) * 2 * Math.PI) * wr, hub + Math.sin((j / 12) * 2 * Math.PI) * wr, wz + z];
      bar(painted(b, WHITE), P, at(i), at(i + 1), 0.16);
      bar(painted(b, WHITE), P, [wx, hub, wz + z], at(i), 0.1);
    }
    for (const s of [-1, 1]) bar(painted(b, GREEN), P, [wx + s * 5, 0, wz + z * 2], [wx, hub, wz + z * 1.3], 0.32);
  }
  for (let i = 0; i < 12; i++) {
    const [x, y] = [wx + Math.cos((i / 12) * 2 * Math.PI) * wr, hub + Math.sin((i / 12) * 2 * Math.PI) * wr];
    box(painted(b, COLOURS[i % 4]!), P, x, y - 1.6, wz, 1.5, 0.8, 1.8, 1.3);
    box(painted(b, CREAM), P, x, y - 0.1, wz, 1.7, 0.1, 2, 1);
  }

  // The helter-skelter: a striped tower, and the slide wound round it.
  const [hx, hz] = [-L / 2 + 13, D / 2 - 14];
  drum(b, P, hx, 0, hz, 2.6, 1.5, 11, 12, [RED, CREAM]);
  drum(b, P, hx, 11, hz, 1.9, 1.9, 0.2, 12, [YELLOW]);
  for (let i = 0; i < 6; i++) box(painted(b, WHITE), P, hx + Math.cos((i / 6) * 2 * Math.PI) * 1.4, 11.2, hz + Math.sin((i / 6) * 2 * Math.PI) * 1.4, 0.12, 1.9, 0.12, 1);
  drum(b, P, hx, 13.1, hz, 2.1, 0, 2.2, 12, [RED, CREAM]);
  for (let i = 0; i < 54; i++) {
    const at = (j: number): V3 => {
      const k = j / 54;
      const [a, r] = [k * 6 * Math.PI, 3.9 - 1.2 * k];
      return [hx + Math.cos(a) * r, 0.5 + 10.2 * k, hz + Math.sin(a) * r];
    };
    bar(painted(b, YELLOW), P, at(i), at(i + 1), 0.75);
  }

  // The gallopers: a striped top over three-abreast horses on their brass poles.
  const [gx, gz] = [-L / 2 + 30, D / 2 - 14];
  drum(b, P, gx, 0, gz, 6.4, 6.4, 0.6, 20, [RED]);
  drum(b, P, gx, 0.6, gz, 6.4, 0, 0.02, 20, [TIMBER]);
  drum(b, P, gx, 0.6, gz, 1.5, 1.5, 4, 10, [CREAM, BLUE]);
  drum(b, P, gx, 4.4, gz, 6.8, 6.8, 0.8, 20, [YELLOW, RED]);
  drum(b, P, gx, 5.2, gz, 6.8, 0, 2.4, 20, [RED, CREAM]);
  for (let i = 0; i < 12; i++) for (const [k, r] of [3.6, 5.3].entries()) {
    const a = ((i + k / 2) / 12) * 2 * Math.PI;
    const [x, z, y] = [gx + Math.cos(a) * r, gz + Math.sin(a) * r, 1.4 + 0.35 * Math.sin(i * 2.4 + k)];
    box(painted(b, YELLOW), P, x, 0.6, z, 0.06, 3.9, 0.06, 1.2);
    // A horse, going round.
    const [tx, tz] = [-Math.sin(a), Math.cos(a)];
    bar(painted(b, i % 3 ? WHITE : [0.12, 0.08, 0.05]), P, [x - tx * 0.6, y, z - tz * 0.6], [x + tx * 0.5, y, z + tz * 0.5], 0.42);
    bar(painted(b, i % 3 ? WHITE : [0.12, 0.08, 0.05]), P, [x + tx * 0.5, y, z + tz * 0.5], [x + tx * 0.85, y + 0.65, z + tz * 0.85], 0.24);
  }

  // Swing boats, and the stalls along the front, under striped awnings.
  for (let i = 0; i < 3; i++) {
    const x = -4 + i * 4;
    const z = D / 2 - 15;
    for (const k of [-1.4, 1.4]) for (const s of [-1, 1]) bar(painted(b, BLUE), P, [x + k, 0, z + s * 2], [x + k, 4.4, z], 0.16);
    bar(painted(b, BLUE), P, [x - 1.4, 4.4, z], [x + 1.4, 4.4, z], 0.18);
    const swing = [0.5, -0.7, 0.2][i]!;
    bar(painted(b, COLOURS[i]!), P, [x, 1.2 + Math.abs(swing), z + swing - 1.3], [x, 1.2 + Math.abs(swing) * 1.5, z + swing + 1.3], 0.9);
    for (const s of [-1, 1]) bar(painted(b, WHITE), P, [x, 1.4 + Math.abs(swing), z + swing + s], [x, 4.4, z], 0.06);
  }
  const stalls = Math.floor((L - 14) / 5);
  for (let i = 0; i < stalls; i++) {
    const x = -L / 2 + 9.5 + i * 5;
    const z = D / 2 - 2.6;
    // (The way in's between them.)
    if (i === Math.floor(stalls / 2)) continue;
    box(painted(b, COLOURS[i % 4]!), P, x, 0, z, 4.2, 1.1, 2.6, 1.1);
    box(painted(b, TIMBER), P, x, 1.1, z + 1.2, 4.2, 1.5, 0.12, 1);
    for (let k = 0; k < 6; k++) painted(b, k % 2 ? CREAM : COLOURS[i % 4]!).quad(P(x - 2.2 + k * 0.74, 3.1, z + 1.4), P(x - 2.2 + (k + 1) * 0.74, 3.1, z + 1.4), P(x - 2.2 + (k + 1) * 0.74, 2.3, z - 2), P(x - 2.2 + k * 0.74, 2.3, z - 2), [0, 0, 1, 1], 1.2);
  }
}

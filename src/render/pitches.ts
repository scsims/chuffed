import type { Park } from '../world';
import { blockFramer, box, type Key, type MeshBuilder } from './cityMesh';
import type { V3 } from './kit';

/**
 * Football grounds. A big club's has a covered stand down one side, with
 * seats up the back of it, and open terracing on cinder banks round the
 * other three, all behind a brick wall. A small one's has the one low stand
 * and a rail to lean on. A pitch on a green has a hut to change in.
 */

const WHITE = 'render:plain';

export function addPitch(b: (k: Key) => MeshBuilder, park: Park): void {
  const P0 = blockFramer(park.corners, park.angle);
  const y0 = park.y ?? 0.14;
  const P = (x: number, y: number, z: number): V3 => P0(x, y0 + y, z);
  const [p, q, r] = park.corners;
  const L = Math.hypot(q.x - p.x, q.z - p.z);
  const D = Math.hypot(r.x - q.x, r.z - q.z);
  const field = park.pitch === 'field';
  const flat = (k: Key, x0: number, x1: number, z0: number, z1: number, y: number, tint: number) => b(k).quad(P(x0, y, z0), P(x0, y, z1), P(x1, y, z1), P(x1, y, z0), [0, 0, 1, 1], tint);
  const half = { x: Math.min(50, L / 2 - (field ? 5 : 15)), z: Math.min(32, D / 2 - (field ? 5 : 14)) };
  // Cinders and ash all round, and the grass, mown in bands, worn bare in the goalmouths by the middle of the season.
  if (!field) flat('towpath', -L / 2 + 0.5, L / 2 - 0.5, -D / 2 + 0.5, D / 2 - 0.5, 0, 0.9);
  const edge = field ? 4.5 : 3;
  const bands = 10;
  const span = (2 * (half.x + edge)) / bands;
  for (let i = 0; i < bands; i++) flat('grass', -half.x - edge + i * span, -half.x - edge + (i + 1) * span, -half.z - edge, half.z + edge, 0.03, i % 2 ? 1.12 : 0.98);
  // The lines.
  const w = 0.09;
  const line = (x0: number, z0: number, x1: number, z1: number) => flat('chalk', Math.min(x0, x1) - w, Math.max(x0, x1) + w, Math.min(z0, z1) - w, Math.max(z0, z1) + w, 0.05, 1);
  for (const s of [-1, 1]) {
    line(-half.x, s * half.z, half.x, s * half.z);
    line(s * half.x, -half.z, s * half.x, half.z);
    for (const [out, wide] of [[16.5, 20.15], [5.5, 9.15]] as const) {
      const k = Math.min(wide, half.z - 3);
      line(s * half.x, -k, s * (half.x - out), -k);
      line(s * half.x, k, s * (half.x - out), k);
      line(s * (half.x - out), -k, s * (half.x - out), k);
    }
    // The goals: posts, bar, and the net's stanchions.
    for (const z of [-3.66, 3.66]) {
      box(b(WHITE), P, s * half.x, 0, z, 0.13, 2.5, 0.13, 1);
      box(b('railings'), P, s * (half.x + 1.8), 0, z, 0.06, 1.6, 0.06, 1);
    }
    box(b(WHITE), P, s * half.x, 2.44, 0, 0.13, 0.13, 7.45, 1);
  }
  line(0, -half.z, 0, half.z);
  for (let i = 0; i < 28; i++) {
    const at = (k: number, rad: number) => [Math.cos((k / 28) * 2 * Math.PI) * rad, Math.sin((k / 28) * 2 * Math.PI) * rad] as const;
    const [a, c, d, e] = [at(i, 9.08), at(i, 9.22), at(i + 1, 9.22), at(i + 1, 9.08)];
    b('chalk').quad(P(a[0], 0.05, a[1]), P(e[0], 0.05, e[1]), P(d[0], 0.05, d[1]), P(c[0], 0.05, c[1]), [0, 0, 1, 1], 1);
  }
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) box(b('shed'), P, x * half.x, 0, z * half.z, 0.05, 1.6, 0.05, 1.4);

  /** A run of steps up away from the pitch along one side: its foot `from` the middle, `rows` of them. */
  const terrace = (k: Key, along: 'x' | 'z', side: 1 | -1, from: number, length: number, rows: number, rise: number, tread: number) => {
    for (let i = 0; i < rows; i++) {
      const at = side * (from + (i + 0.5) * tread);
      const high = 0.3 + (i + 1) * rise;
      if (along === 'x') box(b(k), P, 0, 0, at, length, high, tread, 0.8 + (i % 2) * 0.1);
      else box(b(k), P, at, 0, 0, tread, high, length, 0.8 + (i % 2) * 0.1);
    }
  };
  /** A covered stand along one side, its roof on a row of iron columns. */
  const stand = (side: 1 | -1, from: number, length: number, rows: number, rise: number, tread: number) => {
    terrace('shed', 'x', side, from, length, rows, rise, tread);
    const back = from + rows * tread;
    const eaves = 0.3 + rows * rise + 3.2;
    box(b('redBrick:plain'), P, 0, 0, side * (back + 0.15), length, eaves, 0.3, 0.95);
    for (const e of [-1, 1]) box(b('shed'), P, e * (length / 2), 0, side * (from + (back - from) * 0.6), 0.2, eaves - 0.4, (back - from) * 0.8, 1);
    const front = eaves + 0.9;
    const [z0, z1] = [side * (from - 1), side * (back + 0.7)];
    const roof = (y: number): [V3, V3, V3, V3] => [P(-length / 2 - 0.6, front + y, z0), P(length / 2 + 0.6, front + y, z0), P(length / 2 + 0.6, eaves + y, z1), P(-length / 2 - 0.6, eaves + y, z1)];
    const [a, c, d, e] = roof(0);
    const [a1, c1, d1, e1] = roof(0.15);
    if (side > 0) {
      b('flatRoof').quad(a1, e1, d1, c1, [0, 0, 1, 1], 1.3);
      b('flatRoof').quad(a, c, d, e, [0, 0, 1, 1], 0.7);
    } else {
      b('flatRoof').quad(a1, c1, d1, e1, [0, 0, 1, 1], 1.3);
      b('flatRoof').quad(a, e, d, c, [0, 0, 1, 1], 0.7);
    }
    box(b('bandstand'), P, 0, front - 0.35, z0, length + 1.2, 0.7, 0.12, 1);
    for (let x = -length / 2 + 2; x < length / 2; x += 6) box(b('railings'), P, x, 0, side * (from + 0.4), 0.16, front, 0.16, 1);
  };
  /** The rail round the pitch, to lean on. */
  const rail = (gap: number) => {
    for (const s of [-1, 1]) {
      box(b(WHITE), P, 0, 0.95, s * (half.z + gap), 2 * (half.x + gap), 0.07, 0.07, 0.95);
      box(b(WHITE), P, s * (half.x + gap), 0.95, 0, 0.07, 0.07, 2 * (half.z + gap), 0.95);
      for (let x = -half.x - gap; x <= half.x + gap; x += 4) box(b(WHITE), P, x, 0, s * (half.z + gap), 0.08, 1, 0.08, 0.95);
      for (let z = -half.z - gap; z <= half.z + gap; z += 4) box(b(WHITE), P, s * (half.x + gap), 0, z, 0.08, 1, 0.08, 0.95);
    }
  };
  /** A wall or a boarded fence round the whole ground. */
  const enclose = (k: Key, high: number, thick: number) => {
    for (const s of [-1, 1]) {
      box(b(k), P, 0, 0, s * (D / 2 - 0.6), L - 1.2, high, thick, 0.95);
      box(b(k), P, s * (L / 2 - 0.6), 0, 0, thick, high, D - 1.2, 0.95);
    }
  };

  if (field) {
    // The hut, at the corner.
    box(b('shed'), P, -half.x + 6, 0, half.z + 2.6, 8, 2.4, 3.2, 1.3);
    b('slate').quad(P(-half.x + 1.8, 2.4, half.z + 0.8), P(-half.x + 1.8, 3.3, half.z + 2.6), P(-half.x + 10.2, 3.3, half.z + 2.6), P(-half.x + 10.2, 2.4, half.z + 0.8), [0, 0, 1, 1], 1);
    b('slate').quad(P(-half.x + 10.2, 2.4, half.z + 4.4), P(-half.x + 10.2, 3.3, half.z + 2.6), P(-half.x + 1.8, 3.3, half.z + 2.6), P(-half.x + 1.8, 2.4, half.z + 4.4), [0, 0, 1, 1], 1);
    return;
  }
  const foot = half.z + 5;
  const room = D / 2 - 1.2 - foot;
  const ends = L / 2 - 1.2 - (half.x + 5);
  rail(3.4);
  if (park.pitch === 'stadium') {
    enclose('redBrick:plain', 3.2, 0.35);
    const rows = Math.floor((room - 1) / 0.85);
    stand(1, foot, 2 * half.x + 4, rows, 0.42, 0.85);
    terrace('pavement', 'x', -1, foot, 2 * half.x + 4, Math.floor((room - 0.6) / 0.7), 0.24, 0.7);
    for (const s of [-1, 1] as const) terrace('pavement', 'z', s, half.x + 5, 2 * half.z, Math.floor((ends - 0.6) / 0.7), 0.24, 0.7);
    // The turnstiles, at a corner.
    box(b('redBrick:plain'), P, -L / 2 + 8, 0, -D / 2 + 2.6, 12, 3.6, 4, 1.05);
    box(b('flatRoof'), P, -L / 2 + 8, 3.6, -D / 2 + 2.6, 12.6, 0.25, 4.6, 1);
  } else {
    enclose('shed', 2.1, 0.08);
    stand(1, foot, Math.min(42, half.x * 1.2), Math.min(6, Math.floor((room - 1) / 0.85)), 0.36, 0.85);
    box(b('shed'), P, -L / 2 + 6, 0, -D / 2 + 2.4, 5, 2.6, 2.6, 1.3);
  }
}

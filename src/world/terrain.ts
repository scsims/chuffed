import type { Vec2 } from './city';

/**
 * The lie of the land. The town stands on a valley floor beside its river,
 * the docks lowest of all at the water's edge. North of the railway the
 * ground rises into hills: the line keeps its level through them, in
 * cuttings where the cover is shallow and in tunnels where it isn't. The
 * hills fall steeply on the south to the river's old bluff, and the canal
 * winds through them along a valley of its own. Nobody builds on them: they
 * are rough grazing, trees and gorse, with a colliery at the foot.
 *
 * Heights are measured from the valley floor, y = 0.
 */

/** Points on the line's centre, every few metres, with the formation's height. */
export interface LinePoint {
  x: number;
  y: number;
  z: number;
  heading: number;
  chainage: number;
}

export interface Hill {
  /** Along the line: where the hill begins and ends, chainage. */
  c0: number;
  c1: number;
  /** Highest point above the valley floor, m. */
  height: number;
  /** The summit's distance north of the line, m, and how broad the hill is across it. */
  peak: number;
  breadth: number;
}

export interface Tunnel {
  /** Portal to portal, chainage. */
  c0: number;
  c1: number;
}

/** Deeper than this over the rails, the line goes into a tunnel, m. */
export const TUNNEL_COVER = 14;
/** Half the width of the cutting's floor, from the centre line, m; and its sides' slope, across per up. */
export const CUTTING_HALF_WIDTH = 7.5;
export const CUTTING_SLOPE = 1.2;
/** South of the line the hill falls away to nothing by this offset, m (the river's bank is further). */
const BLUFF = -110;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Smooth value noise, about −1..1. */
function noise(x: number, z: number): number {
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

const fbm = (x: number, z: number) => noise(x / 180, z / 180) * 0.6 + noise(x / 70, z / 70) * 0.3 + noise(x / 25, z / 25) * 0.1;

/**
 * The main line as a frame of reference: any point on the ground as a
 * chainage along it and an offset to the north (left of the Down
 * direction), and back.
 */
export class LineFrame {
  private readonly cells = new Map<string, number[]>();

  constructor(private readonly line: LinePoint[]) {
    line.forEach((p, i) => {
      const k = `${Math.floor(p.x / 60)},${Math.floor(p.z / 60)}`;
      const list = this.cells.get(k);
      if (list) list.push(i);
      else this.cells.set(k, [i]);
    });
  }

  /** The line's centre at a chainage. */
  at(c: number): LinePoint {
    const step = this.line[1]!.chainage - this.line[0]!.chainage;
    const i = Math.max(0, Math.min(this.line.length - 2, Math.floor((c - this.line[0]!.chainage) / step)));
    const a = this.line[i]!;
    const b = this.line[i + 1]!;
    const k = Math.max(0, Math.min(1, (c - a.chainage) / step));
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, heading: a.heading + (b.heading - a.heading) * k, chainage: c };
  }

  /** Where a point is in the line's frame: chainage, and offset north (left). */
  locate(x: number, z: number): { c: number; t: number } | null {
    let best = -1;
    let bestD = Infinity;
    const cx = Math.floor(x / 60);
    const cz = Math.floor(z / 60);
    for (let r = 0; r <= 20 && best < 0; r++) {
      for (let i = -r; i <= r; i++) {
        for (let j = -r; j <= r; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          for (const k of this.cells.get(`${cx + i},${cz + j}`) ?? []) {
            const p = this.line[k]!;
            const d = (p.x - x) ** 2 + (p.z - z) ** 2;
            if (d < bestD) {
              bestD = d;
              best = k;
            }
          }
        }
      }
      // One more ring, in case a nearer point sits just across a cell edge.
      if (best >= 0 && r < 20) {
        for (let i = -r - 1; i <= r + 1; i++) {
          for (let j = -r - 1; j <= r + 1; j++) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== r + 1) continue;
            for (const k of this.cells.get(`${cx + i},${cz + j}`) ?? []) {
              const p = this.line[k]!;
              const d = (p.x - x) ** 2 + (p.z - z) ** 2;
              if (d < bestD) {
                bestD = d;
                best = k;
              }
            }
          }
        }
      }
    }
    if (best < 0) return null;
    const p = this.line[best]!;
    const fx = Math.cos(p.heading);
    const fz = Math.sin(p.heading);
    const dx = x - p.x;
    const dz = z - p.z;
    return { c: p.chainage + dx * fx + dz * fz, t: dx * Math.sin(p.heading) - dz * Math.cos(p.heading) };
  }

}

export class Terrain {
  readonly tunnels: Tunnel[] = [];
  private canal: Map<string, Vec2[]> | null = null;
  /** Each hill's reach on the ground: beyond it the hill has fallen to nothing. */
  private readonly reach: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;

  constructor(
    readonly hills: Hill[],
    readonly line: LineFrame,
  ) {
    // Three breadths out, the hill's height is a ten-thousandth of its top:
    // below the 0.15 m it's let down by, so nothing.
    this.reach = hills.map((h) => {
      const b = this.extent(h, h.peak + h.breadth * 3);
      return { minX: b.minX - 30, maxX: b.maxX + 30, minZ: b.minZ - 30, maxZ: b.maxZ + 30 };
    });
    // Tunnels wherever the cover over the rails is too deep to cut.
    for (const hill of hills) {
      let start: number | null = null;
      for (let c = hill.c0; c <= hill.c1 + 5; c += 5) {
        const p = this.at(Math.min(c, hill.c1));
        const deep = c <= hill.c1 && this.hill(hill, c, 0, p.x, p.z) - p.y > TUNNEL_COVER;
        if (deep && start === null) start = c;
        if (!deep && start !== null) {
          if (c - start >= 60) this.tunnels.push({ c0: start, c1: c - 5 });
          start = null;
        }
      }
    }
  }

  /** Keep the canal's valley open: the hills fall to its towpaths. */
  setCanals(paths: Vec2[][]): void {
    this.canal = new Map();
    for (const path of paths) for (let i = 0; i < path.length - 1; i++) {
      const a = path[i]!;
      const b = path[i + 1]!;
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 5);
      for (let k = 0; k < n; k++) {
        const p = { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n };
        const key = this.key(p.x, p.z, 60);
        const list = this.canal.get(key);
        if (list) list.push(p);
        else this.canal.set(key, [p]);
      }
    }
  }

  /** The ground's height above the valley floor. */
  heightAt(x: number, z: number): number {
    // Most of the ground is the valley floor: don't look for the line there.
    if (!this.reach.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ)) return 0;
    const f = this.line.locate(x, z);
    if (!f) return 0;
    let h = 0;
    for (const hill of this.hills) {
      if (f.c < hill.c0 || f.c > hill.c1) continue;
      h = Math.max(h, this.hill(hill, f.c, f.t, x, z));
    }
    if (h <= 0) return 0;
    if (this.canal) h *= smoothstep(14, 70, this.nearestCanal(x, z));
    // The cutting, except over the tunnels.
    if (!this.inTunnel(f.c)) {
      const rails = this.at(f.c).y - 0.3;
      h = Math.min(h, rails + Math.max(0, Math.abs(f.t) - CUTTING_HALF_WIDTH) / CUTTING_SLOPE);
    }
    return h;
  }

  inTunnel(c: number): boolean {
    return this.tunnels.some((t) => c >= t.c0 && c <= t.c1);
  }

  /** Whether a point (a camera, an ear) is inside one of the tunnels' bores. */
  underground(x: number, y: number, z: number): boolean {
    const f = this.line.locate(x, z);
    return !!f && this.inTunnel(f.c) && Math.abs(f.t) < 8 && y < this.at(f.c).y + 7;
  }

  /** The line's centre at a chainage. */
  at(c: number): LinePoint {
    return this.line.at(c);
  }

  /** Each hill's ground, a few metres apart: for keeping the town off it. */
  ground(step = 12, above = 1): Vec2[] {
    const out: Vec2[] = [];
    for (const hill of this.hills) {
      const box = this.box(hill);
      for (let x = box.minX; x <= box.maxX; x += step) for (let z = box.minZ; z <= box.maxZ; z += step) if (this.heightAt(x, z) > above) out.push({ x, z });
    }
    return out;
  }

  /** A hill's extent on the ground, for meshing it. */
  box(hill: Hill): { minX: number; maxX: number; minZ: number; maxZ: number } {
    return this.extent(hill, hill.peak + hill.breadth * 1.8);
  }

  /** The ground beside a hill's stretch of line, from the bluff south of it out to `north` metres north. */
  private extent(hill: Hill, north: number): { minX: number; maxX: number; minZ: number; maxZ: number } {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let c = hill.c0; c <= hill.c1; c += 20) {
      const p = this.at(c);
      // North is the left of the direction of travel: (sin h, −cos h).
      for (const t of [BLUFF, north]) {
        const x = p.x + Math.sin(p.heading) * t;
        const z = p.z - Math.cos(p.heading) * t;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
    }
    return { minX: Math.floor(minX), maxX: Math.ceil(maxX), minZ: Math.floor(minZ), maxZ: Math.ceil(maxZ) };
  }

  /** The hill's own ground, before the railway and canal cut it: c along the line, t north of it. */
  private hill(h: Hill, c: number, t: number, x: number, z: number): number {
    const u = (2 * (c - h.c0)) / (h.c1 - h.c0) - 1;
    const along = Math.abs(u) >= 1 ? 0 : Math.cos((Math.PI / 2) * u) ** 3;
    const across = smoothstep(BLUFF, BLUFF + 90, t) * Math.exp(-(((t - h.peak) / h.breadth) ** 2));
    return h.height * along * across * (1 + 0.22 * fbm(x, z)) - 0.15;
  }

  private nearestCanal(x: number, z: number): number {
    let best = Infinity;
    const cx = Math.floor(x / 60);
    const cz = Math.floor(z / 60);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const p of this.canal!.get(`${cx + i},${cz + j}`) ?? []) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
    return best;
  }

  private key(x: number, z: number, cell: number): string {
    return `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  }
}

/**
 * Hills in the longest stretches of open line, clear of the stations, yards,
 * docks and terminus: the longest gets a hill the line must tunnel through,
 * the next one it cuts through.
 */
export function planHills(busy: Array<[number, number]>, length: number, rng: () => number): Hill[] {
  const sorted = [...busy].sort((a, b) => a[0] - b[0]);
  const gaps: Array<[number, number]> = [];
  let c = 0;
  for (const [a, b] of sorted) {
    if (a > c) gaps.push([c, a]);
    c = Math.max(c, b);
  }
  if (length > c) gaps.push([c, length]);
  gaps.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  const hills: Hill[] = [];
  // No hill longer than this along the line, m, centred in its gap: a tunnel through it stays a few hundred metres.
  const longest = 950;
  const within = ([a, b]: [number, number]): [number, number] => {
    const spare = Math.max(0, b - a - longest) / 2;
    return [a + spare, b - spare];
  };
  const [first, second] = gaps;
  if (first && first[1] - first[0] >= 500) {
    const [c0, c1] = within(first);
    hills.push({ c0, c1, height: 34 + rng() * 8, peak: 40 + rng() * 60, breadth: 260 + rng() * 60 });
  }
  if (second && second[1] - second[0] >= 300) {
    const [c0, c1] = within(second);
    hills.push({ c0, c1, height: 24 + rng() * 6, peak: 230 + rng() * 40, breadth: 220 + rng() * 40 });
  }
  return hills;
}

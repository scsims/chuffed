import type { Vec2 } from './city';
import { range, type Rng } from './random';
import { noise, smoothstep } from './relief';
import { PORT, type SeaFront } from './seaside';
import { planCountry, type Country, type Hill, type LinePoint } from './terrain';

/**
 * A coast along the south of the main line, in place of a river: the open
 * sea, with the line by it nearly all the way. Between the towns the shore
 * comes and goes. For a mile or so the line runs on a sea wall, with the
 * beach below it on one side and a bluff behind it on the other; then a
 * headland stands out into the sea, the line going through it in a tunnel
 * and its end a cliff; or the shore falls back in a bay, with dunes and a
 * few fields between it and the line. The towns stand back from it behind
 * their promenades.
 *
 * The shore here is its brink: the edge of the land, where the beach, the
 * sea wall or the cliff begins. The line only ever bears a little off east,
 * and so the brink is a line with one point to each x, the sea all south
 * (+z) of it.
 */

/** The sea, below the valley floor the line runs on, m: about half tide. */
export const SEA_LEVEL = -4.6;
/** The sea wall's face, off the line's centre, m. */
export const SEA_WALL_OFF = 11.5;
/** The shore before a town, off the line, m. */
const FRONT = { from: 300, to: 360 };
/** The brink's drawn to this far past either end of the line, m, and out to sea this far. */
const BEYOND = 20000;
const OFFING = 20000;
/** As far off as it's measured square to the line, m. */
const SQUARE = 600;
/** How fast the shore can come in or go out, across per along. */
const SLANT = 0.85;
/** A point every so far along the line, m. */
const EVERY = 10;
/** Beyond this off the brink, how far it is needn't be exact, m. */
const NEAR = 320;

/** A stretch of the shore between towns, along the line. */
export interface Reach {
  kind: 'wall' | 'headland' | 'bay';
  c0: number;
  c1: number;
  /** How far off the line the brink is: all along a wall, at its furthest for the others, m. */
  off: number;
}

/** What the land ends in: a masonry wall by the line; a town's promenade; a harbour's quay, with deep water under it; or a beach, under a cliff where the land's high. */
export type ShoreKind = 'wall' | 'front' | 'quay' | 'open';

export interface ShorePoint extends Vec2 {
  /** Along the line (beyond its ends, past them), and how far off it, m. */
  c: number;
  off: number;
  kind: ShoreKind;
}

export interface CoastPlan {
  reaches: Reach[];
  /** The country between the towns, its headlands and bluffs as spurs. */
  country: Country[];
  /** Where the line turns away from the sea for good, if it does, chainage. */
  inland?: number;
}

/** A line that turns inland does so this far into its last stretch of country, m; and the hills there begin this far on. */
const INLAND = { after: 4300, hills: 1300, /** The sea's this far off, this far beyond. */ off: 4500, by: 6000 };

/** The shore's reaches through each stretch of country, and the lie of the land behind them. `toMills`: the last leaves the sea, for a town among the hills. */
export function planCoast(stretches: Array<[number, number]>, rng: Rng, toMills = false): CoastPlan {
  const inland = toMills ? stretches.at(-1)![0] + INLAND.after : undefined;
  if (inland !== undefined) {
    const by = planCoast([...stretches.slice(0, -1), [stretches.at(-1)![0], inland + 900]], rng);
    return { reaches: by.reaches, country: [...by.country, ...planCountry([[inland + INLAND.hills, stretches.at(-1)![1]]], rng)], inland };
  }
  const reaches: Reach[] = [];
  const country = stretches.map(([c0, c1]): Country => {
    const spurs: Hill[] = [];
    // Clear of the towns, whose ground is level: nothing stands up at once outside them.
    let c = c0 + 900;
    const end = c1 - 900;
    // A wall, then a headland or a bay, and the wall again: a headland first, for a tunnel in every stretch.
    let wall = true;
    let headland = true;
    while (c < end - 700) {
      const kind: Reach['kind'] = wall ? 'wall' : headland ? 'headland' : 'bay';
      const length = Math.min(end - c, kind === 'wall' ? range(rng, 900, 1900) : kind === 'headland' ? range(rng, 800, 1000) : range(rng, 1100, 1700));
      const off = kind === 'wall' ? SEA_WALL_OFF : kind === 'headland' ? range(rng, 190, 270) : range(rng, 200, 420);
      if (length < 700) break;
      reaches.push({ kind, c0: c, c1: c + length, off });
      if (kind === 'headland') spurs.push({ c0: c, c1: c + length, height: range(rng, 38, 58), peak: range(rng, -90, -30), breadth: range(rng, 240, 320), toSea: true });
      // A bluff close behind the line, as high in one place as another: it was the sea that cut it.
      if (kind === 'wall') spurs.push({ c0: c - 120, c1: c + length + 120, height: range(rng, 15, 30), peak: range(rng, 110, 160), breadth: range(rng, 130, 180), foot: [9, range(rng, 38, 62)], ends: 320 });
      c += length;
      if (!wall) headland = rng() < 0.55 ? !headland : headland;
      wall = !wall;
    }
    return {
      c0,
      c1,
      north: { from: range(rng, 180, 300), height: range(rng, 45, 75) },
      // Nothing rises to the south: it's the sea.
      south: { from: 1e5, height: 0 },
      spurs,
      seed: Math.floor(rng() * 1e6),
    };
  });
  return { reaches, country };
}

export class Shore {
  /** The brink, west to east. */
  readonly points: ShorePoint[] = [];
  readonly level = SEA_LEVEL;
  /** The towns' fronts on it, west to east. */
  readonly fronts: SeaFront[] = [];
  private readonly slabs: Int32Array;
  private readonly x0: number;

  /**
   * Along a line already planned. `keepOff` are the places on it (chainages)
   * that need room on the seaward side: a junction's box and signals;
   * `harbours`, the middles of the ports' quays.
   */
  constructor(
    readonly line: LinePoint[],
    readonly reaches: Reach[],
    towns: ReadonlyArray<{ c0: number; c1: number }>,
    keepOff: number[],
    seed: number,
    harbours: number[] = [],
    /** Where the line turns away from the sea, if it does. */
    inland = Infinity,
  ) {
    const last = inland === Infinity ? towns.length - 1 : -1;
    towns = towns.filter((t) => t.c0 < inland);
    const length = line.at(-1)!.chainage;
    const front = (k: number) => FRONT.from + (FRONT.to - FRONT.from) * (0.5 + 0.5 * noise(k * 7.3, seed * 0.001));
    // Where the shore is so far off, and between those it goes from one to the next.
    const knots: Array<[number, number]> = [];
    towns.forEach((t, k) => knots.push([t.c0, front(k)], [k === last ? length : t.c1, front(k)]));
    if (inland !== Infinity) knots.push([inland, FRONT.to], [inland + INLAND.by, INLAND.off]);
    for (const r of reaches) {
      if (r.kind === 'wall') knots.push([r.c0, r.off], [r.c1, r.off]);
      else knots.push([(r.c0 + r.c1) / 2, r.off]);
    }
    knots.sort((a, b) => a[0] - b[0]);
    const between = (c: number) => {
      const i = knots.findIndex(([k]) => k > c);
      if (i < 0) return knots.at(-1)![1];
      if (i === 0) return knots[0]![1];
      const [a, b] = [knots[i - 1]!, knots[i]!];
      return a[1] + (b[1] - a[1]) * smoothstep(a[0], b[0], c);
    };
    const n = Math.floor(length / EVERY) + 1;
    const offs = Array.from({ length: n }, (_, i) => {
      const c = i * EVERY;
      const off = between(c);
      // Uneven, but where it's been built up.
      const rough = smoothstep(40, 160, off) * (this.inTown(towns, c, last) ? 0.25 : 1);
      return off + rough * (14 * noise(c / 190, seed * 0.01) + 6 * noise(c / 47, seed * 0.01 + 9));
    });
    // Room at the junctions; then no steeper anywhere than it can be, the sea giving way to the land.
    for (const c of keepOff) for (let i = 0; i < n; i++) offs[i] = Math.max(offs[i]!, 75 - Math.max(0, Math.abs(i * EVERY - c) - 300) * 0.5);
    for (let i = 1; i < n; i++) offs[i] = Math.max(offs[i]!, offs[i - 1]! - SLANT * EVERY);
    for (let i = n - 2; i >= 0; i--) offs[i] = Math.max(offs[i]!, offs[i + 1]! - SLANT * EVERY);

    const step = line[1]!.chainage - line[0]!.chainage;
    const at = (c: number) => line[Math.min(line.length - 1, Math.round(c / step))]!;
    // (Square to the line; but far off, straight out south from there, not swinging about with its curves.)
    const place = (p: LinePoint, c: number, off: number): ShorePoint => ({
      x: p.x - Math.sin(p.heading) * Math.min(off, SQUARE),
      z: p.z + Math.cos(p.heading) * Math.min(off, SQUARE) + Math.max(0, off - SQUARE),
      c,
      off,
      kind: off < SEA_WALL_OFF + 6 ? 'wall' : this.inTown(towns, c, last) ? 'front' : 'open',
    });
    const along = offs.map((off, i) => place(at(i * EVERY), i * EVERY, off));
    // A harbour's quay is straight, the deep water coming right up to it.
    for (const c of harbours) {
      const [i0, i1] = [c - PORT.half, c + PORT.half].map((x) => Math.max(0, Math.min(n - 1, Math.round(x / EVERY)))) as [number, number];
      const [a, b] = [along[i0]!, along[i1]!];
      for (let i = i0; i <= i1; i++) {
        const k = (i - i0) / (i1 - i0);
        along[i] = { ...along[i]!, x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, kind: 'quay' };
      }
    }
    // On past the ends of the line, wandering a little.
    const past = (from: ShorePoint, way: 1 | -1) =>
      Array.from({ length: BEYOND / 100 }, (_, i): ShorePoint => {
        const d = (i + 1) * 100;
        const out = smoothstep(0, 900, d) * 130 * noise(d / 1300, seed * 0.01 + 40 * way);
        return { x: from.x + way * d, z: from.z + out, c: from.c + way * d, off: from.off + out, kind: d < 700 ? from.kind : 'open' };
      });
    const all = [...past(along[0]!, -1).reverse(), ...along, ...past(along.at(-1)!, 1)];
    for (const p of all) if (!this.points.length || p.x > this.points.at(-1)!.x + 0.5) this.points.push(p);
    this.x0 = this.points[0]!.x;
    this.slabs = new Int32Array(Math.ceil((this.points.at(-1)!.x - this.x0) / EVERY) + 1);
    for (let k = 0, i = 0; k < this.slabs.length; k++) {
      while (i < this.points.length - 2 && this.points[i + 1]!.x <= this.x0 + k * EVERY) i++;
      this.slabs[k] = i;
    }
  }

  /** `last`: which of them goes on to the end of the line. */
  private inTown(towns: ReadonlyArray<{ c0: number; c1: number }>, c: number, last: number): boolean {
    return towns.some((t, k) => c >= t.c0 - 150 && (c <= t.c1 + 150 || k === last));
  }

  /** The last point of the brink at or before an x. */
  private before(x: number): number {
    const k = Math.max(0, Math.min(this.slabs.length - 1, Math.floor((x - this.x0) / EVERY)));
    let i = this.slabs[k]!;
    while (i < this.points.length - 2 && this.points[i + 1]!.x <= x) i++;
    return i;
  }

  /** The brink's z at an x. */
  brink(x: number): number {
    const i = this.before(x);
    const a = this.points[i]!;
    const b = this.points[i + 1]!;
    const k = Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x)));
    return a.z + (b.z - a.z) * k;
  }

  /** The nearest of the brink to a point. */
  nearest(x: number, z: number): Vec2 & { d: number } {
    const reach = Math.abs(this.brink(x) - z) + 1;
    let best = { x, z, d: Infinity };
    for (let i = this.before(x - reach); i < this.points.length - 1 && this.points[i]!.x <= x + reach; i++) {
      const a = this.points[i]!;
      const b = this.points[i + 1]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      const p = { x: a.x + dx * t, z: a.z + dz * t };
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < best.d) best = { ...p, d };
    }
    return best;
  }

  /** How far a point is inland of the brink, m; negative out over the beach and the sea. Roughly, when it's a long way. */
  from(x: number, z: number): number {
    const south = this.brink(x) - z;
    if (Math.abs(south) > NEAR) return south * 0.75;
    return Math.sign(south) * this.nearest(x, z).d;
  }

  /** The sea and the beach: everything beyond the brink, for letting into the ground. Anticlockwise, seen from above. */
  get outline(): Vec2[] {
    const a = this.points[0]!;
    const b = this.points.at(-1)!;
    const out = Math.max(...this.points.map((p) => p.z)) + OFFING;
    return [...this.points.map(({ x, z }) => ({ x, z })), { x: b.x, z: out }, { x: a.x, z: out }].reverse();
  }
}

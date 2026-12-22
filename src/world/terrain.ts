import type { Bounds, Vec2 } from './city';
import type { Shore } from './coast';
import { Dale, type Upland, type Water } from './dale';
import { signedDistance } from './harbour';
import { fbm, noise, smoothstep } from './relief';

/**
 * The lie of the land. The town stands on a valley floor beside its river,
 * the docks lowest of all at the water's edge. North of the railway the
 * ground rises into hills: the line keeps its level through them, in
 * cuttings where the cover is shallow and in tunnels where it isn't. The
 * hills fall steeply on the south to the river's old bluff, and the canal
 * winds through them along a valley of its own. Nobody builds on them: they
 * are rough grazing, trees and gorse, with a colliery at the foot.
 *
 * Between the towns the line runs through open country along the valley:
 * its sides rise to ridges either side, and spurs of high ground come down
 * across the line, which cuts or tunnels through them.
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
  /** A headland: it keeps its height south of the line, to where the sea cuts it off, rather than falling to the river's bluff. */
  toSea?: boolean;
  /** It rises between these distances north of the line, m, not from the river's bluff: a bluff behind a sea wall. */
  foot?: [number, number];
  /** It rises to its height in this distance from each end, and keeps it between, m; rather than rounded from end to end. */
  ends?: number;
}

/**
 * A stretch of open country between towns. The line keeps to the valley
 * floor beside the river, and the valley's sides rise either side of it, to
 * a ridge some way off (north of the line, and south beyond the river);
 * here and there a spur of high ground comes down across the line, which
 * goes through it in a cutting, or a tunnel where it's deep.
 */
export interface Country {
  /** Along the line, chainage. */
  c0: number;
  c1: number;
  /** The valley's sides: where each starts to rise (offset from the line, m), and the ridge's height. */
  north: { from: number; height: number };
  south: { from: number; height: number };
  /** Spurs across the line, as hills. */
  spurs: Hill[];
  /** A seed for the ridges' wandering. */
  seed: number;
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
/**
 * Ground kept level about a point off the main: out to `w` from it, m, at
 * `floor` (default just under the rails at the valley floor's level), and
 * rising beyond at `slope` across per up (default a cutting's). A pit has
 * its floor below the valley floor; a quarry face is a steep slope.
 */
export interface Cut {
  x: number;
  z: number;
  w: number;
  floor?: number;
  slope?: number;
}
/** A rounded hill off the main: for a quarry to be cut into. */
export interface Knoll {
  x: number;
  z: number;
  radius: number;
  height: number;
}
/** The cuts' cells, m, and how many cells round a point are looked in: far enough for the highest ground to be cut down. */
const CUT_CELL = 40;
const CUT_LOOK = 3;
const cellKey = (i: number, j: number) => i * 1_000_003 + j;
/** An embankment's top, either side of the line's centre, and the fall of its sides (across per up), m. */
export const EMBANKMENT_HALF_WIDTH = 6.5;
export const EMBANKMENT_SLOPE = 1.5;
/** How far an embankment's sides reach, at its highest, m off the line. */
const EMBANKMENT_REACH = 30;
/** Above this formation height the line is on an embankment, in the country, m. */
const EMBANKED_FROM = 0.3;
/** South of the line the hill falls away to nothing by this offset, m (the river's bank is further). */
const BLUFF = -110;
/** The country's ground is level with the valley floor within the first of these of a town, and fully risen by the second, m along the line. */
const COUNTRY_FADE = [350, 1100] as const;
/** How far from the sea the land's let down to it, m. */
const SHORE = 160;
/** A side valley's sides are risen to the country's height this far off the line down it, m. */
const SIDE_VALLEY = 380;
/** How far off the line the country's ground is shaped, m: within the line frame's search. */
export const COUNTRY_REACH = 1150;

/** A branch's strip of farmland: along its line from c0 to c1, round the villages on it and outside the towns, across the valley floor and over the hills. */
export interface Valley {
  line: LineFrame;
  c0: number;
  c1: number;
  villages: Array<Vec2 & { r: number }>;
  towns: Bounds[];
  /** The hills it goes over, if it does. */
  upland?: Upland;
  /** And their ground, worked out when it's added. */
  dale?: Dale;
  /** It runs down a side valley through the main line's country, whose hills open for it. */
  opens?: boolean;
}

/**
 * The open country between towns, each stretch with its valley sides and
 * spurs. The spurs keep clear of each other and of the stretch's ends.
 */
export function planCountry(stretches: Array<[number, number]>, rng: () => number): Country[] {
  const r = (a: number, b: number) => a + rng() * (b - a);
  return stretches.map(([c0, c1]) => {
    const spurs: Hill[] = [];
    let c = c0 + COUNTRY_FADE[1] + r(200, 900);
    while (c < c1 - COUNTRY_FADE[1] - 600) {
      const length = r(450, 900);
      if (c + length > c1 - COUNTRY_FADE[1]) break;
      // Some come right across the line, deep enough for a tunnel; others only shoulder up to it.
      spurs.push({ c0: c, c1: c + length, height: r(12, 30), peak: r(0, 160), breadth: r(150, 240) });
      c += length + r(700, 1800);
    }
    return {
      c0,
      c1,
      north: { from: r(200, 340), height: r(30, 55) },
      // Beyond the river's far bank.
      south: { from: r(330, 420), height: r(25, 45) },
      spurs,
      seed: Math.floor(rng() * 1e6),
    };
  });
}

/**
 * The main line as a frame of reference: any point on the ground as a
 * chainage along it and an offset to the north (left of the Down
 * direction), and back.
 */
export class LineFrame {
  /** Every tenth point (50 m apart), to find roughly where a point is nearest. */
  private readonly coarse: number[] = [];
  /** For each cell of the ground asked about, which of those could be nearest to somewhere in it; null where the line's out of reach. */
  private readonly cells = new Map<number, number[] | null>();
  private static readonly CELL = 100;
  private static readonly EVERY = 10;
  /** Beyond this from the line, a point isn't in its frame, m. */
  private static readonly REACH = 1230;
  /** The last point asked about: it's often asked of again at once, for another reason. */
  private last: { x: number; z: number; at: { c: number; t: number } | null } = { x: NaN, z: NaN, at: null };

  constructor(private readonly line: LinePoint[]) {
    for (let i = 0; i < line.length; i += LineFrame.EVERY) this.coarse.push(i);
  }

  private nearestIn(i: number, j: number): number[] | null {
    const C = LineFrame.CELL;
    const x = (i + 0.5) * C;
    const z = (j + 0.5) * C;
    const far = this.coarse.map((k) => Math.hypot(this.line[k]!.x - x, this.line[k]!.z - z));
    const least = far.reduce((a, b) => Math.min(a, b), Infinity);
    // Nowhere in the cell is further than this from its middle; and the line's own points are no nearer than half the gap between these.
    const corner = C * Math.SQRT1_2 + 0.01;
    if (least - corner > LineFrame.REACH + 50) return null;
    return this.coarse.filter((_, n) => far[n]! <= least + 2 * corner);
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
    if (this.last.x === x && this.last.z === z) return this.last.at;
    const at = this.find(x, z);
    this.last = { x, z, at };
    return at;
  }

  private find(x: number, z: number): { c: number; t: number } | null {
    // Roughly: the nearest of the points 50 m apart.
    const i = Math.floor(x / LineFrame.CELL);
    const j = Math.floor(z / LineFrame.CELL);
    const key = cellKey(i, j);
    let near = this.cells.get(key);
    if (near === undefined) this.cells.set(key, (near = this.nearestIn(i, j)));
    if (!near) return null;
    let best = -1;
    let bestD = Infinity;
    for (const k of near) {
      const p = this.line[k]!;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    if (best < 0) return null;
    // Then exactly: the nearest of the points on either side of it.
    const from = Math.max(0, best - LineFrame.EVERY * 2);
    const to = Math.min(this.line.length - 1, best + LineFrame.EVERY * 2);
    for (let k = from; k <= to; k++) {
      const p = this.line[k]!;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    if (bestD > LineFrame.REACH * LineFrame.REACH) return null;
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
  private canal: Map<number, Vec2[]> | null = null;
  /** The ground kept down to the valley floor besides the main line's: the branches' lines and their works, by cell. */
  private cuts: Map<number, Cut[]> | null = null;
  private readonly knolls: Knoll[] = [];
  /** Ground off the line drawn finer, so a quarry's face and a pit's sides come out true: the works's. */
  readonly details: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  /** The cells with a cut within CUT_LOOK of them. */
  private readonly nearCuts = new Set<number>();
  /** Each hill's and stretch of country's reach on the ground: beyond it, the valley floor. */
  private readonly reach: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
  /** Where the line is raised in open country, on an earth embankment rather than a viaduct: chainage spans. */
  readonly embankments: Array<[number, number]> = [];
  /** Where it's carried over a river on a bridge, the banks beneath open: chainage spans. */
  private readonly bridged: Array<[number, number]> = [];

  constructor(
    readonly hills: Hill[],
    readonly line: LineFrame,
    readonly country: Country[] = [],
  ) {
    // Out of the towns the line is raised on earth: wherever it's up off the valley floor in the country.
    for (const k of country) {
      let start: number | null = null;
      for (let c = k.c0; c <= k.c1 + 5; c += 5) {
        const up = c <= k.c1 && this.at(c).y > EMBANKED_FROM;
        if (up && start === null) start = c;
        if (!up && start !== null) {
          this.embankments.push([start, c - 5]);
          start = null;
        }
      }
    }
    // Three breadths out, the hill's height is a ten-thousandth of its top:
    // below the 0.15 m it's let down by, so nothing.
    this.reach = [
      ...hills.map((h) => this.extent(h, h.peak + h.breadth * 3)),
      ...this.embankments.map(([c0, c1]) => this.span(c0, c1, -EMBANKMENT_REACH, EMBANKMENT_REACH)),
      ...country.map((k) => this.span(k.c0 + COUNTRY_FADE[0], k.c1 - COUNTRY_FADE[0], -COUNTRY_REACH, COUNTRY_REACH)),
    ].map((b) => ({ minX: b.minX - 30, maxX: b.maxX + 30, minZ: b.minZ - 30, maxZ: b.maxZ + 30 }));
    // Tunnels wherever the cover over the rails is too deep to cut.
    const ranges = [...hills, ...country.flatMap((k) => k.spurs)];
    for (const hill of ranges) {
      let start: number | null = null;
      for (let c = hill.c0; c <= hill.c1 + 5; c += 5) {
        const p = this.at(Math.min(c, hill.c1));
        const deep = c <= hill.c1 && this.natural(c, 0, p.x, p.z) - p.y > TUNNEL_COVER;
        if (deep && start === null) start = c;
        if (!deep && start !== null) {
          // A short deep stretch is cut through instead: a tunnel's at least 60 m from portal to portal.
          if (c - 5 - start > 60) this.tunnels.push({ c0: start, c1: c - 5 });
          start = null;
        }
      }
    }
  }

  /** Water in the open country: the sea off a fishing harbour, a river crossing it; each outline's box with the shore round it. */
  private readonly waters: Array<{ outline: Vec2[]; minX: number; maxX: number; minZ: number; maxZ: number }> = [];

  /** The coast along the line, if it's by the sea. */
  shore: Shore | null = null;

  /** Ground that's neither farmed nor built on: the racecourse. */
  kept: Array<{ x: number; z: number; angle: number; length: number; depth: number }> = [];
  isKept(x: number, z: number): boolean {
    return this.kept.some((k) => {
      const [dx, dz, c, s] = [x - k.x, z - k.z, Math.cos(k.angle), Math.sin(k.angle)];
      return Math.abs(dx * c + dz * s) <= k.length / 2 && Math.abs(-dx * s + dz * c) <= k.depth / 2;
    });
  }

  /** The branches' strips of country. */
  readonly valleys: Valley[] = [];
  /** Points along the rails of the curves that part from the branches' own lines, where one ends in a triangle. */
  readonly curves: Array<{ x: number; z: number }> = [];

  /** How far it is to the nearest of those curves, m; Infinity with none. */
  fromCurves(x: number, z: number): number {
    let d = Infinity;
    for (const p of this.curves) d = Math.min(d, Math.hypot(p.x - x, p.z - z));
    return d;
  }

  /** The hills each branch goes over, with its box on the ground. */
  readonly dales: Array<{ dale: Dale; minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  addValley(v: Valley): void {
    const dale = v.upland && new Dale(v.upland, v.line);
    this.valleys.push({ ...v, ...(dale ? { dale } : {}) });
    if (v.opens) this.opened.push({ line: v.line, ...this.span(v.c0, v.c1, -SIDE_VALLEY, SIDE_VALLEY, v.line) });
    if (v.upland && dale) this.dales.push({ dale, ...this.span(v.upland.c0, v.upland.c1, -COUNTRY_REACH, COUNTRY_REACH, v.line) });
  }

  /** The lines that come down side valleys through the main's country. */
  private readonly opened: Array<{ line: LineFrame; minX: number; maxX: number; minZ: number; maxZ: number }> = [];

  /** How much of the country's hills there is at a place: none in the bottom of a side valley, all of them outside it. */
  private sideValley(x: number, z: number): number {
    let k = 1;
    for (const o of this.opened) {
      if (x < o.minX || x > o.maxX || z < o.minZ || z > o.maxZ) continue;
      k = Math.min(k, smoothstep(30, SIDE_VALLEY, Math.abs(o.line.locate(x, z)?.t ?? Infinity)));
    }
    return k;
  }

  /** The ground where a branch goes over the hills; 0 elsewhere. */
  private upland(x: number, z: number): number {
    let best = 0;
    for (const u of this.dales) if (x >= u.minX && x <= u.maxX && z >= u.minZ && z <= u.maxZ) best = Math.max(best, u.dale.heightAt(x, z));
    return best;
  }

  /** The nearest of the hills' becks and streams, if one's near. */
  beckNear(x: number, z: number): Water | null {
    for (const u of this.dales) {
      if (x < u.minX || x > u.maxX || z < u.minZ || z > u.maxZ) continue;
      const f = u.dale.line.locate(x, z);
      const w = f && u.dale.water(f.c, f.t);
      if (w) return w;
    }
    return null;
  }

  /** Every tunnel, with the line through it: the main's, then the branches'. */
  get bores(): Array<Tunnel & { line: LineFrame }> {
    return [...this.tunnels.map((t) => ({ ...t, line: this.line })), ...this.dales.map(({ dale }) => ({ ...dale.tunnel, line: dale.line }))];
  }

  /** Lay a stretch of water: the ground falls to it, and nothing's farmed or planted on it. */
  addWater(outline: Vec2[]): void {
    const xs = outline.map((p) => p.x);
    const zs = outline.map((p) => p.z);
    const m = SHORE;
    this.waters.push({ outline, minX: Math.min(...xs) - m, maxX: Math.max(...xs) + m, minZ: Math.min(...zs) - m, maxZ: Math.max(...zs) + m });
  }

  /** How far a point is from that water, m (negative out on it); Infinity with none near. */
  private fromPools(x: number, z: number): number {
    let best = Infinity;
    for (const w of this.waters) {
      if (x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
      best = Math.min(best, signedDistance({ x, z }, w.outline));
    }
    return best;
  }

  /** The same, the sea along the coast with it: Infinity well inland. */
  fromWater(x: number, z: number): number {
    const inland = this.shore?.from(x, z) ?? Infinity;
    return Math.min(inland < SHORE ? inland : Infinity, this.fromPools(x, z));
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

  /**
   * Keep the ground down to the valley floor along lines off the main (a
   * branch, every few metres) and over ground they need level (a works's
   * sidings): out to `w` from each point, and rising beyond it at a cutting's
   * slope.
   */
  addCuts(points: Cut[]): void {
    this.cuts ??= new Map();
    for (const p of points) {
      const key = this.key(p.x, p.z, CUT_CELL);
      const list = this.cuts.get(key);
      if (list) list.push(p);
      else this.cuts.set(key, [p]);
      const i = Math.floor(p.x / CUT_CELL);
      const j = Math.floor(p.z / CUT_CELL);
      for (let di = -CUT_LOOK; di <= CUT_LOOK; di++) for (let dj = -CUT_LOOK; dj <= CUT_LOOK; dj++) this.nearCuts.add(cellKey(i + di, j + dj));
    }
  }

  /** Whether any cut is near enough a point to matter. */
  private nearCut(x: number, z: number): boolean {
    return this.nearCuts.has(cellKey(Math.floor(x / CUT_CELL), Math.floor(z / CUT_CELL)));
  }

  addKnoll(k: Knoll): void {
    this.knolls.push(k);
  }

  /** Whether a point is in a quarry: within a hill raised for one to be cut into. */
  quarried(x: number, z: number): boolean {
    return this.knolls.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius);
  }

  /** Have the ground over these cuts drawn finer (see `details`). */
  addDetail(cuts: Cut[], margin = 30): void {
    if (cuts.length === 0) return;
    const reach = (c: Cut) => c.w + margin;
    this.details.push({
      minX: Math.min(...cuts.map((c) => c.x - reach(c))),
      maxX: Math.max(...cuts.map((c) => c.x + reach(c))),
      minZ: Math.min(...cuts.map((c) => c.z - reach(c))),
      maxZ: Math.max(...cuts.map((c) => c.z + reach(c))),
    });
  }

  /** How far a point is outside the nearest cut's level ground, m (negative: inside it); Infinity with none near. */
  clearOfCuts(x: number, z: number): number {
    if (!this.cuts || !this.nearCut(x, z)) return Infinity;
    const i = Math.floor(x / CUT_CELL);
    const j = Math.floor(z / CUT_CELL);
    let best = Infinity;
    for (let di = -CUT_LOOK; di <= CUT_LOOK; di++) {
      for (let dj = -CUT_LOOK; dj <= CUT_LOOK; dj++) {
        const list = this.cuts.get(cellKey(i + di, j + dj));
        if (!list) continue;
        for (const p of list) best = Math.min(best, Math.hypot(p.x - x, p.z - z) - p.w);
      }
    }
    return best;
  }

  /** The ground's height above the valley floor. */
  heightAt(x: number, z: number): number {
    let h = Math.max(this.alongLine(x, z), this.upland(x, z));
    for (const k of this.knolls) {
      const d = Math.hypot(x - k.x, z - k.z);
      if (d < k.radius) h = Math.max(h, k.height * (1 - smoothstep(k.radius * 0.25, k.radius, d)) * (1 + 0.12 * fbm(x, z)));
    }
    // And the branches' cuttings, their works's level ground, a pit or a quarry.
    if (this.cuts && this.nearCut(x, z)) {
      const low = this.lowest(x, z);
      if (h > 0 || low < -0.31) h = Math.min(h, low);
    }
    // Down to the water: the hills end in a slope to the shore or the river's banks, nothing above the water out on it.
    if (h > 0 && this.waters.length) {
      const d = this.fromPools(x, z);
      if (d < SHORE) h = Math.min(h, Math.max(0, (d - 15) * 0.35));
    }
    // The sea cuts the land off short, in a cliff where it's high.
    if (h > 0 && this.shore && this.shore.brink(x) < z) return 0;
    return h;
  }

  /** The lowest the cuts near a point let the ground be there; Infinity with none near. */
  private lowest(x: number, z: number): number {
    const i = Math.floor(x / CUT_CELL);
    const j = Math.floor(z / CUT_CELL);
    let best = Infinity;
    for (let di = -CUT_LOOK; di <= CUT_LOOK; di++) {
      for (let dj = -CUT_LOOK; dj <= CUT_LOOK; dj++) {
        const list = this.cuts!.get(cellKey(i + di, j + dj));
        if (!list) continue;
        for (const p of list) best = Math.min(best, (p.floor ?? -0.3) + Math.max(0, Math.hypot(p.x - x, p.z - z) - p.w) / (p.slope ?? CUTTING_SLOPE));
      }
    }
    return best;
  }

  /** The ground by the main line: the hills and country it runs through, cut and banked for it. */
  private alongLine(x: number, z: number): number {
    // Most of the ground is the valley floor: don't look for the line there.
    if (!this.reach.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ)) return 0;
    const f = this.line.locate(x, z);
    if (!f) return 0;
    let h = this.natural(f.c, f.t, x, z);
    const bank = this.embankment(f.c, f.t);
    if (h <= 0 && bank <= 0) return 0;
    if (this.canal && h > 0) h *= smoothstep(14, 70, this.nearestCanal(x, z));
    // Under a bridge the valley floor's open.
    if (h > 0 && this.bridged.some(([c0, c1]) => f.c > c0 && f.c < c1)) h = Math.min(h, Math.max(0, Math.abs(f.t) - 15) * 0.35);
    h = Math.max(h, bank);
    // The cutting, except over the tunnels.
    if (!this.inTunnel(f.c)) {
      const rails = this.at(f.c).y - 0.3;
      h = Math.min(h, rails + Math.max(0, Math.abs(f.t) - CUTTING_HALF_WIDTH) / CUTTING_SLOPE);
    }
    return h;
  }

  /** The ground before the railway and canal cut it: the town's hills and the country's. c along the line, t north of it. */
  private natural(c: number, t: number, x: number, z: number): number {
    let h = 0;
    for (const hill of this.hills) {
      if (c < hill.c0 || c > hill.c1) continue;
      h = Math.max(h, this.hill(hill, c, t, x, z));
    }
    for (const k of this.country) {
      if (c < k.c0 || c > k.c1) continue;
      h = Math.max(h, this.countryAt(k, c, t, x, z));
    }
    return h;
  }

  /** The country's ground: its valley sides and spurs, falling to the valley floor towards the towns. */
  private countryAt(k: Country, c: number, t: number, x: number, z: number): number {
    const [near, far] = COUNTRY_FADE;
    const w = smoothstep(k.c0 + near, k.c0 + far, c) * (1 - smoothstep(k.c1 - far, k.c1 - near, c));
    if (w <= 0) return 0;
    // The sides wander in and out along the valley, and their ridges rise and fall.
    const wander = (i: number) => noise(c / 1400 + i * 17.3, k.seed * 0.001 + i);
    const side = (from: number, height: number, d: number, i: number) => {
      const start = from + 120 * wander(i);
      const rise = smoothstep(start, start + 320, d);
      // Over the ridge and down a little: past the reach of the line's frame it's not looked for.
      const fall = 1 - 0.6 * smoothstep(COUNTRY_REACH - 350, COUNTRY_REACH, d);
      return height * (1 + 0.35 * wander(i + 2)) * rise * fall;
    };
    let h = Math.max(side(k.north.from, k.north.height, t, 0), side(k.south.from, k.south.height, -t, 1));
    for (const spur of k.spurs) if (c >= spur.c0 && c <= spur.c1) h = Math.max(h, this.hill(spur, c, t, x, z));
    return w * h * this.sideValley(x, z) * (1 + 0.15 * fbm(x, z)) - (h > 0 ? 0.15 : 0);
  }

  /** The ground beside the line from c0 to c1, from t0 to t1 off it (north positive). */
  private span(c0: number, c1: number, t0: number, t1: number, line = this.line): { minX: number; maxX: number; minZ: number; maxZ: number } {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let c = c0; c <= c1 + 19.99; c += 20) {
      const p = line.at(Math.min(c, c1));
      for (const t of [t0, t1]) {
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

  /** A stretch of country's extent on the ground, for meshing it. */
  countryBox(k: Country): { minX: number; maxX: number; minZ: number; maxZ: number } {
    return this.span(k.c0 + COUNTRY_FADE[0], k.c1 - COUNTRY_FADE[0], -COUNTRY_REACH, COUNTRY_REACH);
  }

  /** Carry the line on a bridge between two chainages: the embankments stop at its ends, sloping down under it. */
  addBridge(c0: number, c1: number): void {
    this.bridged.push([c0, c1]);
    const cut = this.embankments.flatMap(([a, b]): Array<[number, number]> => {
      if (b <= c0 || a >= c1) return [[a, b]];
      return [...(a < c0 ? [[a, c0] as [number, number]] : []), ...(b > c1 ? [[c1, b] as [number, number]] : [])];
    });
    this.embankments.splice(0, this.embankments.length, ...cut);
  }

  /** Whether the line is on an embankment at a chainage. */
  embanked(c: number): boolean {
    return this.embankments.some(([c0, c1]) => c >= c0 && c <= c1);
  }

  /** An embankment's height at c along the line and t off it, or 0. */
  private embankment(c: number, t: number): number {
    // Past its end at a bridge, its face slopes down as its sides do.
    const bridge = this.bridged.find(([c0, c1]) => c > c0 && c < c1);
    if (!bridge && !this.embanked(c)) return 0;
    const top = this.at(c).y - 0.3 - (bridge ? Math.min(c - bridge[0], bridge[1] - c) / EMBANKMENT_SLOPE : 0);
    return Math.max(0, top - Math.max(0, Math.abs(t) - EMBANKMENT_HALF_WIDTH) / EMBANKMENT_SLOPE);
  }

  inTunnel(c: number): boolean {
    return this.tunnels.some((t) => c >= t.c0 && c <= t.c1);
  }

  /** Whether a point (a camera, an ear) is inside one of the tunnels' bores. */
  underground(x: number, y: number, z: number): boolean {
    return this.bores.some((b) => {
      const f = b.line.locate(x, z);
      return !!f && f.c >= b.c0 && f.c <= b.c1 && Math.abs(f.t) < 8 && y < b.line.at(f.c).y + 7;
    });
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
    return this.span(hill.c0, hill.c1, BLUFF, north);
  }

  /** The hill's own ground, before the railway and canal cut it: c along the line, t north of it. */
  private hill(h: Hill, c: number, t: number, x: number, z: number): number {
    const u = (2 * (c - h.c0)) / (h.c1 - h.c0) - 1;
    const along = h.ends ? smoothstep(h.c0, h.c0 + h.ends, c) * (1 - smoothstep(h.c1 - h.ends, h.c1, c)) : Math.abs(u) >= 1 ? 0 : Math.cos((Math.PI / 2) * u) ** 3;
    const [foot, risen] = h.foot ?? [BLUFF, BLUFF + 90];
    const across = (h.toSea ? 1 : smoothstep(foot, risen, t)) * Math.exp(-(((t - h.peak) / h.breadth) ** 2));
    return h.height * along * across * (1 + 0.22 * fbm(x, z)) - 0.15;
  }

  private nearestCanal(x: number, z: number): number {
    let best = Infinity;
    const cx = Math.floor(x / 60);
    const cz = Math.floor(z / 60);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const p of this.canal!.get(cellKey(cx + i, cz + j)) ?? []) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
    return best;
  }

  private key(x: number, z: number, cell: number): number {
    return cellKey(Math.floor(x / cell), Math.floor(z / cell));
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

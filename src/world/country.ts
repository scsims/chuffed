import type { Vec2 } from './city';
import { COUNTRY_REACH, CUTTING_HALF_WIDTH, type Country, type Terrain, type Valley } from './terrain';
import type { Plant } from './vegetation';

/**
 * The farmland between the towns: small fields, hedged in the valley bottom
 * and walled up on the valley sides, with rough grazing on the tops, woods
 * on the steep ground, and here and there a farm.
 *
 * The fields are the cells of a jittered lattice over the whole world, and
 * everything is worked out from where it stands (a hash of the lattice cell
 * or tree spot), never from a running stream of numbers: so any tile of the
 * country can be laid out alone, in any order, and comes out the same.
 */

export type FieldKind = 'pasture' | 'meadow' | 'ploughed' | 'rough' | 'wood';

export interface Field {
  /** Lattice cell. */
  i: number;
  j: number;
  kind: FieldKind;
  /** Corners, anticlockwise from (i, j). */
  corners: [Vec2, Vec2, Vec2, Vec2];
  /** Up on the valley side: walled rather than hedged. */
  upland: boolean;
  /** Colour variation, 0–1. */
  shade: number;
  /** A farmstead in it. */
  farm: boolean;
  /** Planted with fruit trees. */
  orchard: boolean;
}

/** A run of field boundary, a few metres long: a dry-stone wall or a hedge. */
export interface Boundary {
  a: Vec2;
  b: Vec2;
  kind: 'wall' | 'hedge';
}

/** A farmhouse and its barn, set at right angles round a yard. */
export interface Farm extends Vec2 {
  /** Facing, radians about the vertical. */
  heading: number;
  seed: number;
}

export interface CountryTile {
  tx: number;
  tz: number;
  boundaries: Boundary[];
  /** Woods and hedgerow trees. */
  trees: Plant[];
  farms: Farm[];
}

/** The fields' lattice spacing, and how far each corner wanders from its place, as a share of it; small fields by the sea, m. */
const FIELD = 165;
const COAST_FIELD = 112;
const JITTER = 48 / 165;
/** Fruit trees are planted in rows this far apart, m. */
const ORCHARD_STEP = 8;
/** How far the farmland reaches either side of a branch, and how far the towns on the main reach out from it, m. */
const BRANCH_REACH = 800;
const TOWN_OUT = 1080;
/** The branch's fields stop this far short of a town's bounds, m: a house at the edge stands partly over it. */
const TOWN_EDGE = 30;
/** The tiles the country is streamed in, m (as the towns'). */
export const COUNTRY_TILE = 320;
/** Off the line: the railway's own land, fenced. */
const LINESIDE = 26;
/** The river, and its towpath and banks: offsets south of the line (negative), m. */
const RIVER = [-292, -122] as const;
/** The fields keep this far from the ends of a stretch of country, where the towns begin, m. */
const TOWN_MARGIN = 520;
/** Flat fields are drawn this far above the valley floor, clear of the ground beneath. */
export const FIELD_LIFT = 0.25;
/** Boundaries are laid in runs of this length, m. */
const RUN = 4;
/** Wood is planted on this grid, m, each tree wandering within it. */
const WOOD_STEP = 9;
/** The fields stop this far from the middle of a beck, m; alders grow along it. */
const BECKSIDE = 6;

/** A hash of integers to [0, 1). */
export function hash(...n: number[]): number {
  let h = 0x811c9dc5;
  for (const v of n) {
    h = Math.imul(h ^ (v | 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function inQuad(p: Vec2, q: readonly Vec2[]): boolean {
  // Convex enough: inside if on the same side of every edge.
  let sign = 0;
  for (let k = 0; k < 4; k++) {
    const a = q[k]!;
    const b = q[(k + 1) % 4]!;
    const cross = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
    if (cross === 0) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** How far a point is from the line through two others, m. */
const edge = (p: Vec2, a: Vec2, b: Vec2) => Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / (Math.hypot(b.x - a.x, b.z - a.z) || 1);

/** A branch's farmland in boxes, a stretch of its line to each. */
function valleyBoxes(v: Valley): Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> {
  const out = [];
  const step = 600;
  for (let c = v.c0; c < v.c1; c += step) {
    const pts = [0, 0.5, 1].map((k) => v.line.at(Math.min(v.c1, c + k * step)));
    const m = BRANCH_REACH + 40;
    out.push({ minX: Math.min(...pts.map((p) => p.x)) - m, maxX: Math.max(...pts.map((p) => p.x)) + m, minZ: Math.min(...pts.map((p) => p.z)) - m, maxZ: Math.max(...pts.map((p) => p.z)) + m });
  }
  return out;
}

export class Countryside {
  private readonly fields = new Map<number, Field>();
  /** Small farms by the sea, whitewashed, with orchards; the mills' country has none. */
  readonly coastal: boolean;
  private readonly size: number;

  constructor(
    readonly terrain: Terrain,
    readonly seed: number,
  ) {
    this.coastal = terrain.shore !== null;
    this.size = this.coastal ? COAST_FIELD : FIELD;
  }

  /** The stretches of country. */
  get stretches(): Country[] {
    return this.terrain.country;
  }

  /** Whether a point is farmland: in the country, off the railway's land, out of the river. */
  farmland(x: number, z: number): boolean {
    if (!this.within(x, z) || this.terrain.isKept(x, z)) return false;
    // Not out on the sea, nor right down on the shore.
    if (this.terrain.fromWater(x, z) < 25) return false;
    const f = this.terrain.line.locate(x, z);
    if (this.terrain.valleys.length && !(f && Math.abs(f.t) < LINESIDE)) {
      const near = this.terrain.valleys.map((v) => ({ v, at: v.line.locate(x, z) }));
      if (near.some(({ at }) => at && Math.abs(at.t) < LINESIDE)) return false;
      if ((!f || Math.abs(f.t) > TOWN_OUT) && (this.terrain.beckNear(x, z)?.e ?? Infinity) > BECKSIDE && near.some(({ v, at }) => at && Math.abs(at.t) < BRANCH_REACH && at.c > v.c0 && at.c < v.c1 && v.villages.every((g) => Math.hypot(g.x - x, g.z - z) > g.r) && !v.towns.some((t) => x > t.minX - TOWN_EDGE && x < t.maxX + TOWN_EDGE && z > t.minZ - TOWN_EDGE && z < t.maxZ + TOWN_EDGE))) return true;
    }
    if (!f) return false;
    if (Math.abs(f.t) < LINESIDE || Math.abs(f.t) > COUNTRY_REACH - 40) return false;
    if (!this.terrain.shore && f.t > RIVER[0] && f.t < RIVER[1]) return false;
    // The branches' land and their works, as the main's.
    if (this.terrain.clearOfCuts(x, z) < LINESIDE - CUTTING_HALF_WIDTH) return false;
    return this.terrain.country.some((k) => f.c > k.c0 + TOWN_MARGIN && f.c < k.c1 - TOWN_MARGIN);
  }

  /**
   * Whether a point's farmed as far as the eye can tell from a distance: the
   * farmland, and beyond its reach off the branches the same again, as far
   * as a town, a village, a railway or the water.
   */
  prospect(x: number, z: number): boolean {
    if (this.farmland(x, z)) return true;
    const { terrain } = this;
    if (!terrain.valleys.length || terrain.isKept(x, z) || terrain.fromWater(x, z) < 25 || Math.abs(terrain.line.locate(x, z)?.t ?? Infinity) < TOWN_OUT) return false;
    for (const v of terrain.valleys) {
      if (v.towns.some((t) => x > t.minX - TOWN_EDGE && x < t.maxX + TOWN_EDGE && z > t.minZ - TOWN_EDGE && z < t.maxZ + TOWN_EDGE)) return false;
      if (v.villages.some((g) => Math.hypot(g.x - x, g.z - z) <= g.r)) return false;
      if (Math.abs(v.line.locate(x, z)?.t ?? Infinity) < LINESIDE) return false;
    }
    return (terrain.beckNear(x, z)?.e ?? Infinity) > BECKSIDE;
  }

  /** The field a point's in, seen from a distance (see `prospect`). */
  prospectAt(x: number, z: number): Field | null {
    return this.prospect(x, z) ? this.fieldOf(x, z) : null;
  }

  /** A quick reject: inside some stretch's box. */
  private within(x: number, z: number): boolean {
    return this.boxes.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);
  }

  /** Off the nearest railway, m; Infinity with none near. */
  private offLine(x: number, z: number): number {
    return Math.min(...[this.terrain.line, ...this.terrain.valleys.map((v) => v.line)].map((l) => Math.abs(l.locate(x, z)?.t ?? Infinity)));
  }

  private _boxes: ReturnType<Terrain['countryBox']>[] | null = null;
  get boxes(): ReturnType<Terrain['countryBox']>[] {
    return (this._boxes ??= [...this.terrain.country.map((k) => this.terrain.countryBox(k)), ...this.terrain.valleys.flatMap(valleyBoxes)]);
  }

  private corner(i: number, j: number): Vec2 {
    const { size } = this;
    return { x: i * size + (hash(i, j, this.seed, 1) - 0.5) * 2 * JITTER * size, z: j * size + (hash(i, j, this.seed, 2) - 0.5) * 2 * JITTER * size };
  }

  /** The field in lattice cell (i, j). */
  field(i: number, j: number): Field {
    const key = (i + 100_000) * 200_000 + (j + 100_000);
    const known = this.fields.get(key);
    if (known) return known;
    const corners = [this.corner(i, j), this.corner(i + 1, j), this.corner(i + 1, j + 1), this.corner(i, j + 1)] as [Vec2, Vec2, Vec2, Vec2];
    const cx = corners.reduce((s, p) => s + p.x, 0) / 4;
    const cz = corners.reduce((s, p) => s + p.z, 0) / 4;
    const hs = corners.map((p) => this.terrain.heightAt(p.x, p.z));
    const mid = this.terrain.heightAt(cx, cz);
    const height = (hs.reduce((s, h) => s + h, 0) + mid) / 5;
    const steep = (Math.max(...hs, mid) - Math.min(...hs, mid)) / this.size;
    const r = hash(i, j, this.seed, 3);
    const upland = height > 17;
    let kind: FieldKind;
    if (steep > 0.2 && r < 0.55) kind = 'wood';
    else if (height > 30) kind = r < 0.7 ? 'rough' : 'pasture';
    else if (upland) kind = r < 0.12 ? 'wood' : r < 0.3 ? 'rough' : 'pasture';
    else kind = r < 0.08 ? 'wood' : r < 0.52 ? 'pasture' : r < 0.78 ? 'meadow' : 'ploughed';
    // Farms on the lower, gentler ground, a fair way off the line.
    const farm =
      (kind === 'pasture' || kind === 'meadow') && height < 22 && steep < 0.12 && hash(i, j, this.seed, 4) < 0.07 && this.farmland(cx, cz) && this.offLine(cx, cz) > 90 && !this.terrain.beckNear(cx, cz);
    const orchard = this.coastal && !farm && kind === 'pasture' && height < 20 && steep < 0.14 && hash(i, j, this.seed, 18) < 0.12;
    const f: Field = { i, j, kind, corners, upland, shade: hash(i, j, this.seed, 5), farm, orchard };
    this.fields.set(key, f);
    return f;
  }

  /** The field a point is in, if it's farmland. */
  fieldAt(x: number, z: number): Field | null {
    if (!this.farmland(x, z)) return null;
    return this.fieldOf(x, z);
  }

  private fieldOf(x: number, z: number): Field {
    const i0 = Math.floor(x / this.size);
    const j0 = Math.floor(z / this.size);
    for (const [di, dj] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const f = this.field(i0 + di, j0 + dj);
      if (inQuad({ x, z }, f.corners)) return f;
    }
    return this.field(i0, j0);
  }

  /** The ground's surface: the terrain, and flat fields lifted a little clear of the valley floor. */
  groundY(x: number, z: number): number {
    const h = this.terrain.heightAt(x, z);
    return this.farmland(x, z) ? Math.max(h, FIELD_LIFT) : h;
  }

  /** The tiles with any country in them, as [tx, tz]. */
  tiles(): Array<[number, number]> {
    const out = new Map<string, [number, number]>();
    for (const b of this.boxes) {
      for (let tx = Math.floor(b.minX / COUNTRY_TILE); tx <= Math.floor(b.maxX / COUNTRY_TILE); tx++) {
        for (let tz = Math.floor(b.minZ / COUNTRY_TILE); tz <= Math.floor(b.maxZ / COUNTRY_TILE); tz++) {
          const cx = (tx + 0.5) * COUNTRY_TILE;
          const cz = (tz + 0.5) * COUNTRY_TILE;
          // Any farmland in it, roughly.
          let any = false;
          for (let u = 0.1; u < 1 && !any; u += 0.2) for (let v = 0.1; v < 1 && !any; v += 0.2) any = this.farmland(tx * COUNTRY_TILE + u * COUNTRY_TILE, tz * COUNTRY_TILE + v * COUNTRY_TILE);
          if (any || this.farmland(cx, cz)) out.set(`${tx},${tz}`, [tx, tz]);
        }
      }
    }
    return [...out.values()];
  }

  /** Everything standing in one tile: on the farmland, or on all that looks it from a distance. */
  tile(tx: number, tz: number, distant = false): CountryTile {
    const land = (x: number, z: number) => (distant ? this.prospect(x, z) : this.farmland(x, z));
    const x0 = tx * COUNTRY_TILE;
    const z0 = tz * COUNTRY_TILE;
    const inTile = (p: Vec2) => p.x >= x0 && p.x < x0 + COUNTRY_TILE && p.z >= z0 && p.z < z0 + COUNTRY_TILE;
    const boundaries: Boundary[] = [];
    const trees: Plant[] = [];
    const farms: Farm[] = [];
    const i0 = Math.floor(x0 / this.size) - 1;
    const i1 = Math.floor((x0 + COUNTRY_TILE) / this.size) + 1;
    const j0 = Math.floor(z0 / this.size) - 1;
    const j1 = Math.floor((z0 + COUNTRY_TILE) / this.size) + 1;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        // Each lattice edge belongs to the tile its middle is in: the south edge (i,j)-(i+1,j) and the west (i,j)-(i,j+1).
        for (const [di, dj, other] of [
          [1, 0, [i, j - 1]],
          [0, 1, [i - 1, j]],
        ] as const) {
          const a = this.corner(i, j);
          const b = this.corner(i + di, j + dj);
          if (!inTile({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 })) continue;
          const here = this.field(i, j);
          const there = this.field(other[0], other[1]);
          // No boundary inside a wood, nor between two stretches of rough grazing on the tops.
          if (here.kind === 'wood' && there.kind === 'wood') continue;
          if (here.kind === 'rough' && there.kind === 'rough' && hash(i, j, di, this.seed, 6) < 0.6) continue;
          const kind = here.upland || there.upland ? 'wall' : 'hedge';
          const length = Math.hypot(b.x - a.x, b.z - a.z);
          const runs = Math.max(1, Math.round(length / RUN));
          // A gateway somewhere along it.
          const gate = Math.floor(hash(i, j, di, this.seed, 7) * runs);
          for (let k = 0; k < runs; k++) {
            if (k === gate) continue;
            const p = { x: a.x + ((b.x - a.x) * k) / runs, z: a.z + ((b.z - a.z) * k) / runs };
            const q = { x: a.x + ((b.x - a.x) * (k + 1)) / runs, z: a.z + ((b.z - a.z) * (k + 1)) / runs };
            if (!land(p.x, p.z) || !land(q.x, q.z)) continue;
            boundaries.push({ a: p, b: q, kind });
            // The odd oak or ash left standing in the hedgerow.
            if (kind === 'hedge' && hash(i, j, di, k, this.seed, 8) < 0.03) trees.push(this.tree(p.x, p.z, hash(i, j, di, k, 9, this.seed)));
          }
        }
        const f = this.field(i, j);
        if (f.farm) {
          const cx = f.corners.reduce((s, p) => s + p.x, 0) / 4;
          const cz = f.corners.reduce((s, p) => s + p.z, 0) / 4;
          if (inTile({ x: cx, z: cz })) farms.push({ x: cx, z: cz, heading: hash(i, j, this.seed, 10) * Math.PI * 2, seed: Math.floor(hash(i, j, this.seed, 11) * 1e6) });
        }
      }
    }
    // The woods, tree by tree on a jittered grid.
    for (let gx = Math.floor(x0 / WOOD_STEP); gx < Math.ceil((x0 + COUNTRY_TILE) / WOOD_STEP); gx++) {
      for (let gz = Math.floor(z0 / WOOD_STEP); gz < Math.ceil((z0 + COUNTRY_TILE) / WOOD_STEP); gz++) {
        const x = (gx + 0.1 + 0.8 * hash(gx, gz, this.seed, 12)) * WOOD_STEP;
        const z = (gz + 0.1 + 0.8 * hash(gx, gz, this.seed, 13)) * WOOD_STEP;
        if (!inTile({ x, z })) continue;
        const beck = this.terrain.beckNear(x, z);
        if (beck && beck.e > 4 && beck.e < 8 && this.offLine(x, z) > 30 && hash(gx, gz, 17, this.seed) < 0.3) trees.push(this.tree(x, z, hash(gx, gz, 16, this.seed) * 0.5));
        if (!land(x, z)) continue;
        const f = this.fieldOf(x, z);
        // Thick in the woods; a thorn or two out on the rough grazing.
        if (f.kind === 'wood' ? hash(gx, gz, 14, this.seed) < 0.85 : f.kind === 'rough' && hash(gx, gz, 15, this.seed) < 0.012) trees.push(this.tree(x, z, hash(gx, gz, 16, this.seed)));
      }
    }
    // The orchards, small round trees in their rows.
    if (this.coastal) {
      for (let gx = Math.ceil(x0 / ORCHARD_STEP); gx * ORCHARD_STEP < x0 + COUNTRY_TILE; gx++) {
        for (let gz = Math.ceil(z0 / ORCHARD_STEP); gz * ORCHARD_STEP < z0 + COUNTRY_TILE; gz++) {
          const [x, z] = [gx * ORCHARD_STEP, gz * ORCHARD_STEP];
          if (!land(x, z) || hash(gx, gz, 19, this.seed) < 0.08) continue;
          const f = this.fieldOf(x, z);
          if (!f.orchard || f.corners.some((a, k) => edge({ x, z }, a, f.corners[(k + 1) % 4]!) < 6)) continue;
          trees.push({ ...this.tree(x, z, hash(gx, gz, 20, this.seed)), scale: 0.42 + 0.12 * hash(gx, gz, 21, this.seed) });
        }
      }
    }
    return { tx, tz, boundaries, trees, farms };
  }

  private tree(x: number, z: number, r: number): Plant {
    return { x, z, y: this.groundY(x, z) - 0.2, scale: 1.1 + r * 0.9, turn: r * 40, shade: (r * 7.3) % 1 };
  }
}

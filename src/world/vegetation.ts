import { atOnce, type Pieces } from './pieces';
import { ENGINE_SIDING, SMALL_YARD, yardGround, yardToWorld, YARD_ROAD_SPACING, type SmallYard } from '../sim';
import type { City, Vec2 } from './city';
import { PointField } from './PointField';
import { chance, range, type Rng } from './random';

/**
 * Where things grow in a city that's all brick and cinders: weeds between
 * the yard roads and along the yard wall, rough grass and scrub on the
 * railway's banks, and on the ground nobody has built on yet, rough grass,
 * brambles, buddleia and the odd self-sown birch or sycamore.
 */
export interface Plant extends Vec2 {
  /** Size multiplier about 1. */
  scale: number;
  /** Turn about the vertical, radians. */
  turn: number;
  /** Colour variation, 0–1. */
  shade: number;
  /** The ground's height beneath, where it isn't the valley floor. */
  y?: number;
}

export interface Vegetation {
  /** Tufts of grass and weeds. */
  grass: Plant[];
  /** Low bushes: bramble, buddleia, elder. */
  bushes: Plant[];
  /** Self-sown trees. */
  trees: Plant[];
}

/** Every block laid out, with its road, for asking whether ground is built on. */
class Built {
  private readonly cells = new Map<string, number[]>();
  private readonly size = 100;

  constructor(private readonly city: City) {
    city.blocks.forEach((b, i) => {
      const xs = b.corners.map((c) => c.x);
      const zs = b.corners.map((c) => c.z);
      const m = b.road + 1;
      for (let cx = Math.floor((Math.min(...xs) - m) / this.size); cx <= Math.floor((Math.max(...xs) + m) / this.size); cx++) {
        for (let cz = Math.floor((Math.min(...zs) - m) / this.size); cz <= Math.floor((Math.max(...zs) + m) / this.size); cz++) {
          const k = `${cx},${cz}`;
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
      }
    });
  }

  /** Whether p is on a block or its road (with `margin` more). */
  covers(p: Vec2, margin = 1): boolean {
    const list = this.cells.get(`${Math.floor(p.x / this.size)},${Math.floor(p.z / this.size)}`) ?? [];
    return list.some((i) => {
      const b = this.city.blocks[i]!;
      const [a, q, , d] = b.corners;
      const lu = Math.hypot(q.x - a.x, q.z - a.z);
      const lv = Math.hypot(d.x - a.x, d.z - a.z);
      const s = ((p.x - a.x) * (q.x - a.x) + (p.z - a.z) * (q.z - a.z)) / lu;
      const t = ((p.x - a.x) * (d.x - a.x) + (p.z - a.z) * (d.z - a.z)) / lv;
      const m = b.road + margin;
      return s > -m && s < lu + m && t > -m && t < lv + m;
    });
  }
}

const plant = (rng: Rng, p: Vec2, scale: number): Plant => ({ x: p.x, z: p.z, scale, turn: rng() * Math.PI * 2, shade: rng() });
const jitter = (rng: Rng, p: Vec2, r: number): Vec2 => ({ x: p.x + range(rng, -r, r), z: p.z + range(rng, -r, r) });

export interface VegetationOptions {
  city: City;
  /** Points along every track. */
  rail: Vec2[];
  /** Ground kept for the railway's own buildings, the docks and the river. */
  reserved: Vec2[];
  /** The goods yards' frames. */
  yards: Array<SmallYard['frame']>;
  rng: Rng;
  /** The ground's height, for the hills. */
  ground?: (x: number, z: number) => number;
  /** How far a place is from the sea or a river, m: negative out on it. */
  fromWater?: (x: number, z: number) => number;
}

/** Nothing grows nearer the water than this, m. */
const FROM_WATER = 3;

export const planVegetation = (o: VegetationOptions): Vegetation => atOnce(vegetationInPieces(o));

export function* vegetationInPieces({ city, rail, reserved, yards, rng, ground, fromWater }: VegetationOptions): Pieces<Vegetation> {
  const out: Vegetation = { grass: [], bushes: [], trees: [] };
  const railField = new PointField(20);
  for (const p of rail) railField.add(p.x, p.z);
  const keep = new PointField(20);
  for (const p of reserved) keep.add(p.x, p.z);
  const canal = new PointField(20);
  // The canal's line, every couple of metres: its path's points are 20 m apart.
  for (const { path } of city.canals) for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!;
    const e = path[i + 1]!;
    const n = Math.ceil(Math.hypot(e.x - a.x, e.z - a.z) / 2);
    for (let k = 0; k < n; k++) canal.add(a.x + ((e.x - a.x) * k) / n, a.z + ((e.z - a.z) * k) / n);
  }
  const built = new Built(city);
  /** Within a goods yard's ground: its roads and cart road are worked, kept clear. */
  const inYard = (q: Vec2) =>
    yards.some((f) => {
      const dx = q.x - f.x;
      const dz = q.z - f.z;
      const x = dx * Math.cos(f.heading) + dz * Math.sin(f.heading);
      const z = dx * Math.sin(f.heading) - dz * Math.cos(f.heading);
      const g = yardGround(f.size ?? SMALL_YARD);
      return x > g.x0 && x < g.x1 && z > g.z0 && z < g.z1;
    });
  // Over each town's ground; the country between is left for now.
  for (const b of city.areas) {

  const STEP = 10;
  for (let x = b.minX; x <= b.maxX; x += STEP) {
    yield;
    for (let z = b.minZ; z <= b.maxZ; z += STEP) {
      const p = jitter(rng, { x, z }, STEP / 2);
      const toRail = railField.distance(p.x, p.z, 20);
      // Not on the ballast and cess, the railway's or docks' ground, the canal and its towpaths, or a block.
      const clear = (q: Vec2) =>
        railField.distance(q.x, q.z, 6) >= 5.5 && !keep.near(q.x, q.z, 9) && !canal.near(q.x, q.z, (city.canals[0]?.width ?? 0) / 2 + 4.5) && !built.covers(q) && !inYard(q) && (!fromWater || fromWater(q.x, q.z) > FROM_WATER);
      if (!clear(p)) continue;
      // Ground nobody's built on: the railway's banks, or waste land.
      const bank = toRail < 16;
      const add = (list: Plant[], q: Vec2, scale: number) => {
        if (clear(q)) list.push(plant(rng, q, scale));
      };
      for (let n = 0; n < (bank ? 2 : 3); n++) add(out.grass, jitter(rng, p, STEP / 2), range(rng, 0.6, 1.4));
      if (chance(rng, bank ? 0.3 : 0.35)) add(out.bushes, jitter(rng, p, 2), range(rng, 0.6, 1.5));
      // Trees keep clear of the line: the gangers cut them back. On the hills,
      // more of them, and gorse.
      const hill = ground !== undefined && ground(p.x, p.z) > 2;
      if (hill && chance(rng, 0.35)) add(out.bushes, jitter(rng, p, 3), range(rng, 0.8, 1.6));
      if (!bank && toRail > 12 && chance(rng, hill ? 0.16 : 0.06)) add(out.trees, jitter(rng, p, 2), range(rng, 0.7, 1.3));
    }
  }
  }

  // Buildings by where they are, to keep the gardens' trees out of them.
  const byCell = new Map<string, City['buildings']>();
  for (const bl of city.buildings) {
    const k = `${Math.floor(bl.x / 50)},${Math.floor(bl.z / 50)}`;
    const list = byCell.get(k);
    if (list) list.push(bl);
    else byCell.set(k, [bl]);
  }
  const inBuilding = (p: Vec2, margin: number) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const bl of byCell.get(`${Math.floor(p.x / 50) + i},${Math.floor(p.z / 50) + j}`) ?? []) {
          const dx = p.x - bl.x;
          const dz = p.z - bl.z;
          const c = Math.cos(bl.angle);
          const s = Math.sin(bl.angle);
          if (Math.abs(dx * c + dz * s) < bl.length / 2 + margin && Math.abs(-dx * s + dz * c) < bl.depth / 2 + margin) return true;
        }
    return false;
  };

  // Villas' gardens: trees down the middle where the back gardens meet,
  // and a hedge along the front of each garden.
  for (const block of city.blocks) {
    if (block.bare) continue;
    if (city.districts[block.district]?.kind !== 'villas') continue;
    yield;
    const [a, q, , d] = block.corners;
    const lu = Math.hypot(q.x - a.x, q.z - a.z);
    const lv = Math.hypot(d.x - a.x, d.z - a.z);
    const at = (s: number, t: number) => ({ x: a.x + ((q.x - a.x) * s) / lu + ((d.x - a.x) * t) / lv, z: a.z + ((q.z - a.z) * s) / lu + ((d.z - a.z) * t) / lv });
    for (let s = 6; s < lu - 6; s += range(rng, 7, 14)) {
      const p = at(s, lv / 2 + range(rng, -2.5, 2.5));
      if (!inBuilding(p, 3)) out.trees.push(plant(rng, p, range(rng, 0.9, 1.4)));
    }
    for (const t of [3.2, lv - 3.2]) {
      for (let s = 3; s < lu - 3; s += 1.6) {
        const p = at(s, t);
        if (!inBuilding(p, 0.8)) out.bushes.push(plant(rng, p, range(rng, 0.55, 0.7)));
      }
    }
  }

  // Recreation grounds: a ring of trees inside the railings.
  for (const park of city.parks) {
    if (park.pitch || park.resort) continue;
    const c = park.corners;
    const cx = (c[0].x + c[2].x) / 2;
    const cz = (c[0].z + c[2].z) / 2;
    for (let i = 0; i < 4; i++) {
      const a = c[i]!;
      const e = c[(i + 1) % 4]!;
      const len = Math.hypot(e.x - a.x, e.z - a.z);
      for (let t = 6; t < len - 4; t += range(rng, 8, 12)) {
        const p = { x: a.x + ((e.x - a.x) * t) / len, z: a.z + ((e.z - a.z) * t) / len };
        const d = Math.hypot(cx - p.x, cz - p.z) || 1;
        out.trees.push(plant(rng, { x: p.x + ((cx - p.x) / d) * 4, z: p.z + ((cz - p.z) / d) * 4 }, range(rng, 1.0, 1.4)));
      }
    }
  }

  // The goods yards: weeds in the six-foot between the roads, along the
  // yard wall, and round the buffer stops where nothing ever runs.
  for (const frame of yards) {
    const at = (x: number, z: number) => yardToWorld(frame, x, z);
    const size = frame.size ?? SMALL_YARD;
    const edge = yardGround(size).z1 - 0.4;
    const sixFeet = Array.from({ length: size.roads - 1 }, (_, k) => (k + 0.5) * YARD_ROAD_SPACING);
    // Past the ladder: its diagonals cross the six-foot.
    const from = size.roads > 4 ? 420 : 20;
    for (let x = from; x < size.roadsEnd - 5; x += range(rng, 1.5, 4)) {
      for (const z of sixFeet) if (chance(rng, 0.5)) out.grass.push(plant(rng, at(x, z + range(rng, -0.5, 0.5)), range(rng, 0.4, 0.9)));
    }
    for (let x = 20; x < size.roadsEnd - 5; x += range(rng, 1.5, 4)) {
      if (chance(rng, 0.7)) out.grass.push(plant(rng, at(x, edge - range(rng, 0, 0.7)), range(rng, 0.7, 1.3)));
      if (chance(rng, 0.06)) out.bushes.push(plant(rng, at(x, edge - 0.3), range(rng, 0.7, 1.3)));
    }
    const end = -size.neck;
    for (let i = 0; i < 25; i++) out.grass.push(plant(rng, at(range(rng, end - 6, end + 6), range(rng, -1.5, 1.5)), range(rng, 0.6, 1.2)));
    out.bushes.push(plant(rng, at(end - 5, 1.5), 1.2));
    if (size.roads > 4) for (let i = 0; i < 8; i++) out.grass.push(plant(rng, at(range(rng, ENGINE_SIDING.end - 1, ENGINE_SIDING.end + 4), ENGINE_SIDING.z + range(rng, -1.2, 1.2)), range(rng, 0.6, 1.2)));
    for (let k = 0; k < size.roads; k++) for (let i = 0; i < 8; i++) out.grass.push(plant(rng, at(range(rng, size.roadsEnd - 2, size.roadsEnd + 6), k * YARD_ROAD_SPACING + range(rng, -1.5, 1.5)), range(rng, 0.6, 1.2)));
  }
  if (ground) {
    for (const list of [out.grass, out.bushes, out.trees]) {
      for (const [i, p] of list.entries()) {
        if (i % 2000 === 0) yield;
        const y = ground(p.x, p.z);
        if (y > 0) p.y = y;
      }
    }
  }
  return out;
}

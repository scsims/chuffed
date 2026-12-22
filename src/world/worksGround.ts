import { atOnce, type Pieces } from './pieces';
import type { Building, Structure, Vec2 } from './city';
import { WORKS_LENGTH, type Network, type NetworkMineral } from './network';
import { PointField } from './PointField';
import { mulberry32, range, type Rng } from './random';
import type { Plant } from './vegetation';
import type { WorksKind } from './works';

/**
 * The ground about a works out in the country: trodden bare, black with
 * coal or red with ore where it's handled, ash and cinders by the track,
 * foul puddles, and weeds only where nobody goes. Nothing was ever cleared
 * away either: behind the buildings and along the edges lie worn-out wheels,
 * old boilers, rope, rails and heaps of scrap, waiting for a use.
 */

/** What the ground is stained with, or made of. */
export type GroundTone = 'cinder' | 'coal' | 'ore' | 'ash' | 'clay' | 'stone' | 'brick' | 'spoil';

export type LitterKind =
  | 'scrap'
  | 'plates'
  | 'girders'
  | 'rails'
  | 'sleepers'
  | 'wheelset'
  | 'boiler'
  | 'cog'
  | 'pipes'
  | 'drums'
  | 'rope'
  | 'tub'
  | 'mould'
  | 'rolls'
  | 'bricks'
  | 'boulders';

export interface Litter extends Vec2 {
  kind: LitterKind;
  turn: number;
  scale: number;
  /** Which of its forms, and how rusty, 0–1. */
  variant: number;
}

export interface GroundPoint {
  x: number;
  z: number;
  /** How far it's works's ground rather than the country's, 0–1: the edge is at a half, ragged. */
  cover: number;
  /** How far the weeds have it, 0–1. */
  weeds: number;
  /** How readily water stands on it, 0–1. */
  wet: number;
  /** What's on it: each tone's share, adding to 1. */
  tones: Partial<Record<GroundTone, number>>;
}

export interface WorksGround {
  name: string;
  kind: WorksKind;
  /** A grid of points, `nx` by `nz`, along the works's frame and across it. */
  nx: number;
  nz: number;
  points: GroundPoint[];
  litter: Litter[];
  /** Weeds and scrub, as the lineside's. */
  grass: Plant[];
  bushes: Plant[];
}

/** The grid's step, m. */
const STEP = 5;
/** The works's ground runs out between these distances beyond what was levelled, m. */
const EDGE = [2, 13] as const;
/** How far off the middle of a track anything's left lying, beyond its own reach, m: clear of the trains, and of a man walking. */
export const LITTER_CLEAR = 3.4;

/** What the ground's made of where nothing in particular is handled. */
const BASE: Record<WorksKind, GroundTone> = { colliery: 'spoil', powerStation: 'cinder', brickworks: 'clay', quarry: 'stone', steelworks: 'cinder' };

/** What each works leaves lying about, with weights. */
const LEFT: Record<WorksKind, Array<[LitterKind, number]>> = {
  colliery: [['scrap', 3], ['plates', 2], ['girders', 1], ['rails', 2], ['sleepers', 3], ['wheelset', 2], ['boiler', 0.5], ['cog', 1], ['pipes', 1.5], ['drums', 1.5], ['rope', 3], ['tub', 4]],
  powerStation: [['scrap', 3], ['plates', 2], ['girders', 2], ['rails', 1.5], ['sleepers', 2], ['wheelset', 1], ['boiler', 1], ['cog', 1], ['pipes', 4], ['drums', 2.5], ['rope', 1]],
  brickworks: [['bricks', 6], ['scrap', 2], ['plates', 1], ['rails', 1], ['sleepers', 2], ['wheelset', 0.5], ['boiler', 0.4], ['cog', 1], ['drums', 1], ['tub', 2]],
  quarry: [['boulders', 7], ['scrap', 2], ['plates', 1], ['rails', 1.5], ['sleepers', 2], ['wheelset', 0.7], ['boiler', 0.4], ['cog', 1.5], ['rope', 2], ['drums', 1], ['tub', 1]],
  steelworks: [['scrap', 5], ['plates', 3], ['girders', 4], ['rails', 3], ['sleepers', 1.5], ['wheelset', 2], ['boiler', 0.7], ['cog', 2], ['pipes', 2], ['drums', 1.5], ['mould', 4], ['rolls', 3]],
};

/** How far each reaches from its middle at scale 1, m. */
export const LITTER_REACH: Record<LitterKind, number> = { scrap: 2, plates: 1.6, girders: 3.2, rails: 3.9, sleepers: 1.7, wheelset: 1.1, boiler: 3.8, cog: 1.3, pipes: 2.6, drums: 1.3, rope: 1, tub: 1.1, mould: 1.5, rolls: 1.9, bricks: 2.2, boulders: 1.9 };

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Uneven, 0 to 1, over tens of metres. */
const uneven = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.061 + Math.sin(z * 0.043) * 2.1) * Math.cos(z * 0.053 + Math.sin(x * 0.037) * 1.7);

/** What a structure sheds on the ground about it, if anything. */
function shed(s: Structure, kind: WorksKind): GroundTone | null {
  switch (s.kind) {
    case 'stockpile':
      return s.tone ?? 'coal';
    case 'coalStaithe':
    case 'screens':
    case 'washery':
    case 'tippler':
    case 'cokeOvens':
      return 'coal';
    case 'hopper':
      return kind === 'quarry' ? 'stone' : 'ash';
    case 'blastFurnace':
    case 'stove':
    case 'gantry':
      return 'ore';
    case 'bricks':
      return 'brick';
    case 'meltingShop':
      return 'ash';
    default:
      return null;
  }
}

/** Off a rectangle, m (0 within it). */
function offRect(p: Vec2, r: { x: number; z: number; angle: number }, along: number, across: number): number {
  const dx = p.x - r.x;
  const dz = p.z - r.z;
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  return Math.hypot(Math.max(0, Math.abs(dx * c + dz * s) - along), Math.max(0, Math.abs(-dx * s + dz * c) - across));
}
const offBuilding = (p: Vec2, b: Building) => offRect(p, b, b.length / 2, b.depth / 2);
const offStructure = (p: Vec2, s: Structure) => (s.length ? offRect(p, s, s.length / 2, s.radius) : Math.max(0, Math.hypot(p.x - s.x, p.z - s.z) - s.radius * (s.kind === 'headframe' ? 1.5 : 1)));

/** Near points by coarse cell, so that each is measured against only what's about it. */
class Near<T extends Vec2> {
  private readonly cells = new Map<string, T[]>();
  constructor(items: T[], reach: (t: T) => number) {
    for (const it of items) {
      const r = reach(it) + Near.LOOK;
      for (let i = Math.floor((it.x - r) / Near.CELL); i <= Math.floor((it.x + r) / Near.CELL); i++)
        for (let j = Math.floor((it.z - r) / Near.CELL); j <= Math.floor((it.z + r) / Near.CELL); j++) {
          const k = `${i},${j}`;
          const list = this.cells.get(k);
          if (list) list.push(it);
          else this.cells.set(k, [it]);
        }
    }
  }
  static readonly CELL = 40;
  /** Good for anything up to this far off, m. */
  static readonly LOOK = 25;
  at(p: Vec2): T[] {
    return this.cells.get(`${Math.floor(p.x / Near.CELL)},${Math.floor(p.z / Near.CELL)}`) ?? [];
  }
}

type Site = Pick<Network, 'terrain' | 'buildings' | 'industry' | 'seed'>;

/** The ground about one works. `rail` holds points along every track, close set. */
export function planWorksGround(network: Site, m: NetworkMineral, rail: PointField): WorksGround {
  const { terrain } = network;
  const rng = mulberry32((network.seed ^ Math.round(m.chainage * 13)) >>> 0);
  const E = m.works;
  const [c, s] = [Math.cos(E.heading), Math.sin(E.heading)];
  const at = (x: number, z: number): Vec2 => ({ x: E.x + c * x - s * z, z: E.z + s * x + c * z });
  const length = Math.max(m.internal?.length ?? 0, m.steelworks?.iron.length ?? 0, m.steelworks?.steel.length ?? 0, WORKS_LENGTH);
  const box = { x0: -90, x1: length + 130, z0: -260, z1: 150 };
  const within = (p: Vec2, reach: number) => {
    const dx = p.x - E.x;
    const dz = p.z - E.z;
    const x = dx * c + dz * s;
    const z = -dx * s + dz * c;
    return x > box.x0 - reach && x < box.x1 + reach && z > box.z0 - reach && z < box.z1 + reach;
  };
  const span = (t: { length?: number; radius?: number; depth?: number }) => Math.hypot(t.length ?? 0, t.depth ?? 0) / 2 + (t.radius ?? 0);
  // (Conveyors are carried over the ground, and stand on it only by their trestles.)
  const standing = network.industry.structures.filter((q) => q.kind !== 'conveyor' && within(q, 40));
  const structures = new Near(standing, span);
  const buildings = new Near(network.buildings.filter((b) => within(b, 40)), span);
  const chimneys = network.industry.chimneys.filter((q) => within(q, 10));
  const clearOfAll = (p: Vec2) =>
    Math.min(
      Near.LOOK,
      ...structures.at(p).map((q) => offStructure(p, q)),
      ...buildings.at(p).map((q) => offBuilding(p, q)),
      ...chimneys.map((q) => Math.max(0, Math.hypot(p.x - q.x, p.z - q.z) - q.baseRadius)),
    );

  const cover = (p: Vec2) => {
    // Not down in a pit, whose sides are bare enough.
    if (terrain.heightAt(p.x, p.z) < -0.5) return 0;
    return 1 - smoothstep(EDGE[0], EDGE[1], terrain.clearOfCuts(p.x, p.z));
  };

  const nx = Math.round((box.x1 - box.x0) / STEP) + 1;
  const nz = Math.round((box.z1 - box.z0) / STEP) + 1;
  const points: GroundPoint[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const p = at(box.x0 + i * STEP, box.z0 + j * STEP);
      // Along the single line in, it thins out to the railway's own verge.
      const e = cover(p) * smoothstep(-85, -50, box.x0 + i * STEP);
      if (e === 0) {
        points.push({ ...p, cover: 0, weeds: 0, wet: 0, tones: { [BASE[m.kind]]: 1 } });
        continue;
      }
      const toRail = rail.distance(p.x, p.z, 25);
      const off = clearOfAll(p);
      const share: Partial<Record<GroundTone, number>> = { [BASE[m.kind]]: 1 };
      const add = (tone: GroundTone, w: number) => w > 0 && (share[tone] = (share[tone] ?? 0) + w);
      for (const q of structures.at(p)) {
        const tone = shed(q, m.kind);
        if (tone) add(tone, 3 * (1 - smoothstep(2, q.kind === 'stockpile' ? 16 : 22, offStructure(p, q))));
      }
      // Ash between the rails and either side, dropped by the engines.
      add('cinder', 1.6 * (1 - smoothstep(3, 9, toRail)));
      const total = Object.values(share).reduce((a, b) => a + b, 0);
      for (const k of Object.keys(share) as GroundTone[]) share[k] = share[k]! / total;
      // Trodden by the track and the doors; given up to the weeds at the edges and in the corners.
      const trodden = Math.max(1 - smoothstep(3, 11, toRail), 1 - smoothstep(1, 7, off));
      const weeds = Math.min(1, (0.25 + 0.45 * uneven(p.x, p.z) + 0.6 * (1 - e)) * (1 - 0.85 * trodden));
      points.push({ ...p, cover: e, weeds, wet: Math.max(0, 1 - 0.6 * weeds) * smoothstep(2.2, 5, toRail), tones: share });
    }
  }

  const litter = strew(m.kind, rng, points, rail, clearOfAll);

  // Weeds: in tufts where they've taken hold, with bramble and elder along the edges.
  const grass: Plant[] = [];
  const bushes: Plant[] = [];
  const plant = (p: Vec2, scale: number): Plant => ({ ...p, scale, turn: rng() * Math.PI * 2, shade: rng() });
  for (const q of points) {
    if (q.cover < 0.25) continue;
    const n = q.weeds * q.weeds * 3.2;
    for (let k = 0; k < Math.floor(n + rng()); k++) {
      const p = { x: q.x + range(rng, -STEP / 2, STEP / 2), z: q.z + range(rng, -STEP / 2, STEP / 2) };
      if (rail.near(p.x, p.z, 2.6) || clearOfAll(p) < 0.3) continue;
      grass.push(plant(p, range(rng, 0.4, 1.1)));
    }
    if (q.weeds > 0.55 && rng() < 0.05 && !rail.near(q.x, q.z, 5.5) && clearOfAll(q) > 1.5) bushes.push(plant(q, range(rng, 0.5, 1.3)));
  }
  return { name: m.name, kind: m.kind, nx, nz, points, litter, grass, bushes };
}

/** Leave things lying: mostly in dumps behind the buildings and at the edges, a few dropped singly. */
function strew(kind: WorksKind, rng: Rng, points: GroundPoint[], rail: PointField, clearOfAll: (p: Vec2) => number): Litter[] {
  const out: Litter[] = [];
  const left = LEFT[kind];
  const total = left.reduce((n, [, w]) => n + w, 0);
  const pick = (): LitterKind => {
    let r = rng() * total;
    for (const [k, w] of left) if ((r -= w) <= 0) return k;
    return left[0]![0];
  };
  const ground = points.filter((p) => p.cover > 0.85);
  if (ground.length === 0) return out;
  const drop = (p: Vec2, what: LitterKind): boolean => {
    const scale = range(rng, 0.8, 1.2);
    const r = LITTER_REACH[what] * scale;
    if (rail.near(p.x, p.z, r + LITTER_CLEAR) || clearOfAll(p) < r + 0.4) return false;
    if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < LITTER_REACH[o.kind] * o.scale + r)) return false;
    out.push({ ...p, kind: what, turn: rng() * Math.PI * 2, scale, variant: rng() });
    return true;
  };
  // One dump to so much ground, each with a thing or two it's mostly made of.
  const dumps = Math.round(Math.min(34, Math.max(8, (ground.length * STEP * STEP) / 3600)));
  for (let n = 0, tries = 0; n < dumps && tries < dumps * 40; tries++) {
    const q = ground[Math.floor(rng() * ground.length)]!;
    const off = clearOfAll(q);
    // Against a wall, or well out of the way.
    if (off < 2 || (off > 9 && off < 22) || rail.near(q.x, q.z, 7)) continue;
    n++;
    const mostly = [pick(), pick()];
    for (let k = 0; k < 9; k++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * 9;
      drop({ x: q.x + Math.cos(a) * d, z: q.z + Math.sin(a) * d }, rng() < 0.65 ? mostly[k % 2]! : pick());
    }
  }
  for (let k = 0; k < dumps * 2; k++) {
    const q = ground[Math.floor(rng() * ground.length)]!;
    drop({ x: q.x + range(rng, -2, 2), z: q.z + range(rng, -2, 2) }, pick());
  }
  // Nothing hangs over the edge of the works's own ground.
  const firm = new PointField(10);
  for (const p of points) if (p.cover > 0.6) firm.add(p.x, p.z);
  return out.filter((o) => firm.near(o.x, o.z, STEP));
}

/** Every works's ground. `rail` is points along every track, a few metres apart at most. */
export const planAllWorksGround = (network: Network, rail: Vec2[]): WorksGround[] => atOnce(worksGroundInPieces(network, rail));

export function* worksGroundInPieces(network: Network, rail: Vec2[]): Pieces<WorksGround[]> {
  const field = new PointField(10);
  for (const p of rail) field.add(p.x, p.z);
  const out: WorksGround[] = [];
  for (const m of network.minerals) {
    yield;
    out.push(planWorksGround(network, m, field));
  }
  return out;
}

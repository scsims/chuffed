import type { Pose } from '../sim';
import type { Building, Material, Vec2 } from './city';
import type { Shore, ShorePoint } from './coast';
import { fouls, newCraft, planCruises, planFleet, portLetters, type Craft, type CraftKind, type Cruise } from './craft';
import type { Pier } from './harbour';
import type { Town, TownKind } from './network';
import { chance, intRange, mulberry32, pick, range, type Rng } from './random';

/**
 * The front of each town by the sea: a promenade along the sea wall, its
 * road behind it. A resort has its pier, bandstand, shelters and bathing
 * huts; a fishing port its harbour, built out between two stone piers, with
 * the drifters along the quay and the fish market, ice works and net lofts
 * behind them.
 *
 *     the town's first row
 *     26 ═══ the road
 *     17 ─── the promenade: lamps, benches, shelters
 *      0 ▓▓▓ the sea wall        the quay ▓▓▓▓▓▓▓
 *        ··· the sands ···· ║ pier ║ ··· ▓ ~~~ ▓
 */
export const PROMENADE = {
  /** Its kerb, and the far side of the road behind it, inland of the sea wall, m. */
  kerb: 17,
  road: 26,
} as const;
export const PORT = {
  /** Half the quay's length, from one pier's root to the other's, m. */
  half: 150,
  /** The piers run out this far, and turn in to leave the mouth between their heads. */
  out: 185,
  mouth: 32,
  pierWidth: 9,
  /** The quay's setts run this far back, the market and lofts on them. */
  quay: 40,
} as const;

export interface PortHarbour {
  /** The middle of the quay's edge, heading east along it: the sea's to the right. */
  origin: Pose;
  piers: Pier[];
  boats: Craft[];
}

export interface SeaFront {
  town: string;
  kind: 'resort' | 'port';
  /** The sea wall through the town, west to east. */
  wall: ShorePoint[];
  /** The resort's pier: from its root on the promenade, heading out to sea. */
  pier?: Pose & { length: number; /** Where along the line it is. */ c: number };
  bandstand?: Vec2;
  /** Shelters along the promenade, facing out to sea (`heading`). */
  shelters: Array<Vec2 & { heading: number }>;
  /** Bathing huts on the sands under the wall, their doors to the sea, and which paint each is. */
  huts: Array<Vec2 & { heading: number; paint: number }>;
  /** Rowing boats and cobles drawn up on the sand. */
  boats: Craft[];
  /** Yachts and boats for hire at their moorings off the beach, and a ship at anchor. */
  moored: Craft[];
  /** Those out under sail. */
  sailing: Cruise[];
  harbour?: PortHarbour;
}

/** Which of a coast's towns are fishing ports and which resorts, from a stream of its own: always one of each at least. The terminus is the great resort; a port has a goods yard, for the fish. */
export function coastTownKinds(seed: number, towns: Town[], hasYard: (t: Town) => boolean): void {
  const rng = mulberry32((seed ^ 0x9a27e1) >>> 0);
  // (Not a town away from the sea, whose kind's known.)
  const ports = towns.slice(1).filter((t) => !t.kind && hasYard(t));
  const port = pick(rng, ports);
  for (const t of towns) t.kind ??= t === port || (towns.length > 3 && t.size === 'small' && ports.includes(t) && chance(rng, 0.3)) ? 'port' : 'resort';
}

/** A point `along` the wall from a place on it, and `inland` of it. */
export function besideWall(at: Pose, along: number, inland: number): Vec2 {
  const [cos, sin] = [Math.cos(at.heading), Math.sin(at.heading)];
  return { x: at.x + cos * along + sin * inland, z: at.z + sin * along - cos * inland };
}

/** The ground along a front that's paved, as points all over it. */
export const pavedGround = ({ wall }: SeaFront): Vec2[] =>
  wall.flatMap((p) => Array.from({ length: p.kind === 'quay' ? 4 : 3 }, (_, k) => besideWall(wallAt(wall, p.c), 0, 4 + k * 11)));

/** The wall at a chainage along the line, heading east along it. */
export function wallAt(wall: ShorePoint[], c: number): Pose {
  let i = wall.findIndex((p) => p.c >= c);
  if (i < 0) i = wall.length - 1;
  const a = wall[Math.max(0, i - 2)]!;
  const b = wall[Math.min(wall.length - 1, i + 2)]!;
  const [p, q] = [wall[Math.max(0, i - 1)]!, wall[i]!];
  const k = q.c > p.c ? Math.max(0, Math.min(1, (c - p.c) / (q.c - p.c))) : 1;
  return { x: p.x + (q.x - p.x) * k, y: 0, z: p.z + (q.z - p.z) * k, heading: Math.atan2(b.z - a.z, b.x - a.x) };
}

export interface SeasidePlan {
  fronts: SeaFront[];
  buildings: Building[];
  /** Ground the towns keep off: the promenades and the quays. */
  reserved: Vec2[];
}

/** `centres` are the chainages of the towns' main stations; `harbours`, those of the ports' quays. */
export function planSeaside(shore: Shore, towns: Town[], centres: number[], harbours: ReadonlyMap<Town, number>, rng: Rng): SeasidePlan {
  const buildings: Building[] = [];
  const reserved: Vec2[] = [];
  const fronts = towns.flatMap((t, k): SeaFront[] => {
    if (!bySea(t.kind)) return [];
    const from = k === 0 ? -600 : t.c0 - 140;
    const to = k === towns.length - 1 ? t.c1 : t.c1 + 140;
    const wall = shore.points.filter((p) => p.kind !== 'open' && p.c >= from && p.c <= to);
    const front: SeaFront = { town: t.name, kind: t.kind === 'port' ? 'port' : 'resort', wall, shelters: [], huts: [], boats: [], moored: [], sailing: [] };
    const quay = harbours.get(t);
    const centre = quay ?? centres[k]!;
    for (const [i, p] of wall.entries()) {
      if (i % 2) continue;
      const at = wallAt(wall, p.c);
      for (const inland of [2, PROMENADE.road - 16]) reserved.push(besideWall(at, 0, inland));
    }
    const ends = [wall[0]!.c + 60, wall.at(-1)!.c - 60] as const;
    /** Whether a stretch of the front is there, and clear of the harbour. */
    const clear = (c: number, by: number) => c > ends[0] + by && c < ends[1] - by && (quay === undefined || Math.abs(c - quay) > PORT.half + 30 + by);
    if (quay !== undefined) {
      const { harbour, buildings: along } = planPort(wallAt(wall, quay), rng, t.name);
      front.harbour = harbour;
      buildings.push(...along);
      for (let x = -PORT.half - 10; x <= PORT.half + 10; x += 10) for (let s = 2; s <= PORT.quay - 14; s += 8) reserved.push(besideWall(harbour.origin, x, s));
    } else {
      const c = centre + range(rng, -60, 60);
      const root = wallAt(wall, c);
      front.pier = { ...root, c, heading: root.heading + Math.PI / 2, length: t.size === 'large' ? range(rng, 260, 380) : range(rng, 120, 190) };
      const stand = c + (chance(rng, 0.5) ? 1 : -1) * range(rng, 95, 150);
      if (clear(stand, 10)) front.bandstand = besideWall(wallAt(wall, stand), 0, 7.6);
      // Bathing huts in a long row, a little way off from the pier.
      for (const side of [-1, 1]) {
        let h = c + side * range(rng, 40, 75);
        for (let n = intRange(rng, 14, t.size === 'large' ? 40 : 22); n > 0 && clear(h, 5); n--, h += side * 3.1) {
          const at = wallAt(wall, h);
          front.huts.push({ ...besideWall(at, 0, -4.4), heading: at.heading, paint: intRange(rng, 0, 5) });
        }
      }
    }
    for (let c = ends[0]; c < ends[1]; c += range(rng, 130, 210)) {
      const p = besideWall(wallAt(wall, c), 0, 3.4);
      if (!clear(c, 12) || (front.bandstand && Math.hypot(front.bandstand.x - p.x, front.bandstand.z - p.z) < 16) || (front.pier && Math.hypot(front.pier.x - p.x, front.pier.z - p.z) < 26)) continue;
      front.shelters.push({ ...p, heading: wallAt(wall, c).heading + Math.PI / 2 });
    }
    // Boats drawn up on the sand: a handful here and there, more by a harbour.
    for (let c = Math.max(ends[0], centre - 700); c < Math.min(ends[1], centre + 700); c += range(rng, 14, quay === undefined ? 130 : 55)) {
      if (!clear(c, 5) || (front.pier && Math.abs(c - centre) < 180)) continue;
      const at = wallAt(wall, c);
      front.boats.push(newCraft(rng, chance(rng, quay === undefined ? 0.15 : 0.4) ? 'coble' : 'punt', besideWall(at, 0, -range(rng, 16, 30)), at.heading + Math.PI / 2 + range(rng, -0.5, 0.5), 'stowed', portLetters(t.name)));
    }
    offshore(front, shore, quay ?? front.pier!.c, t.size === 'large', rng);
    return [front];
  });
  return { fronts, buildings, reserved };
}

/** What's afloat off a town's beach: yachts and boats for hire at moorings off a resort, with perhaps a ship at anchor; and those under sail out in the bay. */
function offshore(front: SeaFront, shore: Shore, centre: number, large: boolean, rng: Rng): void {
  const { wall, pier, moored } = front;
  const middle = wallAt(wall, centre);
  /** The furthest out the land comes about there. */
  const brink = Math.max(...shore.points.filter((p) => Math.abs(p.x - middle.x) < 620).map((p) => p.z));
  const at = (x: number, out: number): Vec2 => ({ x: middle.x + x, z: brink + out });
  if (pier) {
    const breeze = range(rng, -0.5, 0.5);
    const add = (kind: CraftKind, x: number, out: number, room: number) => {
      const c = newCraft(rng, kind, besideWall(wallAt(wall, centre + x), 0, -out), breeze + range(rng, -0.1, 0.1), chance(rng, 0.15) && kind !== 'punt' ? 'drying' : 'stowed', portLetters(front.town));
      if (!moored.some((o) => fouls(o, c, room))) moored.push(c);
    };
    for (let n = large ? 26 : 13; n > 0; n--) add(pick(rng, ['cutter', 'cutter', 'cutter', 'yawl', 'punt', 'punt', 'motor', 'lugger'] as const), (chance(rng, 0.5) ? 1 : -1) * range(rng, 45, 260), range(rng, 150, 290), 14);
    if (large || chance(rng, 0.4)) add(chance(rng, 0.5) ? 'schooner' : 'barquentine', (chance(rng, 0.5) ? 1 : -1) * range(rng, 120, 240), range(rng, 340, 380), 14);
  }
  const ship: CraftKind = chance(rng, 0.5) ? 'schooner' : 'barquentine';
  const kinds: CraftKind[] = pier ? ['cutter', 'motor', 'yawl', 'lugger', 'cutter', ship] : ['coble', 'lugger', 'motor', 'smack', 'lugger', ship];
  front.sailing.push(...planCruises(rng, kinds, at, 0, pier ? Math.max(pier.length, 380) + 45 : PORT.out + 60, front.town));
}

function planPort(origin: Pose, rng: Rng, town: string): { harbour: PortHarbour; buildings: Building[] } {
  const P = PORT;
  const at = (x: number, out: number) => besideWall(origin, x, -out);
  const root = P.half + P.pierWidth / 2;
  const piers: Pier[] = ([-1, 1] as const).map((e) => ({
    path: [at(e * root, -3), at(e * root, P.out), at(e * P.mouth, P.out + 12)],
    width: P.pierWidth,
    light: true,
  }));
  const seaward = origin.heading + Math.PI / 2;
  const boats = planFleet(rng, { at, seaward, along: origin.heading, x0: -P.half, x1: P.half, pier: [36, P.out - 6], lane: [-P.mouth, P.mouth] }, town);
  const buildings: Building[] = [];
  const put = (x: number, inland: number, length: number, depth: number, b: Omit<Building, 'x' | 'z' | 'length' | 'depth' | 'angle' | 'tint'>, across = false) =>
    buildings.push({ ...b, ...at(x, -inland), length, depth, angle: origin.heading + (across ? Math.PI / 2 : 0), tint: rng() });
  // The fish market, where the catch is landed, sold and boxed; the ice works; net lofts and stores, gable on; an inn at each end.
  put(-20, 18, 84, 12, { kind: 'shed', height: 5, storeys: 1, roof: 'pitched', material: 'stone', wash: 0xffffff });
  put(62, 24, 26, 15, { kind: 'factory', height: 8, storeys: 2, roof: 'pitched', material: 'stone', wash: 0xffffff, stack: { offset: 9, height: 9 } });
  for (let x = 88; x < 122; x += 9.5) put(x, 25, 14, 8.6, { kind: 'cottage', height: range(rng, 6.4, 8.2), storeys: 3, roof: 'pitched', material: pick(rng, ['stone', 'render', 'stone'] as Material[]), wash: 0xfbf9f2 }, true);
  for (let x = -116; x < -72; x += 10.5) put(x, 25, 14, 9, { kind: 'cottage', height: range(rng, 5.6, 7.6), storeys: 2, roof: 'pitched', material: pick(rng, ['stone', 'render'] as Material[]), wash: pick(rng, [0xffffff, 0xf6ecd2, 0xd3e2ea]) }, true);
  for (const e of [-1, 1]) {
    put(e * 137, 26, 15, 9, { kind: 'pub', height: 6.4, storeys: 2, roof: 'pitched', material: 'render', wash: 0xffffff, sign: { kind: 'pub', front: 1, variant: intRange(rng, 0, 7) } });
  }
  return { harbour: { origin, piers, boats }, buildings };
}

/** How a village or a works in this country is built: colour-washed cottages of stone and lime, for brick terraces. */
export function countrified(b: Building, rng: Rng): Building {
  if (b.kind !== 'terrace' && b.kind !== 'pub' && b.kind !== 'shop' && b.kind !== 'cottage') return b.kind === 'chapel' || b.kind === 'church' ? { ...b, material: 'stone', wash: 0xfbf9f2 } : b;
  return { ...b, kind: b.kind === 'terrace' ? 'cottage' : b.kind, material: chance(rng, 0.7) ? 'render' : 'stone', wash: pick(rng, [0xffffff, 0xffffff, 0xfbf9f2, 0xf6ecd2, 0xf3d8c8, 0xf2dfae]) };
}

/** Whether a town's one of the coast's. */
export const bySea = (kind: TownKind | undefined): boolean => kind === 'resort' || kind === 'port';

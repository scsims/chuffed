import type { Pose } from '../sim';
import type { Building, Material, Vec2 } from './city';
import { planCruises, planFleet, type Craft, type Cruise } from './craft';
import { chance, mulberry32, pick, range, type Rng } from './random';

/**
 * A fishing harbour at the end of the branch, on the coast: the branch
 * terminus stands on the fish quay, the harbour basin before it between two
 * stone piers, the open sea beyond, and the coast falling back either side.
 *
 * Everything is placed in the terminus's frame: x on from the end of the
 * branch's route (the platforms are at 90–240, the buffer stops at 340),
 * s out from the branch's centre line towards the sea.
 *
 *     s  0  the terminus's roads, platforms either side ═══════════════
 *       24  the fish quay: ice works, fish market, kipper houses, setts
 *       56  ~~~~~ the harbour, the fleet along the quay ~~~~~~~~~~~~~~~~
 *      120  ▓ pier          the coast's sea wall either side       pier ▓
 *      250  ▓▓▓▓▓▓▓▓▓▓▓▓      the harbour mouth      ▓▓▓▓▓▓▓▓▓▓▓▓▓
 *           ~~~~~~~~~~~~~~~~~~~~~~ the open sea ~~~~~~~~~~~~~~~~~~~~~~~~
 *
 * Fishermen's cottages climb back from the coast behind the quay, and the
 * pub and chapel stand among them.
 */
export const HARBOUR = {
  /** The quay's edge, and the harbour's ends along it (the piers' roots). */
  quay: { s: 56, x0: -40, x1: 400 },
  /** The coast either side, out from the piers' roots. */
  coast: 120,
  /** The piers run out to here, and their heads turn in to leave the mouth between them. */
  pierEnd: 250,
  mouth: { x0: 130, x1: 250 },
  pierWidth: 7,
  /** How far the sea runs out, and along the coast either way, m: well into the fog. */
  out: 3200,
  along: 2800,
  waterLevel: -1.6,
} as const;

export interface Pier {
  /** The pier's centre line, root to head. */
  path: Vec2[];
  width: number;
  /** A light on its head. */
  light: boolean;
}

export interface Harbour {
  /** The branch terminus's name: the town's. */
  name: string;
  /** The terminus's frame: the end of the branch's route, heading out. */
  origin: Pose;
  /** Which side the sea's on: +1 to the right looking out, -1 the left. */
  side: 1 | -1;
  /** The sea and the harbour as one outline, anticlockwise seen from above. */
  water: Vec2[];
  waterLevel: number;
  piers: Pier[];
  /** The cobbled quay, between the station's ground and the water: corners. */
  quay: Vec2[];
  /** The fleet, moored in the harbour. */
  boats: Craft[];
  /** And those out under sail beyond the piers. */
  sailing: Cruise[];
}

export interface HarbourPlan {
  harbour: Harbour;
  buildings: Building[];
  /** Ground the town keeps off: the quay. */
  reserved: Vec2[];
}

/** A point in the harbour's frame, in the world. */
export function harbourToWorld(h: Pick<Harbour, 'origin' | 'side'>, x: number, s: number): Vec2 {
  const { x: ox, z: oz, heading } = h.origin;
  return { x: ox + Math.cos(heading) * x - Math.sin(heading) * s * h.side, z: oz + Math.sin(heading) * x + Math.cos(heading) * s * h.side };
}

/** The outline of the water, in the harbour's frame, before it's put in the world. */
function outline(): Array<[number, number]> {
  const H = HARBOUR;
  const { quay: q } = H;
  // The coast behind the terminus and beyond it falls away from the line, so the branch keeps to the land.
  return [
    [-H.along, H.coast + 900],
    [-1500, H.coast + 420],
    [-600, H.coast + 90],
    [q.x0 - 60, H.coast],
    [q.x0, H.coast],
    [q.x0, q.s],
    [q.x1, q.s],
    [q.x1, H.coast],
    [q.x1 + 60, H.coast],
    [1000, H.coast + 90],
    [1900, H.coast + 420],
    [H.along, H.coast + 900],
    [H.along, H.out],
    [-H.along, H.out],
  ];
}

export function planHarbour(o: { name: string; origin: Pose; side: 1 | -1; rng: Rng }): HarbourPlan {
  const H = HARBOUR;
  const frame = { origin: o.origin, side: o.side };
  const at = (x: number, s: number) => harbourToWorld(frame, x, s);
  // Anticlockwise seen from above: the frame's handedness flips with the side.
  const pts = outline().map(([x, s]) => at(x, s));
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    area += a.x * b.z - b.x * a.z;
  }
  const water = area < 0 ? pts : [...pts].reverse();

  const piers: Pier[] = [
    { path: [at(H.quay.x0 - H.pierWidth / 2, H.coast - 10), at(H.quay.x0 - H.pierWidth / 2, H.pierEnd), at(H.mouth.x0, H.pierEnd)], width: H.pierWidth, light: true },
    { path: [at(H.quay.x1 + H.pierWidth / 2, H.coast - 10), at(H.quay.x1 + H.pierWidth / 2, H.pierEnd), at(H.mouth.x1, H.pierEnd)], width: H.pierWidth, light: true },
  ];
  const quay = [at(H.quay.x0, 22), at(H.quay.x1, 22), at(H.quay.x1, H.quay.s), at(H.quay.x0, H.quay.s)];

  const out = o.origin.heading + (o.side * Math.PI) / 2;
  // (A row of drifters was drawn for here once. What's built ashore follows on in the same stream, so it's still drawn.)
  for (let x = H.quay.x0 + 20; x < H.quay.x1 - 15; x += range(o.rng, 6.5, 8)) {
    if (o.rng() < 0.3) continue;
    o.rng();
  }

  const crews = mulberry32(Math.round(Math.abs(o.origin.x * 31 + o.origin.z * 17)) >>> 0);
  const boats = planFleet(
    crews,
    { at: (x, d) => at(x, H.quay.s + d), seaward: out, along: o.origin.heading, x0: H.quay.x0, x1: H.quay.x1, pier: [H.coast - H.quay.s + 4, H.pierEnd - H.quay.s - 6], lane: [H.mouth.x0 + 30, H.mouth.x1 - 30] },
    o.name,
  );
  const sailing = planCruises(crews, ['coble', 'lugger', 'motor', 'smack', 'lugger', chance(crews, 0.5) ? 'schooner' : 'barquentine'], (x, s) => at(190 + x, s), o.origin.heading, H.pierEnd + 30, o.name);

  const buildings: Building[] = [];
  const building = (x: number, s: number, length: number, depth: number, rest: Omit<Building, 'x' | 'z' | 'length' | 'depth' | 'angle' | 'tint'>, across = false) => {
    const p = at(x, s);
    buildings.push({ ...rest, x: p.x, z: p.z, length, depth, angle: o.origin.heading + (across ? Math.PI / 2 : 0), tint: o.rng() });
  };
  // The ice works by the throat: an engine house and its stack, and the ice store.
  building(36, 36, 34, 18, { kind: 'factory', height: 9, storeys: 2, roof: 'pitched', material: 'redBrick', stack: { offset: 12, height: 14 } });
  // The fish market along the quay: a long open-sided shed where the catch is landed and sold.
  building(170, 43, 130, 13, { kind: 'shed', height: 5.5, storeys: 1, roof: 'pitched', material: 'stone' });
  // The kipper houses: tall and narrow, louvred along the ridge where the smoke gets out.
  for (const x of [262, 284, 306, 328]) building(x, 37, 16, 11, { kind: 'store', height: 9.5, storeys: 3, roof: 'monitor', material: pick(o.rng, ['sootyBrick', 'stone'] as Material[]) }, true);
  // The harbour office and the pub at the quay's end, the mission chapel beside it.
  building(375, 34, 16, 9, { kind: 'pub', height: 6.5, storeys: 2, roof: 'pitched', material: 'stone', sign: { kind: 'pub', front: 1, variant: Math.floor(o.rng() * 8) } });

  // The cottages: short rows facing the sea, up the coast either side of the harbour.
  const STONE: Material[] = ['stone', 'stone', 'blondSandstone', 'sootyBrick'];
  for (const [x0, x1] of [
    [-560, -120],
    [470, 900],
  ] as const) {
    for (let x = x0; x < x1; ) {
      const length = range(o.rng, 30, 54);
      // Set back from the sea wall, where the coast falls away.
      const coast = H.coast + (x < 0 ? 90 * Math.min(1, (-x - 100) / 500) : 90 * Math.min(1, (x - 460) / 540));
      for (const back of [28, 58]) {
        if (o.rng() < 0.2) continue;
        building(x + length / 2, coast - back, length, 8, { kind: 'terrace', height: 5.4, storeys: 2, roof: 'pitched', material: pick(o.rng, STONE) });
      }
      x += length + range(o.rng, 8, 16);
    }
  }
  building(-150, H.coast - 70, 18, 11, { kind: 'chapel', height: 7, storeys: 1, roof: 'pitched', material: 'stone' });

  // The town keeps off the quay and the station's ground.
  const reserved: Vec2[] = [];
  for (let x = H.quay.x0 - 20; x <= H.quay.x1 + 20; x += 10) for (let s = -30; s <= H.quay.s; s += 8) reserved.push(at(x, s));

  return { harbour: { name: o.name, origin: o.origin, side: o.side, water, waterLevel: H.waterLevel, piers, quay, boats, sailing }, buildings, reserved };
}

/** Whether a point's in a polygon. */
export function inPolygon(p: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** How far a point is from a polygon's edge: negative inside it. */
export function signedDistance(p: Vec2, poly: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t)));
  }
  return inPolygon(p, poly) ? -best : best;
}

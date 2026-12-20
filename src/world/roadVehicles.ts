import { yardToWorld, type SmallYard } from '../sim';
import type { City, DistrictKind, Vec2 } from './city';
import { dockToWorld, type Docks } from './docks';
import { chance, intRange, range, weighted, type Rng } from './random';
import { CART_Z, type YardDressing } from './yardKinds';

/**
 * Road vehicles of the period, standing about: horses and carts, drays,
 * petrol lorries and steam wagons, delivery vans and costers' barrows.
 * Parked at the kerb in the city streets (on the left, as in Britain), on
 * the cart road in each goods yard where the coal merchants load from the
 * wagons, and along the dock road.
 */
export type RoadVehicleKind = 'coalCart' | 'dray' | 'lorry' | 'steamWagon' | 'van' | 'barrow';

export interface RoadVehicle {
  kind: RoadVehicleKind;
  /** Centre on the ground, and the way it faces (radians from +x towards +z). */
  x: number;
  z: number;
  angle: number;
  /** Which of the period's paints, 0–1. */
  paint: number;
  /** The horse's coat, 0–1, for horse-drawn things. */
  coat: number;
}

/** What's parked in each kind of district, and how likely. */
const MIX: Record<DistrictKind, ReadonlyArray<readonly [RoadVehicleKind, number]>> = {
  industrial: [
    ['lorry', 0.3],
    ['steamWagon', 0.2],
    ['dray', 0.25],
    ['coalCart', 0.2],
    ['van', 0.05],
  ],
  terraces: [
    ['coalCart', 0.35],
    ['barrow', 0.3],
    ['van', 0.2],
    ['dray', 0.15],
  ],
  tenements: [
    ['coalCart', 0.3],
    ['barrow', 0.3],
    ['van', 0.25],
    ['dray', 0.15],
  ],
  villas: [
    ['van', 0.6],
    ['coalCart', 0.25],
    ['dray', 0.15],
  ],
  cottages: [
    ['barrow', 0.5],
    ['van', 0.3],
    ['coalCart', 0.2],
  ],
  boarding: [
    ['van', 0.6],
    ['coalCart', 0.2],
    ['dray', 0.2],
  ],
  centre: [
    ['van', 0.35],
    ['lorry', 0.25],
    ['dray', 0.3],
    ['barrow', 0.1],
  ],
};

/** Length of each, m, for spacing them along a kerb. */
export const ROAD_VEHICLE_LENGTH: Record<RoadVehicleKind, number> = {
  coalCart: 4.6,
  dray: 6.2,
  lorry: 6.0,
  steamWagon: 6.4,
  van: 4.4,
  barrow: 2.4,
};

const vehicle = (rng: Rng, kind: RoadVehicleKind, at: Vec2, angle: number): RoadVehicle => ({ kind, ...at, angle, paint: rng(), coat: rng() });

/** Vehicles at the kerbs: on a few streets each block, one or two together, clear of the corners. */
export function parkInStreets(city: City, rng: Rng, share = 0.22): RoadVehicle[] {
  const out: RoadVehicle[] = [];
  for (const block of city.blocks) {
    // Only where there's a proper carriageway to stand in.
    if (block.road < 3.5) continue;
    const kind = city.districts[block.district]!.kind;
    const c = block.corners;
    for (let i = 0; i < 4; i++) {
      if (!chance(rng, share)) continue;
      const a = c[i]!;
      const b = c[(i + 1) % 4]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 18) continue;
      const h = Math.atan2(b.z - a.z, b.x - a.x);
      // Going a to b the block is on the right; parked on the left, a vehicle faces b to a, the kerb on its left.
      const left = { x: Math.sin(h), z: -Math.cos(h) };
      let t = range(rng, 6, len / 2);
      for (let n = intRange(rng, 1, 2); n > 0; n--) {
        const what = weighted(rng, MIX[kind]);
        const l = ROAD_VEHICLE_LENGTH[what];
        if (t + l > len - 6) break;
        const s = t + l / 2;
        const out_ = 1.3;
        out.push(vehicle(rng, what, { x: a.x + Math.cos(h) * s + left.x * out_, z: a.z + Math.sin(h) * s + left.z * out_ }, h + Math.PI));
        t += l + range(rng, 1, 6);
      }
    }
  }
  return out;
}

/** The coal merchants' carts and lorries on a goods yard's cart road, loading from Road 4. */
export function yardVehicles(frame: SmallYard['frame'], dressing: YardDressing, rng: Rng): RoadVehicle[] {
  const out: RoadVehicle[] = [];
  // Coal carts loading at the staithes; at a goods shed or a country yard, lorries, drays and steam wagons too.
  const coal = !dressing.goodsShed;
  const byStaithes = (x: number) => dressing.staithes.some(([a, b]) => x > a - 3 && x < b + 3);
  // In the yard's frame z is to the left; a vehicle facing along +x has heading `frame.heading`.
  const [x0, x1] = dressing.carts;
  for (let x = x0 + 4; x < x1; x += range(rng, 9, 22)) {
    const kind = weighted(rng, [
      ['coalCart', coal ? 0.85 : 0.5],
      ['lorry', coal ? 0.1 : 0.2],
      ['steamWagon', coal ? 0.05 : 0.12],
      ['dray', coal ? 0 : 0.18],
    ] as const);
    if (dressing.crane !== null && Math.abs(x - dressing.crane) < 6) continue;
    const forward = chance(rng, 0.5);
    const [z0, z1] = byStaithes(x) ? CART_Z.byStaithes : CART_Z.open;
    out.push(vehicle(rng, kind, yardToWorld(frame, x, range(rng, z0, z1)), frame.heading + (forward ? 0 : Math.PI)));
  }
  return out;
}

/** Lorries, drays and carts along the dock road, by the transit sheds. */
export function dockVehicles(docks: Docks, rng: Rng): RoadVehicle[] {
  const out: RoadVehicle[] = [];
  const { x0, x1, z, width } = docks.quayRoad;
  const h = docks.origin.heading;
  for (let x = x0 + 10; x < x1 - 10; x += range(rng, 10, 26)) {
    if (x > docks.bridge.x0 - 12 && x < docks.bridge.x1 + 12) continue;
    const kind = weighted(rng, [
      ['lorry', 0.35],
      ['steamWagon', 0.2],
      ['dray', 0.35],
      ['coalCart', 0.1],
    ] as const);
    // Pulled in on the shed side of the road, facing either way.
    const forward = chance(rng, 0.5);
    out.push(vehicle(rng, kind, dockToWorld(docks, x, z - width / 2 + 1.4), h + (forward ? 0 : Math.PI)));
  }
  return out;
}

import type { DockJunction, Pose, QuaysWork, SegmentId } from '../sim';
import type { Building, Material, Vec2 } from './city';
import { planMoorings, type BasinBoat, type MooredShip } from './moorings';
import { mulberry32, pick, range, type Rng } from './random';

/**
 * The docks: a wet basin, low down south of the main line, opening by a
 * channel on to the river that keeps company with the railway across the
 * city. Everything is placed in the docks' own frame: x is chainage from the
 * start of the main line's straight past the docks, z the offset to the
 * right of the centre line looking east (south, away from the line).
 *
 *     z   0  main line ═══════════════════════════════════════════
 *        10  warehouses ▓▓▓▓▓▓▓▓▓▓▓▓  ▓▓▓▓▓▓▓▓▓▓▓▓  ▓▓▓▓▓▓▓▓▓▓▓▓
 *        36  warehouse siding, then the north quay road under the cranes
 *        46  ~~~~~~~~~~~~~~~~~ the basin, ships along each quay ~~~~~~~~~
 *       104  south quay road, transit sheds, the quay road   \~channel~
 *       150  ~~~~~~~~~~~~~~~~~~~~~~~~~~~ the river ~~~~~~~~~~~~~~~~~~~~~~~~~
 *       260
 *
 * The dock branch leaves the Up main at `toe`, swings south to the dock line
 * (z = 74) and fans out there to the two quays. The quay road crosses the
 * channel on a swing bridge.
 */
export const DOCK = {
  /** The main line's straight past the docks, m. */
  straight: 900,
  /** Chainage of the branch's toe on the Up main, from the straight's start. */
  toe: 40,
  /** Its signals on the Up main, m from the toe: the distant and home short of it, the disc beyond. */
  signals: { distant: 650, home: 110, disc: 10 },
  /** Its box, from the toe: just beyond it, on the docks' side of the line. */
  box: { x: -12, z: 9.5 },
  /** The longest train that calls, engine to van, and how far its rear stands clear of the disc, m. */
  train: 140,
  clear: 15,
  /** How far along the basin its rear goes, m: its wagons stood under the cranes. */
  stand: 190,
  /** The branch's curves: tight, as dock lines were. */
  curveRadius: 150,
  /** Offsets of the dock roads. */
  roads: { line: 74, north: 40.5, warehouse: 36, south: 108 },
  basinLength: 330,
  basin: { z0: 46, z1: 104 },
  channelWidth: 24,
  /** The quay road's swing bridge turns on a pivot this far from the channel: far enough to lie clear of it, open. */
  pivot: 4.2,
  /** The basin's corner at the channel, cut back this far each way: a ship's length of room to turn out of the basin. */
  corner: 20,
  /** The river's banks, offset from the centre line all along it. */
  river: { north: 150, south: 260 },
  quayRoad: { z: 129, width: 6 },
  warehouses: { z0: 10, z1: 31 },
  transitSheds: { z0: 112, z1: 124 },
  /** The water's surface, below the quays. */
  waterLevel: -1.6,
} as const;

export interface Docks {
  name: string;
  /** The centre line at the start of the straight, heading east. */
  origin: Pose;
  basin: { x0: number; x1: number; z0: number; z1: number };
  /** The entrance from the river, across the basin's east end. */
  channel: { x0: number; x1: number; z0: number; z1: number };
  roads: { line: number; north: number; warehouse: number; south: number };
  /** The quays' rail roads, and the headshunt between them where the docks' own engine lives. */
  quays: { north: SegmentId; warehouse: SegmentId; south: SegmentId; headshunt: SegmentId };
  /** What lies in the basin: ships along the quays, and narrow boats. */
  ships: MooredShip[];
  boats: BasinBoat[];
  /** The connection off the Up main, its signals and its box. */
  junction: DockJunction;
  /** The work of a train that calls: the quay roads it can use, and their hand points. */
  working: QuaysWork;
  /** The cobbled road along the south quay, over the swing bridge and away. */
  quayRoad: { x0: number; x1: number; z: number; width: number };
  /** The swing bridge carrying the quay road over the channel. */
  bridge: { x0: number; x1: number; z: number };
  waterLevel: number;
  /** The ships' way down the river to the sea, from abreast of the channel: every few metres, through the bridges' open sides. */
  fairway: Vec2[];
  /** The water in the world (river, channel and basin as one outline), anticlockwise seen from above. */
  water: Vec2[];
}

/** A point in the docks' frame, in the world. */
export function dockToWorld(d: Pick<Docks, 'origin'>, x: number, z: number): Vec2 {
  const h = d.origin.heading;
  return { x: d.origin.x + x * Math.cos(h) - z * Math.sin(h), z: d.origin.z + x * Math.sin(h) + z * Math.cos(h) };
}

/** How far the river runs on beyond each end of the line, m. */
const RIVER_BEYOND = 2600;

export interface DockPlan {
  docks: Docks;
  /** Dock warehouses and transit sheds, for the city to draw. */
  buildings: Building[];
  /** Ground the city must keep off: the dock estate and the river. */
  reserved: Vec2[];
}

export function planDocks(o: {
  name: string;
  origin: Pose;
  /** The origin's chainage along the main line. */
  chainage: number;
  basinX0: number;
  quays: Docks['quays'];
  junction: DockJunction;
  working: QuaysWork;
  seed: number;
  /** The main line's centre line, west to east, every few metres. */
  centreline: Array<Pose & { chainage: number }>;
  rng: Rng;
  /**
   * A river coming in from the north across the line, between two
   * chainages: each bank out from the river's north bank, and how far
   * south the river's own south bank is along there.
   */
  tributary?: { m0: number; m1: number; west: Vec2[]; east: Vec2[]; southBank(c: number): number };
}): DockPlan {
  const x0 = o.basinX0;
  const x1 = x0 + DOCK.basinLength;
  if (x1 > DOCK.straight - 20) throw new Error(`The basin runs past the straight (to ${x1.toFixed(0)} m)`);
  const basin = { x0, x1, z0: DOCK.basin.z0, z1: DOCK.basin.z1 };
  const channel = { x0: x1 - DOCK.channelWidth, x1, z0: DOCK.basin.z1, z1: DOCK.river.north };
  const at = (x: number, z: number) => dockToWorld(o, x, z);

  // The river's banks follow the line, carried on straight beyond its ends.
  const line = o.centreline;
  const first = line[0]!;
  const last = line[line.length - 1]!;
  const path: Array<{ x: number; z: number; heading: number; chainage: number }> = [];
  for (let c = -RIVER_BEYOND; c < 0; c += 5) path.push({ ...ahead(first, c), heading: first.heading, chainage: first.chainage + c });
  path.push(...line);
  for (let c = 5; c <= RIVER_BEYOND; c += 5) path.push({ ...ahead(last, c), heading: last.heading, chainage: last.chainage + c });
  const bank = (p: { x: number; z: number; heading: number }, z: number) => ({ x: p.x - Math.sin(p.heading) * z, z: p.z + Math.cos(p.heading) * z });

  // One outline: east along the north bank, up the channel and round the
  // basin, down the channel's far side, on east, then back along the south bank.
  const c0 = o.chainage;
  const water: Vec2[] = [];
  let notched = false;
  const trib = o.tributary;
  let joined = false;
  for (const p of path) {
    // Up the river that comes in from the north, round its far end, and back down to the big one.
    if (trib && p.chainage > trib.m0 && p.chainage < trib.m1) continue;
    if (trib && p.chainage >= trib.m1 && !joined) {
      joined = true;
      water.push(...trib.west, ...[...trib.east].reverse());
    }
    const x = p.chainage - c0;
    if (x >= channel.x0 && x <= channel.x1) continue;
    if (x > channel.x1 && !notched) {
      notched = true;
      water.push(at(channel.x0, DOCK.river.north), at(channel.x0, basin.z1 + DOCK.corner), at(channel.x0 - DOCK.corner, basin.z1), at(basin.x0, basin.z1), at(basin.x0, basin.z0), at(basin.x1, basin.z0), at(channel.x1, DOCK.river.north));
    }
    water.push(bank(p, DOCK.river.north));
  }
  for (let i = path.length - 1; i >= 0; i--) water.push(bank(path[i]!, trib?.southBank(path[i]!.chainage) ?? DOCK.river.south));

  // The city keeps off the dock estate and the river.
  const reserved: Vec2[] = [];
  for (let x = DOCK.toe - 10; x <= x1 + 60; x += 10) for (let z = 6; z <= DOCK.river.north; z += 10) reserved.push(at(x, z));
  for (let i = 0; i < path.length; i += 3) for (let z = DOCK.river.north; z <= DOCK.river.south; z += 12) reserved.push(bank(path[i]!, z));

  const buildings: Building[] = [];
  const building = (x: number, z: number, length: number, depth: number, rest: Omit<Building, 'x' | 'z' | 'length' | 'depth' | 'angle' | 'tint'>) => {
    const p = at(x, z);
    buildings.push({ ...rest, x: p.x, z: p.z, length, depth, angle: o.origin.heading, tint: o.rng() });
  };
  // Tall brick warehouses behind the north quay.
  const BRICK: Material[] = ['millBrick', 'sootyBrick', 'redBrick'];
  for (let x = x0 + 4; x < x1 - 30; ) {
    const length = Math.min(range(o.rng, 48, 72), x1 - 4 - x);
    const storeys = Math.round(range(o.rng, 4, 6));
    building(x + length / 2, (DOCK.warehouses.z0 + DOCK.warehouses.z1) / 2, length, DOCK.warehouses.z1 - DOCK.warehouses.z0, {
      kind: 'warehouse',
      height: storeys * 3.6,
      storeys,
      roof: 'flat',
      material: pick(o.rng, BRICK),
    });
    x += length + 8;
  }
  // Low transit sheds on the south quay, between the quay road and the rails.
  for (let x = x0 + 6; x < channel.x0 - 40; ) {
    const length = Math.min(range(o.rng, 60, 85), channel.x0 - DOCK.corner - x);
    building(x + length / 2, (DOCK.transitSheds.z0 + DOCK.transitSheds.z1) / 2, length, DOCK.transitSheds.z1 - DOCK.transitSheds.z0, {
      kind: 'warehouse',
      height: 6.5,
      storeys: 1,
      roof: 'pitched',
      material: 'sootyBrick',
    });
    x += length + 12;
  }
  // The hydraulic engine house and its accumulator tower, which work the cranes and the bridge.
  building(x0 - 22, 124, 18, 12, { kind: 'engineHouse', height: 9, storeys: 2, roof: 'pitched', material: 'redBrick', tower: { offset: -5, size: 5, height: 24, spire: false } });

  const bridgeX0 = channel.x0 - 10;
  return {
    docks: {
      name: o.name,
      origin: o.origin,
      basin,
      channel,
      roads: { ...DOCK.roads },
      quays: o.quays,
      ...planMoorings({ basin, channel }, mulberry32((o.seed ^ 0x2d0c5) >>> 0)),
      junction: o.junction,
      working: o.working,
      quayRoad: { x0: x0 - 30, x1: channel.x1 + 70, z: DOCK.quayRoad.z, width: DOCK.quayRoad.width },
      bridge: { x0: bridgeX0, x1: channel.x1 + 2, z: DOCK.quayRoad.z },
      waterLevel: DOCK.waterLevel,
      // (Laid once the bridges are.)
      fairway: [],
      water,
    },
    buildings,
    reserved,
  };
}

function ahead(p: Pose, d: number): Vec2 {
  return { x: p.x + Math.cos(p.heading) * d, z: p.z + Math.sin(p.heading) * d };
}

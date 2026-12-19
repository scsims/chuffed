import type { Structure } from './city';
import { SHORT_OF_BUFFERS } from './places';
import type { Pose, TrackPosition, WaterColumn } from '../sim';

/**
 * Where a large works keeps an engine of its own: a small shed over the end
 * of her road, of one road or two, with a coal staithe and a water column on
 * the way in to it, and the tank that feeds the column.
 *
 *     ═══════╤══════════╤═══════════════┌──────────────┐
 *          column   ▭ staithe           │     shed     │ ═ buffers
 *     ▭ tank                            └──────────────┘
 *
 * All of it's in the works's frame: x on along the works, z to the right.
 */
export interface StablingSite {
  /** The engine road's end, and how far over it lies. */
  end: number;
  z: number;
  /** The shed's other road, if it's got two. */
  second?: number;
  /** The side of her road the coal and water are on: 1 the right, −1 the left. */
  side: 1 | -1;
}

export interface Stabling {
  /** Where coal's shovelled down from: the middle of the staithe. */
  coal: { x: number; z: number };
  column: WaterColumn;
  /** Where an engine stands ready to go out, her tanks by the column and her bunker by the coal: along the road from its engine's stand, m. */
  ready: number;
  /** A two-road shed's other road, just short of its buffers. */
  spare?: TrackPosition;
}

/** Along the road back from its end, m: the shed, the staithe, the column and the tank. */
const SHED = { from: 0.8, length: 24, half: 3 };
const STAITHE = { length: 12, half: 1.4, off: 3.7, short: 6, height: 2.6 };
const COLUMN = { short: 21, off: 2.45 };
const TANK = { length: 7, half: 1.6, off: 4.9, short: 29, height: 6.6 };
/** An engine's near enough the staithe for coal with her middle this far from its middle, m. */
export const COAL_REACH = 11;

/**
 * What stands at an engine's stabling, and where she takes coal and water.
 * `road` is her road itself, facing in, so far back from her stand: it may
 * be curving away already where the column is.
 */
export function planStabling(s: StablingSite, at: (x: number, z: number) => Pose, road: (back: number) => Pose): { structures: Structure[]; stabling: Stabling } {
  const back = (d: number) => s.end + SHED.from - SHED.length - d;
  const structure = (x: number, z: number, kind: Structure['kind'], length: number, radius: number, height: number, extra: Partial<Structure> = {}): Structure => {
    const p = at(x, z);
    return { kind, x: p.x, z: p.z, angle: p.heading + (s.side < 0 ? Math.PI : 0), length, radius, height, ...extra };
  };
  const roads = s.second === undefined ? [s.z] : [s.z, s.second].sort((a, b) => a - b);
  const middle = (roads[0]! + roads.at(-1)!) / 2;
  const shed = structure(s.end + SHED.from - SHED.length / 2, middle, 'locoShed', SHED.length, (roads.at(-1)! - roads[0]!) / 2 + SHED.half, 5.6, { roads: roads.map((z) => z - middle) });
  // (The shed always faces back along the road, whichever side its coal is.)
  shed.angle = at(0, 0).heading;
  const staithe = structure(back(STAITHE.short + STAITHE.length / 2), s.z + s.side * STAITHE.off, 'coalStaithe', STAITHE.length, STAITHE.half, STAITHE.height);
  const tank = structure(back(TANK.short + TANK.length / 2), s.z + s.side * TANK.off, 'waterTank', TANK.length, TANK.half, TANK.height);
  const ready = SHED.length - SHED.from + COLUMN.short - SHORT_OF_BUFFERS;
  const c = road(ready);
  return {
    structures: [shed, staithe, tank],
    stabling: { coal: { x: staithe.x, z: staithe.z }, column: { x: c.x - s.side * COLUMN.off * Math.sin(c.heading), y: 0, z: c.z + s.side * COLUMN.off * Math.cos(c.heading), heading: c.heading }, ready },
  };
}

/**
 * A level crossing just short of each goods yard, where a road from the town
 * crosses the main line on the level, and the yard's own lane comes off it:
 * the carts and lorries' way in to the cart road, the weighbridge and the
 * staithes, from either side of the line.
 *
 * It's the old square crossing: four white timber gates, each with its red
 * target, hung from posts at the corners where the road's kerbs meet the
 * railway's fence. Shut across the road they close it off from the line; swung
 * across the line, they fence it off and let the road through. The railway is
 * as wide between the posts as the road is, so each gate closes half of
 * either. The keeper shuts them against the road as a train comes near, and
 * opens them again once it's by. Between the rails and between the tracks the
 * road runs over timber decking, level with the rail heads.
 *
 * Coordinates: `u` along the line in the direction of traffic (the yard lies
 * ahead, at u > 0), `v` across it towards the yard's side, from the middle of
 * the two mains.
 */
export interface LevelCrossing {
  /** "Mossshaw crossing". */
  name: string;
  /** The branch it's on, if it isn't on the main. */
  branch?: string;
  /** The middle of the crossing, on the line midway between the mains, at rail level less the rails. */
  x: number;
  y: number;
  z: number;
  /** The line's heading there, in the direction of traffic. */
  heading: number;
  /** Each gate's length: half the road's width, and half the railway's between the gate posts, m. */
  gate: number;
  /** How far the road runs out from the line each side, m. */
  reach: number;
  /** The yard's lane, off the road's kerb on the yard side: across from the line's middle, its width, and how far it runs, m. */
  lane: { v: number; width: number; to: number };
}

/** In a yard's frame: where the crossing stands, short of the headshunt's buffer stop, and how its road runs. */
export const CROSSING = {
  /** Along the yard's frame, m: the headshunt's buffer stop is at −100, the yard's ground begins at −112. */
  x: -130,
  gate: 4.6,
  reach: 90,
  /** Where the lane meets the cart road, in the yard's frame: the yard's ground begins here, with the cart road drawn on it. */
  laneTo: -110,
  /** The cart road, across the yard's frame. */
  cartRoad: [16.5, 21] as const,
} as const;

/** Decking and approaches: from each track's centre out to here the road is at rail level, then ramps down over RAMP, m. */
export const CROSSING_DECK = 1.5;
export const CROSSING_RAMP = 3.5;

/** A point on the crossing's ground: u along the line, v across towards the yard. */
export function crossingToWorld(c: LevelCrossing, u: number, v: number): { x: number; z: number } {
  const cos = Math.cos(c.heading);
  const sin = Math.sin(c.heading);
  return { x: c.x + u * cos + v * sin, z: c.z + u * sin - v * cos };
}

/** A world point in the crossing's terms. */
export function crossingFrom(c: LevelCrossing, x: number, z: number): { u: number; v: number } {
  const cos = Math.cos(c.heading);
  const sin = Math.sin(c.heading);
  const dx = x - c.x;
  const dz = z - c.z;
  return { u: dx * cos + dz * sin, v: dx * sin - dz * cos };
}

/**
 * The crossing short of a yard. `frame` is the yard's frame; `mainZ` the Down
 * main's place across it, and `spacing` between the two mains' centres (the Up
 * lies further from the yard).
 */
export function planLevelCrossing(name: string, frame: { x: number; y: number; z: number; heading: number }, mainZ: number, spacing: number): LevelCrossing {
  const mid = mainZ - spacing / 2;
  const cos = Math.cos(frame.heading);
  const sin = Math.sin(frame.heading);
  const x = frame.x + CROSSING.x * cos + mid * sin;
  const z = frame.z + CROSSING.x * sin - mid * cos;
  const laneZ = (CROSSING.cartRoad[0] + CROSSING.cartRoad[1]) / 2;
  return {
    name: `${name} crossing`,
    x,
    y: frame.y,
    z,
    heading: frame.heading,
    gate: CROSSING.gate,
    reach: CROSSING.reach,
    lane: { v: laneZ - mid, width: CROSSING.cartRoad[1] - CROSSING.cartRoad[0], to: CROSSING.laneTo - CROSSING.x },
  };
}

/** Ground to keep the town off: the road each side of the line, and the lane. */
export function crossingGround(c: LevelCrossing): Array<{ x: number; z: number }> {
  const out: Array<{ x: number; z: number }> = [];
  for (let v = -c.reach; v <= c.reach; v += 6) out.push(crossingToWorld(c, 0, v));
  for (let u = c.gate; u <= c.lane.to; u += 6) out.push(crossingToWorld(c, u, c.lane.v));
  return out;
}

/** Within this of a crossing a train on the main coming towards it has the gates shut against the road, m. */
export const KEEPER_SIGHT = 650;
/** And while any of it is within this of the crossing, coming or going, m. */
export const KEEPER_CLEAR = 30;
/** How long the keeper takes to swing the gates over, s. */
export const KEEPER_SWING = 7;

/** A line a crossing's on: where along it and how far across a point is. */
type Line = { locate(x: number, z: number): { c: number; t: number } | null };

/**
 * The crossing keepers: each shuts his gates against the road as a train on
 * either main comes near, and opens them to the road again once it's by.
 * `open` is each crossing's gates, 0 shut across the road, 1 across the line.
 */
export class CrossingKeepers {
  readonly open: number[];
  private readonly at: number[];
  private readonly lines: Line[];
  private readonly last = new WeakMap<object, number[]>();
  private first = true;

  constructor(
    private readonly crossings: LevelCrossing[],
    line: Line,
    /** The branches' lines, by name, for the crossings on them. */
    branches: ReadonlyMap<string, Line> = new Map(),
  ) {
    this.open = crossings.map(() => 1);
    this.lines = crossings.map((c) => (c.branch && branches.get(c.branch)) || line);
    this.at = crossings.map((c, i) => this.lines[i]!.locate(c.x, c.z)?.c ?? NaN);
  }

  /** Whether a train is coming or on each crossing: `vehicles` are where each vehicle is, keyed by the vehicle. */
  update(dt: number, vehicles: Array<{ key: object; x: number; z: number }>): void {
    const wanted = this.crossings.map(() => false);
    const reach = (KEEPER_SIGHT + 50) ** 2;
    for (const v of vehicles) {
      const near = this.crossings.map((c) => (v.x - c.x) ** 2 + (v.z - c.z) ** 2 < reach);
      if (!near.includes(true)) continue;
      const before = this.last.get(v.key);
      const now = this.at.map((a, i) => {
        const f = near[i] ? this.lines[i]!.locate(v.x, v.z) : null;
        // On one of the mains: the yards' roads, the headshunt and the like lie further out.
        return f && Math.abs(f.t) <= 3 ? Math.abs(f.c - a) : Infinity;
      });
      now.forEach((d, i) => {
        const coming = before !== undefined && before[i]! < Infinity && d < before[i]! - 1e-3;
        if (d < KEEPER_CLEAR || (coming && d < KEEPER_SIGHT)) wanted[i] = true;
      });
      this.last.set(v.key, now);
    }
    const step = this.first ? 1 : dt / KEEPER_SWING;
    this.first = false;
    wanted.forEach((shut, i) => {
      const o = this.open[i]!;
      this.open[i] = shut ? Math.max(0, o - step) : Math.min(1, o + step);
    });
  }
}

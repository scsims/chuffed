import type { Canal, Vec2 } from './city';
import { DOCK, dockToWorld, type Docks } from './docks';
import { PointField } from './PointField';

/**
 * The canal's arm to the docks, so that goods can go between ships, trains
 * and narrow boats: off the canal on the line's north side, under the main
 * line on a girder bridge, round, and up a lock into the basin's east end.
 *
 *     ~~~~~~~~~~~~ the canal ~~~~~~~~~~╥~~~~~~~~~~~~~~
 *                                      ║  the arm
 *     ═══════════ main line ═══════════╬══════════════
 *        ~~~~~~~~~~~~~~~~~~~┐          ║
 *        ~~~ the basin ~~~~~╞═lock═════╝
 */

export interface DockArmSite {
  origin: Docks['origin'];
  /** The basin's east end, in the docks' frame. */
  basinEast: number;
}

/** A lock: from its foot, at the canal's level, `length` along `angle` to its head, at the basin's. */
export interface Lock extends Vec2 {
  angle: number;
  length: number;
  width: number;
  /** The water above it. */
  upper: number;
}

/** The canal's arm, as a canal of its own. */
export interface CanalArm extends Canal {
  /** Half the cut's width at each point of its path, m: it closes in at the lock. */
  half: number[];
  lock: Lock;
  /** Its full width, and its towpaths, between these points of its path. */
  wide: { from: number; to: number };
  /** The bridge carrying the canal's own towpath over the arm's mouth. */
  roving: Vec2 & { angle: number; span: number };
}

const ARM = {
  /** How far beyond the basin it comes down past it, m. */
  out: 80,
  /** The turn round to the lock, m. */
  radius: 30,
  /** The lock: its length and width, and the solid ground left at its head, under the gate, m. */
  lock: { length: 27, width: 5, head: 0.6 },
  /** Where it comes in to the basin. */
  z: 75,
  /** Clear of the railway's other lines and ground, from its centre, m. */
  clear: 18,
};

/** The arm for a canal, and the canal with its mouth let in; or null if it doesn't pass, or something's in the way. */
export function layDockArm(canal: Canal, site: DockArmSite, rail: Vec2[], cut: number): { canal: Canal; arm: CanalArm } | null {
  const { origin } = site;
  const c = Math.cos(origin.heading);
  const s = Math.sin(origin.heading);
  const local = (p: Vec2): Vec2 => ({ x: (p.x - origin.x) * c + (p.z - origin.z) * s, z: -(p.x - origin.x) * s + (p.z - origin.z) * c });
  const xa = site.basinEast + ARM.out;
  // Within the straight past the docks.
  if (xa + cut + 2 > DOCK.straight) return null;
  const path = canal.path.map(local);
  const i = path.findIndex((p, k) => k > 0 && path[k - 1]!.x <= xa && p.x > xa);
  if (i < 5 || i > path.length - 6) return null;
  const a = path[i - 1]!;
  const b = path[i]!;
  const z0 = a.z + ((b.z - a.z) * (xa - a.x)) / (b.x - a.x);
  if (z0 > -70 || z0 < -420) return null;
  const others = new PointField(20);
  for (const p of rail.map(local)) {
    // (The main line, which it goes under; and the docks' own ground, beside it.)
    if (Math.abs(p.z) < 5 || (p.z >= 5 && p.x < xa - cut - 1)) continue;
    if (Math.abs(p.x - xa) < 40) others.add(p.x, p.z);
  }

  // Down its line, round, and along to the lock.
  const pts: Array<[number, number, number]> = [];
  const turn = ARM.z - ARM.radius;
  const down = Math.ceil((turn - z0) / 8);
  for (let k = 0; k < down; k++) pts.push([xa, z0 + ((turn - z0) * k) / down, cut]);
  for (let k = 0; k <= 8; k++) {
    const t = (k / 8) * (Math.PI / 2);
    pts.push([xa - ARM.radius * (1 - Math.cos(t)), turn + ARM.radius * Math.sin(t), cut]);
  }
  const head = site.basinEast + ARM.lock.head;
  const foot = head + ARM.lock.length;
  pts.push([foot + 5, ARM.z, cut]);
  const to = pts.length - 1;
  pts.push([foot, ARM.z, ARM.lock.width / 2], [head, ARM.z, ARM.lock.width / 2]);
  if (pts.slice(Math.ceil((2 * cut) / 8)).some(([x, z]) => others.near(x, z, ARM.clear))) return null;

  const world = (x: number, z: number) => dockToWorld(site, x, z);
  const armPath = pts.map(([x, z]) => world(x, z));
  const half = pts.map((p) => p[2]);
  // Where its sides meet the canal's south wall.
  const wall = canal.path.map((p, k) => {
    const q = canal.path[Math.max(0, k - 1)]!;
    const r = canal.path[Math.min(canal.path.length - 1, k + 1)]!;
    const len = Math.hypot(r.x - q.x, r.z - q.z) || 1;
    return local({ x: p.x - ((r.z - q.z) / len) * cut, z: p.z + ((r.x - q.x) / len) * cut });
  });
  const west = crossing(wall, xa - cut);
  const east = crossing(wall, xa + cut);
  if (!west || !east) return null;
  // Its own towpaths begin at the canal's wall.
  const start = Math.min(west.z, east.z);
  const from = armPath.findIndex((_, k) => pts[k]![1] > start + 1);
  armPath.splice(from, 0, world(xa, start));
  half.splice(from, 0, cut);

  const mid = world(xa, (west.z + east.z) / 2 - 1.5);
  const angle = Math.atan2(east.z - west.z, east.x - west.x) + origin.heading;
  const lockAt = world(foot, ARM.z);
  const bridge = world(xa, 0);
  const arm: CanalArm = {
    path: armPath,
    width: canal.width,
    half,
    underRail: [{ ...bridge, angle: origin.heading, length: 2 * cut + 3, width: 3.6 + 4 }],
    boats: [],
    lock: { ...lockAt, angle: origin.heading + Math.PI, length: ARM.lock.length, width: ARM.lock.width, upper: DOCK.waterLevel },
    wide: { from, to: to + 1 },
    roving: { ...mid, angle, span: canal.width },
  };
  // The canal's path given a point at each side of the mouth, its wall and towpath left out between.
  const centre = canal.path.map(local);
  const w = crossing(centre, xa - canal.width / 2)!;
  const e = crossing(centre, xa + canal.width / 2)!;
  const through = [...canal.path.slice(0, w.after), world(w.x, w.z), ...canal.path.slice(w.after, e.after), world(e.x, e.z), ...canal.path.slice(e.after)];
  return { canal: { ...canal, path: through, mouth: { from: w.after, to: e.after + 1, arm, west: world(west.x, west.z), east: world(east.x, east.z) } }, arm };
}

/** Where a line going east crosses x, and the point of it next after. */
function crossing(line: Vec2[], x: number): (Vec2 & { after: number }) | null {
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1]!;
    const b = line[k]!;
    if (a.x <= x && b.x > x) return { x, z: a.z + ((b.z - a.z) * (x - a.x)) / (b.x - a.x), after: k };
  }
  return null;
}

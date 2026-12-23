import type { PointsId, QuayJunction, SegmentId, Track } from '../sim';
import type { LinePoint } from './terrain';

/**
 * A fishing port's quay siding: off the Up main on the seaward side, where
 * the line's down at street level east of the town's viaduct; down through
 * the town and along the sea front to two roads between the fish market and
 * the quay's edge, joined again beyond so that an engine can run round. A
 * crossover by its points takes what's loaded there straight away east.
 *
 * A mill town's fishing harbour, at a branch's end, has a single road along
 * the quay, off the Down just short of the station.
 */
export interface FishQuay {
  /** The port. */
  town: string;
  /** Chainage of the siding's points on the main; or along the branch's route. */
  toe: number;
  points: PointsId;
  crossover: { down: PointsId; up: PointsId };
  /** The points between the two roads, at the town end; and at the far end, by the headshunt. */
  fan?: PointsId;
  far?: PointsId;
  /** The line down to them, from the main. */
  line: SegmentId[];
  /** By the market, and by the quay's edge, from the one end to the other. */
  roads: { market: SegmentId; edge?: SegmentId };
  headshunt?: SegmentId;
  /** The curves between the two roads' points and the one by the edge. */
  curves?: SegmentId[];
  /** Its signals, and the box that works them. */
  junction: QuayJunction;
}

/** In the quay's frame (`besideWall`: along it eastwards from its middle, and inland), m. */
export const FISH_QUAY = {
  /** The roads' tracks, inland of the quay's edge: the market's wall is at 12. */
  market: 9,
  edge: 5.6,
  /** The line's on the quay's own straight from here; the market road runs to here, and the headshunt on beyond it. */
  from: 165,
  to: -60,
  headshunt: 45,
  /** The curves, as tight as a dock line's; eased or tightened to keep off the sea wall. */
  radii: [160, 150, 140, 130, 120, 180, 200],
  /** Kept back from the sea wall, m. */
  clear: 5,
  /** Its points no nearer the quay's middle than this, along the line: room to come round on to it. */
  nearest: 450,
  /** Its points this far before a goods yard's: past the yard's level crossing, and with room for a train at its Down home clear of the crossover. */
  beforeYard: { from: 395, to: 270 },
  /** From the siding's points to the crossover's on the Up. */
  crossover: 30,
  /** As fast as trains go on it, m/s: 10 mph. */
  speed: 4.5,
  /** Its signals, m: the exit up from the points' leg; the Up home beyond the crossover, the Down short of it; their distants, further out. */
  signals: { exit: 25, home: 15, distant: 480 },
  box: { x: 60, z: 7 },
} as const;

/** The siding along a fishing harbour's quay, in the harbour's frame (`HARBOUR`), m. */
export const HARBOUR_SIDING = {
  /** Between the market's wall and the quay's edge. */
  s: 52.4,
  /** It's on the quay's own straight from one of these, the ice works past; and runs to here. */
  from: [20, 35, 50, 65, 80, 95],
  to: 385,
  radii: [180, 160, 150, 140, 130, 120],
  /** Its points this near the route's end, and this far, along it. */
  nearest: 45,
  furthest: 460,
  /** Kept clear of other tracks, buildings' middles beyond their own half-size, and the water, m. */
  clear: { track: 4.5, building: 2.2, water: 2.5 },
} as const;

/** A port's quay, as a place trains are booked to: its name. */
export const quayName = (town: string): string => `${town} Fish Quay`;

/** Of the main, how much beyond the siding's points a quay's line takes in: its crossover, m. */
const ON_THE_MAIN = 150;

/**
 * The way down to a quay as one line: from the main a little beyond the
 * siding's points, over them, down and along the market road to the end of
 * the headshunt, a point every 5 m. `quay` is how far along it the quay's own
 * roads start (their points, if there are two), and `off` where it leaves the main.
 */
export function quayLine(track: Track, q: FishQuay): { points: LinePoint[]; off: number; quay: number; length: number } {
  const p = track.points(q.points);
  const toe = track.endPoseOutward(p.reverse);
  const end = q.headshunt ?? q.roads.market;
  const segs = [...new Set([p.reverse.seg, ...quayTrack(track, q)])].filter((id) => id !== q.roads.edge && !q.curves?.includes(id));
  /** The pieces from somewhere to the end, each the way it's run over. */
  const onward = (at: { x: number; z: number }, used: SegmentId[]): Array<{ seg: SegmentId; dir: 1 | -1 }> | null => {
    for (const seg of segs) {
      if (used.includes(seg)) continue;
      const { length } = track.segment(seg);
      for (const dir of [1, -1] as const) {
        const [a, b] = [track.poseAt({ seg, s: dir > 0 ? 0 : length, dir }), track.poseAt({ seg, s: dir > 0 ? length : 0, dir })];
        if (Math.hypot(a.x - at.x, a.z - at.z) > 0.05) continue;
        const rest = seg === end ? [] : onward(b, [...used, seg]);
        if (rest) return [{ seg, dir }, ...rest];
      }
    }
    return null;
  };
  const pieces = onward(toe, []);
  if (!pieces) throw new Error(`No way down to ${quayName(q.town)}`);
  const length = ON_THE_MAIN + pieces.reduce((sum, x) => sum + track.segment(x.seg).length, 0);
  const at = (c: number): LinePoint => {
    const heading = toe.heading + Math.PI;
    let on = c - ON_THE_MAIN;
    if (on < 0) return { x: toe.x + Math.cos(heading) * on, y: toe.y, z: toe.z + Math.sin(heading) * on, heading, chainage: c };
    for (const { seg, dir } of pieces) {
      const { length: l } = track.segment(seg);
      if (on <= l || seg === end) {
        const pose = track.poseAt({ seg, s: dir > 0 ? Math.min(on, l) : Math.max(0, l - on), dir });
        return { x: pose.x, y: pose.y, z: pose.z, heading: pose.heading, chainage: c };
      }
      on -= l;
    }
    throw new Error('unreachable');
  };
  const first = q.fan ? pieces.findIndex((x) => x.seg === track.points(q.fan!).normal.seg || x.seg === track.points(q.fan!).reverse.seg) : pieces.length - 1;
  const quay = ON_THE_MAIN + pieces.slice(0, first).reduce((sum, x) => sum + track.segment(x.seg).length, 0);
  return { points: Array.from({ length: Math.floor(length / 5) + 1 }, (_, i) => at(i * 5)), off: ON_THE_MAIN, quay, length };
}

/** All a quay's own track, in from the points on the main: the line down to it, its roads and points, and the headshunt. */
export function quayTrack(track: Track, q: FishQuay): SegmentId[] {
  const legs = [q.fan, q.far].flatMap((id) => (id ? [track.points(id).toe.seg, track.points(id).normal.seg, track.points(id).reverse.seg] : []));
  return [...new Set([...q.line, ...legs, q.roads.market, ...[q.roads.edge, q.headshunt, ...(q.curves ?? [])].filter((s) => s !== undefined)])];
}

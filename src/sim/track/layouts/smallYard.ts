import { Track, type SegmentId, type TrackPosition } from '../Track';
import { startAt, TrackCursor, YARD_TURNOUT } from '../TrackBuilder';
import type { Pose } from '../geometry';
import { degToRad, radToDeg } from '../../units';

/**
 * A small goods yard beside a running line, as seen by a train on that line
 * (traffic runs left to right; with left-hand running the yard lies on the
 * line's left):
 *
 *         buffer                                              buffers
 *  headshunt |=====P0====P1======P2======P3==== Road 1 ==========|
 *                   \       \       \     \___ Road 2 ===========|
 *                    \       \       \_______ Road 3 ============|
 *                     \       \_____________ Road 4 =============|
 *                      \
 *                       \__ Yard exit ==[7]== T6 ===\
 *                                             \_trap \
 *  Down main  ==[1]=====[2]=========================P5==[4]==[3]========>
 *
 * The yard joins the running line by a trailing connection, P5, so no train
 * on the main ever meets facing points. Trains leave the yard through trap
 * points T6 and P5; to come back in they draw out on to the main beyond P5
 * and set back over the connection. Arrivals from the main do the same.
 * Inside the yard, trains trail through P0 into the headshunt, then propel
 * back through P0 and the ladder (P1–P3).
 *
 * The yard is laid in its own frame: x along the line in the direction of
 * traffic, with P5's toe at x = 300; z across it, the main at z = -13.5 and
 * the headshunt at z = 0, so the roads lie at z = 0, 4.5, 9 and 13.5 away
 * from the main.
 */

export const YARD_ROAD_SPACING = 4.5; // m between track centres
const TURNOUT_PITCH = 40; // m along the ladder between toes

const EXIT_Z = -2 * YARD_ROAD_SPACING;
const MAIN_Z = -3 * YARD_ROAD_SPACING;

/**
 * How big a yard is: how many roads, where their buffer stops sit (x), and
 * how long its headshunt is. A small goods yard has four roads and a short
 * headshunt; a marshalling yard a fan of long roads, each to take a whole
 * goods, and a shunting neck as long, to draw a whole goods out on to.
 * Everything else is laid from these: P5's toe 40 m beyond the buffers, the
 * trap points 150 m short of it.
 */
export interface YardSize {
  roads: number;
  roadsEnd: number;
  neck: number;
}
export const SMALL_YARD: YardSize = { roads: 4, roadsEnd: 260, neck: 100 };
export const MARSHALLING_YARD: YardSize = { roads: 10, roadsEnd: 840, neck: 420 };
/** A marshalling yard's roads kept for trains coming in, Road 1 on: the rest are the fan it sorts them into. */
export const RECEPTION_ROADS = 2;
/**
 * A marshalling yard's engine siding, where a train engine goes once it's
 * left its train on a reception road: off the yard exit by points E1 (toe
 * at `pointsX`, facing a move out of the yard), between the exit and the
 * ladder, out to its buffer stop at `end`.
 */
export const ENGINE_SIDING = { pointsX: 130, z: -YARD_ROAD_SPACING, end: 400 } as const;

/** Where P5's toe is in the yard's frame. */
export const yardJunctionX = (size: YardSize) => size.roadsEnd + 40;
const JUNCTION_X = yardJunctionX(SMALL_YARD); // toe of P5, in a small yard
const TRAP_DIVERGE = 18; // m of trap siding angling away from the exit line
const TRAP_RUN = 14; // m of it lying parallel, up to its buffer stop

/**
 * A works's private siding, where a yard has one: hand points P4 on Road
 * 4's approach, the line out across the cart road through the works's gate
 * on a sharp curve, as private sidings were laid, and the siding along the
 * works's loading side, out to its buffer stop.
 */
export const WORKS_SIDING = { pointsX: 95, z: 27, radius: 100, angleDeg: 25, end: 300 } as const;

/** Length of running line a yard stands beside, back from P5's toe, m: past the headshunt's end. */
export const yardLengthBeforeToe = (size: YardSize) => yardJunctionX(size) + size.neck + 20;
export const YARD_LENGTH_BEFORE_TOE = yardLengthBeforeToe(SMALL_YARD);

/** Where the box's main-line signals stand: metres from P5's toe in the direction of traffic. */
export const YARD_SIGNAL_OFFSETS = {
  downDistant: -550,
  downHome: -70,
  downStarter: 120,
  mainToYard: 25,
} as const;

/** The Up main's signals, by chainage from the junction's toe (positive east, in rear of an Up train). */
export const UP_SIGNAL_OFFSETS = { distant: 650, home: 170, starter: -20 } as const;

/** Where the signals stand: the place and the direction of travel each one governs. */
export interface SignalSites {
  downDistant: TrackPosition;
  downHome: TrackPosition;
  downStarter: TrackPosition;
  /** Ground disc for setting back from the main into the yard. */
  mainToYard: TrackPosition;
  /** Small-arm signal at the yard exit, before the trap points. */
  yardExit: TrackPosition;
  /**
   * The Up main's signals, where there is an Up main beside the yard: the
   * box works its block section too. Westbound, so the distant and home
   * stand east of the box and the starter west.
   */
  up?: { distant: TrackPosition; home: TrackPosition; starter: TrackPosition };
  /**
   * Where there's a crossover from the Down main to the Up: the ground disc
   * on the Down beyond it, for setting back over it on to the Up.
   */
  crossover?: {
    disc: TrackPosition;
    /**
     * Where there's room on the Down main beyond the crossover for a whole
     * goods: the disc on the Up main for setting back over it, short of its
     * Up end, and the length of the way from that disc to the toe of the
     * Down end, m.
     */
    up?: { disc: TrackPosition; over: number };
  };
}

export interface SmallYard {
  track: Track;
  /** Hand points worked by the shunter. */
  ladder: string[];
  roads: string[];
  /** How big it is: its roads, their length and its headshunt's. */
  size: YardSize;
  /**
   * Points worked from the signal box: the yard connection, its trap, and
   * where there's an Up main, the crossover's two ends.
   */
  junction: { points: string; trap: string; crossover?: { down: string; up: string } };
  sites: SignalSites;
  headshunt: SegmentId;
  /** Road 1 to Road 4. */
  roadSegments: SegmentId[];
  /** A works's private siding off Road 4's approach, where there is one: its hand points, and its dead end. */
  works?: { points: string; siding: SegmentId };
  /** A marshalling yard's engine siding (`ENGINE_SIDING`): its hand points, and its dead end. */
  engineSiding?: { points: string; siding: SegmentId };
  /** Where the signal box stands, and the heading of the line it faces (the direction of traffic). */
  box: { x: number; z: number; heading: number };
  /**
   * The yard's own frame in the world: the origin is the headshunt's line at
   * x = 0 (the top of the ladder), heading the direction of traffic; a point
   * (x, z) in the frame lies at origin + x·(cos h, sin h) + z·(sin h, −cos h).
   */
  frame: { x: number; y: number; z: number; heading: number; size?: YardSize };
}

/** A yard's ground in its frame: from beyond the headshunt to past P5, from the main to the cart road, or beyond the outermost road. */
export function yardGround(size: YardSize): { x0: number; x1: number; z0: number; z1: number } {
  const z1 = size.roads <= 4 ? 22 : (size.roads - 1) * YARD_ROAD_SPACING + 6;
  return { x0: -size.neck - 12, x1: yardJunctionX(size) + 30, z0: -11.4, z1 };
}
/** A small yard's ground. */
export const YARD_GROUND = yardGround(SMALL_YARD);

/** A point in a yard's frame, in the world. */
export function yardToWorld(frame: SmallYard['frame'], x: number, z: number): { x: number; z: number } {
  const c = Math.cos(frame.heading);
  const s = Math.sin(frame.heading);
  return { x: frame.x + x * c + z * s, z: frame.z + x * s - z * c };
}

export interface LaidYard extends Omit<SmallYard, 'sites'> {
  /** On the running line at P5's toe, facing the direction of traffic. */
  toe: TrackPosition;
  yardExit: TrackPosition;
}

export interface YardOptions {
  /** Put before every points id, to tell one yard's points from another's. */
  prefix?: string;
  /** How far the box stands from the running line, on the side away from the yard, m. */
  boxOffset?: number;
  /** Lay a works's private siding off Road 4's approach (`WORKS_SIDING`). */
  works?: boolean;
  /** How big: a small goods yard unless said. */
  size?: YardSize;
}

/**
 * Lay a yard beside a running line. `main` is a cursor on the running line,
 * laid against the direction of traffic, where P5's toe goes; the line must
 * be straight and level for YARD_LENGTH_BEFORE_TOE beyond it. Returns the
 * cursor on the running line past P5 (its normal leg) and the yard.
 */
export function layYard(main: TrackCursor, options: YardOptions = {}): { main: TrackCursor; yard: LaidYard } {
  const { track } = main;
  const prefix = options.prefix ?? '';
  const id = (name: string) => `${prefix}${name}`;
  const size = options.size ?? SMALL_YARD;
  const JUNCTION_X = yardJunctionX(size);
  const ROADS_END_X = size.roadsEnd;
  const TRAP_X = JUNCTION_X - 150; // toe of T6
  const MEET_X = JUNCTION_X - 90; // where the exit line, laid from each end, joins up
  const { radius, length } = YARD_TURNOUT;
  const angleDeg = radToDeg(length / radius);
  const alpha = length / radius;
  /** Sideways shift from a turnout or reverse curve and back again, before any diagonal. */
  const lateralFromCurves = 2 * radius * (1 - Math.cos(alpha));
  const diagonalFor = (offset: number) => (offset - lateralFromCurves) / Math.sin(alpha);

  // The yard's frame, from the toe: x forward with the traffic, z to its left.
  const toe = main.pose;
  const traffic = toe.heading + Math.PI;
  const f = { x: Math.cos(traffic), z: Math.sin(traffic) };
  const l = { x: Math.sin(traffic), z: -Math.cos(traffic) };
  const world = (x: number, z: number) => ({
    x: toe.x + (x - JUNCTION_X) * f.x + (z - MAIN_Z) * l.x,
    z: toe.z + (x - JUNCTION_X) * f.z + (z - MAIN_Z) * l.z,
  });
  /** A fresh start in the frame; heading in degrees, turning towards +z (away from the main). */
  const at = (x: number, z: number, headingDeg = 0) =>
    new TrackCursor(track, { ...world(x, z), y: toe.y, heading: traffic - degToRad(headingDeg) }, null);
  const xOf = (p: Pose) => JUNCTION_X + (p.x - toe.x) * f.x + (p.z - toe.z) * f.z;
  const zOf = (p: Pose) => MAIN_Z + (p.x - toe.x) * l.x + (p.z - toe.z) * l.z;
  let works: SmallYard['works'];
  // The frame is the old right-hand layout mirrored: a turn towards +z (away from the main) is now a left turn.
  const mirror = (deg: number) => -deg;

  // Headshunt, from its buffer stop out to P0.
  const headshunt = at(-size.neck, 0).straight(size.neck, { name: size.roads > 4 ? 'Shunting neck' : 'Headshunt' });

  // P0: the yard exit, diverging towards the main.
  const p0 = headshunt.points(id('P0'), { hand: 'right', ...YARD_TURNOUT });
  const exit = p0.reverse.straight(diagonalFor(-EXIT_Z), { name: 'Yard exit' }).curve(radius, mirror(angleDeg), { name: 'Yard exit' });
  // A marshalling yard's engine siding off the exit, between it and the ladder.
  let engineSiding: SmallYard['engineSiding'];
  let toTrap = exit;
  if (size.roads > 4) {
    const e1 = exit.straight(ENGINE_SIDING.pointsX - xOf(exit.pose), { name: 'Yard exit' }).points(id('E1'), { hand: 'left', ...YARD_TURNOUT });
    const siding = { name: 'Engine siding' };
    const parallel = e1.reverse.straight(diagonalFor(ENGINE_SIDING.z - EXIT_Z), siding).curve(radius, mirror(-angleDeg), siding);
    engineSiding = { points: id('E1'), siding: parallel.straight(ENGINE_SIDING.end - xOf(parallel.pose), siding).openEnd!.seg };
    toTrap = e1.normal;
  }
  const beforeTrap = toTrap.straight(TRAP_X - xOf(toTrap.pose), { name: 'Yard exit' });
  // Trap points: normally lying for the short trap siding, so anything
  // running away from the yard is derailed clear of the main.
  const t6 = beforeTrap.points(id('T6'), { hand: 'left', ...YARD_TURNOUT, setting: 'reverse' });
  // The trap siding: out clear of the exit line, back parallel, and on to a
  // buffer stop, long enough to catch a runaway rather than just derail it.
  const trap = { name: 'Trap siding' };
  t6.reverse.straight(TRAP_DIVERGE, trap).curve(radius, mirror(-angleDeg), trap).straight(TRAP_RUN, trap);
  const exitEnd = t6.normal.straight(MEET_X - xOf(t6.normal.pose), { name: 'Yard exit' });

  // P5 on the running line, its toe facing the traffic: trailing for trains
  // on the main and for trains leaving the yard.
  if (!main.openEnd) throw new Error('A yard needs running line laid up to its junction');
  // The cursor's open end is the B end of a segment laid against the traffic.
  const toePosition: TrackPosition = { seg: main.openEnd.seg, s: track.segment(main.openEnd.seg).length, dir: -1 };
  const p5 = main.points(id('P5'), { hand: 'right', ...YARD_TURNOUT });
  const connection = p5.reverse
    .straight(diagonalFor(EXIT_Z - MAIN_Z), { name: 'Yard connection' })
    .curve(radius, mirror(angleDeg), { name: 'Yard connection' });
  connection.straight(xOf(connection.pose) - MEET_X, { name: 'Yard exit' }).joinTo(exitEnd.openEnd!);

  // The ladder: each turnout's reverse leg becomes a siding further out. A
  // marshalling yard's are L1 on, clear of the junction's numbers.
  const ladder = Array.from({ length: size.roads - 1 }, (_, i) => id(size.roads > 4 ? `L${i + 1}` : `P${i + 1}`));
  const roadSegments: SegmentId[] = [];
  let ladderMain: TrackCursor = p0.normal.straight(10, { name: 'Ladder' });
  ladder.forEach((pid, i) => {
    const t = ladderMain.points(pid, { hand: 'left', ...YARD_TURNOUT });
    // P1 serves the outermost road, P3 the innermost.
    const offset = (ladder.length - i) * YARD_ROAD_SPACING;
    const diagonal = (offset - lateralFromCurves) / Math.sin(alpha);
    const roadNumber = ladder.length - i + 1;
    const approach = { name: `Road ${roadNumber} approach` };
    let parallel: TrackCursor;
    if (roadNumber === 4 && options.works && size.roads === 4) {
      // P4 part way along the approach's diagonal: Road 4 straight on, the works's line off to the left.
      const before = (WORKS_SIDING.pointsX - xOf(t.reverse.pose)) / Math.cos(alpha);
      const p4 = t.reverse.straight(before, approach).points(id('P4'), { hand: 'left', ...YARD_TURNOUT });
      parallel = p4.normal.straight(diagonal - before - length, approach).curve(radius, mirror(-angleDeg), approach);
      const line = { name: 'Works line' };
      const { radius: r, angleDeg: a } = WORKS_SIDING;
      const out = p4.reverse.curve(r, mirror(a - 2 * angleDeg), line);
      const across = (WORKS_SIDING.z - zOf(out.pose) - r * (1 - Math.cos(degToRad(a)))) / Math.sin(degToRad(a));
      const along = out.straight(across, line).curve(r, mirror(-a), line);
      works = { points: id('P4'), siding: along.straight(WORKS_SIDING.end - xOf(along.pose), { name: 'Works siding' }).openEnd!.seg };
    } else {
      parallel = t.reverse.straight(diagonal, approach).curve(radius, mirror(-angleDeg), approach);
    }
    const road = parallel.straight(ROADS_END_X - xOf(parallel.pose), { name: `Road ${roadNumber}` });
    roadSegments[roadNumber - 1] = road.openEnd!.seg;
    ladderMain = i < ladder.length - 1 ? t.normal.straight(TURNOUT_PITCH - length, { name: 'Ladder' }) : t.normal;
  });
  roadSegments[0] = ladderMain.straight(ROADS_END_X - xOf(ladderMain.pose), { name: 'Road 1' }).openEnd!.seg;

  // The yard exit signal, on the straight before the trap, facing the traffic.
  const exitSeg = beforeTrap.openEnd!.seg;
  const exitStart = track.segment(exitSeg).geometry.start;
  const yardExit: TrackPosition = { seg: exitSeg, s: TRAP_X - 15 - xOf(exitStart), dir: 1 };
  const boxAt = world(JUNCTION_X - 38, MAIN_Z - (options.boxOffset ?? 7.5));

  return {
    main: p5.normal,
    yard: {
      track,
      ladder: [id('P0'), ...ladder],
      roads: Array.from({ length: size.roads }, (_, i) => `Road ${i + 1}`),
      size,
      junction: { points: id('P5'), trap: id('T6') },
      headshunt: headshunt.openEnd!.seg,
      roadSegments,
      ...(works ? { works } : {}),
      ...(engineSiding ? { engineSiding } : {}),
      box: { ...boxAt, heading: traffic },
      frame: { ...world(0, 0), y: toe.y, heading: traffic, size },
      toe: toePosition,
      yardExit,
    },
  };
}

/**
 * Finish a laid yard once the running line is complete either side of it:
 * find where the main-line signals stand, measured along the line from P5.
 */
export function yardSignals(laid: LaidYard): SmallYard {
  const { toe, yardExit, ...rest } = laid;
  const along = (d: number) => laid.track.move(toe, d).position;
  const reversed = (p: TrackPosition): TrackPosition => ({ ...p, dir: p.dir === 1 ? -1 : 1 });
  return {
    ...rest,
    sites: {
      downDistant: along(YARD_SIGNAL_OFFSETS.downDistant),
      downHome: along(YARD_SIGNAL_OFFSETS.downHome),
      downStarter: along(YARD_SIGNAL_OFFSETS.downStarter),
      // The disc governs movements setting back towards the junction.
      mainToYard: reversed(along(YARD_SIGNAL_OFFSETS.mainToYard)),
      yardExit,
    },
  };
}

/**
 * The yard on its own beside a straight, eastbound Down main (z = 13.5,
 * from x = -1000 to 1000), with P5 at x = 300; the roads lie to the north
 * (-z). Used by the tests.
 */
export function buildSmallYard(options: YardOptions = {}): SmallYard {
  const track = new Track();
  const mainZ = -MAIN_Z;
  // Laid from the east, against the traffic, so P5's toe comes first.
  const east = startAt(track, 1000, mainZ, 180).straight(1000 - yardJunctionX(options.size ?? SMALL_YARD), { name: 'Down main' });
  const { main, yard } = layYard(east, options);
  main.straight(main.pose.x + 1000, { name: 'Down main' });
  return yardSignals(yard);
}

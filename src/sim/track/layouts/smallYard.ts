import { Track, type SegmentId, type TrackPosition } from '../Track';
import { startAt, YARD_TURNOUT, type TrackCursor } from '../TrackBuilder';
import { radToDeg } from '../../units';

/**
 * A small goods yard off a main line, for the first prototype.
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
 * The yard joins the Down main (eastbound, +x) by a trailing connection, P5,
 * so no train on the main ever meets facing points. Trains leave the yard
 * eastwards through trap points T6 and P5; to come back in they draw out on
 * to the main beyond P5 and set back over the connection. Arrivals from the
 * main do the same. Inside the yard, trains trail through P0 into the
 * headshunt, then propel back through P0 and the ladder (P1–P3).
 *
 * In the 3D scene the ladder fans to +z, and the exit line and main lie to -z.
 */

export const YARD_ROAD_SPACING = 4.5; // m between track centres
const ROADS_END_X = 260; // where the sidings' buffer stops sit
const TURNOUT_PITCH = 40; // m along the ladder between toes

const EXIT_Z = -2 * YARD_ROAD_SPACING;
const MAIN_Z = -3 * YARD_ROAD_SPACING;
const MAIN_WEST_X = -1000;
const MAIN_EAST_X = 1000;
const JUNCTION_X = 300; // toe of P5
const TRAP_X = 150; // toe of T6
const MEET_X = 210; // where the exit line, laid from each end, joins up

/** Where the signals stand: the place and the direction of travel each one governs. */
export interface SignalSites {
  downDistant: TrackPosition;
  downHome: TrackPosition;
  downStarter: TrackPosition;
  /** Ground disc for setting back from the main into the yard. */
  mainToYard: TrackPosition;
  /** Small-arm signal at the yard exit, before the trap points. */
  yardExit: TrackPosition;
}

export interface SmallYard {
  track: Track;
  /** Hand points worked by the shunter. */
  ladder: string[];
  roads: string[];
  /** Points worked from the signal box. */
  junction: { points: string; trap: string };
  sites: SignalSites;
}

export function buildSmallYard(): SmallYard {
  const track = new Track();
  const { radius, length } = YARD_TURNOUT;
  const angleDeg = radToDeg(length / radius);
  const alpha = length / radius;
  /** Sideways shift from a turnout or reverse curve and back again, before any diagonal. */
  const lateralFromCurves = 2 * radius * (1 - Math.cos(alpha));
  const diagonalFor = (offset: number) => (offset - lateralFromCurves) / Math.sin(alpha);

  // Headshunt, from its buffer stop out to P0.
  const headshunt = startAt(track, -100, 0).straight(100, { name: 'Headshunt' });

  // P0: the yard exit, diverging left towards the main.
  const p0 = headshunt.points('P0', { hand: 'left', ...YARD_TURNOUT });
  const exit = p0.reverse
    .straight(diagonalFor(-EXIT_Z), { name: 'Yard exit' })
    .curve(radius, angleDeg, { name: 'Yard exit' });
  const beforeTrap = exit.straight(TRAP_X - exit.pose.x, { name: 'Yard exit' });
  // Trap points: normally lying for the short trap siding, so anything
  // running away from the yard is derailed clear of the main.
  const t6 = beforeTrap.points('T6', { hand: 'right', ...YARD_TURNOUT, setting: 'reverse' });
  t6.reverse.straight(8, { name: 'Trap siding' });
  const exitEnd = t6.normal.straight(MEET_X - t6.normal.pose.x, { name: 'Yard exit' });

  // The Down main, laid from the east so P5's toe faces east: trailing for
  // trains on the main and for trains leaving the yard.
  const mainEast = startAt(track, MAIN_EAST_X, MAIN_Z, 180).straight(MAIN_EAST_X - JUNCTION_X, { name: 'Down main' });
  const p5 = mainEast.points('P5', { hand: 'left', ...YARD_TURNOUT });
  const mainWest = p5.normal.straight(p5.normal.pose.x - MAIN_WEST_X, { name: 'Down main' });
  const connection = p5.reverse
    .straight(diagonalFor(EXIT_Z - MAIN_Z), { name: 'Yard connection' })
    .curve(radius, angleDeg, { name: 'Yard connection' });
  connection.straight(connection.pose.x - MEET_X, { name: 'Yard exit' }).joinTo(exitEnd.openEnd!);

  // The ladder: each turnout's reverse leg becomes a siding further out.
  const ladder = ['P1', 'P2', 'P3'];
  let main: TrackCursor = p0.normal.straight(10, { name: 'Ladder' });
  ladder.forEach((id, i) => {
    const t = main.points(id, { hand: 'right', ...YARD_TURNOUT });
    // P1 serves the outermost road, P3 the innermost.
    const offset = (ladder.length - i) * YARD_ROAD_SPACING;
    const diagonal = (offset - lateralFromCurves) / Math.sin(alpha);
    const roadName = `Road ${ladder.length - i + 1}`;
    const approach = { name: `${roadName} approach` };
    const parallel = t.reverse.straight(diagonal, approach).curve(radius, -angleDeg, approach);
    parallel.straight(ROADS_END_X - parallel.pose.x, { name: roadName });
    main = i < ladder.length - 1 ? t.normal.straight(TURNOUT_PITCH - length, { name: 'Ladder' }) : t.normal;
  });
  main.straight(ROADS_END_X - main.pose.x, { name: 'Road 1' });

  /** A place on a straight east–west segment, governing eastbound or westbound trains. */
  const site = (cursor: TrackCursor, x: number, eastbound: boolean): TrackPosition => {
    const seg: SegmentId = cursor.openEnd!.seg;
    const start = track.segment(seg).geometry.start;
    const laidEast = Math.cos(start.heading) > 0;
    return { seg, s: Math.abs(x - start.x), dir: eastbound === laidEast ? 1 : -1 };
  };

  return {
    track,
    ladder: ['P0', ...ladder],
    roads: ['Road 1', 'Road 2', 'Road 3', 'Road 4'],
    junction: { points: 'P5', trap: 'T6' },
    sites: {
      downDistant: site(mainWest, -250, true),
      downHome: site(mainWest, 230, true),
      downStarter: site(mainEast, 420, true),
      mainToYard: site(mainEast, 325, false),
      yardExit: site(beforeTrap, 135, true),
    },
  };
}

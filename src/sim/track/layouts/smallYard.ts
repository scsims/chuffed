import { Track } from '../Track';
import { startAt, YARD_TURNOUT, type TrackCursor } from '../TrackBuilder';
import { radToDeg } from '../../units';

/**
 * A small hand-laid goods yard for the first prototype.
 *
 *            buffer                                              buffers
 *   headshunt |=====P0====P1======P2======P3==== Road 1 ==========|
 *                    \       \       \     \___ Road 2 ===========|
 *                     \       \       \_______ Road 3 ============|
 *                      \       \_____________ Road 4 =============|
 *                       \__ to running line
 *
 * Trains arrive off the running line, trail through P0 into the headshunt,
 * then propel back through P0 and the ladder (P1–P3) into the roads.
 * (In the 3D scene the ladder fans to +z and the running line goes to -z.)
 */

export const YARD_ROAD_SPACING = 4.5; // m between track centres
const ROADS_END_X = 260; // where the sidings' buffer stops sit
const TURNOUT_PITCH = 40; // m along the ladder between toes

export interface SmallYard {
  track: Track;
  ladder: string[];
  roads: string[];
}

export function buildSmallYard(): SmallYard {
  const track = new Track();
  const { radius, length } = YARD_TURNOUT;
  const angleDeg = radToDeg(length / radius);
  const alpha = length / radius;

  // Headshunt, from its buffer stop out to P0.
  const headshunt = startAt(track, -100, 0).straight(100, { name: 'Headshunt' });

  // P0: connection to the running line, diverging left.
  const p0 = headshunt.points('P0', { hand: 'left', ...YARD_TURNOUT });
  p0.reverse.curve(radius, angleDeg, { name: 'To running line' }).straight(60, { name: 'To running line' });

  // The ladder: each turnout's reverse leg becomes a siding further out.
  const ladder = ['P1', 'P2', 'P3'];
  let main: TrackCursor = p0.normal.straight(10, { name: 'Ladder' });
  ladder.forEach((id, i) => {
    const t = main.points(id, { hand: 'right', ...YARD_TURNOUT });
    // P1 serves the outermost road, P3 the innermost.
    const offset = (ladder.length - i) * YARD_ROAD_SPACING;
    const lateralFromCurves = 2 * radius * (1 - Math.cos(alpha));
    const diagonal = (offset - lateralFromCurves) / Math.sin(alpha);
    const roadName = `Road ${ladder.length - i + 1}`;
    const approach = { name: `${roadName} approach` };
    const parallel = t.reverse.straight(diagonal, approach).curve(radius, -angleDeg, approach);
    parallel.straight(ROADS_END_X - parallel.pose.x, { name: roadName });
    main = i < ladder.length - 1 ? t.normal.straight(TURNOUT_PITCH - length, { name: 'Ladder' }) : t.normal;
  });
  main.straight(ROADS_END_X - main.pose.x, { name: 'Road 1' });

  return { track, ladder: ['P0', ...ladder], roads: ['Road 1', 'Road 2', 'Road 3', 'Road 4'] };
}

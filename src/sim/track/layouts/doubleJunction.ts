import { endPose, poseAlong, type Pose } from '../geometry';
import { TrackCursor, type TurnoutSpec } from '../TrackBuilder';
import type { PointsId, TrackPosition } from '../Track';

/**
 * A double junction: a double-track branch leaving a double-track main.
 *
 * Trains keep left. Looking along the Down main, with the branch going off
 * to the left:
 *
 *            Branch Down  ⟋   ⟋ Branch Up
 *                       ⟋   ⟋
 *     Down main ═══════P1═══◇═════════════  (◇: the diamond, where the
 *     Up main   ═══════════P2═════════════   branch Up crosses the Down main)
 *
 * P1 is facing for Down trains: the Down main on, or the branch Down off to
 * the left. The branch Up crosses the Down main on the level and joins the
 * Up main at P2, trailing for Up trains. Both branch lines leave on the
 * same curves, P2's toe a little ahead of P1's, so that they come out
 * parallel at the track spacing once they reach the branch's angle.
 *
 * The diamond is only geometry: nothing joins the two lines there, and only
 * the box's locking keeps trains on them apart.
 *
 * Where the branch goes off to the right instead (`right`), it's the mirror
 * image: the branch Down crosses the Up main on the level, and the branch Up
 * joins it without crossing anything.
 */

/** The junction's turnouts: easy enough to take a branch train at speed. */
export const JUNCTION_TURNOUT: Omit<TurnoutSpec, 'hand'> = { radius: 400, length: 30 };
/** Radius the branch lines carry on round at beyond the turnouts, m. */
export const JUNCTION_CURVE = 400;
/** The angle the branch leaves the main at, rad. */
export const BRANCH_ANGLE = (25 * Math.PI) / 180;
/** Beyond each toe laid from the wrong end, a stub of the line's own, so the toe has a piece of plain line to belong to, m. */
export const FACING_STUB = 2;

/** How far ahead of P1's toe P2's must be, for the branch lines to come out `spacing` apart. */
export const trailingToeAhead = (spacing: number) => spacing * Math.tan(BRANCH_ANGLE / 2);

/** Where the junction box's signals stand: metres from P1's toe, along the main (Down trains run towards increasing). */
export const JUNCTION_SIGNAL_OFFSETS = {
  downDistant: -900,
  downHome: -60,
  /** The Up main's home, ahead of P2's heel for Up trains, and its distant. */
  upHome: 110,
  upDistant: 950,
} as const;
/** The branch Up's home, metres out along the branch Up from P2's toe (clear beyond the diamond); its distant, further out. */
export const BRANCH_HOME = 110;
export const BRANCH_DISTANT = 900;

/**
 * The junction as laid and signalled: what its box needs to work it.
 *
 * A single lead is the same, but for a third set of points, `lead`, out
 * beyond the curves where the branch's two lines come together into one:
 * normal for the line from P1 (trains going on to the branch), reverse for
 * the line to P2 (trains coming off it). The branch's home then stands on
 * the single line, outside the lead.
 */
export interface DoubleJunction {
  /** The branch goes off to the right of the Down, across the Up main. */
  right?: true;
  /** How trains for the branch are described to the signalman; 'branch' if not given. */
  via?: string;
  /**
   * What its box calls its lines, where they aren't a main and its branch:
   * the line the facing points are on ('Down main'), the other ('Up main'),
   * the two that part from them ('Branch Down', 'Branch Up'), and those
   * together ('branch').
   */
  names?: { downMain: string; upMain: string; branchDown: string; branchUp: string; branch: string };
  points: { facing: PointsId; trailing: PointsId; lead?: PointsId };
  sites: {
    downDistant: TrackPosition;
    /** Where the bracket stands, with an arm for each way. */
    downHome: TrackPosition;
    upHome: TrackPosition;
    upDistant: TrackPosition;
    branchHome: TrackPosition;
    branchDistant: TrackPosition;
  };
  /** Where the box stands, looking over the junction; heading along the Down. */
  box: { x: number; z: number; heading: number };
}

const straight = (start: Pose, length: number) => ({ start, shape: { kind: 'straight', length } as const, grade: 0 });

/**
 * Facing points laid from the wrong end: on a line laid against its
 * traffic, the cursor arrives at the heel and the toe lies beyond it. Lays
 * the turnout (its legs leading away from the toe the way traffic runs,
 * the diverging leg turning to `spec.hand` seen by that traffic), and a
 * short stub of plain line on past the toe.
 *
 * Returns the line on, beyond the toe, still heading the way it was laid;
 * and the diverging leg's far end, heading the way traffic runs.
 */
export function layFacingPoints(cursor: TrackCursor, id: PointsId, spec: TurnoutSpec, name: string): { line: TrackCursor; leg: TrackCursor } {
  const { track } = cursor;
  if (!cursor.openEnd) throw new Error(`Points ${id} need the line laid up to their heel`);
  const back = poseAlong(straight(cursor.pose, spec.length), spec.length);
  const toe: Pose = { ...back, heading: back.heading + Math.PI };
  const normal = track.addSegment(straight(toe, spec.length), `${id} normal`);
  track.connect({ seg: normal, end: 'B' }, cursor.openEnd);
  const curvature = (spec.hand === 'right' ? 1 : -1) / spec.radius;
  const reverse = track.addSegment({ start: toe, shape: { kind: 'arc', length: spec.length, curvature }, grade: 0 }, `${id} reverse`);
  const line = new TrackCursor(track, back, null).straight(FACING_STUB, { name });
  track.addPoints(id, { seg: line.openEnd!.seg, end: 'A' }, { seg: normal, end: 'A' }, { seg: reverse, end: 'A' }, spec.setting);
  return { line, leg: new TrackCursor(track, endPose(track.segment(reverse).geometry), { seg: reverse, end: 'B' }) };
}

/** The length of plain line `layFacingPoints` takes up beyond the heel. */
export const FACING_POINTS_LENGTH = JUNCTION_TURNOUT.length + FACING_STUB;

/** From a junction turnout's diverging leg, on round the curve to the branch's angle. */
export function curveOntoBranch(leg: TrackCursor, hand: 'left' | 'right', name: string): TrackCursor {
  const done = JUNCTION_TURNOUT.length / JUNCTION_TURNOUT.radius;
  const deg = ((BRANCH_ANGLE - done) * 180) / Math.PI;
  return leg.curve(JUNCTION_CURVE, hand === 'right' ? deg : -deg, { name });
}

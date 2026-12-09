import { endPose, type Pose } from './geometry';
import { Track, type EndRef, type PointsId, type PointsSetting } from './Track';
import { degToRad } from '../units';

export type Hand = 'left' | 'right';

export interface TurnoutSpec {
  /** Which way the reverse (diverging) leg turns, looking from the toe. */
  hand: Hand;
  /** Radius of the diverging leg, metres. */
  radius: number;
  /** Length of each leg, metres. The crossing angle is length / radius. */
  length: number;
  setting?: PointsSetting;
}

/** A tight but believable goods-yard turnout: about 7½ chains radius. */
export const YARD_TURNOUT: Omit<TurnoutSpec, 'hand'> = { radius: 150, length: 15 };

/**
 * Lays track like a draughtsman: a cursor that keeps the pose and the open
 * end of the last piece, so each new piece joins on smoothly.
 * Cursors are immutable; every method returns a new cursor, which makes
 * branching at points natural.
 */
export class TrackCursor {
  constructor(
    readonly track: Track,
    readonly pose: Pose,
    /** The free end the next piece will join to, or null at a fresh start. */
    readonly openEnd: EndRef | null,
  ) {}

  straight(length: number, opts: { grade?: number; name?: string } = {}): TrackCursor {
    return this.lay({ kind: 'straight', length }, opts.grade ?? 0, opts.name);
  }

  /**
   * A circular curve. A positive angle turns right, negative turns left
   * (seen from above).
   */
  curve(radius: number, angleDeg: number, opts: { grade?: number; name?: string } = {}): TrackCursor {
    const angle = degToRad(angleDeg);
    const length = Math.abs(angle) * radius;
    return this.lay({ kind: 'arc', length, curvature: Math.sign(angle) / radius }, opts.grade ?? 0, opts.name);
  }

  /** A set of points with its toe at this cursor. */
  points(id: PointsId, spec: TurnoutSpec): { normal: TrackCursor; reverse: TrackCursor } {
    if (!this.openEnd) throw new Error(`Points ${id} need a piece of track leading to their toe`);
    const curvature = (spec.hand === 'right' ? 1 : -1) / spec.radius;

    const normalSeg = this.track.addSegment(
      { start: this.pose, shape: { kind: 'straight', length: spec.length }, grade: 0 },
      `${id} normal`,
    );
    const reverseSeg = this.track.addSegment(
      { start: this.pose, shape: { kind: 'arc', length: spec.length, curvature }, grade: 0 },
      `${id} reverse`,
    );
    this.track.addPoints(id, this.openEnd, { seg: normalSeg, end: 'A' }, { seg: reverseSeg, end: 'A' }, spec.setting);

    return {
      normal: this.after(normalSeg),
      reverse: this.after(reverseSeg),
    };
  }

  /** Join this cursor's open end to another free end (e.g. to close a loop). */
  joinTo(other: EndRef): void {
    if (!this.openEnd) throw new Error('Nothing to join');
    this.track.connect(this.openEnd, other);
  }

  private lay(shape: Parameters<Track['addSegment']>[0]['shape'], grade: number, name?: string): TrackCursor {
    const seg = this.track.addSegment({ start: this.pose, shape, grade }, name);
    if (this.openEnd) this.track.connect(this.openEnd, { seg, end: 'A' });
    return this.after(seg);
  }

  private after(seg: number): TrackCursor {
    return new TrackCursor(this.track, endPose(this.track.segment(seg).geometry), { seg, end: 'B' });
  }
}

export function startAt(track: Track, x: number, z: number, headingDeg = 0, y = 0): TrackCursor {
  return new TrackCursor(track, { x, y, z, heading: degToRad(headingDeg) }, null);
}

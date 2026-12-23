import { endPose, poseAlong, wrapAngle, type Pose, type SegmentGeometry } from './geometry';

/**
 * The track network as a graph.
 *
 * Each segment is a single piece of plain line (straight or curve) with two
 * ends: A at s = 0 and B at s = length. Segment ends meet either at a plain
 * rail joint or at a set of points (a turnout). An end connected to nothing
 * is the end of the line: a buffer stop, in this simulation.
 *
 * A set of points has a toe end (where the single line splits) and two legs,
 * normal and reverse. A movement entering at the toe is "facing" and follows
 * whichever leg the points are set for. A movement entering from a leg is
 * "trailing" and always comes out at the toe. Trailing through from the leg
 * the points are not set for forces the blades over ("running through").
 * In the 1930s that would damage the points or derail the train, so it is
 * reported as an event and the caller decides what happens.
 */

export type SegmentId = number;
export type PointsId = string;
export type End = 'A' | 'B';
export type Direction = 1 | -1;
export type PointsSetting = 'normal' | 'reverse';

export interface EndRef {
  seg: SegmentId;
  end: End;
}

export interface Segment {
  readonly id: SegmentId;
  readonly geometry: SegmentGeometry;
  readonly length: number;
  /** Optional name, e.g. "Road 2", for display and debugging. */
  readonly name?: string;
}

export interface Points {
  readonly id: PointsId;
  readonly toe: EndRef;
  readonly normal: EndRef;
  readonly reverse: EndRef;
  setting: PointsSetting;
}

/**
 * A place on the track with an orientation.
 * dir = 1 means "facing towards the B end" (increasing s).
 * For a vehicle this is the way its front end points, not its velocity.
 */
export interface TrackPosition {
  seg: SegmentId;
  s: number;
  dir: Direction;
}

export type TrackEvent =
  | { type: 'points-facing'; points: PointsId; leg: PointsSetting }
  | { type: 'points-trailing'; points: PointsId; leg: PointsSetting }
  /** Trailed through from the leg the points were not set for. */
  | { type: 'points-run-through'; points: PointsId; leg: PointsSetting }
  | { type: 'end-of-line'; at: EndRef };

export interface MoveResult {
  position: TrackPosition;
  /** Signed distance actually moved; less than requested if the line ended. */
  moved: number;
  blocked: boolean;
  events: TrackEvent[];
}

/** A stretch of one segment covered by a walk along the track. */
export interface Span {
  seg: SegmentId;
  from: number;
  to: number;
  travel: Direction;
  /** Distance walked before reaching `from`. */
  startDistance: number;
}

export interface WalkResult {
  /** Set if the walk reached the end of the line before maxDistance. */
  endOfLine: EndRef | null;
  /** Distance walked: maxDistance, the distance to the end of the line, or to where the visitor stopped. */
  distance: number;
}

export interface ConnectionProblem {
  between: [EndRef, EndRef];
  gap: number; // metres
  kink: number; // radians
}

const keyOf = (e: EndRef): number => e.seg * 2 + (e.end === 'B' ? 1 : 0);
const nameOf = (e: EndRef): string => `${e.seg}:${e.end}`;
const sameEnd = (a: EndRef, b: EndRef): boolean => a.seg === b.seg && a.end === b.end;

/** Safety limit on the number of segments crossed in one move. */
const MAX_SEGMENT_HOPS = 10_000;

export class Track {
  private readonly segmentList: Segment[] = [];
  private readonly joints = new Map<number, EndRef>();
  private readonly pointsByEnd = new Map<number, Points>();
  private readonly pointsById = new Map<PointsId, Points>();

  // ---- Building ----------------------------------------------------------

  addSegment(geometry: SegmentGeometry, name?: string): SegmentId {
    const length = geometry.shape.length;
    if (!(length > 0)) throw new Error(`Segment length must be positive, got ${length}`);
    const id = this.segmentList.length;
    this.segmentList.push({ id, geometry, length, ...(name ? { name } : {}) });
    return id;
  }

  /** Join two segment ends with a plain rail joint. */
  connect(a: EndRef, b: EndRef): void {
    this.assertFree(a);
    this.assertFree(b);
    if (sameEnd(a, b)) throw new Error(`Cannot connect ${nameOf(a)} to itself`);
    this.joints.set(keyOf(a), b);
    this.joints.set(keyOf(b), a);
  }

  addPoints(id: PointsId, toe: EndRef, normal: EndRef, reverse: EndRef, setting: PointsSetting = 'normal'): Points {
    if (this.pointsById.has(id)) throw new Error(`Points ${id} already exist`);
    for (const e of [toe, normal, reverse]) this.assertFree(e);
    const p: Points = { id, toe, normal, reverse, setting };
    this.pointsById.set(id, p);
    for (const e of [toe, normal, reverse]) this.pointsByEnd.set(keyOf(e), p);
    return p;
  }

  /**
   * Take a length out of a straight piece already laid, from `from` to `to`
   * along it, for points to go in there: the two ends left open, and where
   * a place on the piece as it was is now. What's beyond is a new segment.
   */
  cutOut(id: SegmentId, from: number, to: number): { before: EndRef; after: EndRef; moved: (p: TrackPosition) => TrackPosition } {
    const { geometry, length, name } = this.segment(id);
    const { shape } = geometry;
    if (shape.kind !== 'straight' || !(from > 0 && from < to && to < length)) throw new Error(`Can't cut ${from} to ${to} out of segment ${id}`);
    const rest = this.addSegment({ ...geometry, start: poseAlong(geometry, to), shape: { ...shape, length: length - to } }, name);
    this.segmentList[id] = { id, geometry: { ...geometry, shape: { ...shape, length: from } }, length: from, ...(name ? { name } : {}) };
    // Whatever was joined to its far end is joined to the rest of it.
    const [was, now]: EndRef[] = [{ seg: id, end: 'B' }, { seg: rest, end: 'B' }];
    const joint = this.joints.get(keyOf(was!));
    if (joint) {
      this.joints.delete(keyOf(was!));
      this.joints.set(keyOf(now!), joint);
      this.joints.set(keyOf(joint), now!);
    }
    const p = this.pointsByEnd.get(keyOf(was!));
    if (p) {
      this.pointsByEnd.delete(keyOf(was!));
      this.pointsByEnd.set(keyOf(now!), p);
      const ends = p as { -readonly [K in keyof Points]: Points[K] };
      for (const k of ['toe', 'normal', 'reverse'] as const) if (sameEnd(p[k], was!)) ends[k] = now!;
    }
    return {
      before: was!,
      after: { seg: rest, end: 'A' },
      moved: (at) => {
        if (at.seg !== id || at.s <= from) return at;
        if (at.s < to) throw new Error(`Segment ${id} was cut out at ${at.s}`);
        return { ...at, seg: rest, s: at.s - to };
      },
    };
  }

  private assertFree(e: EndRef): void {
    this.segment(e.seg); // throws if unknown
    const k = keyOf(e);
    if (this.joints.has(k) || this.pointsByEnd.has(k)) {
      throw new Error(`Segment end ${nameOf(e)} is already connected`);
    }
  }

  /** How many times points have been moved: whatever's been worked out from how they lie holds till it goes up. */
  changes = 0;

  // ---- Queries -----------------------------------------------------------

  get segments(): readonly Segment[] {
    return this.segmentList;
  }

  get allPoints(): Points[] {
    return [...this.pointsById.values()];
  }

  segment(id: SegmentId): Segment {
    const seg = this.segmentList[id];
    if (!seg) throw new Error(`No segment ${id}`);
    return seg;
  }

  points(id: PointsId): Points {
    const p = this.pointsById.get(id);
    if (!p) throw new Error(`No points ${id}`);
    return p;
  }

  setPoints(id: PointsId, setting: PointsSetting): void {
    const p = this.points(id);
    if (p.setting !== setting) this.changes++;
    p.setting = setting;
  }

  togglePoints(id: PointsId): PointsSetting {
    const p = this.points(id);
    p.setting = p.setting === 'normal' ? 'reverse' : 'normal';
    this.changes++;
    return p.setting;
  }

  /** True if nothing is connected to this end (a buffer stop). */
  isEndOfLine(e: EndRef): boolean {
    const k = keyOf(e);
    return !this.joints.has(k) && !this.pointsByEnd.has(k);
  }

  /** World pose of an end, with heading pointing out of the segment. */
  endPoseOutward(e: EndRef): Pose {
    const g = this.segment(e.seg).geometry;
    if (e.end === 'B') return endPose(g);
    const p = poseAlong(g, 0);
    return { ...p, heading: p.heading + Math.PI };
  }

  /** World pose at a track position; heading is the way the position faces. */
  poseAt(pos: TrackPosition): Pose {
    const p = poseAlong(this.segment(pos.seg).geometry, pos.s);
    return pos.dir === 1 ? p : { ...p, heading: p.heading + Math.PI };
  }

  /**
   * The segment end you arrive at after leaving through `exit`, following
   * the current points settings, or null at the end of the line.
   */
  next(exit: EndRef, events?: TrackEvent[]): EndRef | null {
    const k = keyOf(exit);
    const p = this.pointsByEnd.get(k);
    if (p) {
      if (sameEnd(exit, p.toe)) {
        events?.push({ type: 'points-facing', points: p.id, leg: p.setting });
        return p[p.setting];
      }
      const leg: PointsSetting = sameEnd(exit, p.normal) ? 'normal' : 'reverse';
      events?.push({ type: leg === p.setting ? 'points-trailing' : 'points-run-through', points: p.id, leg });
      return p.toe;
    }
    return this.joints.get(k) ?? null;
  }

  /**
   * Move a position along the track. Positive distance moves the way the
   * position faces, negative moves backwards; the facing is kept relative
   * to the direction of travel, so a vehicle stays the right way round
   * when it crosses into a segment that runs the other way.
   */
  move(from: TrackPosition, distance: number): MoveResult {
    const events: TrackEvent[] = [];
    let seg = this.segment(from.seg);
    let s = Math.min(Math.max(from.s, 0), seg.length);
    const sign = distance < 0 ? -1 : 1;
    // Travel direction relative to the current segment's s axis.
    let travel: Direction = (from.dir * sign) as Direction;
    let remaining = Math.abs(distance);
    let moved = 0;

    for (let hops = 0; hops < MAX_SEGMENT_HOPS; hops++) {
      const available = travel === 1 ? seg.length - s : s;
      if (remaining <= available) {
        s += travel * remaining;
        moved += remaining;
        return this.result(seg.id, s, travel, sign, moved, false, events);
      }

      remaining -= available;
      moved += available;
      s = travel === 1 ? seg.length : 0;
      const exit: EndRef = { seg: seg.id, end: travel === 1 ? 'B' : 'A' };
      const entry = this.next(exit, events);
      if (!entry) {
        events.push({ type: 'end-of-line', at: exit });
        return this.result(seg.id, s, travel, sign, moved, true, events);
      }
      seg = this.segment(entry.seg);
      if (entry.end === 'A') {
        s = 0;
        travel = 1;
      } else {
        s = seg.length;
        travel = -1;
      }
    }
    throw new Error('Track.move crossed too many segments; is there a zero-length loop?');
  }

  /**
   * Walk along the track from (seg, s) in the given direction, following the
   * current points settings, calling `visit` for each segment span covered.
   * The visitor returns true to stop early. Nothing is moved and no events
   * are raised; this is for looking ahead (neighbours, occupancy).
   */
  walk(
    seg: SegmentId,
    s: number,
    travel: Direction,
    maxDistance: number,
    visit: (span: Span) => boolean | void,
  ): WalkResult {
    let segment = this.segment(seg);
    let pos = Math.min(Math.max(s, 0), segment.length);
    let dir = travel;
    let walked = 0;

    for (let hops = 0; hops < MAX_SEGMENT_HOPS; hops++) {
      const available = dir === 1 ? segment.length - pos : pos;
      const step = Math.min(available, maxDistance - walked);
      const to = pos + dir * step;
      if (visit({ seg: segment.id, from: pos, to, travel: dir, startDistance: walked })) {
        return { endOfLine: null, distance: walked + step };
      }
      walked += step;
      // Done, if it hasn't come to the segment's end: the sum may fall short of the distance by a rounding.
      if (step < available || walked >= maxDistance) return { endOfLine: null, distance: maxDistance };

      const exit: EndRef = { seg: segment.id, end: dir === 1 ? 'B' : 'A' };
      const entry = this.next(exit);
      if (!entry) return { endOfLine: exit, distance: walked };
      segment = this.segment(entry.seg);
      if (entry.end === 'A') {
        pos = 0;
        dir = 1;
      } else {
        pos = segment.length;
        dir = -1;
      }
    }
    throw new Error('Track.walk crossed too many segments; is there a zero-length loop?');
  }

  /**
   * Every stretch of line within `range` of a place, whichever way the
   * points lie: `visit` is given each segment, and from where to where.
   */
  around(seg: SegmentId, s: number, range: number, visit: (seg: SegmentId, lo: number, hi: number) => void): void {
    visit(seg, s - range, s + range);
    const on = (from: SegmentId, end: End, left: number, hops: number): void => {
      if (left <= 0 || hops > 8) return;
      const k = keyOf({ seg: from, end });
      const p = this.pointsByEnd.get(k);
      const joint = this.joints.get(k);
      const next = p ? (p.toe.seg === from && p.toe.end === end ? [p.normal, p.reverse] : [p.toe]) : joint ? [joint] : [];
      for (const e of next) {
        const { length } = this.segment(e.seg);
        if (e.end === 'A') visit(e.seg, 0, left);
        else visit(e.seg, length - left, length);
        on(e.seg, e.end === 'A' ? 'B' : 'A', left - length, hops + 1);
      }
    };
    const { length } = this.segment(seg);
    if (s < range) on(seg, 'A', range - s, 0);
    if (length - s < range) on(seg, 'B', range - (length - s), 0);
  }

  private result(
    seg: SegmentId,
    s: number,
    travel: Direction,
    sign: number,
    moved: number,
    blocked: boolean,
    events: TrackEvent[],
  ): MoveResult {
    return {
      position: { seg, s, dir: (travel * sign) as Direction },
      moved: moved * sign,
      blocked,
      events,
    };
  }

  // ---- Checking ----------------------------------------------------------

  /**
   * Check that every connection is geometrically continuous: the ends meet
   * and the rails carry straight on with no kink. Returns any connection
   * worse than the given tolerances.
   */
  checkConnections(maxGap = 0.001, maxKink = 1e-4): ConnectionProblem[] {
    const problems: ConnectionProblem[] = [];
    const check = (a: EndRef, b: EndRef) => {
      const pa = this.endPoseOutward(a);
      const pb = this.endPoseOutward(b);
      const gap = Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
      // Outward headings of two joined ends must point opposite ways.
      const kink = Math.abs(wrapAngle(pa.heading - pb.heading - Math.PI));
      if (gap > maxGap || kink > maxKink) problems.push({ between: [a, b], gap, kink });
    };

    for (const [k, b] of this.joints) {
      // Each joint's listed from both sides: once is enough.
      if (keyOf(b) < k) continue;
      check({ seg: Math.floor(k / 2), end: k % 2 ? 'B' : 'A' }, b);
    }
    for (const p of this.pointsById.values()) {
      check(p.toe, p.normal);
      check(p.toe, p.reverse);
    }
    return problems;
  }
}

import type { Vehicle } from '../rolling/Vehicle';
import type { Direction, Track, TrackPosition } from '../track/Track';

/**
 * The line ahead of an engine, the way it's going and the points as they
 * lie: how it rises and falls, and how far it is to a place on it. What a
 * driver carries in his head for a road he knows.
 */
export interface LineAhead {
  /** Height against distance ahead, m, at each change of gradient: [distance, height]. */
  profile: Array<[number, number]>;
  /** The stretches, each at one gradient: rising positive, as a fraction. */
  stretches: Array<{ from: number; length: number; grade: number }>;
  /** Distance to the place asked for, m, or null if it isn't on the line ahead within reach. */
  distance: number | null;
}

/** Which way an engine's going: the way it's moving, or standing, the way its reverser's set. */
export function travelOf(engine: Vehicle): Direction {
  const sign = Math.abs(engine.velocity) > 0.3 ? Math.sign(engine.velocity) : (engine.controls?.reverser ?? 1) < 0 ? -1 : 1;
  return (engine.position.dir * sign) as Direction;
}

export function lineAhead(track: Track, from: TrackPosition, travel: Direction, reach: number, to?: TrackPosition): LineAhead {
  const stretches: LineAhead['stretches'] = [];
  let distance: number | null = null;
  track.walk(from.seg, from.s, travel, reach, (span) => {
    const length = Math.abs(span.to - span.from);
    if (to && distance === null && span.seg === to.seg) {
      const lo = Math.min(span.from, span.to);
      const hi = Math.max(span.from, span.to);
      if (to.s >= lo - 1e-6 && to.s <= hi + 1e-6) distance = span.startDistance + Math.abs(to.s - span.from);
    }
    const grade = track.segment(span.seg).geometry.grade * span.travel;
    const last = stretches.at(-1);
    // Runs of the same gradient as one stretch.
    if (last && Math.abs(last.grade - grade) < 1e-5) last.length += length;
    else if (length > 0) stretches.push({ from: span.startDistance, length, grade });
  });
  const profile: Array<[number, number]> = [[0, 0]];
  let h = 0;
  for (const s of stretches) {
    h += s.grade * s.length;
    profile.push([s.from + s.length, h]);
  }
  return { profile, stretches, distance };
}

/** A gradient as the railway gave it: '1 in 120', or 'level'. */
export function gradeText(grade: number): string {
  if (Math.abs(grade) < 1 / 1000) return 'level';
  return `1 in ${Math.round(1 / Math.abs(grade))} ${grade > 0 ? 'up' : 'down'}`;
}

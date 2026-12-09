/**
 * Plan geometry of track segments.
 *
 * World axes follow Three.js: x and z form the ground plane, y is up.
 * A heading of 0 points along +x and increases towards +z, so a segment with
 * positive curvature turns to the RIGHT when seen from above.
 */

export interface Pose {
  x: number;
  y: number; // height
  z: number;
  /** Direction of travel in the ground plane, radians. */
  heading: number;
}

export type SegmentShape =
  | { kind: 'straight'; length: number }
  /** curvature = 1 / radius, signed: positive turns right, negative left. */
  | { kind: 'arc'; length: number; curvature: number };

export interface SegmentGeometry {
  start: Pose;
  shape: SegmentShape;
  /** Rise per metre along the track, e.g. 1/100 for 1 in 100 up. */
  grade: number;
}

/** Below this curvature (radius above 1,000 km) an arc is treated as straight. */
const STRAIGHT_EPSILON = 1e-9;

export function curvatureOf(shape: SegmentShape): number {
  return shape.kind === 'arc' ? shape.curvature : 0;
}

/** Pose at distance s from the segment's start (A end), facing towards B. */
export function poseAlong(geom: SegmentGeometry, s: number): Pose {
  const { start, grade } = geom;
  const k = curvatureOf(geom.shape);
  const y = start.y + grade * s;

  if (Math.abs(k) < STRAIGHT_EPSILON) {
    return {
      x: start.x + Math.cos(start.heading) * s,
      y,
      z: start.z + Math.sin(start.heading) * s,
      heading: start.heading,
    };
  }

  const heading = start.heading + k * s;
  return {
    x: start.x + (Math.sin(heading) - Math.sin(start.heading)) / k,
    y,
    z: start.z - (Math.cos(heading) - Math.cos(start.heading)) / k,
    heading,
  };
}

export function endPose(geom: SegmentGeometry): Pose {
  return poseAlong(geom, geom.shape.length);
}

/** Wrap an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r <= -Math.PI) r += twoPi;
  if (r > Math.PI) r -= twoPi;
  return r;
}

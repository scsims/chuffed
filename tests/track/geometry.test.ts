import { describe, expect, it } from 'vitest';
import { endPose, poseAlong, wrapAngle, type SegmentGeometry } from '../../src/sim';

const origin = { x: 0, y: 0, z: 0, heading: 0 };

describe('segment geometry', () => {
  it('runs a straight along its heading', () => {
    const g: SegmentGeometry = {
      start: { x: 1, y: 0, z: 2, heading: Math.PI / 2 },
      shape: { kind: 'straight', length: 10 },
      grade: 0,
    };
    const p = endPose(g);
    expect(p.x).toBeCloseTo(1);
    expect(p.z).toBeCloseTo(12);
    expect(p.heading).toBeCloseTo(Math.PI / 2);
  });

  it('turns right on positive curvature: a quarter circle of radius 10', () => {
    const r = 10;
    const g: SegmentGeometry = {
      start: origin,
      shape: { kind: 'arc', length: (Math.PI / 2) * r, curvature: 1 / r },
      grade: 0,
    };
    const p = endPose(g);
    expect(p.x).toBeCloseTo(10);
    expect(p.z).toBeCloseTo(10);
    expect(p.heading).toBeCloseTo(Math.PI / 2);
  });

  it('keeps every point of an arc on the circle', () => {
    const r = 150;
    const g: SegmentGeometry = { start: origin, shape: { kind: 'arc', length: 100, curvature: -1 / r }, grade: 0 };
    // Turning left from heading 0, the centre is at (0, -r).
    for (let s = 0; s <= 100; s += 10) {
      const p = poseAlong(g, s);
      expect(Math.hypot(p.x, p.z + r)).toBeCloseTo(r, 6);
    }
  });

  it('rises with the grade', () => {
    const g: SegmentGeometry = { start: origin, shape: { kind: 'straight', length: 200 }, grade: 1 / 100 };
    expect(endPose(g).y).toBeCloseTo(2);
  });

  it('wraps angles into (-π, π]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI / 2 - 2 * Math.PI)).toBeCloseTo(-Math.PI / 2);
  });
});

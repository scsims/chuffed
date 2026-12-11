import { describe, expect, it } from 'vitest';
import { poseAlong, type Pose } from '../../src/sim';
import { finish, mulberry32, planRoute, range, type Plan } from '../../src/world';

const turned = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Walk a plan's pieces end to end, checking each starts where the last ended; returns where it ends. */
function walk(plan: Plan): Pose {
  let at = plan.pieces[0]!.start;
  let c = 0;
  for (const p of plan.pieces) {
    expect(Math.hypot(p.start.x - at.x, p.start.z - at.z)).toBeLessThan(1e-6);
    expect(turned(p.start.heading, at.heading)).toBeLessThan(1e-9);
    expect(p.c0).toBeCloseTo(c, 6);
    at = poseAlong({ start: p.start, grade: 0, shape: p.curvature === 0 ? { kind: 'straight', length: p.length } : { kind: 'arc', length: p.length, curvature: p.curvature } } as never, p.length);
    c += p.length;
  }
  expect(plan.length).toBeCloseTo(c, 6);
  return at;
}

describe('the shortest way round on to a pose', () => {
  it('arrives exactly, from anywhere far enough off, by arc, straight and arc', () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 300; i++) {
      const a: Pose = { x: 0, y: 0, z: 0, heading: range(rng, -Math.PI, Math.PI) };
      const far = range(rng, 4500, 20000);
      const bearing = range(rng, -Math.PI, Math.PI);
      const b: Pose = { x: far * Math.cos(bearing), y: 0, z: far * Math.sin(bearing), heading: range(rng, -Math.PI, Math.PI) };
      const path = finish(a, b, 1000);
      expect(path.pieces.length).toBeLessThanOrEqual(3);
      expect(path.length).toBeGreaterThanOrEqual(far - 1e-6);
      expect(path.length).toBeLessThan(far + 2 * Math.PI * 1000 * 2);
    }
  });
});

describe('planning a route between two poses', () => {
  it.each([1, 2, 3, 4, 5, 6])('ends where it was sent, heading the right way, with its features in order (seed %i)', (seed) => {
    const rng = mulberry32(seed);
    const start: Pose = { x: 0, y: 0, z: 0, heading: range(rng, -0.6, 0.6) };
    const distance = range(rng, 9000, 16000);
    const bearing = range(rng, -0.5, 0.5);
    const end: Pose = { x: distance * Math.cos(bearing), y: 0, z: distance * Math.sin(bearing), heading: bearing + range(rng, -0.4, 0.4) };
    const plan = planRoute(rng, { start, end, terminus: false, features: ['station', 'yard', 'station'] });
    const at = walk(plan);
    expect(Math.hypot(at.x - end.x, at.z - end.z)).toBeLessThan(0.01);
    expect(turned(at.heading, end.heading)).toBeLessThan(1e-6);
    expect(plan.features.map((f) => f.kind)).toEqual(['station', 'yard', 'station']);
    expect(plan.terminus).toBeUndefined();
    const c0 = plan.features.map((f) => f.c0);
    expect(c0).toEqual([...c0].sort((a, b) => a - b));
    // Back on the ground at the end.
    expect(plan.profile.at(-1)!.h).toBe(0);
  });

  it('keeps names different across routes that share them', () => {
    const used = new Set<string>();
    const rng = mulberry32(99);
    const end = (x: number): Pose => ({ x, y: 0, z: 0, heading: 0 });
    const a = planRoute(rng, { start: end(0), end: end(12000), terminus: true, features: ['yard', 'station'], used });
    const b = planRoute(rng, { start: end(0), end: end(12000), terminus: false, features: ['station', 'yard', 'station'], used });
    const names = [a.terminus!, ...a.features.map((f) => f.name), ...b.features.map((f) => f.name)];
    expect(new Set(names).size).toBe(names.length);
  });
});

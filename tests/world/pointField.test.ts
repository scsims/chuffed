import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/world';
import { PointField } from '../../src/world/PointField';

describe('a field of points', () => {
  it.each([5, 20, 200])('finds the nearest, as looking at every one would, in cells of %i m', (cell) => {
    const rng = mulberry32(cell);
    const field = new PointField(cell);
    const points = Array.from({ length: 400 }, (_, i) => {
      // Some crowded together, some on the cells' very edges, with wide empty ground between.
      const spread = i % 3 ? 60 : 3000;
      const p = { x: (rng() - 0.5) * spread + (i % 2) * 900, z: (rng() - 0.5) * spread };
      return i % 7 ? p : { x: Math.round(p.x / cell) * cell, z: Math.round(p.z / cell) * cell };
    });
    for (const p of points) field.add(p.x, p.z);
    for (let i = 0; i < 500; i++) {
      const [x, z, max] = [(rng() - 0.5) * 4000, (rng() - 0.5) * 4000, 5 + rng() * 900];
      const nearest = Math.min(max, ...points.map((p) => Math.hypot(p.x - x, p.z - z)));
      expect(field.distance(x, z, max)).toBeCloseTo(nearest, 6);
    }
  });

  it('says how far it looked when there are none', () => {
    expect(new PointField().distance(10, 10, 300)).toBe(300);
  });
});

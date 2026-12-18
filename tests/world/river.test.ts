import { describe, expect, it } from 'vitest';
import { Countryside, generateNetwork, inPolygon, planBoundaries, signedDistance, type Vec2 } from '../../src/world';

describe('the river across the country', () => {
  const seeds = Array.from({ length: 12 }, (_, i) => i + 1);
  const networks = new Map(seeds.map((s) => [s, generateNetwork(s)]));

  it('is bridged now and then, on the level, with room beneath, the line climbing to it at its ruling gradient', () => {
    const crossed = seeds.filter((s) => networks.get(s)!.river);
    expect(crossed.length).toBeGreaterThanOrEqual(5);
    expect(crossed.length).toBeLessThan(seeds.length);
    for (const seed of crossed) {
      const n = networks.get(seed)!;
      const r = n.river!;
      // In the open country, well clear of the towns.
      expect(n.country.some(([k0, k1]) => r.c0 - 1000 > k0 && r.c1 + 1000 < k1)).toBe(true);
      expect(r.c0).toBeLessThan(r.w0);
      expect(r.w1).toBeLessThan(r.c1);
      for (const c of r.piers) expect(c > r.w0 + 10 && c < r.w1 - 10).toBe(true);
      const over = n.centreline.filter((p) => p.chainage >= r.c0 && p.chainage <= r.c1);
      // Level and straight across, the rails high above the water.
      for (const p of over) {
        expect(p.y).toBeCloseTo(r.height, 3);
        expect(p.heading).toBeCloseTo(over[0]!.heading, 6);
      }
      expect(r.height - r.waterLevel).toBeGreaterThanOrEqual(8);
      // No steeper than the line's own climbs anywhere near.
      const near = n.centreline.filter((p) => p.chainage > r.c0 - 1500 && p.chainage < r.c1 + 1500);
      for (let i = 1; i < near.length; i++) {
        const grade = Math.abs(near[i]!.y - near[i - 1]!.y) / (near[i]!.chainage - near[i - 1]!.chainage);
        expect(grade).toBeLessThanOrEqual(1 / 70);
      }
    }
  });

  it('runs down from the north into the big river, clear of the mineral branches, with no hill, field or fence on it', () => {
    for (const seed of seeds) {
      const n = networks.get(seed)!;
      const r = n.river;
      if (!r) continue;
      const outline = [...r.west, ...[...r.east].reverse()];
      // Out north into the hills, and joined to the big river: it's part of the same water.
      const mid = (k: number): Vec2 => ({ x: (r.west[k]!.x + r.east[k]!.x) / 2, z: (r.west[k]!.z + r.east[k]!.z) / 2 });
      for (const k of [2, Math.floor(r.west.length / 2), r.west.length - 2]) expect(inPolygon(mid(k), n.docks.water)).toBe(true);
      expect(Math.hypot(mid(r.west.length - 1).x - mid(0).x, mid(r.west.length - 1).z - mid(0).z)).toBeGreaterThan(2500);
      for (const m of n.minerals) for (const p of m.centreline.filter((_, i) => i % 4 === 0)) expect(signedDistance(p, outline)).toBeGreaterThan(100);
      for (const m of n.minerals) expect(signedDistance(m.works, outline)).toBeGreaterThan(150);
      const side = new Countryside(n.terrain, seed);
      for (let k = 3; k < r.west.length; k += 3) {
        const p = mid(k);
        expect(n.terrain.heightAt(p.x, p.z)).toBeLessThanOrEqual(0);
        expect(side.farmland(p.x, p.z)).toBe(false);
      }
      const fences = planBoundaries(n, { buildings: [], districts: [] } as never, seed);
      for (const run of fences.runs) for (const p of run.points) expect(signedDistance(p, outline)).toBeGreaterThan(1);
    }
  }, 120_000);
});

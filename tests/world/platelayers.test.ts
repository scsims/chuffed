import { describe, expect, it } from 'vitest';
import { generateNetwork, generateTowns, HUT_CLEAR, hutCorners, planBoundaries, planPlatelayersHuts, PointField, sampleTrack } from '../../src/world';

describe.each([1930, 3])("the platelayers' huts (seed %i)", (seed) => {
  const network = generateNetwork(seed);
  const city = generateTowns(network, seed, [...sampleTrack(network.track), ...network.reserved]);
  const huts = planPlatelayersHuts(network, city, sampleTrack(network.track, 3));
  const rail = new PointField(10);
  for (const p of sampleTrack(network.track, 1)) rail.add(p.x, p.z);

  it('stand every mile or two, along the main and the branches', () => {
    const main = huts.filter((h) => h.line === 'main');
    expect(main.length).toBeGreaterThan(network.length / 5000);
    for (const b of network.branches) expect(huts.some((h) => h.line === b.name)).toBe(true);
    for (const line of new Set(huts.map((h) => h.line))) {
      const at = huts.filter((h) => h.line === line).map((h) => h.chainage);
      for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThan(800);
    }
    expect(new Set(huts.map((h) => h.style)).size).toBe(3);
  });

  it('are hard by the line but clear of the trains, facing it', () => {
    for (const h of huts) {
      for (const p of hutCorners(h)) expect(rail.distance(p.x, p.z, 20)).toBeGreaterThan(HUT_CLEAR - 0.2);
      expect(rail.distance(h.x, h.z, 20)).toBeLessThan(6);
      // A step out of the door is a step nearer the line.
      expect(rail.distance(h.x + Math.sin(h.facing), h.z + Math.cos(h.facing), 20)).toBeLessThan(rail.distance(h.x, h.z, 20));
    }
  });

  it("stand inside the railway's boundary", () => {
    const frame = network.terrain.line;
    const { runs } = planBoundaries(network, city, seed, huts);
    for (const h of huts.filter((q) => q.line === 'main')) {
      const at = frame.locate(h.x, h.z)!;
      for (const r of runs.filter((q) => q.side === (at.t >= 0 ? 1 : -1))) {
        for (const p of r.points) {
          const f = frame.locate(p.x, p.z);
          if (f && Math.abs(f.c - at.c) < 8) expect(Math.abs(f.t)).toBeGreaterThan(Math.abs(at.t) + 1.5);
        }
      }
    }
  });
});

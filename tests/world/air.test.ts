import { describe, expect, it } from 'vitest';
import { Air, branchTownBounds, branchTownCentre, Countryside, generateNetwork, SIGHT, townBounds } from '../../src/world';

const networks = [1930, 1, 4, 42].map((s) => generateNetwork(s));

describe('the air', () => {
  it('is thick in the towns, clearer over the country, and clearest in the hills', () => {
    for (const n of networks) {
      const air = new Air(n);
      for (const s of n.stations) expect(air.at(s.path[0]!).sight).toBe(SIGHT.town);
      const b = n.branches[0]!;
      expect(air.at(branchTownCentre(b))).toEqual({ sight: SIGHT.town, clear: 0 });
      const { dale } = n.terrain.dales[0]!;
      const top = air.at(dale.line.at(dale.plan.summit));
      expect(top.sight).toBeGreaterThan(SIGHT.country * 1.4);
      expect(top.sight).toBeLessThanOrEqual(SIGHT.hills);
      expect(top.clear).toBeGreaterThan(0.6);
      const village = air.at(b.villages[0]!).sight;
      expect(village).toBeGreaterThan(SIGHT.town * 1.5);
      expect(village).toBeLessThan(SIGHT.hills);
      for (const [c0, c1] of n.country) expect(air.at(n.terrain.at((c0 + c1) / 2)).sight).toBeGreaterThan(SIGHT.town * 1.5);
    }
  });

  it('thins little by little along the line, and never so that a town is seen from beyond its own smoke', () => {
    for (const n of networks) {
      const air = new Air(n);
      const towns = [...townBounds(n), ...n.branches.map(branchTownBounds)];
      for (const line of [n.centreline, n.branches[0]!.centreline]) {
        let last = air.at(line[0]!).sight;
        for (const p of line) {
          const { sight } = air.at(p);
          expect(Math.abs(sight - last)).toBeLessThan(12);
          last = sight;
          // Into the nearest town by no more than its own sight.
          const off = Math.min(...towns.map((t) => Math.hypot(Math.max(t.minX - p.x, 0, p.x - t.maxX), Math.max(t.minZ - p.z, 0, p.z - t.maxZ))));
          expect(sight - off).toBeLessThanOrEqual(SIGHT.town + 1e-6);
        }
      }
    }
  });

  it('lets the country be seen beyond the farmland\u2019s reach, but not on the railway, in a village or in a town', () => {
    for (const n of networks) {
      const side = new Countryside(n.terrain, n.seed);
      const b = n.branches[0]!;
      const { dale } = n.terrain.dales[0]!;
      let seen = 0;
      let tried = 0;
      for (let c = dale.plan.c0; c < dale.plan.c1 - 1500; c += 100) {
        const p = dale.line.at(c);
        expect(side.prospect(p.x, p.z)).toBe(false);
        for (const t of [-1000, -600, 600, 1000]) {
          const at = { x: p.x + Math.sin(p.heading) * t, z: p.z - Math.cos(p.heading) * t };
          tried++;
          if (side.prospect(at.x, at.z)) seen++;
          if (side.farmland(at.x, at.z)) expect(side.prospect(at.x, at.z)).toBe(true);
        }
      }
      expect(seen / tried).toBeGreaterThan(0.85);
      for (const g of b.villages) expect(side.prospect(g.x, g.z)).toBe(false);
      const town = branchTownCentre(b);
      expect(side.prospect(town.x + 100, town.z + 100)).toBe(false);
    }
  });
});

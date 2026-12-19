import { describe, expect, it } from 'vitest';
import { generateNetwork, LITTER_CLEAR, LITTER_REACH, planAllWorksGround, PointField, sampleTrack } from '../../src/world';

// Between them, every kind of works.
describe.each([3, 7, 1930])('the ground about the works (seed %i)', (seed) => {
  const network = generateNetwork(seed);
  const grounds = planAllWorksGround(network, sampleTrack(network.track, 3));
  const rail = new PointField(10);
  for (const p of sampleTrack(network.track, 1)) rail.add(p.x, p.z);

  it('lies bare all about each works, weedy in places', () => {
    expect(grounds.map((g) => g.name)).toEqual(network.minerals.map((m) => m.name));
    for (const g of grounds) {
      const bare = g.points.filter((p) => p.cover > 0.5);
      // 5 m squares: at least a couple of hectares.
      expect(bare.length * 25).toBeGreaterThan(20_000);
      for (const p of bare) expect(Object.values(p.tones).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
      expect(bare.some((p) => p.weeds > 0.5)).toBe(true);
      expect(g.grass.length).toBeGreaterThan(100);
    }
  });

  it('is black with coal where coal is handled, and red with ore at a steelworks', () => {
    for (const g of grounds) {
      const most = (tone: 'coal' | 'ore' | 'brick' | 'stone') => Math.max(...g.points.map((p) => (p.cover > 0.5 ? (p.tones[tone] ?? 0) : 0)));
      const tone = { colliery: 'coal', powerStation: 'coal', steelworks: 'ore', brickworks: 'brick', quarry: 'stone' } as const;
      expect(most(tone[g.kind])).toBeGreaterThan(0.5);
    }
  });

  it('is strewn with scrap, all of it clear of the trains and the buildings', () => {
    for (const g of grounds) {
      expect(g.litter.length).toBeGreaterThan(20);
      expect(new Set(g.litter.map((l) => l.kind)).size).toBeGreaterThan(5);
      for (const l of g.litter) {
        const reach = LITTER_REACH[l.kind] * l.scale;
        expect(rail.distance(l.x, l.z, 20)).toBeGreaterThan(reach + LITTER_CLEAR - 0.5);
        for (const b of network.buildings) {
          const dx = l.x - b.x;
          const dz = l.z - b.z;
          if (Math.hypot(dx, dz) > 120) continue;
          const u = Math.abs(dx * Math.cos(b.angle) + dz * Math.sin(b.angle)) - b.length / 2;
          const v = Math.abs(-dx * Math.sin(b.angle) + dz * Math.cos(b.angle)) - b.depth / 2;
          expect(Math.max(u, v)).toBeGreaterThan(0);
        }
      }
    }
  });
});

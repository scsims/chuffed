import { describe, expect, it } from 'vitest';
import { generateCity, generateNetwork, mulberry32, planVegetation, PointField, sampleTrack } from '../../src/world';

describe('vegetation', () => {
  const network = generateNetwork(77);
  const rail = sampleTrack(network.track);
  const city = generateCity({ seed: 77, rail: [...rail, ...network.reserved], line: network.centreline });
  const v = planVegetation({ city, rail: sampleTrack(network.track, 3), reserved: network.reserved, yards: network.yards.map((y) => y.layout.frame), rng: mulberry32(5) });

  it('grows grass, bushes and trees', () => {
    expect(v.grass.length).toBeGreaterThan(5000);
    expect(v.bushes.length).toBeGreaterThan(500);
    expect(v.trees.length).toBeGreaterThan(50);
  });

  it('keeps bushes and trees off the line and out of the buildings', () => {
    const field = new PointField(20);
    for (const p of sampleTrack(network.track, 2)) field.add(p.x, p.z);
    for (const t of v.trees) expect(field.distance(t.x, t.z, 20)).toBeGreaterThan(8);
    // Inside a building's footprint (parks' and gardens' trees are in blocks, rightly).
    const inBlock = (p: { x: number; z: number }) =>
      city.buildings.some((b) => {
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        if (Math.abs(dx) > 60 || Math.abs(dz) > 60) return false;
        const c = Math.cos(b.angle);
        const s = Math.sin(b.angle);
        return Math.abs(dx * c + dz * s) < b.length / 2 - 0.5 && Math.abs(-dx * s + dz * c) < b.depth / 2 - 0.5;
      });
    for (const t of [...v.trees, ...v.bushes.slice(0, 2000)]) expect(inBlock(t)).toBe(false);
  });
});

describe('vegetation and water', () => {
  it('grows nothing in the canal', () => {
    const network = generateNetwork(77);
    const city = generateCity({ seed: 77, rail: [...sampleTrack(network.track), ...network.reserved], line: network.centreline });
    const v = planVegetation({ city, rail: sampleTrack(network.track, 3), reserved: network.reserved, yards: network.yards.map((y) => y.layout.frame), rng: mulberry32(5) });
    const canal = new PointField(20);
    for (let i = 0; i < city.canals[0]!.path.length - 1; i++) {
      const a = city.canals[0]!.path[i]!;
      const b = city.canals[0]!.path[i + 1]!;
      for (let k = 0; k < 10; k++) canal.add(a.x + ((b.x - a.x) * k) / 10, a.z + ((b.z - a.z) * k) / 10);
    }
    for (const p of [...v.grass, ...v.bushes, ...v.trees]) expect(canal.near(p.x, p.z, city.canals[0]!.width / 2)).toBe(false);
  });
});

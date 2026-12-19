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
      const fences = planBoundaries(n, { buildings: [], districts: [], canals: [] } as never, seed);
      for (const run of fences.runs) for (const p of run.points) expect(signedDistance(p, outline)).toBeGreaterThan(1);
    }
  }, 120_000);

  it('is rarely an estuary, under a great bridge with a swing span for the ships', () => {
    const great = Array.from({ length: 40 }, (_, i) => i + 1).map((s) => networks.get(s) ?? generateNetwork(s)).filter((n) => n.river?.great);
    expect(great.length).toBeGreaterThanOrEqual(2);
    expect(great.length).toBeLessThanOrEqual(10);
    for (const n of great) {
      const r = n.river!;
      const { swing } = r.great!;
      expect(r.w1 - r.w0).toBeGreaterThanOrEqual(250);
      expect(r.height - r.waterLevel).toBeGreaterThanOrEqual(14);
      // The swing span's ends rest on piers, and its pivot's midway; no fixed pier stands under it.
      expect(r.piers).toContain(swing.c0);
      expect(r.piers).toContain(swing.c1);
      expect(swing.pivot).toBeCloseTo((swing.c0 + swing.c1) / 2, 6);
      expect(r.piers.some((c) => c > swing.c0 && c < swing.c1)).toBe(false);
      // The fixed spans, bank to bank, none too long for a truss.
      const ends = [r.w0, ...r.piers, r.w1];
      for (let i = 1; i < ends.length; i++) expect(ends[i]! - ends[i - 1]!).toBeGreaterThan(30);
      for (let i = 1; i < ends.length; i++) expect(ends[i]! - ends[i - 1]!).toBeLessThan(90);
      // The estuary opens out on its way down, and the big river below it.
      const width = (k: number) => Math.hypot(r.east[k]!.x - r.west[k]!.x, r.east[k]!.z - r.west[k]!.z);
      expect(width(0)).toBeGreaterThan(1.2 * (r.w1 - r.w0));
      expect(width(r.west.length - 1)).toBeLessThan(0.3 * (r.w1 - r.w0));
      expect(r.southBank(swing.pivot)).toBeGreaterThan(r.southBank(swing.pivot + 3000) + 300);
      for (const t of [100, 200, 400, 600]) {
        const p = n.terrain.at(swing.pivot);
        const q = { x: p.x - Math.sin(p.heading) * t, z: p.z + Math.cos(p.heading) * t };
        expect(inPolygon(q, n.docks.water)).toBe(true);
        expect(n.terrain.heightAt(q.x, q.z)).toBeLessThanOrEqual(0);
      }
    }
  });

  it('is crossed clear of the ground, the embankments stopping at the bridge, and leaves room for the mineral branches', () => {
    for (const n of [...networks.values(), generateNetwork(1066)]) {
      expect(n.minerals.length).toBeGreaterThanOrEqual(2);
      const r = n.river;
      if (!r) continue;
      for (const [a, b] of n.terrain.embankments) expect(b <= r.c0 + 1e-6 || a >= r.c1 - 1e-6).toBe(true);
      // Up to the rails just off its ends; its face sloped away beneath the first arches.
      const ground = (c: number) => n.terrain.heightAt(n.terrain.at(c).x, n.terrain.at(c).z);
      expect(ground(r.c0 - 8)).toBeGreaterThan(r.height - 1);
      expect(ground(r.c1 + 8)).toBeGreaterThan(r.height - 1);
      for (const c of [r.c0 + r.height * 1.5 + 1, r.w0 - 3, r.w1 + 3, r.c1 - r.height * 1.5 - 1]) expect(ground(c)).toBeLessThan(0.3);
    }
  });
});

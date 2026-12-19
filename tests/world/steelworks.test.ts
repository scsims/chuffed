import { describe, expect, it } from 'vitest';
import type { InternalRoad } from '../../src/sim';
import { aboutNetwork, dayTimetable, generateNetwork, tripWaiting, type Network } from '../../src/world';

const worksOf = (n: Network) => n.minerals.find((m) => m.kind === 'steelworks');
const roadsOf = (n: Network) => [worksOf(n)!.steelworks!.iron, worksOf(n)!.steelworks!.steel];

/** Every few metres of a steelworks's own lines and roads. */
function ownTrack(n: Network): Array<{ x: number; z: number; name: string }> {
  const E = worksOf(n)!.works;
  const own = /^(Iron line|Steel line|Hot metal road|Casting road|Ore road [12]|Iron road|Slag road|Slag tip|Iron engine road|Plate road|Rail road|Pits road|Steel engine road)$/;
  return n.track.segments
    .filter((s) => own.test(s.name ?? '') && Math.hypot(s.geometry.start.x - E.x, s.geometry.start.z - E.z) < 1500)
    .flatMap((s) => Array.from({ length: Math.ceil(s.length / 4) + 1 }, (_, k) => ({ ...n.track.poseAt({ seg: s.id, s: Math.min(s.length, k * 4), dir: 1 }), name: s.name! })));
}

describe('the steelworks', () => {
  it('stands where the country has room for it, and nowhere else', () => {
    const seeds = [1930, 1, 2, 3, 4, 5, 7, 11, 12, 42];
    expect(seeds.filter((s) => worksOf(generateNetwork(s)))).toEqual([3, 5, 7, 11]);
    expect(aboutNetwork(generateNetwork(3)).join()).toContain('Steelworks');
  });

  it.each([3, 5, 7, 11, 30, 50])('has every road of its two lines to be reached, its points set for it (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const { track } = n;
    const names = roadsOf(n).map((w) => w.roads.map((r) => r.name));
    expect(names[0]).toEqual(['Ore road 1', 'Ore road 2', 'Iron road', 'Slag road', 'Iron engine road', 'Slag tip', 'Hot metal road']);
    expect(names[1]).toEqual(['Plate road', 'Rail road', 'Pits road', 'Steel engine road', 'Casting road']);
    const out = (r: InternalRoad) => {
      for (const [id, s] of r.points) track.setPoints(id, s);
      // Back from its buffers to the works line, over no points lying against it.
      const run = track.move({ ...r.stand, dir: (-r.stand.dir) as 1 | -1 }, 900);
      return run;
    };
    for (const w of roadsOf(n)) {
      // Off the works line by its own points.
      const first = w.roads[0]!.points[0]![0];
      const toe = track.poseAt({ seg: track.points(first).toe.seg, s: 0, dir: 1 });
      for (const r of w.roads) {
        const run = out(r);
        expect(run.events.filter((e) => e.type === 'points-run-through' && w.roads.some((x) => x.points.some(([id]) => id === (e as { points?: string }).points))), r.name).toEqual([]);
        const stand = track.poseAt(r.stand);
        expect(Math.hypot(stand.x - toe.x, stand.z - toe.z), r.name).toBeGreaterThan(150);
      }
    }
    expect(track.checkConnections()).toEqual([]);
  });

  it.each([3, 5, 7, 11, 30, 50])('lies on level ground, well clear of every other line (seed %i)', (seed) => {
    const n = generateNetwork(seed);
    const mine = ownTrack(n);
    expect(mine.length).toBeGreaterThan(600);
    const near = (line: Array<{ x: number; z: number }>) => Math.min(...line.filter((_, i) => i % 4 === 0).map((q) => Math.min(...mine.map((p) => Math.hypot(p.x - q.x, p.z - q.z)))));
    for (const p of mine) expect(n.terrain.heightAt(p.x, p.z), p.name).toBeLessThan(0.2);
    expect(near(n.centreline)).toBeGreaterThan(100);
    for (const b of n.branches) expect(near(b.centreline)).toBeGreaterThan(150);
    expect(near(n.crossCountry!.centreline)).toBeGreaterThan(150);
    for (const m of n.minerals) if (m.kind !== 'steelworks') expect(near(m.centreline), m.name).toBeGreaterThan(150);
  });

  it.each([[3, 3], [23, 2], [50, 1]])('has ore brought to it, bolsters for its steel and coal, as there are paths, and each trip takes what the last one left (seed %i: %i)', (seed, count) => {
    const n = generateNetwork(seed);
    const m = worksOf(n)!;
    const day = dayTimetable(n);
    const trips = day.filter((t) => t.route === m.description);
    const brought = (t: (typeof day)[number]) => t.formation.filter((c) => c.for);
    expect(trips.map((t) => [...new Set(brought(t).map((c) => c.cargo))].sort().join())).toEqual(['ore,stone', 'steel', 'coal'].slice(0, count));
    trips.forEach((t, k) => {
      const waiting = tripWaiting(n, m, day, t);
      const last = brought(trips.at(k - 1)!);
      // The same wagons as the last one brought: what came loaded empty, and what came empty loaded.
      const kinds = (list: Array<{ spec: { name: string }; cargo?: string }>) => list.map((c) => `${c.spec.name} ${c.cargo}`).sort();
      expect(kinds(waiting)).toEqual(kinds(last));
      const full = last[0]!.load > 0;
      expect(last.every((c) => c.load > 0 === full)).toBe(true);
      expect(waiting.every((c) => c.load === (full ? 0 : 1))).toBe(true);
      expect(waiting.some((w) => trips.some((x) => brought(x).some((c) => c.label === w.label)))).toBe(false);
      // Time for the works's engine to turn round what the last one left.
      const at = (x: typeof t) => x.calls.find((c) => c.work.some((w) => w.type === 'exchange'))!;
      if (k > 0) expect(at(t).arrive! - at(trips[k - 1]!).depart!).toBeGreaterThanOrEqual(60 * 60);
    });
  });

  it.each([3, 23])("leaves the other works's trips, the branch's goods and the passenger trains as they'd be without it (seed %i)", (seed) => {
    const n = generateNetwork(seed);
    const without = { ...n, minerals: n.minerals.filter((m) => m.kind !== 'steelworks') };
    const rest = (net: Network) =>
      dayTimetable(net)
        .filter((t) => t.route !== worksOf(n)!.description && (t.kind !== 'goods' || /^[DU]L/.test(t.id)))
        .map((t) => `${t.name} ${t.enters.time}`);
    expect(rest(n)).toEqual(rest(without));
  });

  it('has its furnaces, ovens, mills and melting shop', () => {
    const n = generateNetwork(3);
    const E = worksOf(n)!.works;
    const count = (kind: string) => n.industry.structures.filter((s) => s.kind === kind && Math.hypot(s.x - E.x, s.z - E.z) < 1500).length;
    expect(['blastFurnace', 'stove', 'cokeOvens', 'gantry', 'meltingShop'].map(count)).toEqual([3, 9, 1, 2, 1]);
    // Hot metal in on the one side of the melting shop, ingots out on the other: both roads end inside it.
    const shop = n.industry.structures.find((s) => s.kind === 'meltingShop')!;
    for (const name of ['Hot metal road', 'Casting road']) {
      const p = n.track.poseAt(roadsOf(n).flatMap((w) => w.roads).find((r) => r.name === name)!.stand);
      const [dx, dz] = [p.x - shop.x, p.z - shop.z];
      expect(Math.abs(dx * Math.cos(shop.angle) + dz * Math.sin(shop.angle))).toBeLessThan(shop.length! / 2);
      expect(Math.abs(-dx * Math.sin(shop.angle) + dz * Math.cos(shop.angle))).toBeLessThan(shop.radius - 3);
    }
  });
});

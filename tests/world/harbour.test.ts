import { describe, expect, it } from 'vitest';
import { canalOutline, Countryside, dayTimetable, generateCity, generateNetwork, generateTowns, inPolygon, mulberry32, planVegetation, sampleTrack, signedDistance, townOptions, type Vec2 } from '../../src/world';

describe('the fishing harbour', () => {
  const seeds = Array.from({ length: 14 }, (_, i) => i + 1);
  const networks = new Map(seeds.map((s) => [s, generateNetwork(s)]));

  it('is at the branch\u2019s end on some seeds, on the coast clear of the railway, the river and the towns\u2019 farms and hills', () => {
    const fishing = seeds.filter((s) => networks.get(s)!.harbour);
    expect(fishing.length).toBeGreaterThanOrEqual(4);
    expect(seeds.length - fishing.length).toBeGreaterThanOrEqual(3);
    for (const seed of fishing) {
      const n = networks.get(seed)!;
      const h = n.harbour!;
      const branch = n.branches[0]!;
      expect(h.name).toBe(branch.name);
      const off = (pts: Vec2[]) => Math.min(...pts.map((p) => signedDistance(p, h.water)));
      expect(off(n.centreline.filter((_, i) => i % 4 === 0))).toBeGreaterThan(500);
      expect(off(branch.centreline.filter((p) => p.chainage < branch.terminus.from - 110))).toBeGreaterThan(40);
      expect(off(n.minerals.flatMap((m) => m.centreline.filter((_, i) => i % 4 === 0)))).toBeGreaterThan(200);
      expect(off(n.docks.water)).toBeGreaterThan(200);
      // The terminus on the quay, the water just beyond it.
      const mid = branch.terminus.path[Math.floor(branch.terminus.path.length / 2)]!;
      expect(signedDistance(mid, h.water)).toBeGreaterThan(40);
      expect(signedDistance(mid, h.water)).toBeLessThan(70);
      // Its buildings: the ice works, the fish market, the kipper houses, and cottages; none on the water.
      const near = n.buildings.filter((b) => Math.hypot(b.x - mid.x, b.z - mid.z) < 1200);
      expect(near.some((b) => b.kind === 'factory')).toBe(true);
      expect(near.some((b) => b.kind === 'shed' && b.length >= 100)).toBe(true);
      expect(near.filter((b) => b.kind === 'store' && b.roof === 'monitor').length).toBe(4);
      expect(near.filter((b) => b.kind === 'terrace').length).toBeGreaterThan(8);
      for (const b of n.buildings) expect(inPolygon(b, h.water)).toBe(false);
      // The fleet afloat, the piers' heads out in the water.
      expect(h.boats.length).toBeGreaterThan(20);
      for (const b of h.boats) expect(signedDistance(b, h.water)).toBeLessThan(-0.5);
      expect(h.boats.filter((b) => b.kind === 'drifter').length).toBeGreaterThan(2);
      for (const p of h.piers) expect(signedDistance(p.path.at(-1)!, h.water)).toBeLessThan(-50);
      // Out on the sea there's no hill, no field.
      const side = new Countryside(n.terrain, seed);
      for (let k = 0; k < 400; k++) {
        const a = h.water[k % h.water.length]!;
        const b = h.water[(k * 7 + 3) % h.water.length]!;
        const t = (k % 13) / 13;
        const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        if (signedDistance(p, h.water) > -5) continue;
        expect(n.terrain.heightAt(p.x, p.z)).toBeLessThanOrEqual(0);
        expect(side.farmland(p.x, p.z)).toBe(false);
      }
    }
  });

  it('keeps the town off the sea', () => {
    const seed = seeds.find((s) => networks.get(s)!.harbour)!;
    const n = networks.get(seed)!;
    const city = generateTowns(n, seed, [...sampleTrack(n.track), ...n.reserved]);
    for (const b of city.buildings) expect(signedDistance(b, n.harbour!.water)).toBeGreaterThan(0);
  }, 120_000);

  // (Where one outline let into the ground crosses another, neither's cut out: the drifters lay on the grass.)
  it('has no canal run into the sea, and nothing growing on it', () => {
    for (const seed of [1924, ...seeds.filter((s) => networks.get(s)!.harbour)]) {
      const n = networks.get(seed) ?? generateNetwork(seed);
      const sea = n.harbour!.water;
      const rail = [...sampleTrack(n.track), ...n.reserved];
      const town = generateCity(townOptions(n, seed, rail).at(-1)!);
      for (const c of town.canals) {
        expect(c.path.length, `${seed}`).toBeGreaterThan(1);
        for (const p of canalOutline(c)) expect(signedDistance(p, sea), `${seed}`).toBeGreaterThan(10);
      }
      const plants = planVegetation({ city: town, rail, reserved: n.reserved, yards: [], rng: mulberry32(seed), fromWater: (x, z) => n.terrain.fromWater(x, z) });
      expect(plants.trees.length).toBeGreaterThan(100);
      for (const list of [plants.trees, plants.bushes, plants.grass]) expect(list.filter((p) => inPolygon(p, sea)), `${seed}`).toEqual([]);
    }
  }, 300_000);

  it('sends its fish inland every evening, the empties back in the morning, behind the same engine', () => {
    for (const seed of seeds) {
      const n = networks.get(seed)!;
      const day = dayTimetable(n);
      const fish = day.filter((t) => /^[UD]F/.test(t.id));
      if (!n.harbour) {
        expect(fish).toEqual([]);
        continue;
      }
      const terminus = n.places.find((p) => p.kind === 'terminus' && !p.branch)!;
      const port = n.places.find((p) => p.kind === 'terminus' && p.branch === n.harbour!.name)!;
      const up = fish.find((t) => t.id.startsWith('UF'))!;
      const down = fish.find((t) => t.id.startsWith('DF'))!;
      // (From the quay, if there's a siding to it.)
      expect(up.calls[0]!.place).toBe((n.places.find((p) => p.kind === 'quay') ?? port).id);
      expect(up.calls.at(-1)!.place).toBe(terminus.id);
      expect(up.calls[0]!.depart!).toBeGreaterThanOrEqual(19.4 * 3600);
      expect(up.calls[0]!.depart!).toBeLessThanOrEqual(23 * 3600);
      expect(down.calls[0]!.place).toBe(terminus.id);
      expect(down.calls.at(-1)!.place).toBe(port.id);
      expect(down.calls[0]!.depart!).toBeLessThanOrEqual(10 * 3600);
      // Straight through: it calls nowhere between.
      for (const t of [up, down]) expect(t.calls.slice(1, -1).every((c) => c.pass !== undefined)).toBe(true);
      // The vans loaded going up, empty coming down.
      const vans = (t: typeof up) => t.formation.filter((c) => c.spec.name === 'LMS 10T fish van');
      expect(vans(up).length).toBeGreaterThanOrEqual(6);
      expect(vans(up).every((c) => (c.load ?? 0) > 0.5)).toBe(true);
      expect(vans(down).every((c) => !c.load)).toBe(true);
    }
  }, 60_000);
});

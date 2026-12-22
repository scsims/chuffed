import { describe, expect, it } from 'vitest';
import { blockCorners, footballOf, generateCity, generateNetwork, mulberry32, onCourse, planTown, planVegetation, sampleTrack, specialTo, theatresOf, townOptions, type RegionKind } from '../../src/world';

const RAILWAYS: Array<[number, RegionKind]> = [
  [1930, 'mill'],
  [7, 'mill'],
  [1934, 'coast'],
  [2030, 'coast'],
  [2034, 'wakes'],
  [107, 'wakes'],
];

describe('places to go of a Saturday', () => {
  it.each(RAILWAYS)('gives each town its football ground and theatres, clear of the railway (%i, %s)', (seed, region) => {
    const n = generateNetwork(seed, region);
    const rails = sampleTrack(n.track);
    for (const options of townOptions(n, seed, [...rails, ...n.reserved])) {
      const plan = planTown(options);
      const of = (what: string) => plan.frames.filter((f) => plan.special.get(f.id) === what);
      const [ground, ...more] = of('football');
      expect(more).toEqual([]);
      expect(ground, `${plan.kind} has a ground`).toBeDefined();
      expect(of('theatre').length).toBe(theatresOf(plan.kind));
      const reach = Math.hypot(ground!.length, ground!.depth) / 2;
      const [c, s] = [Math.cos(ground!.angle), Math.sin(ground!.angle)];
      for (const p of rails) {
        const [dx, dz] = [p.x - ground!.x, p.z - ground!.z];
        if (Math.hypot(dx, dz) > reach) continue;
        expect(Math.abs(dx * c + dz * s) > ground!.length / 2 || Math.abs(-dx * s + dz * c) > ground!.depth / 2).toBe(true);
      }
      // Nothing else is built on it.
      const corners = blockCorners(ground!);
      for (const f of plan.frames) if (f !== ground) expect(corners.some((k) => Math.abs((k.x - f.x) * Math.cos(f.angle) + (k.z - f.z) * Math.sin(f.angle)) < f.length / 2 - 1 && Math.abs(-(k.x - f.x) * Math.sin(f.angle) + (k.z - f.z) * Math.cos(f.angle)) < f.depth / 2 - 1)).toBe(false);
    }
  });

  it.each(RAILWAYS)('lays the racecourse on dry, level ground off the railway, and sends the specials to where things are (%i, %s)', (seed, region) => {
    const n = generateNetwork(seed, region);
    const r = n.racecourse;
    if (r) {
      const heights: number[] = [];
      for (let u = -0.5; u <= 0.5; u += 0.1) for (let v = -0.5; v <= 0.5; v += 0.1) {
        const p = onCourse(r, u * r.length, v * r.depth);
        heights.push(n.terrain.heightAt(p.x, p.z));
      }
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(8);
      for (const p of sampleTrack(n.track)) {
        const [dx, dz, c, s] = [p.x - r.x, p.z - r.z, Math.cos(r.angle), Math.sin(r.angle)];
        expect(Math.abs(dx * c + dz * s) < r.length / 2 + 15 && Math.abs(-dx * s + dz * c) < r.depth / 2 + 15).toBe(false);
      }
    }
    expect(specialTo(n, 'races')).toBe(r?.station);
    for (const what of ['football', 'theatre'] as const) {
      const place = n.places.find((p) => p.id === specialTo(n, what))!;
      const town = n.towns.find((t) => place.chainage >= t.c0 && place.chainage <= (t.c1 || Infinity))!;
      expect(what === 'football' ? footballOf(town.kind ?? 'market') !== 'field' : theatresOf(town.kind ?? 'market') > 0).toBe(true);
    }
  });

  it.each(RAILWAYS)('has nothing growing on the pitches, nor buildings on them (%i, %s)', (seed, region) => {
    const n = generateNetwork(seed, region);
    const rail = sampleTrack(n.track, 3);
    for (const options of townOptions(n, seed, [...sampleTrack(n.track), ...n.reserved]).slice(0, 3)) {
      const city = generateCity(options);
      const green = planVegetation({ city, rail, reserved: n.reserved, yards: [], rng: mulberry32(seed) });
      const grounds = city.parks.filter((p) => p.pitch || p.resort);
      expect(grounds.length).toBeGreaterThan(0);
      for (const pitch of grounds) {
      const [a, b, c] = pitch!.corners;
      const half = { l: Math.hypot(b.x - a.x, b.z - a.z) / 2, d: Math.hypot(c.x - b.x, c.z - b.z) / 2 };
      const on = (p: { x: number; z: number }) => {
        const [dx, dz, k, s] = [p.x - pitch!.bandstand.x, p.z - pitch!.bandstand.z, Math.cos(pitch!.angle), Math.sin(pitch!.angle)];
        return Math.abs(dx * k + dz * s) < half.l && Math.abs(-dx * s + dz * k) < half.d;
      };
      expect([...green.trees, ...green.bushes].filter(on)).toEqual([]);
      expect(city.buildings.filter(on)).toEqual([]);
      }
    }
  });

  it('has a few greens, courts and cricket grounds, and a pool and one funfair at the great resort', () => {
    const cities = [RAILWAYS[0]!, RAILWAYS[2]!, RAILWAYS[4]!].map(([seed, region]) => {
      const n = generateNetwork(seed, region);
      return { region, towns: townOptions(n, seed, [...sampleTrack(n.track), ...n.reserved]).map((o) => generateCity(o)) };
    });
    const towns = cities.flatMap((c) => c.towns);
    const parks = towns.flatMap((t) => t.parks.filter((p) => !p.pitch && !p.resort && !p.paved && !p.cemetery));
    for (const kind of ['bowls', 'tennis'] as const) {
      const share = parks.filter((p) => p.games?.some((g) => g.kind === kind)).length / parks.length;
      expect(share).toBeGreaterThan(0.05);
      expect(share).toBeLessThan(0.35);
    }
    // Inside the railings, and clear of the bandstand.
    for (const p of parks) for (const g of p.games ?? []) {
      const [a, b, c] = p.corners;
      expect(Math.abs(g.x) + g.length / 2).toBeLessThan(Math.hypot(b.x - a.x, b.z - a.z) / 2);
      expect(Math.abs(g.z) + g.depth / 2).toBeLessThan(Math.hypot(c.x - b.x, c.z - b.z) / 2);
      expect(Math.abs(g.x) - g.length / 2).toBeGreaterThan(5);
    }
    const cricket = towns.filter((t) => t.parks.some((p) => p.pitch === 'cricket')).length;
    expect(cricket).toBeGreaterThan(0);
    expect(cricket).toBeLessThan(towns.length * 0.8);
    for (const { region, towns } of cities) {
      const count = (what: string) => towns.reduce((k, t) => k + t.parks.filter((p) => p.resort === what).length, 0);
      expect(count('fair')).toBe(region === 'mill' ? 0 : 1);
      expect(count('pool') > 0).toBe(region !== 'mill');
    }
  }, 60_000);

  it('has some villages with a pitch and a hall, and some without', () => {
    const all = Array.from({ length: 10 }, (_, i) => generateNetwork(1930 + i, 'mill'));
    const villages = all.flatMap((n) => n.branches.flatMap((b) => b.villages));
    const pitches = all.reduce((k, n) => k + n.pitches.length, 0);
    expect(pitches).toBeGreaterThan(villages.length * 0.3);
    expect(villages.some((v) => !v.pitch)).toBe(true);
    expect(new Set(villages.flatMap((v) => (v.pitch ? [v.pitch.pitch] : [])))).toEqual(new Set(['field', 'cricket']));
    expect(all.some((n) => n.buildings.some((b) => b.sign?.kind === 'hall'))).toBe(true);
  });
});
